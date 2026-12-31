// Alertas internos, mensagens (e-mail interno) e chat. Só quem tem login na unidade participa: alunos não têm acesso.
const router = require('express').Router();
const escopo = require('../lib/escopo');
const { q, um, transacao } = require('../db');
const { exigir, pode } = require('../auth');
const { Erro } = require('../lib/validacao');
const alertas = require('../lib/alertas');
const { conflitos } = require('./aulas');

const NIVEL = { danger: 3, warning: 2, info: 1 };
const inteiros = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
const texto = (v, max, rotulo, min = 1) => {
  const s = String(v ?? '').replace(/\r\n/g, '\n').trim();
  if (s.length < min) throw new Erro(`Informe ${rotulo}.`);
  if (s.length > max) throw new Erro(`${rotulo[0].toUpperCase()}${rotulo.slice(1)} passa de ${max} caracteres.`);
  return s;
};

// Quem pode receber mensagens e conversar: funcionários ativos com login na unidade
const SQL_USUARIOS = `SELECT f.id, f.nome, f.perfil FROM funcionarios f WHERE f.ativo=1 AND f.bloqueado=0 AND f.senha_hash IS NOT NULL
  AND (f.login IS NOT NULL OR f.email IS NOT NULL) AND (f.todas_unidades=1 OR EXISTS (SELECT 1 FROM funcionario_unidade x WHERE x.funcionario_id=f.id AND x.unidade_id=?))`;
const usuarios = (un) => q(`${SQL_USUARIOS} ORDER BY f.nome`, [un]);

// ================= Alertas =================
// Aulas: coordenação vê todos e o docente vê os seus. Inventário e estoque: quem edita esses módulos.
const verAlerta = (u) => {
  const partes = [pode(u, 'aulas', 3) ? "a.modulo='aulas'" : "(a.modulo='aulas' AND a.docente_id=?)"];
  const p = pode(u, 'aulas', 3) ? [] : [u.id];
  if (pode(u, 'reservas', 3)) partes.push("a.modulo='reservas'");
  partes.push("(a.modulo='reservas-resp' AND a.docente_id=?)"); p.push(u.id);
  if (pode(u, 'avisos')) partes.push("a.modulo='avisos'");
  if (pode(u, 'bancohoras', 3)) partes.push("a.modulo='bancohoras'");
  if (u.todas_unidades || pode(u, 'acessos', 3)) partes.push("a.modulo='acesso'");
  partes.push("(a.modulo='acesso-coord' AND a.docente_id=?)"); p.push(u.id);
  if (pode(u, 'gprojetos', 3)) partes.push("a.modulo='projetos'");
  partes.push("(a.modulo='projetos-resp' AND a.docente_id=?)"); p.push(u.id);
  if (pode(u, 'inventario', 2)) partes.push("a.modulo='inventario'");
  if (pode(u, 'estoque', 2)) partes.push("a.modulo='estoque'");
  let cond = `(${partes.join(' OR ')})`;
  // Acesso por área: alerta de curso/pessoa fora das áreas do usuário não aparece
  const ec = escopo.cursos(u, 'c'), ee = escopo.equipe(u, 'f');
  if (ec.sql) {
    cond = `(${cond}) AND (a.curso_id IS NULL OR a.curso_id IN (SELECT c.id FROM cursos c WHERE 1=1${ec.sql}))`;
    cond += ` AND (COALESCE(a.pessoa_id, a.docente_id) IS NULL OR COALESCE(a.pessoa_id, a.docente_id) IN (SELECT f.id FROM funcionarios f WHERE 1=1${ee.sql}))`;
    p.push(...ec.params, ...ee.params);
  }
  return [cond, p];
};
async function atualizarAlertas(u, forcar = false) {
  await alertas.garantir(u.unidade_id, conflitos, forcar);
}
async function listarAlertas(u, filtro, limite = 200) {
  const [cond, p] = verAlerta(u);
  const extra = { nao_lidos: 'a.resolvido=0 AND COALESCE(l.lido,0)=0', fixados: 'COALESCE(l.fixado,0)=1', resolvidos: 'a.resolvido=1', ativos: 'a.resolvido=0' }[filtro] || 'a.resolvido=0';
  const r = await q(`SELECT a.id, a.tipo, a.nivel, a.titulo, a.texto, a.rota, a.resolvido, a.atualizado_em, a.docente_id, COALESCE(l.lido,0) lido, COALESCE(l.fixado,0) fixado
    FROM alertas a LEFT JOIN alerta_leitura l ON l.alerta_id=a.id AND l.usuario_id=? WHERE a.unidade_id=? AND (${cond}) AND ${extra}
    ORDER BY COALESCE(l.fixado,0) DESC, FIELD(a.nivel,'danger','warning','info'), a.atualizado_em DESC LIMIT ${Number(limite)}`, [u.id, u.unidade_id, ...p]);
  return r.map((x) => ({ ...x, lido: Boolean(x.lido), fixado: Boolean(x.fixado), resolvido: Boolean(x.resolvido) }));
}
async function alertaVisivel(req) {
  const [cond, p] = verAlerta(req.u);
  const a = await um(`SELECT a.id FROM alertas a WHERE a.id=? AND a.unidade_id=? AND (${cond})`, [Number(req.params.id) || 0, req.u.unidade_id, ...p]);
  if (!a) throw new Erro('Alerta não encontrado.', 404);
  return a.id;
}

