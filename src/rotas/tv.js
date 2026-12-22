// Programação do Dia para as TVs da unidade: painéis com link secreto (sem login) e consulta para quem está logado
const crypto = require('node:crypto');
const express = require('express');
const router = express.Router();
const publico = express.Router();
const { q, um } = require('../db');
const { exigir, auditar } = require('../auth');
const { Erro, validar } = require('../lib/validacao');
const { programacaoDoDia } = require('../lib/programacao');
const { hojeLocal, horaLocal, periodoAgora } = require('../lib/data');

const PERIODOS = ['Manhã', 'Tarde', 'Noite'];
const MODOS = ['Automático', 'Manual', 'Todos'];
const novoToken = () => crypto.randomBytes(20).toString('hex');

function dadosPainel(corpo) {
  const d = validar([
    { nome: 'nome', rotulo: 'Nome do painel', tipo: 'texto', obrig: true, max: 80 },
    { nome: 'modo', rotulo: 'Modo', tipo: 'enum', obrig: true, opcoes: MODOS },
    { nome: 'periodo_fixo', rotulo: 'Período fixo', tipo: 'enum', opcoes: PERIODOS },
    { nome: 'periodos', rotulo: 'Períodos', tipo: 'set', obrig: true, opcoes: PERIODOS },
    { nome: 'rotacao_seg', rotulo: 'Troca de tela (segundos)', tipo: 'int', obrig: true, min: 5, maxv: 120 },
    { nome: 'linhas', rotulo: 'Linhas por tela', tipo: 'int', obrig: true, min: 3, maxv: 40 },
    { nome: 'mostrar_docente', rotulo: 'Mostrar docente', tipo: 'bool' }, { nome: 'mostrar_encerradas', rotulo: 'Mostrar encerradas', tipo: 'bool' }, { nome: 'ativo', rotulo: 'Ativo', tipo: 'bool' },
  ], corpo);
  if (d.modo === 'Manual' && !d.periodo_fixo) throw new Erro('Escolha o período fixo do modo manual.');
  if (d.modo !== 'Manual') d.periodo_fixo = null;
  return d;
}
async function painelDe(id, u) {
  const p = await um('SELECT * FROM tv_paineis WHERE id=? AND unidade_id=?', [Number(id) || 0, u.unidade_id]);
  if (!p) throw new Erro('Painel não encontrado.', 404);
  return p;
}

