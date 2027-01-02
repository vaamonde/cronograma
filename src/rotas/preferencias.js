// Preferências de cada usuário (tema, menu lateral, ano fixado) e calendário anual para planejamento
const router = require('express').Router();
const { q, um } = require('../db');
const { exigir, pode } = require('../auth');
const { Erro } = require('../lib/validacao');
const { hojeLocal } = require('../lib/data');
const { docentesVisiveis } = require('../lib/escopo');
const { horariosDaUnidade } = require('./horarios');
const { dataValida } = require('../lib/validacao');

const TEMAS = ['claro', 'escuro', 'auto', 'horario'];
const lerLayout = (txt) => { try { return txt ? JSON.parse(txt) : null; } catch { return null; } };
const doUsuario = async (id) => {
  const p = { tema: null, menu_oculto: 0, ano_fixo: null, menu_layout: null, alerta_email: 0, ...(await um('SELECT tema, menu_oculto, ano_fixo, menu_layout, alerta_email FROM preferencias WHERE funcionario_id=?', [id])) };
  return { ...p, menu_layout: lerLayout(p.menu_layout) };
};
// Menu lateral organizado pelo usuário: lista de itens soltos {i} e grupos {g, id, aberto, itens}. Só nomes de rota e textos curtos.
function validarLayout(v) {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length > 60) throw new Erro('Organização do menu inválida.');
  const rota = (x) => { if (typeof x !== 'string' || !/^[a-z]{2,30}$/.test(x)) throw new Erro('Item de menu inválido.'); return x; };
  const vistos = new Set();
  const unico = (x) => { if (vistos.has(x)) throw new Erro('Item de menu repetido.'); vistos.add(x); return x; };
  const grupos = new Set();
  const out = v.map((e) => {
    if (e && typeof e.i === 'string') return { i: unico(rota(e.i)) };
    if (!e || typeof e.g !== 'string' || !Array.isArray(e.itens) || e.itens.length > 60) throw new Erro('Organização do menu inválida.');
    const nome = e.g.trim().replace(/\s+/g, ' ');
    if (!nome || nome.length > 40) throw new Erro('O nome do grupo deve ter de 1 a 40 caracteres.');
    const id = String(e.id || '');
    if (!/^[a-z0-9]{1,12}$/.test(id) || grupos.has(id)) throw new Erro('Grupo de menu inválido.');
    grupos.add(id);
    return { g: nome, id, aberto: e.aberto !== false, itens: e.itens.map((x) => unico(rota(x))) };
  });
  return out;
}

router.get('/preferencias', async (req, res) => res.json(await doUsuario(req.u.id)));
router.put('/preferencias', async (req, res) => {
  const atual = await doUsuario(req.u.id);
  const b = req.body || {};
  const d = { ...atual };
  if ('tema' in b) { if (b.tema && !TEMAS.includes(b.tema)) throw new Erro('Tema inválido.'); d.tema = b.tema || null; }
  if ('menu_oculto' in b) d.menu_oculto = b.menu_oculto ? 1 : 0;
  if ('alerta_email' in b) d.alerta_email = b.alerta_email ? 1 : 0;
  if ('menu_layout' in b) d.menu_layout = validarLayout(b.menu_layout);
  if ('ano_fixo' in b) {
    const n = b.ano_fixo === null || b.ano_fixo === '' ? null : Number(b.ano_fixo);
    if (n !== null && (!Number.isInteger(n) || n < 2000 || n > 2100)) throw new Erro('Ano inválido.');
    d.ano_fixo = n;
  }
  const grava = { ...d, menu_layout: d.menu_layout ? JSON.stringify(d.menu_layout) : null };
  await q('INSERT INTO preferencias SET ?, funcionario_id=? ON DUPLICATE KEY UPDATE ?', [grava, req.u.id, grava]);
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
  const horarios = (await horariosDaUnidade(req.u.unidade_id)).filter((x) => x.grupo === 'Semana' && x.ativo);
  res.json({ ano, hoje: hojeLocal(), equipe, dias, ferias, horarios });
});