router.get('/alertas', async (req, res) => {
  exigir(req.u, 'alertas');
  await atualizarAlertas(req.u);
  res.json(await listarAlertas(req.u, req.query.filtro));
});
router.post('/alertas/verificar', async (req, res) => {
  if (!(pode(req.u, 'aulas', 3) || pode(req.u, 'inventario', 3) || pode(req.u, 'estoque', 3))) exigir(req.u, 'aulas', 3);
  await atualizarAlertas(req.u, true);
  res.json({ ok: true });
});
router.post('/alertas/ler-todos', async (req, res) => {
  exigir(req.u, 'alertas');
  const ids = (await listarAlertas(req.u, 'nao_lidos', 500)).map((a) => a.id);
  if (ids.length) await q('INSERT INTO alerta_leitura (alerta_id, usuario_id, lido, lido_em) VALUES ? ON DUPLICATE KEY UPDATE lido=1, lido_em=NOW()', [ids.map((id) => [id, req.u.id, 1, new Date()])]);
  res.json({ marcados: ids.length });
});
router.post('/alertas/:id/lido', async (req, res) => {
  exigir(req.u, 'alertas');
  const id = await alertaVisivel(req);
  const lido = req.body?.lido === false ? 0 : 1;
  await q('INSERT INTO alerta_leitura (alerta_id, usuario_id, lido, lido_em) VALUES (?,?,?,NOW()) ON DUPLICATE KEY UPDATE lido=VALUES(lido), lido_em=NOW()', [id, req.u.id, lido]);
  res.json({ id, lido: Boolean(lido) });
});
router.post('/alertas/:id/fixar', async (req, res) => {
  exigir(req.u, 'alertas');
  const id = await alertaVisivel(req);
  const fixado = req.body?.fixado === false ? 0 : 1;
  await q('INSERT INTO alerta_leitura (alerta_id, usuario_id, fixado) VALUES (?,?,?) ON DUPLICATE KEY UPDATE fixado=VALUES(fixado)', [id, req.u.id, fixado]);
  res.json({ id, fixado: Boolean(fixado) });
});

// Resumo para o sino ao lado do nome: alertas, mensagens e chat não lidos
const SQL_CHAT_NAO_LIDAS = `FROM chat_msgs m JOIN chat_canais c ON c.id=m.canal_id LEFT JOIN chat_leitura l ON l.canal_id=m.canal_id AND l.usuario_id=?
  WHERE c.unidade_id=? AND m.usuario_id<>? AND m.id>COALESCE(l.ultima_id,0) AND (c.tipo='geral'
    OR (c.tipo='grupo' AND c.grupo_id IN (SELECT grupo_id FROM funcionario_grupo WHERE funcionario_id=?))
    OR (c.tipo='direto' AND (c.chave LIKE ? OR c.chave LIKE ?)))`;
