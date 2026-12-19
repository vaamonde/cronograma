// Listas personalizáveis: consulta, inclusão e exclusão de itens
const router = require('express').Router();
const { q, um } = require('../db');
const { exigir, auditar } = require('../auth');
const { Erro } = require('../lib/validacao');
const { PADROES, itens } = require('../lib/listas');

router.get('/listas', async (req, res) => {
  const r = await q('SELECT id, chave, valor, unidade_id FROM listas_opcoes WHERE unidade_id IS NULL OR unidade_id=? ORDER BY chave, ordem, id', [req.u.unidade_id]);
  const podeGeral = Boolean(req.u.todas_unidades);
  res.json(Object.entries(PADROES).map(([chave, p]) => ({
    chave, titulo: p.titulo, fixos: p.fixos || [],
    itens: r.filter((x) => x.chave === chave).map((x) => ({ id: x.id, valor: x.valor, geral: x.unidade_id === null, editavel: x.unidade_id !== null || podeGeral })),
  })).map((l) => (l.itens.length ? l : { ...l, itens: PADROES[l.chave].itens.map((valor) => ({ id: null, valor, geral: true, editavel: false })) })));
});

router.post('/listas/:chave', async (req, res) => {
  exigir(req.u, 'listas', 2);
  const p = PADROES[req.params.chave];
  if (!p) throw new Erro('Lista desconhecida.', 404);
  const valor = String(req.body?.valor ?? '').trim().replace(/\s+/g, ' ');
  if (!valor || valor.length > 60 || /[,<>]/.test(valor)) throw new Erro('Informe um nome de até 60 caracteres, sem vírgula.');
  const atuais = await itens(req.params.chave, req.u.unidade_id);
  if (atuais.some((x) => x.toLocaleLowerCase('pt-BR') === valor.toLocaleLowerCase('pt-BR'))) throw new Erro('Este item já existe na lista.', 409);
  const geral = Boolean(req.body?.geral) && req.u.todas_unidades;
  // primeira personalização: grava os padrões antes, para a lista não "sumir"
  const existe = await um('SELECT 1 x FROM listas_opcoes WHERE chave=? AND (unidade_id IS NULL OR unidade_id=?) LIMIT 1', [req.params.chave, req.u.unidade_id]);
  if (!existe) await q('INSERT INTO listas_opcoes (chave, valor, ordem, unidade_id) VALUES ?', [p.itens.map((v, i) => [req.params.chave, v, i, null])]);
  const r = await q('INSERT INTO listas_opcoes (chave, valor, ordem, unidade_id) VALUES (?,?,?,?)', [req.params.chave, valor, 100 + atuais.length, geral ? null : req.u.unidade_id]);
  await auditar(req, 'incluir', `lista:${req.params.chave}`, r.insertId);
  res.status(201).json({ id: r.insertId });
});

router.delete('/listas/item/:id', async (req, res) => {
  exigir(req.u, 'listas', 3);
  const it = await um('SELECT * FROM listas_opcoes WHERE id=? AND (unidade_id IS NULL OR unidade_id=?)', [Number(req.params.id) || 0, req.u.unidade_id]);
  if (!it) throw new Erro('Item não encontrado.', 404);
  if (it.unidade_id === null && !req.u.todas_unidades) throw new Erro('Item geral: somente o administrador geral remove.', 403);
  const p = PADROES[it.chave];
  if ((p.fixos || []).includes(it.valor)) throw new Erro('Este item é usado pelo sistema e não pode ser removido.', 409);
  for (const [tabela, coluna, tipo] of p.usos) {
    const usado = tipo === 'set'
      ? await um('SELECT 1 x FROM ?? WHERE FIND_IN_SET(?, ??) LIMIT 1', [tabela, it.valor, coluna])
      : await um('SELECT 1 x FROM ?? WHERE ?? = ? LIMIT 1', [tabela, coluna, it.valor]);
    if (usado) throw new Erro('Este item está em uso em algum cadastro e não pode ser removido.', 409);
  }
  await q('DELETE FROM listas_opcoes WHERE id=?', [it.id]);
  await auditar(req, 'excluir', `lista:${it.chave}`, it.id);
  res.json({ ok: true });
});

module.exports = { router };