// ---------- logado ----------
router.get('/tv/paineis', async (req, res) => {
  exigir(req.u, 'relatorios');
  const nivel3 = (req.u.permissoes?.relatorios || 0) >= 3;
  const r = await q('SELECT * FROM tv_paineis WHERE unidade_id=? ORDER BY nome', [req.u.unidade_id]);
  res.json(r.map((p) => (nivel3 ? p : { ...p, token: undefined })));
});
router.post('/tv/paineis', async (req, res) => {
  exigir(req.u, 'relatorios', 3);
  const r = await q('INSERT INTO tv_paineis SET ?', [{ ...dadosPainel(req.body), unidade_id: req.u.unidade_id, token: novoToken() }]);
  await auditar(req, 'incluir', 'tv', r.insertId);
  res.status(201).json({ id: r.insertId });
});
router.put('/tv/paineis/:id', async (req, res) => {
  exigir(req.u, 'relatorios', 3);
  const p = await painelDe(req.params.id, req.u);
  await q('UPDATE tv_paineis SET ? WHERE id=?', [dadosPainel(req.body), p.id]);
  await auditar(req, 'alterar', 'tv', p.id);
  res.json({ id: p.id });
});
// Novo link: o anterior deixa de funcionar (use se o endereço vazou)
router.post('/tv/paineis/:id/novo-link', async (req, res) => {
  exigir(req.u, 'relatorios', 3);
  const p = await painelDe(req.params.id, req.u);
  await q('UPDATE tv_paineis SET token=? WHERE id=?', [novoToken(), p.id]);
  await auditar(req, 'novo-link', 'tv', p.id);
  res.json({ ok: true });
});
router.delete('/tv/paineis/:id', async (req, res) => {
  exigir(req.u, 'relatorios', 3);
  const p = await painelDe(req.params.id, req.u);
  await q('DELETE FROM tv_paineis WHERE id=?', [p.id]);
  await auditar(req, 'excluir', 'tv', p.id);
  res.json({ ok: true });
});
// Consulta (e impressão) da programação de um dia, para quem tem Relatórios
router.get('/programacao', async (req, res) => {
  exigir(req.u, 'relatorios');
  const data = /^\d{4}-\d{2}-\d{2}$/.test(req.query.data || '') ? req.query.data : hojeLocal();
  const periodos = String(req.query.periodos || PERIODOS.join(',')).split(',').filter((x) => PERIODOS.includes(x));
  res.json({ data, periodo_atual: periodoAgora(), linhas: await programacaoDoDia(req.u.unidade_id, data, { periodos, encerradas: req.query.encerradas === '1' }) });
});
// Altera só a observação que aparece na TV para uma aula
router.put('/aulas/:id/obs-tv', async (req, res) => {
  exigir(req.u, 'aulas', 3);
  const a = await um('SELECT id FROM aulas WHERE id=? AND unidade_id=?', [Number(req.params.id) || 0, req.u.unidade_id]);
  if (!a) throw new Erro('Aula não encontrada.', 404);
  const obs = String(req.body?.obs_tv ?? '').trim().slice(0, 120) || null;
  await q('UPDATE aulas SET obs_tv=? WHERE id=?', [obs, a.id]);
  await auditar(req, 'alterar', 'aulas', a.id);
  res.json({ ok: true });
});

// ---------- público (a TV não faz login): só o que é de exibição, sem dados de alunos ----------
const limite = new Map();
const pedidos = (ip) => { const agora = Date.now(); const l = (limite.get(ip) || []).filter((t) => agora - t < 60000); l.push(agora); limite.set(ip, l); return l.length; };
setInterval(() => { const agora = Date.now(); for (const [k, v] of limite) if (!v.some((t) => agora - t < 60000)) limite.delete(k); }, 300000).unref();

publico.get('/tv/:token', async (req, res) => {
  if (pedidos(req.ip) > 120) return res.status(429).json({ erro: 'Muitas consultas. Aguarde um minuto.' });
  if (!/^[a-f0-9]{40}$/.test(req.params.token)) return res.status(404).json({ erro: 'Painel não encontrado.' });
  const p = await um(`SELECT p.*, u.nome unidade_nome, u.acronimo unidade_acronimo, ap.logo, ap.cor_primaria, ap.tema_padrao FROM tv_paineis p JOIN unidades u ON u.id=p.unidade_id LEFT JOIN unidade_aparencia ap ON ap.unidade_id=p.unidade_id
    WHERE p.token=? AND p.ativo=1`, [req.params.token]);
  if (!p) return res.status(404).json({ erro: 'Painel não encontrado ou desativado.' });
  const data = hojeLocal();
  const periodos = p.periodos.split(',');
  const linhas = (await programacaoDoDia(p.unidade_id, data, { periodos, encerradas: Boolean(p.mostrar_encerradas) }))
    .map((l) => (p.mostrar_docente ? l : { ...l, docente: '' }));
  res.set('Cache-Control', 'no-store');
  res.json({
    painel: { nome: p.nome, modo: p.modo, periodo_fixo: p.periodo_fixo, periodos, rotacao_seg: p.rotacao_seg, linhas: p.linhas, mostrar_docente: Boolean(p.mostrar_docente) },
    unidade: { nome: p.unidade_nome, acronimo: p.unidade_acronimo, logo: p.logo || null, cor: p.cor_primaria || '#004587' },
    data, hora: horaLocal(), periodo_atual: periodoAgora(), linhas,
  });
});

module.exports = { router, publico };