const paramsChat = (u) => [u.id, u.unidade_id, u.id, u.id, `d:${u.id}-%`, `d:%-${u.id}`];
router.get('/alertas/resumo', async (req, res) => {
  await atualizarAlertas(req.u);
  const u = req.u;
  const lista = pode(u, 'alertas') ? await listarAlertas(u, 'ativos', 100) : [];
  const naoLidos = lista.filter((a) => !a.lido);
  const recentes = [...lista.filter((a) => a.fixado), ...naoLidos.filter((a) => !a.fixado)].sort((a, b) => Number(b.fixado) - Number(a.fixado) || NIVEL[b.nivel] - NIVEL[a.nivel]).slice(0, 8);
  const msg = pode(u, 'mensagens') ? await um('SELECT COUNT(*) n FROM mensagem_dest d JOIN mensagens m ON m.id=d.mensagem_id WHERE d.usuario_id=? AND d.lida=0 AND d.excluida=0 AND m.unidade_id=?', [u.id, u.unidade_id]) : { n: 0 };
  const chat = pode(u, 'chat') ? await um(`SELECT COUNT(*) n ${SQL_CHAT_NAO_LIDAS}`, paramsChat(u)) : { n: 0 };
  res.json({
    alertas: { nao_lidos: naoLidos.length, criticos: naoLidos.filter((a) => a.nivel === 'danger').length, fixados: lista.filter((a) => a.fixado).length },
    mensagens: { nao_lidas: Number(msg.n) }, chat: { nao_lidas: Number(chat.n) }, recentes,
  });
});

// ================= Mensagens internas =================
router.get('/mensagens/contatos', async (req, res) => {
  exigir(req.u, 'mensagens');
  const grupos = await q(`SELECT g.id, g.nome, COUNT(DISTINCT f.id) membros FROM grupos g JOIN funcionario_grupo fg ON fg.grupo_id=g.id
    JOIN (${SQL_USUARIOS}) f ON f.id=fg.funcionario_id GROUP BY g.id, g.nome ORDER BY g.nome`, [req.u.unidade_id]);
  res.json({ usuarios: (await usuarios(req.u.unidade_id)).filter((x) => x.id !== req.u.id), grupos: grupos.map((g) => ({ ...g, membros: Number(g.membros) })) });
});

router.get('/mensagens', async (req, res) => {
  exigir(req.u, 'mensagens');
  const caixa = ['entrada', 'enviadas', 'fixadas'].includes(req.query.caixa) ? req.query.caixa : 'entrada';
  const busca = String(req.query.q || '').trim().slice(0, 60);
  const like = busca ? `%${busca.replace(/[%_\\]/g, '\\$&')}%` : null;
  let linhas;
  if (caixa === 'enviadas') {
    linhas = await q(`SELECT m.id, m.assunto, m.enviada_em, m.destino_texto, f.nome remetente, 1 lida, 0 fixada FROM mensagens m JOIN funcionarios f ON f.id=m.remetente_id
      WHERE m.unidade_id=? AND m.remetente_id=? AND m.remetente_excluiu=0 ${like ? 'AND (m.assunto LIKE ? OR m.corpo LIKE ?)' : ''} ORDER BY m.id DESC LIMIT 200`, [req.u.unidade_id, req.u.id, ...(like ? [like, like] : [])]);
  } else {
    linhas = await q(`SELECT m.id, m.assunto, m.enviada_em, m.destino_texto, f.nome remetente, d.lida, d.fixada FROM mensagem_dest d JOIN mensagens m ON m.id=d.mensagem_id JOIN funcionarios f ON f.id=m.remetente_id
      WHERE m.unidade_id=? AND d.usuario_id=? AND d.excluida=0 ${caixa === 'fixadas' ? 'AND d.fixada=1' : ''} ${like ? 'AND (m.assunto LIKE ? OR m.corpo LIKE ?)' : ''} ORDER BY d.fixada DESC, m.id DESC LIMIT 200`, [req.u.unidade_id, req.u.id, ...(like ? [like, like] : [])]);
  }
  res.json(linhas.map((x) => ({ ...x, lida: Boolean(x.lida), fixada: Boolean(x.fixada) })));
});

