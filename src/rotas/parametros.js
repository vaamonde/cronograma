// Configurações: parâmetros e regras de negócio da unidade
const router = require('express').Router();
const { q } = require('../db');
const { exigir, auditar } = require('../auth');
const { Erro } = require('../lib/validacao');
const P = require('../lib/parametros');

router.get('/parametros', async (req, res) => {
  exigir(req.u, 'listas');
  const v = await P.todos(req.u.unidade_id);
  const gravados = new Set((await q('SELECT chave FROM parametros WHERE unidade_id=?', [req.u.unidade_id])).map((x) => x.chave));
  res.json(P.CATALOGO.map((p) => ({ ...p, valor: v[p.chave], personalizado: gravados.has(p.chave) })));
});

// Corpo: { chave: valor | null }. null (ou o padrão) volta ao padrão do sistema.
router.put('/parametros', async (req, res) => {
  exigir(req.u, 'listas', 2);
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Erro('Dados inválidos.');
  const ops = [];
  for (const [chave, bruto] of Object.entries(b)) {
    const p = P.POR_CHAVE.get(chave);
    if (!p) throw new Erro(`Parâmetro desconhecido: ${chave.slice(0, 40)}.`);
    if (bruto === null || bruto === '') { ops.push([chave, null]); continue; }
    const v = P.normalizar(p, bruto);
    if (v === null) throw new Erro(`Valor inválido em "${p.rotulo}".`);
    ops.push([chave, v === p.padrao ? null : v]);
  }
  for (const [chave, v] of ops) {
    if (v === null) await q('DELETE FROM parametros WHERE unidade_id=? AND chave=?', [req.u.unidade_id, chave]);
    else await q('INSERT INTO parametros (unidade_id, chave, valor) VALUES (?,?,?) ON DUPLICATE KEY UPDATE valor=VALUES(valor)', [req.u.unidade_id, chave, String(v)]);
  }
  await auditar(req, 'alterar', 'parametros', req.u.unidade_id);
  res.json({ ok: true });
});

module.exports = { router };
