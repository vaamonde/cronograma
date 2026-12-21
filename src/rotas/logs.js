// Consulta ao log de auditoria (somente leitura). Cada usuário vê o seu; a coordenação vê docentes e apoio; o administrador vê tudo.
// O administrador pode marcar um registro (observação ou alerta) e encaminhá-lo por mensagem interna; o registro nunca é alterado.
const router = require('express').Router();
const { q, um } = require('../db');
const { exigir, pode } = require('../auth');
const { Erro } = require('../lib/validacao');
const { registrar, FUNCOES } = require('../lib/logs');
const { enviarMensagem, texto, inteiros } = require('./comunicacao');

const PERFIS_EQUIPE = ['Docente', 'Apoio', 'Secretaria', 'Recepção'];
const nivelLogs = (u) => (pode(u, 'logs', 3) ? 3 : pode(u, 'logs', 2) ? 2 : 1);

// Condição de visibilidade pela hierarquia
function escopo(u) {
  const n = nivelLogs(u);
  if (n === 3) return { sql: '(l.unidade_id=? OR l.unidade_id IS NULL OR l.funcionario_id=?)', p: [u.unidade_id, u.id] };
  if (n === 2) {
    return { sql: `(l.funcionario_id=? OR (l.unidade_id=? AND l.funcionario_id IN (SELECT id FROM funcionarios WHERE perfil IN (${PERFIS_EQUIPE.map(() => '?').join(',')}))))`, p: [u.id, u.unidade_id, ...PERFIS_EQUIPE] };
  }
  return { sql: 'l.funcionario_id=?', p: [u.id] };
}

router.get('/logs', async (req, res) => {
  exigir(req.u, 'logs');
  const e = escopo(req.u);
  const cond = [e.sql]; const p = [...e.p];
  const { de, ate, funcao, acao } = req.query;
  if (/^\d{4}-\d{2}-\d{2}$/.test(de || '')) { cond.push('l.quando >= ?'); p.push(`${de} 00:00:00`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(ate || '')) { cond.push('l.quando <= ?'); p.push(`${ate} 23:59:59`); }
  if (Number(req.query.usuario_id) > 0) { cond.push('l.funcionario_id=?'); p.push(Number(req.query.usuario_id)); }
  if (funcao) { cond.push('l.funcao=?'); p.push(String(funcao).slice(0, 80)); }
  if (acao) { cond.push('l.acao=?'); p.push(String(acao).slice(0, 20)); }
  const busca = String(req.query.q || '').trim().slice(0, 60);
  if (busca) { cond.push('(l.descricao LIKE ? OR l.usuario_nome LIKE ? OR l.entidade LIKE ?)'); const b = `%${busca.replace(/[%_\\]/g, '\\$&')}%`; p.push(b, b, b); }
  if (req.query.marcados === '1') cond.push('EXISTS (SELECT 1 FROM log_marcas m WHERE m.log_id=l.id)');
  const onde = cond.join(' AND ');
  const limite = Math.min(Math.max(Number(req.query.limite) || 100, 1), 500);
  const pagina = Math.max(Number(req.query.pagina) || 1, 1);
  const total = (await um(`SELECT COUNT(*) n FROM logs l WHERE ${onde}`, p)).n;
  const itens = await q(`SELECT l.id, l.quando, l.funcionario_id, l.usuario_nome, l.acao, l.funcao, l.entidade, l.registro_id, l.descricao, l.metodo, l.status, l.ip
    FROM logs l WHERE ${onde} ORDER BY l.id DESC LIMIT ${limite} OFFSET ${(pagina - 1) * limite}`, p);
  const marcas = itens.length ? await q('SELECT id, log_id, tipo, texto, criado_nome, criado_em FROM log_marcas WHERE log_id IN (?) ORDER BY id', [itens.map((x) => x.id)]) : [];
  // Consultar o log também fica registrado (LGPD: quem olhou os dados de quem)
  if (nivelLogs(req.u) > 1 || req.query.usuario_id) await registrar({ funcionario_id: req.u.id, usuario_nome: req.u.nome, unidade_id: req.u.unidade_id, acao: 'consulta', funcao: 'Logs', descricao: 'Consultou o log de auditoria', ip: req.ip });
  res.json({ total, pagina, limite, nivel: nivelLogs(req.u), itens: itens.map((x) => ({ ...x, marcas: marcas.filter((m) => m.log_id === x.id) })) });
});

router.get('/logs/filtros', async (req, res) => {
  exigir(req.u, 'logs');
  const e = escopo(req.u);
  const funcoes = await q(`SELECT DISTINCT l.funcao FROM logs l WHERE ${e.sql} ORDER BY l.funcao`, e.p);
  const usuarios = await q(`SELECT DISTINCT l.funcionario_id id, l.usuario_nome nome FROM logs l WHERE ${e.sql} AND l.funcionario_id IS NOT NULL ORDER BY l.usuario_nome`, e.p);
  res.json({ funcoes: funcoes.map((x) => x.funcao), usuarios, acoes: ['criar', 'alterar', 'excluir', 'outro', 'acesso', 'negado', 'consulta'], conhecidas: [...new Set(Object.values(FUNCOES))].sort() });
});

async function visivel(req) {
  const e = escopo(req.u);
  const l = await um(`SELECT l.* FROM logs l WHERE l.id=? AND ${e.sql}`, [Number(req.params.id) || 0, ...e.p]);
  if (!l) throw new Erro('Registro de log não encontrado.', 404);
  return l;
}

// Somente inclusão: marcas não podem ser editadas nem removidas
router.post('/logs/:id/marcas', async (req, res) => {
  exigir(req.u, 'logs', 3);
  const l = await visivel(req);
  const tipo = req.body?.tipo === 'Alerta' ? 'Alerta' : 'Observação';
  const t = texto(req.body?.texto, 500, 'a observação');
  const r = await q('INSERT INTO log_marcas (log_id, tipo, texto, criado_por, criado_nome) VALUES (?,?,?,?,?)', [l.id, tipo, t, req.u.id, req.u.nome]);
  res.status(201).json({ id: r.insertId });
});

router.post('/logs/:id/encaminhar', async (req, res) => {
  exigir(req.u, 'logs', 3);
  exigir(req.u, 'mensagens');
  const l = await visivel(req);
  const nota = req.body?.texto ? texto(req.body.texto, 1000, 'o texto') : '';
  const corpo = [`Registro de log #${l.id}`, `Data/hora: ${String(l.quando).replace('T', ' ').slice(0, 19)}`, `Usuário: ${l.usuario_nome || '-'}`, `Função: ${l.funcao}`, `Ação: ${l.acao}`, `Descrição: ${l.descricao || '-'}`, nota ? `\nObservação de ${req.u.nome}:\n${nota}` : ''].join('\n');
  const r = await enviarMensagem(req.u, { assunto: `Log: ${l.funcao} - ${l.acao} (#${l.id})`, corpo, paraU: inteiros(req.body?.para_usuarios), paraG: inteiros(req.body?.para_grupos), semLimite: true });
  res.status(201).json(r);
});

module.exports = router;
