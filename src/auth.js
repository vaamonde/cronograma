const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { q, um } = require('./db');
const config = require('./config');
const { Erro } = require('./lib/validacao');

const scrypt = promisify(crypto.scrypt);
const MODULOS = {
  anos: 'Ano Letivo', unidades: 'Unidades', feriados: 'Feriados/Emendas', funcionarios: 'Docentes e Equipe',
  salas: 'Salas e Laboratórios', documentos: 'Documentação', aparencia: 'Aparência do Login', acessos: 'Usuários e Grupos',
  cursos: 'Cursos', ucs: 'Unidades Curriculares', conteudos: 'Conteúdos e Competências', indicadores: 'Indicadores',
  turmas: 'Turmas', planos: 'Plano Coletivo (PCTD)', projetos: 'Projeto Integrador', feedbacks: 'Feedbacks', afinidades: 'Afinidades dos Docentes',
  listas: 'Listas Personalizadas', alunos: 'Alunos', alunos_restrito: 'Alunos - informações restritas', aulas: 'Aulas e Agenda',
  relatorios: 'Relatórios e Painel', alertas: 'Alertas', mensagens: 'Mensagens internas', chat: 'Chat interno',
  reservas: 'Reservas de Espaços', parceiros: 'Parceiros (empresas e instituições)', gprojetos: 'Projetos (PI e Lab Maker)', inventario: 'Inventário de Equipamentos', estoque: 'Estoque de Materiais', avisos: 'Quadro de Avisos', bancohoras: 'Banco de Horas (1 = só o próprio, 3 = todos)', logs: 'Logs de auditoria',
};

async function gerarHash(senha) {
  const sal = crypto.randomBytes(16);
  const h = await scrypt(senha, sal, 64);
  return `scrypt$${sal.toString('hex')}$${h.toString('hex')}`;
}
async function conferirSenha(senha, hash) {
  const [, sal, h] = String(hash || '').split('$');
  const alvo = h ? Buffer.from(h, 'hex') : Buffer.alloc(64);
  const calc = await scrypt(String(senha), sal ? Buffer.from(sal, 'hex') : Buffer.alloc(16), 64);
  return crypto.timingSafeEqual(calc, alvo) && Boolean(h);
}
function validarSenha(s) {
  if (typeof s !== 'string' || s.length < 10 || s.length > 128 || !/[a-zA-Z]/.test(s) || !/\d/.test(s)) {
    throw new Erro('A senha precisa ter de 10 a 128 caracteres, com letras e números.');
  }
}

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const lerCookie = (req) => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
const opcoesCookie = { httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, path: '/' };

async function abrirSessao(res, funcionarioId, unidadeId) {
  const token = crypto.randomBytes(32).toString('hex');
  await q('DELETE FROM sessoes WHERE expira_em < NOW()');
  await q('INSERT INTO sessoes (token_hash, funcionario_id, unidade_id, expira_em) VALUES (?,?,?, NOW() + INTERVAL ? HOUR)', [sha(token), funcionarioId, unidadeId, config.sessaoHoras]);
  // Cookie de sessão (sem validade): some quando o navegador é fechado. O servidor ainda limita a duração total e a inatividade.
  res.cookie('sid', token, opcoesCookie);
}
async function fecharSessao(req, res) {
  const t = lerCookie(req);
  if (t) await q('DELETE FROM sessoes WHERE token_hash=?', [sha(t)]);
  res.clearCookie('sid', opcoesCookie);
}

async function permissoesDe(funcionarioId) {
  const linhas = await q(`SELECT p.modulo, MAX(p.nivel) nivel FROM grupo_permissoes p
    JOIN funcionario_grupo g ON g.grupo_id=p.grupo_id WHERE g.funcionario_id=? GROUP BY p.modulo`, [funcionarioId]);
  return Object.fromEntries(linhas.map((l) => [l.modulo, l.nivel]));
}

// Precisa sobrar ao menos um administrador geral capaz de entrar
async function exigirAdministrador(tq) {
  const r = await tq(`SELECT 1 FROM funcionarios f JOIN funcionario_grupo g ON g.funcionario_id=f.id
    JOIN grupo_permissoes p ON p.grupo_id=g.grupo_id AND p.modulo='acessos' AND p.nivel>=2
    WHERE f.ativo=1 AND f.bloqueado=0 AND f.todas_unidades=1 AND f.senha_hash IS NOT NULL
      AND (f.login IS NOT NULL OR f.email IS NOT NULL) LIMIT 1`);
  if (!r.length) throw new Erro('A alteração deixaria o sistema sem administrador.');
}

