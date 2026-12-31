// PO (Plano de Oferta) e PC (Plano do Curso) em PDF, vinculados ao curso
const express = require('express');
const router = express.Router();
const { q, um } = require('../db');
const { exigir, auditar } = require('../auth');
const { Erro } = require('../lib/validacao');
const { gravar, apagar } = require('../lib/arquivos');

const corpo = express.raw({ type: 'application/pdf', limit: '15mb' });
const TIPOS = ['PO', 'PC'];

async function cursoDe(id, u) {
  const c = await um('SELECT id, nome FROM cursos WHERE id=? AND unidade_id=?', [Number(id) || 0, u.unidade_id]);
  if (!c) throw new Erro('Curso não encontrado.', 404);
  return require('../lib/escopo').exigirCurso(u, c, Erro);
}
router.get('/cursos/:id/arquivos', async (req, res) => {
  exigir(req.u, 'cursos');
  const c = await cursoDe(req.params.id, req.u);
  res.json(await q('SELECT id, tipo, arquivo, nome_original, tamanho, criado_em FROM curso_arquivos WHERE curso_id=? ORDER BY tipo', [c.id]));
});
router.post('/cursos/:id/arquivos/:tipo', corpo, async (req, res) => {
  exigir(req.u, 'cursos', 2);
  const c = await cursoDe(req.params.id, req.u);
  const tipo = String(req.params.tipo).toUpperCase();
  if (!TIPOS.includes(tipo)) throw new Erro('Use PO (Plano de Oferta) ou PC (Plano do Curso).', 404);
  if (!Buffer.isBuffer(req.body) || req.body.toString('latin1', 0, 5) !== '%PDF-') throw new Erro('Envie um arquivo PDF de até 15 MB.');
  const arquivo = await gravar('cursos', req.body, { pdf: true });
  const nome = String(req.query.nome || '').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 160) || `${tipo}.pdf`;
  const antigo = await um('SELECT arquivo FROM curso_arquivos WHERE curso_id=? AND tipo=?', [c.id, tipo]);
  await q('INSERT INTO curso_arquivos SET ? ON DUPLICATE KEY UPDATE arquivo=VALUES(arquivo), nome_original=VALUES(nome_original), tamanho=VALUES(tamanho), enviado_por=VALUES(enviado_por), criado_em=NOW()',
    [{ curso_id: c.id, tipo, arquivo, nome_original: nome, tamanho: req.body.length, enviado_por: req.u.id }]);
  if (antigo) await apagar('cursos', antigo.arquivo);
  await auditar(req, 'enviar', `curso_${tipo.toLowerCase()}`, c.id);
  res.status(201).json({ arquivo });
});
router.delete('/cursos/:id/arquivos/:tipo', async (req, res) => {
  exigir(req.u, 'cursos', 2);
  const c = await cursoDe(req.params.id, req.u);
  const tipo = String(req.params.tipo).toUpperCase();
  const a = await um('SELECT arquivo FROM curso_arquivos WHERE curso_id=? AND tipo=?', [c.id, tipo]);
  if (!a) throw new Erro('Arquivo não encontrado.', 404);
  await q('DELETE FROM curso_arquivos WHERE curso_id=? AND tipo=?', [c.id, tipo]);
  await apagar('cursos', a.arquivo);
  await auditar(req, 'excluir', `curso_${tipo.toLowerCase()}`, c.id);
  res.json({ ok: true });
});
module.exports = { router };
