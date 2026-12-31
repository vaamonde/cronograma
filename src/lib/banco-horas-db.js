// Banco de horas: consultas ao banco usadas pelas rotas e pelos alertas. O cálculo puro fica em banco-horas.js.
const { q, um } = require('../db');
const parametros = require('./parametros');
const B = require('./banco-horas');

const hora5 = (t) => (t ? String(t).slice(0, 5) : null);
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const somaDias = (d, n) => iso(Date.parse(`${d}T00:00:00Z`) + n * 86400000);
const diaSemana = (d) => new Date(`${d}T00:00:00Z`).getUTCDay(); // 0=Dom
const ultimoDiaDoMes = (ym) => { const [a, m] = ym.split('-').map(Number); return iso(Date.UTC(a, m, 0)); };
const ehMes = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ''));

/** Parâmetros do banco de horas da unidade, no formato usado pelo motor. */
async function regras(un) {
  const p = await parametros.todos(un);
  const v = (k) => p[k];
  return {
    tolerancia: Number(v('bh_tolerancia_min')), limiteDia: Number(v('bh_tolerancia_dia_min')),
    credito: Number(v('bh_credito_justificar_min')), debito: Number(v('bh_debito_justificar_min')), aviso: Number(v('bh_credito_aviso_min')),
    extraMax: Number(v('bh_extra_max_min')), saidaNoite: v('bh_saida_noite_rh'),
    alertaNeg: Number(v('bh_alerta_negativo_h')) * 60, alertaPos: Number(v('bh_alerta_positivo_h')) * 60,
  };
}

/** Escala de referência do docente: { 1: {e1,s1,e2,s2}, ... 6 } */
async function escalaDe(fid) {
  const r = await q('SELECT dia, e1, s1, e2, s2 FROM bh_escala WHERE funcionario_id=?', [fid]);
  const m = {};
  for (const x of r) m[x.dia] = { e1: hora5(x.e1), s1: hora5(x.s1), e2: hora5(x.e2), s2: hora5(x.s2) };
  return m;
}

/** Escala sugerida a partir da escala 5x2 (entrada/saída por dia) da ficha do docente. */
async function escalaSugerida(fid, saidaNoite) {
  const r = await q('SELECT dia, entrada, saida FROM funcionario_escala WHERE funcionario_id=?', [fid]);
  const m = {};
  for (const x of r) { const s = B.sugerirEscala(hora5(x.entrada), hora5(x.saida), saidaNoite); if (s) m[x.dia] = s; }
  return m;
}

/** Feriados/emendas/recessos da unidade e férias aprovadas: mapa data -> { tipo, descricao } */
async function calendario(un, fid, de, ate) {
  const mapa = new Map();
  const ev = await q(`SELECT data, tipo, descricao FROM feriados WHERE data BETWEEN ? AND ? AND (unidade_id IS NULL OR unidade_id=?) AND turma_id IS NULL
    AND tipo IN ('Feriado','Emenda','Recesso','Férias') ORDER BY FIELD(tipo,'Feriado','Recesso','Férias','Emenda')`, [de, ate, un]);
  const TIPO = { Emenda: 'Emenda de feriado', 'Férias': 'Férias', Feriado: 'Feriado', Recesso: 'Feriado' };
  for (const e of ev) if (!mapa.has(e.data)) mapa.set(e.data, { tipo: TIPO[e.tipo], descricao: e.descricao });
  const fe = await q("SELECT inicio, fim FROM ferias WHERE funcionario_id=? AND situacao='Aprovada' AND fim>=? AND inicio<=?", [fid, de, ate]);
  for (const f of fe) for (let d = f.inicio > de ? f.inicio : de; d <= (f.fim < ate ? f.fim : ate); d = somaDias(d, 1)) mapa.set(d, { tipo: 'Férias', descricao: 'Férias aprovadas' });
  return mapa;
}

/** Dias sem lançamento que mesmo assim mexem no banco ou merecem registro: feriado e férias (abonados) e emenda (débito). */
function virtuais(escala, cal, de, ate, existentes) {
  const out = [];
  for (let d = de; d <= ate; d = somaDias(d, 1)) {
    if (existentes.has(d)) continue;
    const ev = cal.get(d);
    if (!ev) continue;
    const dow = diaSemana(d);
    const previsto = B.previstoDaEscala(escala[dow]);
    if (!previsto) continue;
    const abona = ev.tipo !== 'Emenda de feriado';
    out.push({ data: d, tipo: ev.tipo, virtual: true, abonado: abona ? 1 : 0, previsto_min: previsto, trabalhado_min: 0, saldo_min: abona ? 0 : -previsto, motivo: ev.descricao });
  }
  return out;
}