async function exigirLogin(req, res, next) {
  const t = lerCookie(req);
  const u = t && await um(`SELECT f.id, f.nome, f.perfil, f.login, f.foto, f.trocar_senha, f.todas_unidades, f.login_em, f.login_anterior,
      s.unidade_id, s.token_hash, s.ultimo_uso, TIMESTAMPDIFF(SECOND, s.ultimo_uso, NOW()) ocioso_s, u.nome unidade_nome, u.acronimo unidade_acronimo
    FROM sessoes s JOIN funcionarios f ON f.id=s.funcionario_id AND f.ativo=1 AND f.bloqueado=0
    LEFT JOIN unidades u ON u.id=s.unidade_id
    WHERE s.token_hash=? AND s.expira_em > NOW() AND s.ultimo_uso > NOW() - INTERVAL ? MINUTE
      AND ((s.unidade_id IS NULL AND f.todas_unidades=1 AND NOT EXISTS (SELECT 1 FROM unidades WHERE ativo=1))
        OR (s.unidade_id IS NOT NULL AND (f.todas_unidades=1 OR EXISTS (SELECT 1 FROM funcionario_unidade x
           WHERE x.funcionario_id=f.id AND x.unidade_id=s.unidade_id))))`, [sha(t), config.sessaoOciosaMin]);
  if (!u) return res.status(401).json({ erro: t ? 'Sessão encerrada por inatividade ou expirada. Entre novamente.' : 'Sessão expirada. Entre novamente.' });
  // Consultas automáticas em segundo plano (GET com X-Atividade: passiva) não contam como uso: a tela esquecida aberta deve expirar
  const passiva = req.method === 'GET' && req.get('X-Atividade') === 'passiva';
  if (!passiva) {
    if (u.ocioso_s >= 15) await q('UPDATE sessoes SET ultimo_uso=NOW() WHERE token_hash=?', [u.token_hash]);
    u.ocioso_s = 0;
  }
  u.permissoes = await permissoesDe(u.id);
  await require('./lib/escopo').carregar(u);
  req.u = u;
  // Senha provisória: só libera troca de senha e saída
  if (u.trocar_senha && !['/eu', '/eu/senha', '/sair', '/sessao', '/sessao/ativa'].includes(req.path)) {
    return res.status(403).json({ erro: 'Troque sua senha provisória para continuar.' });
  }
  // Sem nenhuma unidade: o administrador só pode cadastrar a primeira
  if (!u.unidade_id && !['/eu', '/eu/senha', '/sair', '/sessao', '/sessao/ativa'].includes(req.path)
      && !(req.method === 'POST' && req.path === '/unidades') && !/^\/(cep|cnpj)\//.test(req.path)) {
    return res.status(403).json({ erro: 'Cadastre a primeira unidade para continuar.' });
  }
  next();
}

const pode = (u, modulo, nivel = 1) => (u.permissoes[modulo] || 0) >= nivel;
const exigir = (u, modulo, nivel = 1) => {
  if (!pode(u, modulo, nivel)) throw new Erro('Você não tem permissão para esta ação.', 403);
};

// Trilha simples (auditoria) e detalhe para o log: o middleware de logs usa o que foi informado aqui
const auditar = async (req, acao, entidade, id) => {
  req._aud = { acao, entidade, id };
  await q('INSERT INTO auditoria (funcionario_id, unidade_id, acao, entidade, registro_id, ip) VALUES (?,?,?,?,?,?)',
    [req.u?.id ?? null, req.u?.unidade_id ?? null, acao, entidade, id ?? null, req.ip]);
  // Login não passa pelo middleware (rota pública): grava direto
  if (acao === 'entrar') {
    const f = await um('SELECT nome FROM funcionarios WHERE id=?', [req.u?.id ?? 0]);
    await require('./lib/logs').registrar({ funcionario_id: req.u?.id, usuario_nome: f?.nome, unidade_id: req.u?.unidade_id, acao: 'acesso', funcao: 'Acesso ao sistema', entidade: 'sessao', descricao: 'Entrou no sistema', ip: req.ip });
  }
};

module.exports = { permissoesDe, MODULOS, gerarHash, conferirSenha, validarSenha, abrirSessao, fecharSessao, exigirLogin, exigirAdministrador, pode, exigir, auditar };
