// Planta baixa e fotos dos laboratórios
const express = require('express');
const router = express.Router();
const { q, um } = require('../db');
const { exigir, auditar } = require('../auth');
const { Erro } = require('../lib/validacao');
const { gravar, apagar } = require('../lib/arquivos');

const TIPOS = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
const corpo = express.raw({ type: TIPOS, limit: '6mb' });
const MAX_FOTOS = 12;

async function salaDe(id, u) {
  const s = await um('SELECT id FROM salas WHERE id=? AND unidade_id=?', [Number(id) || 0, u.unidade_id]);
  if (!s) throw new Erro('Sala não encontrada.', 404);
  return s;
}
router.get('/salas/:id/arquivos', async (req, res) => {
  exigir(req.u, 'salas');
  const s = await salaDe(req.params.id, req.u);
  res.json(await q('SELECT id, tipo, arquivo, nome_original, legenda, criado_em FROM sala_arquivos WHERE sala_id=? ORDER BY tipo, id', [s.id]));
});
router.post('/salas/:id/arquivos/:tipo', corpo, async (req, res) => {
  exigir(req.u, 'salas', 2);
  const s = await salaDe(req.params.id, req.u);
  const tipo = req.params.tipo;
  if (!['planta', 'foto'].includes(tipo)) throw new Erro('Tipo de arquivo desconhecido.', 404);
  if (tipo === 'foto' && (await um('SELECT COUNT(*) n FROM sala_arquivos WHERE sala_id=? AND tipo=?', [s.id, 'foto'])).n >= MAX_FOTOS) {
    throw new Erro(`Limite de ${MAX_FOTOS} fotos por sala. Remova alguma antes de enviar outra.`);
  }
  if (tipo === 'foto' && req.get('Content-Type') === 'application/pdf') throw new Erro('Fotos devem ser PNG, JPG ou WEBP.');
  const arquivo = await gravar('salas', req.body, { pdf: tipo === 'planta' });
  const legenda = String(req.query.legenda || '').slice(0, 160) || null;
  const nome = String(req.query.nome || '').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 160) || null;
  // a planta baixa é única: o envio novo substitui a anterior
  if (tipo === 'planta') {
    const antigas = await q('SELECT id, arquivo FROM sala_arquivos WHERE sala_id=? AND tipo=?', [s.id, 'planta']);
    for (const a of antigas) { await q('DELETE FROM sala_arquivos WHERE id=?', [a.id]); await apagar('salas', a.arquivo); }
  }
  const r = await q('INSERT INTO sala_arquivos SET ?', [{ sala_id: s.id, tipo, arquivo, nome_original: nome, legenda }]);
  await auditar(req, 'enviar', `sala_${tipo}`, s.id);
  res.status(201).json({ id: r.insertId, arquivo });
});
router.delete('/salas/:id/arquivos/:aid', async (req, res) => {
  exigir(req.u, 'salas', 2);
  const s = await salaDe(req.params.id, req.u);
  const a = await um('SELECT id, arquivo FROM sala_arquivos WHERE id=? AND sala_id=?', [Number(req.params.aid) || 0, s.id]);
  if (!a) throw new Erro('Arquivo não encontrado.', 404);
  await q('DELETE FROM sala_arquivos WHERE id=?', [a.id]);
  await apagar('salas', a.arquivo);
  await auditar(req, 'excluir', 'sala_arquivo', s.id);
  res.json({ ok: true });
});
async function limparArquivos(salaId) {
  for (const a of await q('SELECT arquivo FROM sala_arquivos WHERE sala_id=?', [salaId])) await apagar('salas', a.arquivo);
}
module.exports = { router, limparArquivos };
