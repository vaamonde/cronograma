// Quadro de Avisos: comunicados da coordenação e do apoio para toda a equipe (texto e imagem),
// com data e hora para entrar no ar e para sair. Depois de encerrado, o aviso deixa de aparecer para a equipe
// e fica só como registro para quem publicou (e para a coordenação) conferir depois. Nada é apagado.
const router = require('express').Router();
const express = require('express');
const path = require('node:path');
const { q, um } = require('../db');
const { exigir, pode, auditar } = require('../auth');
const { Erro } = require('../lib/validacao');
const { gravar, apagar } = require('../lib/arquivos');
const config = require('../config');

const MB = 5 * 1024 * 1024;
const ATIVO = 'a.encerrado_em IS NULL AND a.publicar_em <= NOW() AND (a.expirar_em IS NULL OR a.expirar_em > NOW())';
const AGENDADO = 'a.encerrado_em IS NULL AND a.publicar_em > NOW()';
const gestor = (u) => pode(u, 'avisos', 3);

// "2026-12-31T14:30" (campo datetime-local) ou "2026-12-31 14:30:00" -> "2026-12-31 14:30:00"
function momento(v, rotulo, obrig) {
  const s = String(v ?? '').trim();
  if (!s) { if (obrig) throw new Erro(`Informe ${rotulo}.`); return null; }
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?$/.exec(s);
  if (!m) throw new Erro(`${rotulo[0].toUpperCase()}${rotulo.slice(1)}: data e hora inválidas.`);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3]) || Number(m[4]) > 23 || Number(m[5]) > 59) throw new Erro(`${rotulo[0].toUpperCase()}${rotulo.slice(1)}: data e hora inválidas.`);
  return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:00`;
}
function dados(corpo) {
  const titulo = String(corpo?.titulo ?? '').trim();
  const texto = String(corpo?.texto ?? '').replace(/\r\n/g, '\n').trim();
  if (!titulo) throw new Erro('Informe o título do aviso.');
  if (titulo.length > 160) throw new Erro('O título passa de 160 caracteres.');
  if (!texto) throw new Erro('Escreva o texto do aviso.');
  if (texto.length > 8000) throw new Erro('O texto passa de 8000 caracteres.');
  const publicar_em = momento(corpo?.publicar_em, 'a data e hora de publicação', true);
  const expirar_em = momento(corpo?.expirar_em, 'a data e hora de remoção', false);
  if (expirar_em && expirar_em <= publicar_em) throw new Erro('A remoção deve ser depois da publicação.');
  return { titulo, texto, publicar_em, expirar_em, importante: corpo?.importante ? 1 : 0 };
}
async function avisoDe(id, u) {
  const a = await um('SELECT * FROM avisos WHERE id=? AND unidade_id=?', [Number(id) || 0, u.unidade_id]);
  if (!a) throw new Erro('Aviso não encontrado.', 404);
  return a;
}
const edita = (u, a) => gestor(u) || (pode(u, 'avisos', 2) && a.criado_por === u.id);
async function editavel(req) {
  exigir(req.u, 'avisos', 2);
  const a = await avisoDe(req.params.id, req.u);
  if (!edita(req.u, a)) throw new Erro('Você só altera os avisos que publicou.', 403);
  return a;
}
async function alertasAgora(u) {
  try { await require('./comunicacao').atualizarAlertas(u, true); } catch (e) { console.error('avisos: alertas', e.message); }
}

router.get('/avisos', async (req, res) => {
  exigir(req.u, 'avisos');
  const visao = ['ativos', 'agendados', 'historico'].includes(req.query.visao) ? req.query.visao : 'ativos';
  let cond = ATIVO;
  const p = [req.u.id, req.u.unidade_id];
  if (visao === 'agendados') cond = AGENDADO;
  if (visao === 'historico') cond = 'NOT ((a.encerrado_em IS NULL AND a.publicar_em <= NOW() AND (a.expirar_em IS NULL OR a.expirar_em > NOW())) OR (a.encerrado_em IS NULL AND a.publicar_em > NOW()))';
  // quem não é da coordenação só vê o que ainda não está no ar se foi ele que publicou
  let restricao = '';
  if (visao !== 'ativos' && !gestor(req.u)) { restricao = ' AND a.criado_por=?'; p.push(req.u.id); }
  const linhas = await q(`SELECT a.id, a.titulo, a.texto, a.imagem IS NOT NULL tem_imagem, a.importante, a.publicar_em, a.expirar_em, a.encerrado_em, a.criado_por, f.nome autor,
      (SELECT COUNT(*) FROM aviso_leitura l WHERE l.aviso_id=a.id) lidos, (SELECT l.lido_em FROM aviso_leitura l WHERE l.aviso_id=a.id AND l.usuario_id=?) lido_em
    FROM avisos a LEFT JOIN funcionarios f ON f.id=a.criado_por WHERE a.unidade_id=? AND ${cond}${restricao}
    ORDER BY ${visao === 'ativos' ? 'a.importante DESC, a.publicar_em DESC' : 'a.publicar_em DESC'}, a.id DESC LIMIT 300`, p);
  const total = Number((await um(`SELECT COUNT(*) n FROM funcionarios f WHERE f.ativo=1 AND f.bloqueado=0 AND f.senha_hash IS NOT NULL
    AND (f.todas_unidades=1 OR EXISTS (SELECT 1 FROM funcionario_unidade x WHERE x.funcionario_id=f.id AND x.unidade_id=?))`, [req.u.unidade_id])).n);
  const agora = Date.now();
  res.json({ pode_publicar: pode(req.u, 'avisos', 2), total_equipe: total, avisos: linhas.map((a) => ({ ...a, tem_imagem: Boolean(a.tem_imagem), importante: Boolean(a.importante), pode_editar: edita(req.u, a),
    pode_ver_leituras: edita(req.u, a), lido: Boolean(a.lido_em),
    situacao: a.encerrado_em ? 'Encerrado' : (a.expirar_em && new Date(a.expirar_em.replace(' ', 'T')).getTime() <= agora ? 'Expirado' : (new Date(a.publicar_em.replace(' ', 'T')).getTime() > agora ? 'Agendado' : 'No ar')) })) });
});

router.post('/avisos', async (req, res) => {
  exigir(req.u, 'avisos', 2);
  const d = dados(req.body);
  const r = await q('INSERT INTO avisos SET ?', [{ ...d, unidade_id: req.u.unidade_id, criado_por: req.u.id }]);
  await auditar(req, 'incluir', 'avisos', r.insertId);
  await alertasAgora(req.u);
  res.status(201).json({ id: r.insertId });
});
router.put('/avisos/:id', async (req, res) => {
  const a = await editavel(req);
  if (a.encerrado_em) throw new Erro('Aviso encerrado não pode ser alterado: publique um novo.', 409);
  await q('UPDATE avisos SET ? WHERE id=?', [dados(req.body), a.id]);
  await auditar(req, 'alterar', 'avisos', a.id);
  await alertasAgora(req.u);
  res.json({ id: a.id });
});
router.post('/avisos/:id/encerrar', async (req, res) => {
  const a = await editavel(req);
  if (a.encerrado_em) throw new Erro('Este aviso já está encerrado.', 409);
  await q('UPDATE avisos SET encerrado_em=NOW(), encerrado_por=? WHERE id=?', [req.u.id, a.id]);
  await auditar(req, 'encerrar', 'avisos', a.id);
  await alertasAgora(req.u);
  res.json({ ok: true });
});
// Registro de leitura ("li e estou ciente"): cada pessoa marca o seu
router.post('/avisos/:id/lido', async (req, res) => {
  exigir(req.u, 'avisos');
  const a = await avisoDe(req.params.id, req.u);
  await q('INSERT IGNORE INTO aviso_leitura (aviso_id, usuario_id) VALUES (?,?)', [a.id, req.u.id]);
  res.json({ ok: true });
});
router.get('/avisos/:id/leituras', async (req, res) => {
  exigir(req.u, 'avisos', 2);
  const a = await avisoDe(req.params.id, req.u);
  if (!edita(req.u, a)) throw new Erro('Só quem publicou o aviso (ou a coordenação) vê quem leu.', 403);
  const lidos = await q('SELECT f.nome, l.lido_em FROM aviso_leitura l JOIN funcionarios f ON f.id=l.usuario_id WHERE l.aviso_id=? ORDER BY l.lido_em', [a.id]);
  const faltam = await q(`SELECT f.nome FROM funcionarios f WHERE f.ativo=1 AND f.bloqueado=0 AND f.senha_hash IS NOT NULL
    AND (f.todas_unidades=1 OR EXISTS (SELECT 1 FROM funcionario_unidade x WHERE x.funcionario_id=f.id AND x.unidade_id=?))
    AND NOT EXISTS (SELECT 1 FROM aviso_leitura l WHERE l.aviso_id=? AND l.usuario_id=f.id) ORDER BY f.nome`, [req.u.unidade_id, a.id]);
  res.json({ lidos, faltam });
});

// ---------- imagem (uma por aviso) ----------
const corpo = express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: MB });
router.post('/avisos/:id/imagem', corpo, async (req, res) => {
  const a = await editavel(req);
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Erro('Envie uma imagem PNG, JPG ou WEBP de até 5 MB.');
  const arquivo = await gravar('avisos', req.body);
  await q('UPDATE avisos SET imagem=? WHERE id=?', [arquivo, a.id]);
  await apagar('avisos', a.imagem);
  await auditar(req, 'alterar', 'avisos', a.id);
  res.json({ ok: true });
});
router.delete('/avisos/:id/imagem', async (req, res) => {
  const a = await editavel(req);
  await q('UPDATE avisos SET imagem=NULL WHERE id=?', [a.id]);
  await apagar('avisos', a.imagem);
  await auditar(req, 'alterar', 'avisos', a.id);
  res.json({ ok: true });
});
router.get('/avisos/:id/imagem', async (req, res) => {
  exigir(req.u, 'avisos');
  const a = await avisoDe(req.params.id, req.u);
  if (!a.imagem) throw new Erro('Este aviso não tem imagem.', 404);
  const no_ar = !a.encerrado_em && a.publicar_em <= (await um("SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s') t")).t && (!a.expirar_em || a.expirar_em > (await um("SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s') t")).t);
  if (!no_ar && !edita(req.u, a)) throw new Erro('Aviso não encontrado.', 404);
  const tipos = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
  res.set({ 'Content-Type': tipos[a.imagem.split('.').pop()] || 'application/octet-stream', 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; sandbox", 'Cache-Control': 'private, max-age=300' });
  res.sendFile(path.join(path.resolve(config.uploadDir), 'avisos', path.basename(a.imagem)));
});

module.exports = { router };
