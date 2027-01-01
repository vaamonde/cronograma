// Log de auditoria: quem fez o quê, quando e em qual função. Somente inclusão: nada aqui altera ou apaga registros.
// Guarda nomes de campos alterados, nunca os valores (senhas, dados pessoais e textos de mensagens ficam de fora).
const { q } = require('../db');

const FUNCOES = {
  anos: 'Ano Letivo', unidades: 'Unidades', feriados: 'Feriados e Emendas', funcionarios: 'Docentes e Equipe', equipe: 'Docentes e Equipe',
  salas: 'Salas e Laboratórios', documentos: 'Documentação', aparencia: 'Aparência do Login', grupos: 'Grupos e Permissões', usuarios: 'Usuários e Grupos',
  cursos: 'Cursos e UCs', ucs: 'Cursos e UCs', conteudos: 'Cursos e UCs', indicadores: 'Cursos e UCs', turmas: 'Turmas', planos: 'Plano Coletivo',
  avisos: 'Quadro de Avisos', 'banco-horas': 'Banco de Horas', gprojetos: 'Projetos', projeto_ideias: 'Projetos', projeto_etapas: 'Projetos', ocorrencias: 'Alunos', aluno_ocorrencias: 'Alunos', projetos: 'Projeto Integrador', atividades_ead: 'Aulas EAD', feedbacks: 'Feedbacks', afinidades: 'Afinidades', listas: 'Listas Personalizadas', alunos: 'Alunos', aulas: 'Aulas e Agenda',
  mensagens: 'Mensagens', alertas: 'Alertas', equipamentos: 'Equipamentos', chamados: 'Chamados da Manutenção', materiais: 'Materiais',
  estoque: 'Estoque', frequencia: 'Frequência', formacoes: 'Formações do docente', docentes: 'Docentes e Equipe', tv: 'Programação do Dia (TV)', preferencias: 'Preferências', calendario: 'Calendário', 'locais-estoque': 'Locais de estoque', solicitacoes: 'Solicitações de materiais', logs: 'Logs', eu: 'Meu perfil',
};
const ACAO = { POST: 'criar', PUT: 'alterar', PATCH: 'alterar', DELETE: 'excluir' };
const SENSIVEL = /senha|token|cpf|rg|nascimento|restrit|telefone|celular|email|foto/i;
// Ações do dia a dia que só fariam barulho no log
const IGNORAR = [/^\/preferencias$/, /^\/chat\//, /^\/alertas\//, /^\/mensagens\/\d+\/(lida|fixar)$/, /^\/sair$/, /^\/sessao\/ativa$/];

async function registrar(r) {
  try {
    await q(`INSERT INTO logs (funcionario_id, usuario_nome, unidade_id, acao, funcao, entidade, registro_id, descricao, metodo, rota, status, ip)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [r.funcionario_id ?? null, (r.usuario_nome || '').slice(0, 120) || null, r.unidade_id ?? null, r.acao, String(r.funcao).slice(0, 80),
      r.entidade ? String(r.entidade).slice(0, 40) : null, r.registro_id ?? null, r.descricao ? String(r.descricao).slice(0, 300) : null, r.metodo || null,
      r.rota ? String(r.rota).slice(0, 160) : null, r.status ?? null, r.ip || null]);
  } catch (e) { console.error('Falha ao gravar log:', e.message); }
}

// Substitui números do caminho por :id para a rota ficar legível e sem dados soltos
const rotaGenerica = (p) => p.replace(/\/\d+/g, '/:id');

function middleware(req, res, next) {
  if (!ACAO[req.method]) return next();
  const caminho = req.path; // o Express restaura a URL completa ao sair do roteador: guardar agora
  res.on('finish', () => {
    if (!req.u || IGNORAR.some((x) => x.test(caminho))) return;
    const ok = res.statusCode < 400;
    if (!ok && res.statusCode !== 403) return; // erros de validação não mudaram nada; tentativa sem permissão fica registrada
    const seg = caminho.split('/').filter(Boolean);
    const aud = req._aud || {};
    const entidade = aud.entidade || seg[0];
    const funcao = FUNCOES[seg[0]] || FUNCOES[String(entidade).split(':')[0]] || (seg[0] ? seg[0][0].toUpperCase() + seg.slice(0, 1)[0].slice(1) : 'Sistema');
    const numero = seg.find((x) => /^\d+$/.test(x));
    const id = aud.id ?? (numero ? Number(numero) : null);
    const campos = req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)
      ? Object.keys(req.body).filter((k) => !SENSIVEL.test(k)).slice(0, 25).join(', ') : '';
    const padrao = { incluir: 'criar', criar: 'criar', alterar: 'alterar', excluir: 'excluir' };
    const nomeAcao = aud.acao || seg.slice(1).find((x) => !/^\d+$/.test(x));
    const acao = !ok ? 'negado' : padrao[aud.acao] || (nomeAcao ? 'outro' : ACAO[req.method]);
    const campos0 = campos ? `. Campos: ${campos}` : '';
    const alvo = `${entidade || funcao}${id ? ` #${id}` : ''}`;
    const descricao = !ok ? `Tentativa sem permissão em ${funcao}${id ? ` #${id}` : ''}`
      : acao === 'outro' ? `Executou "${nomeAcao}" em ${alvo}${campos0}`
        : `${{ criar: 'Criou', alterar: 'Alterou', excluir: 'Excluiu' }[acao]} ${alvo}${campos0}`;
    registrar({ funcionario_id: req.u.id, usuario_nome: req.u.nome, unidade_id: req.u.unidade_id, acao, funcao, entidade, registro_id: Number.isInteger(id) ? id : null,
      descricao, metodo: req.method, rota: rotaGenerica(`/api${caminho}`), status: res.statusCode, ip: req.ip });
  });
  next();
}

module.exports = { registrar, middleware, FUNCOES };