router.get('/mensagens/:id', async (req, res) => {
  exigir(req.u, 'mensagens');
  const m = await um(`SELECT m.*, f.nome remetente FROM mensagens m JOIN funcionarios f ON f.id=m.remetente_id WHERE m.id=? AND m.unidade_id=?`, [Number(req.params.id) || 0, req.u.unidade_id]);
  const meu = m && await um('SELECT lida, fixada, excluida FROM mensagem_dest WHERE mensagem_id=? AND usuario_id=?', [m.id, req.u.id]);
  const souRemetente = m && m.remetente_id === req.u.id && !m.remetente_excluiu;
  if (!m || (!souRemetente && (!meu || meu.excluida))) throw new Erro('Mensagem não encontrada.', 404);
  if (meu && !meu.lida) await q('UPDATE mensagem_dest SET lida=1, lida_em=NOW() WHERE mensagem_id=? AND usuario_id=?', [m.id, req.u.id]);
  const destinatarios = await q('SELECT f.nome, d.lida FROM mensagem_dest d JOIN funcionarios f ON f.id=d.usuario_id WHERE d.mensagem_id=? ORDER BY f.nome', [m.id]);
  res.json({ id: m.id, assunto: m.assunto, corpo: m.corpo, remetente: m.remetente, remetente_id: m.remetente_id, enviada_em: m.enviada_em, resposta_a: m.resposta_a, para: m.destino_texto,
    destinatarios: souRemetente ? destinatarios.map((d) => ({ nome: d.nome, lida: Boolean(d.lida) })) : destinatarios.map((d) => ({ nome: d.nome })), fixada: Boolean(meu?.fixada), minha: Boolean(souRemetente) });
});

// Envia uma mensagem interna (também usada pelo sistema: chamados, logs). Valida destinatários da unidade.
async function enviarMensagem(u, { assunto, corpo, paraU = [], paraG = [], respA = null, semLimite = false }) {
  const un = u.unidade_id;
  if (!paraU.length && !paraG.length) throw new Erro('Escolha ao menos um destinatário ou grupo.');
  const validos = new Map((await usuarios(un)).map((x) => [x.id, x]));
  const destino = new Map();
  const nomes = [];
  for (const id of paraU) {
    if (!validos.has(id)) throw new Erro('Destinatário inválido para esta unidade.');
    destino.set(id, true); nomes.push(validos.get(id).nome);
  }
  for (const gid of paraG) {
    const g = await um('SELECT id, nome FROM grupos WHERE id=?', [gid]);
    if (!g) throw new Erro('Grupo inválido.');
    const mem = await q('SELECT funcionario_id id FROM funcionario_grupo WHERE grupo_id=?', [gid]);
    mem.filter((x) => validos.has(x.id)).forEach((x) => destino.set(x.id, true));
    nomes.push(`Grupo ${g.nome}`);
  }
  destino.delete(u.id);
  if (!destino.size) throw new Erro('Nenhum destinatário válido (você não pode enviar só para si mesmo).');
  if (destino.size > 300) throw new Erro('Muitos destinatários.');
  if (!semLimite && (await um('SELECT COUNT(*) n FROM mensagens WHERE remetente_id=? AND enviada_em > NOW() - INTERVAL 1 HOUR', [u.id])).n >= 30) throw new Erro('Limite de 30 mensagens por hora. Tente mais tarde.', 429);
  const id = await transacao(async (tq) => {
    const r = await tq('INSERT INTO mensagens (unidade_id, remetente_id, assunto, corpo, resposta_a, destino_texto) VALUES (?,?,?,?,?,?)', [un, u.id, assunto, corpo, respA, nomes.join('; ').slice(0, 400)]);
    await tq('INSERT INTO mensagem_dest (mensagem_id, usuario_id) VALUES ?', [[...destino.keys()].map((uid) => [r.insertId, uid])]);
    return r.insertId;
  });
  return { id, destinatarios: destino.size };
}

router.post('/mensagens', async (req, res) => {
  exigir(req.u, 'mensagens');
  const assunto = texto(req.body?.assunto, 150, 'o assunto');
  const corpo = texto(req.body?.corpo, 5000, 'a mensagem');
  const respA = Number(req.body?.resposta_a) > 0 ? await um('SELECT id FROM mensagens WHERE id=? AND unidade_id=?', [Number(req.body.resposta_a), req.u.unidade_id]) : null;
  res.status(201).json(await enviarMensagem(req.u, { assunto, corpo, paraU: inteiros(req.body?.para_usuarios), paraG: inteiros(req.body?.para_grupos), respA: respA?.id || null }));
});