// Um dia, período a período: o que funciona, quais turmas e docentes aparecem (cada um vê o que lhe cabe) e o horário de cada docente
const NOME_DIA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
router.get('/calendario/:ano/dia/:data', async (req, res) => {
  exigir(req.u, 'anos');
  const data = String(req.params.data);
  if (!dataValida(data)) throw new Erro('Data inválida.');
  const dow = new Date(`${data}T12:00:00Z`).getUTCDay();
  const eventos = await q(`SELECT tipo, descricao, periodos FROM feriados WHERE data=? AND (unidade_id IS NULL OR unidade_id=?) AND turma_id IS NULL AND tipo IN ('Feriado','Emenda','Recesso','Dia Abonado','Dispensa da unidade') ORDER BY id`, [data, req.u.unidade_id]);
  const bloq = new Set(eventos.flatMap((e) => String(e.periodos).split(',')));
  const grupo = dow === 6 ? 'Sábado' : 'Semana';
  const hs = (await horariosDaUnidade(req.u.unidade_id)).filter((x) => x.grupo === grupo && x.ativo);
  const periodos = (dow === 0 ? [] : ['Manhã', 'Tarde', 'Noite']).map((nome) => {
    const hr = hs.find((x) => x.periodo === nome);
    const horas = hr ? Math.round(((Number(hr.fim.slice(0, 2)) * 60 + Number(hr.fim.slice(3)) - Number(hr.inicio.slice(0, 2)) * 60 - Number(hr.inicio.slice(3))) / 60) * 10) / 10 : null;
    return { nome, funciona: dow === 6 ? !bloq.has('Sábado') : !bloq.has(nome), inicio: hr?.inicio || null, fim: hr?.fim || null, horas };
  });
  const visiveis = await docentesVisiveis(req.u);
  const aulas = await q(`SELECT a.id, a.periodo, a.horas, a.status, a.docente_id, a.docente2_id, t.codigo, c.acronimo curso, f.nome docente, f2.nome docente2 FROM aulas a JOIN turmas t ON t.id=a.turma_id JOIN cursos c ON c.id=t.curso_id
    LEFT JOIN funcionarios f ON f.id=a.docente_id LEFT JOIN funcionarios f2 ON f2.id=a.docente2_id WHERE t.unidade_id=? AND a.data=? AND a.status<>'Cancelada' ORDER BY FIELD(a.periodo,'Manhã','Tarde','Noite'), t.codigo`, [req.u.unidade_id, data]);
  // dupla docência: a aula vale para os dois docentes
  const porDocente = aulas.flatMap((a) => (a.docente2_id ? [a, { ...a, docente_id: a.docente2_id, docente: a.docente2 }] : [a]));
  const doEscopo = porDocente.filter((a) => !visiveis || (a.docente_id && visiveis.has(a.docente_id)));
  const fechado = (p) => (dow === 6 ? bloq.has('Sábado') : bloq.has(p));
  const turmas = doEscopo.map((a) => ({ turma: a.codigo, curso: a.curso, periodo: a.periodo, docente: a.docente, horas: a.horas, status: a.status, sem_aula: fechado(a.periodo) }));
  const ids = [...new Set(doEscopo.map((a) => a.docente_id).filter(Boolean))];
  const escala = ids.length && dow >= 1 ? Object.fromEntries((await q('SELECT funcionario_id, TIME_FORMAT(entrada, "%H:%i") entrada, TIME_FORMAT(saida, "%H:%i") saida FROM funcionario_escala WHERE funcionario_id IN (?) AND dia=?', [ids, dow])).map((x) => [x.funcionario_id, x])) : {};
  const docentes = ids.map((id) => {
    const minhas = doEscopo.filter((a) => a.docente_id === id);
    const ps = [...new Set(minhas.map((a) => a.periodo))];
    const dispensado = ps.filter(fechado);
    const normais = ps.filter((p) => !fechado(p));
    return { id, nome: minhas[0].docente, escala: escala[id] ? `${escala[id].entrada} às ${escala[id].saida}` : null, periodos: ps, dispensado, normais,
      situacao: !dispensado.length ? 'Atua normalmente' : normais.length ? `Dispensado na ${dispensado.join(' e ').toLowerCase()}; atua na ${normais.join(' e ').toLowerCase()}` : 'Dispensado (sem aula)' };
  }).sort((a, b) => a.nome.localeCompare(b.nome));
  res.json({ data, dia_semana: NOME_DIA[dow], eventos, periodos, turmas, docentes, escopo: visiveis ? 'seus' : 'todos' });
});

module.exports = { router, doUsuario };
