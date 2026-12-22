// Preferências de cada usuário (tema, menu lateral, ano fixado) e calendário anual para planejamento
const router = require('express').Router();
const { q, um } = require('../db');
const { exigir, pode } = require('../auth');
const { Erro } = require('../lib/validacao');
const { hojeLocal } = require('../lib/data');

const TEMAS = ['claro', 'escuro', 'auto', 'horario'];
const doUsuario = async (id) => ({ tema: null, menu_oculto: 0, ano_fixo: null, ...(await um('SELECT tema, menu_oculto, ano_fixo FROM preferencias WHERE funcionario_id=?', [id])) });

router.get('/preferencias', async (req, res) => res.json(await doUsuario(req.u.id)));
router.put('/preferencias', async (req, res) => {
  const atual = await doUsuario(req.u.id);
  const b = req.body || {};
  const d = { ...atual };
  if ('tema' in b) { if (b.tema && !TEMAS.includes(b.tema)) throw new Erro('Tema inválido.'); d.tema = b.tema || null; }
  if ('menu_oculto' in b) d.menu_oculto = b.menu_oculto ? 1 : 0;
  if ('ano_fixo' in b) {
    const n = b.ano_fixo === null || b.ano_fixo === '' ? null : Number(b.ano_fixo);
    if (n !== null && (!Number.isInteger(n) || n < 2000 || n > 2100)) throw new Erro('Ano inválido.');
    d.ano_fixo = n;
  }
  await q('INSERT INTO preferencias SET ?, funcionario_id=? ON DUPLICATE KEY UPDATE ?', [d, req.u.id, d]);
  res.json(d);
});

// Calendário do ano para planejamento: feriados, emendas, recesso e férias (docente: só as suas; coordenação: da equipe)
router.get('/calendario/:ano', async (req, res) => {
  exigir(req.u, 'anos');
  const ano = Number(req.params.ano);
  if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) throw new Erro('Ano inválido.');
  const de = `${ano}-01-01`, ate = `${ano}-12-31`;
  const dias = await q(`SELECT id, data, tipo, descricao, periodos FROM feriados WHERE data BETWEEN ? AND ? AND (unidade_id IS NULL OR unidade_id=?) AND turma_id IS NULL ORDER BY data, id`, [de, ate, req.u.unidade_id]);
  const equipe = (req.u.permissoes?.aulas || 0) >= 3 || pode(req.u, 'funcionarios', 2);
  const ferias = await q(`SELECT v.id, v.funcionario_id, f.nome, v.inicio, v.fim, v.situacao FROM ferias v JOIN funcionarios f ON f.id=v.funcionario_id JOIN funcionario_unidade u ON u.funcionario_id=f.id AND u.unidade_id=?
    WHERE v.fim>=? AND v.inicio<=? AND v.situacao<>'Reprovada' ${equipe ? '' : 'AND v.funcionario_id=?'} ORDER BY v.inicio, f.nome`, equipe ? [req.u.unidade_id, de, ate] : [req.u.unidade_id, de, ate, req.u.id]);
  res.json({ ano, hoje: hojeLocal(), equipe, dias, ferias });
});

module.exports = { router };