async function destDe(req) {
  const d = await um('SELECT d.mensagem_id FROM mensagem_dest d JOIN mensagens m ON m.id=d.mensagem_id WHERE d.mensagem_id=? AND d.usuario_id=? AND m.unidade_id=?', [Number(req.params.id) || 0, req.u.id, req.u.unidade_id]);
  if (!d) throw new Erro('Mensagem não encontrada.', 404);
  return d.mensagem_id;
}
router.post('/mensagens/:id/lida', async (req, res) => {
  exigir(req.u, 'mensagens');
  const id = await destDe(req);
  await q('UPDATE mensagem_dest SET lida=?, lida_em=NOW() WHERE mensagem_id=? AND usuario_id=?', [req.body?.lida === false ? 0 : 1, id, req.u.id]);
  res.json({ ok: true });
});
router.post('/mensagens/:id/fixar', async (req, res) => {
  exigir(req.u, 'mensagens');
  const id = await destDe(req);
  await q('UPDATE mensagem_dest SET fixada=? WHERE mensagem_id=? AND usuario_id=?', [req.body?.fixada === false ? 0 : 1, id, req.u.id]);
  res.json({ ok: true });
});
router.delete('/mensagens/:id', async (req, res) => { // cada pessoa apaga só da sua caixa
  exigir(req.u, 'mensagens');
  const id = Number(req.params.id) || 0;
  const m = await um('SELECT id, remetente_id FROM mensagens WHERE id=? AND unidade_id=?', [id, req.u.unidade_id]);
  if (!m) throw new Erro('Mensagem não encontrada.', 404);
  const r = await q('UPDATE mensagem_dest SET excluida=1 WHERE mensagem_id=? AND usuario_id=?', [id, req.u.id]);
  if (m.remetente_id === req.u.id) await q('UPDATE mensagens SET remetente_excluiu=1 WHERE id=?', [id]);
  else if (!r.affectedRows) throw new Erro('Mensagem não encontrada.', 404);
  res.json({ ok: true });
});

