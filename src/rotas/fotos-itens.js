// Foto do equipamento (Inventário) e do material (Estoque): uma foto por item, PNG/JPG/WEBP até 6 MB.
const express = require('express');
const router = express.Router();
const { q, um } = require('../db');
const { exigir, auditar } = require('../auth');
const { Erro } = require('../lib/validacao');
const { gravar, apagar } = require('../lib/arquivos');

const corpo = express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '6mb' });
const CFG = {
  equipamentos: { tabela: 'equipamentos', pasta: 'inventario', modulo: 'inventario', rotulo: 'Equipamento' },
  materiais: { tabela: 'materiais', pasta: 'estoque', modulo: 'estoque', rotulo: 'Material' },
};

async function item(cfg, id, u) {
  const r = await um(`SELECT id, foto${cfg.tabela === 'equipamentos' ? ', protegido' : ''} FROM ${cfg.tabela} WHERE id=? AND unidade_id=?`, [Number(id) || 0, u.unidade_id]);
  if (!r) throw new Erro(`${cfg.rotulo} não encontrado.`, 404);
  return r;
}
for (const [rota, cfg] of Object.entries(CFG)) {
  router.post(`/${rota}/:id/foto`, corpo, async (req, res) => {
    exigir(req.u, cfg.modulo, 2);
    const r = await item(cfg, req.params.id, req.u);
    if (r.protegido) exigir(req.u, cfg.modulo, 3);
    const nome = await gravar(cfg.pasta, req.body);
    await q(`UPDATE ${cfg.tabela} SET foto=? WHERE id=?`, [nome, r.id]);
    await apagar(cfg.pasta, r.foto);
    await auditar(req, 'enviar', `${rota}_foto`, r.id);
    res.status(201).json({ foto: nome });
  });
  router.delete(`/${rota}/:id/foto`, async (req, res) => {
    exigir(req.u, cfg.modulo, 2);
    const r = await item(cfg, req.params.id, req.u);
    if (r.protegido) exigir(req.u, cfg.modulo, 3);
    await q(`UPDATE ${cfg.tabela} SET foto=NULL WHERE id=?`, [r.id]);
    await apagar(cfg.pasta, r.foto);
    await auditar(req, 'excluir', `${rota}_foto`, r.id);
    res.json({ ok: true });
  });
}
module.exports = { router };
