// Horários de funcionamento da unidade e contratos (CLT, PJ, PF) dos docentes e da equipe
const router = require('express').Router();
const { q, um, transacao } = require('../db');
const auth = require('../auth');
const { Erro, dataValida } = require('../lib/validacao');
const E = require('../lib/escala');
const { exigir, pode, auditar } = auth;

// ---------- Horários da unidade ----------
async function horariosDaUnidade(unidadeId, run = q) {
  return E.mesclarHorarios(await run('SELECT grupo, periodo, ativo, TIME_FORMAT(inicio, "%H:%i") inicio, TIME_FORMAT(fim, "%H:%i") fim FROM unidade_horarios WHERE unidade_id=?', [unidadeId]));
}
const daUnidade = async (req) => {
  const id = Number(req.params.id) || 0;
  if (!req.u.todas_unidades && id !== req.u.unidade_id) throw new Erro('Unidade não encontrada.', 404);
  const un = await um('SELECT id, nome FROM unidades WHERE id=?', [id]);
  if (!un) throw new Erro('Unidade não encontrada.', 404);
  return un;
};

router.get('/unidades/:id/horarios', async (req, res) => {
  if (!pode(req.u, 'unidades', 1)) exigir(req.u, 'funcionarios'); // a ficha do docente usa os horários para calcular a escala
  const un = await daUnidade(req);
  res.json({ unidade: un.nome, horarios: await horariosDaUnidade(un.id) });
});

router.put('/unidades/:id/horarios', async (req, res) => {
  exigir(req.u, 'unidades', 2);
  const un = await daUnidade(req);
  const pedidos = Array.isArray(req.body?.horarios) ? req.body.horarios : null;
  if (!pedidos) throw new Erro('Informe os horários.');
  const lista = E.mesclarHorarios(pedidos.map((p) => ({ grupo: p.grupo, periodo: p.periodo, ativo: p.ativo ? 1 : 0, inicio: p.inicio, fim: p.fim })));
  // Horário digitado errado não pode virar o padrão em silêncio
  for (const p of lista) {
    const dado = pedidos.find((x) => x.grupo === p.grupo && x.periodo === p.periodo);
    if (dado && (E.minutos(dado.inicio) === null || E.minutos(dado.fim) === null)) throw new Erro(`${p.grupo === 'Semana' ? 'Segunda a sexta' : 'Sábado'}, ${p.periodo}: use o formato HH:MM.`);
  }
  const erros = E.validarHorarios(lista);
  if (erros.length) throw new Erro(erros.join(' '));
  await transacao(async (tq) => {
    await tq('DELETE FROM unidade_horarios WHERE unidade_id=?', [un.id]);
    await tq('INSERT INTO unidade_horarios (unidade_id, grupo, periodo, ativo, inicio, fim) VALUES ?', [lista.map((p) => [un.id, p.grupo, p.periodo, p.ativo, p.inicio, p.fim])]);
  });
  await auditar(req, 'alterar', 'unidade_horarios', un.id);
  res.json({ horarios: await horariosDaUnidade(un.id) });
});

// ---------- Contratos ----------
async function funcionarioVisivel(req, id) {
  const f = await um(`SELECT f.id, f.nome FROM funcionarios f WHERE f.id=? AND (?=1 OR EXISTS (SELECT 1 FROM funcionario_unidade x WHERE x.funcionario_id=f.id AND x.unidade_id=?))`,
    [Number(id) || 0, req.u.todas_unidades, req.u.unidade_id]);
  if (!f) throw new Erro('Funcionário não encontrado.', 404);
  return f;
}
async function dadosContrato(b, funcionarioId, id = null) {
  const c = { id, vinculo: String(b.vinculo || ''), inicio: String(b.inicio || ''), fim: b.fim ? String(b.fim) : null,
    carencia_meses: b.carencia_meses === undefined || b.carencia_meses === '' ? 3 : Number(b.carencia_meses), observacao: String(b.observacao || '').trim().slice(0, 255) || null };
  if (c.inicio && !dataValida(c.inicio)) throw new Erro('Data de início inválida.');
  if (c.fim && !dataValida(c.fim)) throw new Erro('Data de término inválida.');
  if (!Number.isInteger(c.carencia_meses) || c.carencia_meses < 0 || c.carencia_meses > 36) throw new Erro('Carência: de 0 a 36 meses.');
  if (c.vinculo === 'CLT') { c.carencia_meses = 0; }
  const outros = await q('SELECT id, vinculo, inicio, fim, carencia_meses FROM contratos WHERE funcionario_id=?', [funcionarioId]);
  const erros = E.validarContrato(c, outros);
  if (erros.length) throw new Erro(erros.join(' '));
  return c;
}

router.get('/funcionarios/:id/contratos', async (req, res) => {
  exigir(req.u, 'funcionarios');
  const f = await funcionarioVisivel(req, req.params.id);
  res.json(await q('SELECT id, vinculo, inicio, fim, carencia_meses, observacao FROM contratos WHERE funcionario_id=? ORDER BY inicio DESC', [f.id]));
});

router.post('/funcionarios/:id/contratos', async (req, res) => {
  exigir(req.u, 'funcionarios', 2);
  const f = await funcionarioVisivel(req, req.params.id);
  const c = await dadosContrato(req.body || {}, f.id);
  const { insertId } = await q('INSERT INTO contratos (funcionario_id, vinculo, inicio, fim, carencia_meses, observacao) VALUES (?,?,?,?,?,?)', [f.id, c.vinculo, c.inicio, c.fim, c.carencia_meses, c.observacao]);
  await auditar(req, 'incluir', 'contratos', insertId);
  res.status(201).json({ id: insertId });
});

router.put('/contratos/:id', async (req, res) => {
  exigir(req.u, 'funcionarios', 2);
  const atual = await um('SELECT * FROM contratos WHERE id=?', [Number(req.params.id) || 0]);
  if (!atual) throw new Erro('Contrato não encontrado.', 404);
  await funcionarioVisivel(req, atual.funcionario_id);
  const c = await dadosContrato(req.body || {}, atual.funcionario_id, atual.id);
  await q('UPDATE contratos SET vinculo=?, inicio=?, fim=?, carencia_meses=?, observacao=? WHERE id=?', [c.vinculo, c.inicio, c.fim, c.carencia_meses, c.observacao, atual.id]);
  await auditar(req, 'alterar', 'contratos', atual.id);
  res.json({ id: atual.id });
});

router.delete('/contratos/:id', async (req, res) => {
  exigir(req.u, 'funcionarios', 3);
  const atual = await um('SELECT * FROM contratos WHERE id=?', [Number(req.params.id) || 0]);
  if (!atual) throw new Erro('Contrato não encontrado.', 404);
  await funcionarioVisivel(req, atual.funcionario_id);
  await q('DELETE FROM contratos WHERE id=?', [atual.id]);
  await auditar(req, 'excluir', 'contratos', atual.id);
  res.json({ ok: true });
});

module.exports = { router, horariosDaUnidade };