/** Saldo estimado de hoje: último saldo oficial do RH + o que foi lançado depois do fechamento dele. */
async function saldoEstimado(un, fid, ate, escala) {
  const rh = await um('SELECT competencia, saldo_min FROM bh_saldos_rh WHERE funcionario_id=? ORDER BY competencia DESC LIMIT 1', [fid]);
  const corte = rh ? ultimoDiaDoMes(rh.competencia) : null;
  const de = corte ? somaDias(corte, 1) : '2000-01-01';
  const linhas = await q('SELECT data, saldo_min FROM bh_dias WHERE funcionario_id=? AND data BETWEEN ? AND ?', [fid, de, ate]);
  let soma = linhas.reduce((s, x) => s + x.saldo_min, 0);
  if (corte && ate > corte) {
    const cal = await calendario(un, fid, de, ate);
    soma += virtuais(escala || await escalaDe(fid), cal, de, ate, new Set(linhas.map((x) => x.data))).reduce((s, x) => s + x.saldo_min, 0);
  }
  return { rh_competencia: rh?.competencia || null, rh_saldo_min: rh?.saldo_min ?? null, desde: corte, lancado_min: soma, estimado_min: (rh?.saldo_min || 0) + soma };
}

/** Quem a unidade controla: perfil Docente (padrão) ou ligado na configuração, desde que ativo e da unidade. */
async function controlados(un, fid = null) {
  return q(`SELECT f.id, f.nome, f.perfil, f.matricula, f.ch_semanal, f.foto, COALESCE(c.ativo, f.perfil='Docente') controla
    FROM funcionarios f LEFT JOIN bh_config c ON c.funcionario_id=f.id
    WHERE f.ativo=1 AND (f.todas_unidades=1 OR EXISTS (SELECT 1 FROM funcionario_unidade x WHERE x.funcionario_id=f.id AND x.unidade_id=?))
      AND COALESCE(c.ativo, f.perfil='Docente')=1 ${fid ? 'AND f.id=?' : ''} ORDER BY f.nome`, fid ? [un, fid] : [un]);
}

/** Grava (ou atualiza) um dia já calculado. */
async function gravarDia(un, fid, data, dados, uid) {
  const c = ['tipo', 'e1', 's1', 'e2', 's2', 'marcas_txt', 'previsto_min', 'trabalhado_min', 'ajuste_min', 'saldo_rh_min', 'saldo_manual_min', 'saldo_min', 'abonado', 'revisar', 'motivo', 'acordado_com', 'turma_id', 'par_data', 'origem'];
  const vals = c.map((k) => (dados[k] === undefined || dados[k] === '' ? null : dados[k]));
  await q(`INSERT INTO bh_dias (unidade_id, funcionario_id, data, ${c.join(',')}, criado_por) VALUES (?,?,?,${c.map(() => '?').join(',')},?)
    ON DUPLICATE KEY UPDATE ${c.map((k) => `${k}=VALUES(${k})`).join(',')}`, [un, fid, data, ...vals, uid ?? null]);
}

/** Recalcula os dias já lançados (por exemplo, depois de mudar a escala). Dias com saldo manual não mudam. */
async function recalcular(un, fid, desde, escala) {
  const r = await regras(un);
  const linhas = await q('SELECT * FROM bh_dias WHERE funcionario_id=? AND data>=?', [fid, desde]);
  let n = 0;
  for (const d of linhas) {
    const ref = escala[diaSemana(d.data)] || null;
    const c = B.calcularDia({ ...d, e1: hora5(d.e1), s1: hora5(d.s1), e2: hora5(d.e2), s2: hora5(d.s2) }, ref, r);
    if (c.previsto !== d.previsto_min || c.saldo !== d.saldo_min || c.trabalhado !== d.trabalhado_min) {
      await q('UPDATE bh_dias SET previsto_min=?, trabalhado_min=?, saldo_min=? WHERE id=?', [c.previsto, c.trabalhado, c.saldo, d.id]); n++;
    }
  }
  return n;
}

module.exports = { hora5, iso, somaDias, diaSemana, ultimoDiaDoMes, ehMes, regras, escalaDe, escalaSugerida, calendario, virtuais, saldoEstimado, controlados, gravarDia, recalcular };