// ================= Chat interno =================
const ritmo = new Map(); // usuário -> horários das últimas mensagens (limite simples contra spam)
async function garantirCanais(u) {
  const un = u.unidade_id;
  await q("INSERT IGNORE INTO chat_canais (unidade_id, tipo, nome, chave) VALUES (?, 'geral', 'Geral da unidade', 'geral')", [un]);
  const meus = await q('SELECT g.id, g.nome FROM grupos g JOIN funcionario_grupo fg ON fg.grupo_id=g.id WHERE fg.funcionario_id=?', [u.id]);
  for (const g of meus) await q("INSERT IGNORE INTO chat_canais (unidade_id, tipo, nome, grupo_id, chave) VALUES (?, 'grupo', ?, ?, ?)", [un, g.nome, g.id, `g:${g.id}`]);
}
async function canalDe(req, id) {
  const c = await um('SELECT * FROM chat_canais WHERE id=? AND unidade_id=?', [Number(id) || 0, req.u.unidade_id]);
  if (!c) throw new Erro('Conversa não encontrada.', 404);
  let ok = c.tipo === 'geral';
  if (c.tipo === 'grupo') ok = Boolean(await um('SELECT 1 x FROM funcionario_grupo WHERE funcionario_id=? AND grupo_id=?', [req.u.id, c.grupo_id]));
  if (c.tipo === 'direto') ok = c.chave.slice(2).split('-').map(Number).includes(req.u.id);
  if (!ok) throw new Erro('Conversa não encontrada.', 404);
  return c;
}
router.get('/chat/canais', async (req, res) => {
  exigir(req.u, 'chat');
  await garantirCanais(req.u);
  const u = req.u;
  const canais = await q(`SELECT c.id, c.tipo, c.nome, c.chave, c.grupo_id,
      (SELECT COUNT(*) FROM chat_msgs m LEFT JOIN chat_leitura l ON l.canal_id=m.canal_id AND l.usuario_id=? WHERE m.canal_id=c.id AND m.usuario_id<>? AND m.id>COALESCE(l.ultima_id,0)) nao_lidas,
      (SELECT MAX(criado_em) FROM chat_msgs WHERE canal_id=c.id) ultima
    FROM chat_canais c WHERE c.unidade_id=? AND (c.tipo='geral' OR (c.tipo='grupo' AND c.grupo_id IN (SELECT grupo_id FROM funcionario_grupo WHERE funcionario_id=?))
      OR (c.tipo='direto' AND (c.chave LIKE ? OR c.chave LIKE ?))) ORDER BY FIELD(c.tipo,'geral','grupo','direto'), c.nome`, [u.id, u.id, u.unidade_id, u.id, `d:${u.id}-%`, `d:%-${u.id}`]);
  const nome = new Map((await usuarios(u.unidade_id)).map((x) => [x.id, x.nome]));
  res.json(canais.map((c) => {
    if (c.tipo === 'direto') {
      const outro = c.chave.slice(2).split('-').map(Number).find((x) => x !== u.id);
      return { ...c, nome: nome.get(outro) || 'Usuário', nao_lidas: Number(c.nao_lidas) };
    }
    return { ...c, nao_lidas: Number(c.nao_lidas) };
  }));
});
router.post('/chat/direto', async (req, res) => {
  exigir(req.u, 'chat');
  const outro = Number(req.body?.usuario_id);
  if (!(outro > 0) || outro === req.u.id) throw new Erro('Escolha outra pessoa para conversar.');
  const alvo = (await usuarios(req.u.unidade_id)).find((x) => x.id === outro);
  if (!alvo) throw new Erro('Usuário inválido para esta unidade.');
  const chave = `d:${Math.min(req.u.id, outro)}-${Math.max(req.u.id, outro)}`;
  await q("INSERT IGNORE INTO chat_canais (unidade_id, tipo, nome, chave) VALUES (?, 'direto', ?, ?)", [req.u.unidade_id, alvo.nome, chave]);
  const c = await um('SELECT id FROM chat_canais WHERE unidade_id=? AND chave=?', [req.u.unidade_id, chave]);
  res.json({ id: c.id });
});
router.get('/chat/canais/:id/mensagens', async (req, res) => {
  exigir(req.u, 'chat');
  const c = await canalDe(req, req.params.id);
  const depois = Number(req.query.depois) || 0;
  const linhas = depois
    ? await q('SELECT m.id, m.usuario_id, f.nome, m.texto, m.criado_em FROM chat_msgs m JOIN funcionarios f ON f.id=m.usuario_id WHERE m.canal_id=? AND m.id>? ORDER BY m.id LIMIT 200', [c.id, depois])
    : (await q('SELECT m.id, m.usuario_id, f.nome, m.texto, m.criado_em FROM chat_msgs m JOIN funcionarios f ON f.id=m.usuario_id WHERE m.canal_id=? ORDER BY m.id DESC LIMIT 60', [c.id])).reverse();
  if (linhas.length) await q('INSERT INTO chat_leitura (canal_id, usuario_id, ultima_id) VALUES (?,?,?) ON DUPLICATE KEY UPDATE ultima_id=GREATEST(ultima_id, VALUES(ultima_id))', [c.id, req.u.id, linhas[linhas.length - 1].id]);
  res.json({ canal: { id: c.id, tipo: c.tipo, nome: c.nome }, mensagens: linhas.map((m) => ({ ...m, minha: m.usuario_id === req.u.id })), pode_moderar: pode(req.u, 'chat', 3) });
});
router.post('/chat/canais/:id/mensagens', async (req, res) => {
  exigir(req.u, 'chat');
  const c = await canalDe(req, req.params.id);
  const t = texto(req.body?.texto, 1000, 'a mensagem');
  const agora = Date.now();
  const recentes = (ritmo.get(req.u.id) || []).filter((x) => agora - x < 60000);
  if (recentes.length >= 30) throw new Erro('Muitas mensagens em pouco tempo. Aguarde um instante.', 429);
  ritmo.set(req.u.id, [...recentes, agora]);
  const r = await q('INSERT INTO chat_msgs (canal_id, usuario_id, texto) VALUES (?,?,?)', [c.id, req.u.id, t]);
  await q('INSERT INTO chat_leitura (canal_id, usuario_id, ultima_id) VALUES (?,?,?) ON DUPLICATE KEY UPDATE ultima_id=GREATEST(ultima_id, VALUES(ultima_id))', [c.id, req.u.id, r.insertId]);
  res.status(201).json({ id: r.insertId });
});
router.delete('/chat/mensagens/:id', async (req, res) => {
  exigir(req.u, 'chat');
  const m = await um('SELECT m.id, m.usuario_id, m.canal_id FROM chat_msgs m JOIN chat_canais c ON c.id=m.canal_id WHERE m.id=? AND c.unidade_id=?', [Number(req.params.id) || 0, req.u.unidade_id]);
  if (!m) throw new Erro('Mensagem não encontrada.', 404);
  await canalDe(req, m.canal_id);
  if (m.usuario_id !== req.u.id && !pode(req.u, 'chat', 3)) throw new Erro('Você só apaga as suas mensagens.', 403);
  await q('DELETE FROM chat_msgs WHERE id=?', [m.id]);
  res.json({ ok: true });
});

module.exports = { listarAlertas, atualizarAlertas, router, enviarMensagem, usuarios, texto, inteiros };
