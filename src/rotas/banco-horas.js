// Banco de horas dos docentes (v2.10): controle de horas positivas e negativas, só para a coordenação.
// Base: saldo oficial do RH (Intranet, sempre de meses atrás) + o que foi lançado depois (marcações do ponto, ocorrências,
// trocas, coberturas, emendas e compensações). Os dias vêm da Justificativa de Ponto (colada) ou são digitados.
const router = require('express').Router();
const { q, um } = require('../db');
const { exigir, pode, auditar } = require('../auth');
const { Erro, dataValida } = require('../lib/validacao');
const { hojeLocal } = require('../lib/data');
const B = require('../lib/banco-horas');
const D = require('../lib/banco-horas-db');

const SITUACOES = ['Solicitada', 'Autorizada', 'Recusada', 'Realizada', 'Cancelada'];
const hora = (v, rot) => {
  if (v === null || v === undefined || v === '') return null;
  const m = B.minutos(v);
  if (m === null) throw new Erro(`${rot}: horário inválido (use HH:MM).`);
  return B.hhmm(m);
};
const duracao = (v, rot, obrig = false) => {
  if (v === null || v === undefined || v === '') { if (obrig) throw new Erro(`Informe ${rot}.`); return null; }
  const m = B.lerDuracao(v);
  if (m === null || Math.abs(m) > 24 * 60 * 400) throw new Erro(`${rot}: valor inválido (use h:mm, por exemplo 1:30 ou -3:56).`);
  return m;
};
const dtBR = (d) => String(d).slice(0, 10).split('-').reverse().join('/');

// Permissão 'bancohoras': nível 1 = o próprio docente (vê, lança e configura só o seu); nível 3 = coordenação e administração (todos).
const todos = (u) => pode(u, 'bancohoras', 3);
async function pessoa(req, soCoord = false) {
  exigir(req.u, 'bancohoras');
  if (soCoord) exigir(req.u, 'bancohoras', 3);
  const id = Number(req.params.fid) || 0;
  if (!todos(req.u) && id !== req.u.id) throw new Erro('Você só acessa o seu próprio banco de horas.', 403);
  const f = (await D.controlados(req.u.unidade_id, id, req.u))[0];
  if (!f) throw new Erro('Esta pessoa não está no controle de banco de horas desta unidade.', 404);
  return f;
}
/** Se o docente mexeu num mês já conferido, a conferência da coordenação é reaberta. */
async function reabrir(req, f, data) {
  if (todos(req.u)) return;
  await q('DELETE FROM bh_conferencias WHERE funcionario_id=? AND competencia=?', [f.id, String(data).slice(0, 7)]);
}
const normDia = (d) => ({ ...d, data: String(d.data).slice(0, 10), e1: D.hora5(d.e1), s1: D.hora5(d.s1), e2: D.hora5(d.e2), s2: D.hora5(d.s2), par_data: d.par_data ? String(d.par_data).slice(0, 10) : null });

/** Aulas do docente no dia: o que a compensação ou a folga afeta no cronograma. */
async function impacto(un, fid, data) {
  const r = await q(`SELECT a.id, a.periodo, a.horas, a.status, t.codigo turma FROM aulas a JOIN turmas t ON t.id=a.turma_id
    WHERE a.unidade_id=? AND (a.docente_id=? OR a.docente2_id=?) AND a.data=? AND a.status NOT LIKE 'Cancelad%' ORDER BY FIELD(a.periodo,'Manhã','Tarde','Noite'), a.id`, [un, fid, fid, data]);
  return { aulas: r.length, horas: r.reduce((s, x) => s + Number(x.horas), 0), turmas: [...new Set(r.map((x) => x.turma))], periodos: [...new Set(r.map((x) => x.periodo))] };
}

// ================= Meta =================
router.get('/banco-horas/meta', async (req, res) => {
  exigir(req.u, 'bancohoras');
  res.json({ tipos: B.TIPOS, regras: await D.regras(req.u.unidade_id), dias: B.DIAS });
});

// ================= Panorama =================
router.get('/banco-horas', async (req, res) => {
  exigir(req.u, 'bancohoras');
  if (!todos(req.u)) return res.json({ proprio: req.u.id });
  const un = req.u.unidade_id, hoje = hojeLocal(), ym = hoje.slice(0, 7);
  const r = await D.regras(un);
  const lista = await D.controlados(un, null, req.u);
  const docentes = [];
  for (const f of lista) {
    const escala = await D.escalaDe(f.id);
    const e = await D.saldoEstimado(un, f.id, hoje, escala);
    const de = `${ym}-01`;
    const linhas = await q('SELECT * FROM bh_dias WHERE funcionario_id=? AND data BETWEEN ? AND ?', [f.id, de, D.ultimoDiaDoMes(ym)]);
    const cal = await D.calendario(un, f.id, de, hoje);
    const virt = D.virtuais(escala, cal, de, hoje, new Set(linhas.map((x) => String(x.data).slice(0, 10))));
    const mes = linhas.filter((x) => String(x.data).slice(0, 10) <= hoje).reduce((s, x) => s + x.saldo_min, 0) + virt.reduce((s, x) => s + x.saldo_min, 0);
    const recentes = await q('SELECT * FROM bh_dias WHERE funcionario_id=? AND data BETWEEN ? AND ? AND abonado=0', [f.id, D.somaDias(hoje, -60), hoje]);
    const pend = recentes.filter((x) => B.situacaoDia(x.saldo_min, x, { credito: r.credito, debito: r.debito, aviso: r.aviso }).pendente).length;
    const revisar = recentes.filter((x) => x.revisar).length;
    const comp = await um("SELECT COUNT(*) n, SUM(situacao='Solicitada') pedidos FROM bh_compensacoes WHERE funcionario_id=? AND situacao IN ('Solicitada','Autorizada') AND data>=?", [f.id, hoje]);
    const sem_escala = !Object.keys(escala).length;
    const nivel = e.estimado_min <= -r.alertaNeg ? 'danger' : e.estimado_min >= r.alertaPos ? 'warning' : e.estimado_min < 0 ? 'info' : 'success';
    const mesAnt = D.iso(Date.parse(`${ym}-01T00:00:00Z`) - 86400000).slice(0, 7);
    const confAnt = await um('SELECT 1 x FROM bh_conferencias WHERE funcionario_id=? AND competencia=?', [f.id, mesAnt]);
    docentes.push({ conferido_anterior: Boolean(confAnt), mes_anterior: mesAnt, id: f.id, nome: f.nome, matricula: f.matricula, ch_semanal: f.ch_semanal, ...e, mes_min: mes, pendentes: pend, revisar, compensacoes: Number(comp?.n || 0), pedidos: Number(comp?.pedidos || 0), sem_escala, nivel });
  }
  res.json({
    hoje, docentes, regras: r,
    totais: { positivo: docentes.filter((x) => x.estimado_min > 0).reduce((s, x) => s + x.estimado_min, 0), negativo: docentes.filter((x) => x.estimado_min < 0).reduce((s, x) => s + x.estimado_min, 0), pedidos: docentes.reduce((s, x) => s + x.pedidos, 0) },
    fora: await q(`SELECT f.id, f.nome, f.perfil FROM funcionarios f LEFT JOIN bh_config c ON c.funcionario_id=f.id WHERE f.ativo=1 AND f.perfil<>'Administrador'
      AND (f.todas_unidades=1 OR EXISTS (SELECT 1 FROM funcionario_unidade x WHERE x.funcionario_id=f.id AND x.unidade_id=?)) AND COALESCE(c.ativo, f.perfil='Docente')=0 ORDER BY f.nome`, [un]),
  });
});

// ================= Compensações (todas) =================
router.get('/banco-horas/compensacoes', async (req, res) => {
  exigir(req.u, 'bancohoras', 3);
  const un = req.u.unidade_id;
  const abertas = req.query.situacao !== 'todas';
  const r = await q(`SELECT c.*, f.nome FROM bh_compensacoes c JOIN funcionarios f ON f.id=c.funcionario_id
    WHERE c.unidade_id=? ${abertas ? "AND (c.situacao IN ('Solicitada','Autorizada') AND c.data>=CURDATE() - INTERVAL 7 DAY)" : ''} ORDER BY c.data DESC, c.id DESC LIMIT 300`, [un]);
  for (const c of r) { c.data = String(c.data).slice(0, 10); c.impacto = await impacto(un, c.funcionario_id, c.data); }
  res.json(r);
});
router.put('/banco-horas/compensacoes/:id', async (req, res) => {
  exigir(req.u, 'bancohoras', 3);
  const c = await um('SELECT * FROM bh_compensacoes WHERE id=? AND unidade_id=?', [Number(req.params.id) || 0, req.u.unidade_id]);
  if (!c) throw new Erro('Pedido não encontrado.', 404);
  const sit = String(req.body?.situacao || '');
  if (!SITUACOES.includes(sit) || sit === 'Solicitada') throw new Erro('Escolha a decisão: Autorizada, Recusada, Realizada ou Cancelada.');
  const obs = String(req.body?.decisao_obs ?? '').trim().slice(0, 255) || null;
  await q('UPDATE bh_compensacoes SET situacao=?, decisao_obs=?, decidido_por=?, decidido_em=NOW() WHERE id=?', [sit, obs, req.u.id, c.id]);
  const data = String(c.data).slice(0, 10);
  const dia = await um('SELECT id, origem FROM bh_dias WHERE funcionario_id=? AND data=?', [c.funcionario_id, data]);
  if (sit === 'Autorizada' && c.tipo === 'Folga' && req.body?.lancar !== false && !dia) {
    const escala = await D.escalaDe(c.funcionario_id);
    const previsto = B.previstoDaEscala(escala[D.diaSemana(data)]);
    await D.gravarDia(c.unidade_id, c.funcionario_id, data, { tipo: 'Compensação autorizada', previsto_min: previsto, trabalhado_min: 0, ajuste_min: 0, saldo_manual_min: -c.minutos, saldo_min: -c.minutos, abonado: 0, revisar: 0, motivo: `Compensação autorizada${c.motivo ? `: ${c.motivo}` : ''}`.slice(0, 255), origem: 'Compensação' }, req.u.id);
  } else if (['Recusada', 'Cancelada'].includes(sit) && dia?.origem === 'Compensação') await q('DELETE FROM bh_dias WHERE id=?', [dia.id]);
  await auditar(req, 'decidir', 'bh_compensacoes', c.id);
  res.json({ ok: true });
});

// ================= Ficha da pessoa =================
router.get('/banco-horas/:fid', async (req, res) => {
  const f = await pessoa(req);
  const un = req.u.unidade_id, hoje = hojeLocal();
  const escala = await D.escalaDe(f.id);
  const r = await D.regras(un);
  const cfg = await um('SELECT ativo, observacao FROM bh_config WHERE funcionario_id=?', [f.id]);
  const comp = await q('SELECT * FROM bh_compensacoes WHERE funcionario_id=? ORDER BY data DESC, id DESC LIMIT 60', [f.id]);
  for (const c of comp) { c.data = String(c.data).slice(0, 10); if (['Solicitada', 'Autorizada'].includes(c.situacao)) c.impacto = await impacto(un, f.id, c.data); }
  res.json({
    pessoa: f, hoje, config: cfg || { ativo: 1, observacao: null }, escala, sugestao: await D.escalaSugerida(f.id, r.saidaNoite),
    saldo: await D.saldoEstimado(un, f.id, hoje, escala), compensacoes: comp,
  });
});
router.put('/banco-horas/:fid/config', async (req, res) => {
  const f = await pessoa(req, true);
  await q('INSERT INTO bh_config (funcionario_id, ativo, observacao) VALUES (?,?,?) ON DUPLICATE KEY UPDATE ativo=VALUES(ativo), observacao=VALUES(observacao)', [f.id, req.body?.ativo === false ? 0 : 1, String(req.body?.observacao ?? '').slice(0, 255) || null]);
  await auditar(req, 'alterar', 'bh_config', f.id);
  res.json({ ok: true });
});
// Liga o controle para quem não é docente (ou desliga um docente): pessoa -> /banco-horas/:fid/ativar
router.post('/banco-horas/:fid/ativar', async (req, res) => {
  exigir(req.u, 'bancohoras', 3);
  const id = Number(req.params.fid) || 0;
  const f = await um(`SELECT f.id FROM funcionarios f WHERE f.id=? AND f.ativo=1 AND (f.todas_unidades=1 OR EXISTS (SELECT 1 FROM funcionario_unidade x WHERE x.funcionario_id=f.id AND x.unidade_id=?))`, [id, req.u.unidade_id]);
  if (!f) throw new Erro('Pessoa não encontrada nesta unidade.', 404);
  await q('INSERT INTO bh_config (funcionario_id, ativo) VALUES (?,1) ON DUPLICATE KEY UPDATE ativo=1', [id]);
  await auditar(req, 'ativar', 'bh_config', id);
  res.json({ ok: true });
});

// ----- Escala de referência -----
router.put('/banco-horas/:fid/escala', async (req, res) => {
  const f = await pessoa(req);
  const dias = Array.isArray(req.body?.dias) ? req.body.dias : [];
  for (const d of dias) {
    const dia = Number(d.dia);
    if (!Number.isInteger(dia) || dia < 1 || dia > 6) throw new Erro('Dia da semana inválido.');
    const v = ['e1', 's1', 'e2', 's2'].map((k) => hora(d[k], `${B.DIAS[dia]} (${k})`));
    const t = v.map(B.minutos);
    if (t[0] !== null && t[1] !== null && t[1] <= t[0]) throw new Erro(`${B.DIAS[dia]}: a saída da 1ª parte deve ser depois da entrada.`);
    if (t[2] !== null && t[3] !== null && t[3] <= t[2]) throw new Erro(`${B.DIAS[dia]}: a saída da 2ª parte deve ser depois da entrada.`);
    if (t[1] !== null && t[2] !== null && t[2] < t[1]) throw new Erro(`${B.DIAS[dia]}: a 2ª parte começa antes do fim da 1ª.`);
    if (t.every((x) => x === null)) await q('DELETE FROM bh_escala WHERE funcionario_id=? AND dia=?', [f.id, dia]);
    else await q('INSERT INTO bh_escala (funcionario_id, dia, e1, s1, e2, s2) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE e1=VALUES(e1), s1=VALUES(s1), e2=VALUES(e2), s2=VALUES(s2)', [f.id, dia, ...v]);
  }
  let recalculados = 0;
  const desde = req.body?.recalcular_desde;
  if (desde) { if (!dataValida(desde)) throw new Erro('Data de recálculo inválida.'); recalculados = await D.recalcular(req.u.unidade_id, f.id, desde, await D.escalaDe(f.id)); }
  await auditar(req, 'alterar', 'bh_escala', f.id);
  res.json({ ok: true, recalculados });
});

// ----- Saldos oficiais do RH -----
router.get('/banco-horas/:fid/saldos-rh', async (req, res) => {
  const f = await pessoa(req);
  const un = req.u.unidade_id;
  const lista = await q('SELECT competencia, saldo_min, observacao, registrado_em FROM bh_saldos_rh WHERE funcionario_id=? ORDER BY competencia DESC', [f.id]);
  const escala = await D.escalaDe(f.id);
  const porComp = new Map(lista.map((x) => [x.competencia, x]));
  const mesAnterior = (c) => { const [a, m] = c.split('-').map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`; };
  for (const x of lista) {
    const de = `${x.competencia}-01`, ate = D.ultimoDiaDoMes(x.competencia);
    const linhas = await q('SELECT data, saldo_min FROM bh_dias WHERE funcionario_id=? AND data BETWEEN ? AND ?', [f.id, de, ate]);
    const cal = await D.calendario(un, f.id, de, ate);
    x.nosso_mes_min = linhas.reduce((s, l) => s + l.saldo_min, 0) + D.virtuais(escala, cal, de, ate, new Set(linhas.map((l) => String(l.data).slice(0, 10)))).reduce((s, l) => s + l.saldo_min, 0);
    const ant = porComp.get(mesAnterior(x.competencia));
    x.rh_variacao_min = ant ? x.saldo_min - ant.saldo_min : null;
    x.diferenca_min = ant ? x.nosso_mes_min - x.rh_variacao_min : null;
    x.registrado_em = String(x.registrado_em).slice(0, 16);
  }
  res.json(lista);
});
router.put('/banco-horas/:fid/saldos-rh/:comp', async (req, res) => {
  const f = await pessoa(req);
  if (!D.ehMes(req.params.comp)) throw new Erro('Competência inválida (use AAAA-MM).');
  const saldo = duracao(req.body?.saldo, 'o saldo oficial do RH', true);
  await q(`INSERT INTO bh_saldos_rh (unidade_id, funcionario_id, competencia, saldo_min, observacao, registrado_por) VALUES (?,?,?,?,?,?)
    ON DUPLICATE KEY UPDATE saldo_min=VALUES(saldo_min), observacao=VALUES(observacao), registrado_por=VALUES(registrado_por), registrado_em=NOW()`,
  [req.u.unidade_id, f.id, req.params.comp, saldo, String(req.body?.observacao ?? '').trim().slice(0, 255) || null, req.u.id]);
  await auditar(req, 'alterar', 'bh_saldos_rh', f.id);
  res.json({ ok: true });
});
router.delete('/banco-horas/:fid/saldos-rh/:comp', async (req, res) => {
  const f = await pessoa(req);
  await q('DELETE FROM bh_saldos_rh WHERE funcionario_id=? AND competencia=?', [f.id, req.params.comp]);
  await auditar(req, 'excluir', 'bh_saldos_rh', f.id);
  res.json({ ok: true });
});

// ----- Mês -----
router.get('/banco-horas/:fid/mes/:ym', async (req, res) => {
  const f = await pessoa(req);
  const ym = req.params.ym;
  if (!D.ehMes(ym)) throw new Erro('Mês inválido (use AAAA-MM).');
  const un = req.u.unidade_id, de = `${ym}-01`, ate = D.ultimoDiaDoMes(ym), hoje = hojeLocal();
  const r = await D.regras(un);
  const escala = await D.escalaDe(f.id);
  const rows = new Map((await q('SELECT * FROM bh_dias WHERE funcionario_id=? AND data BETWEEN ? AND ?', [f.id, de, ate])).map((x) => [String(x.data).slice(0, 10), normDia(x)]));
  const cal = await D.calendario(un, f.id, de, ate);
  const virt = new Map(D.virtuais(escala, cal, de, ate, new Set(rows.keys())).map((x) => [x.data, x]));
  const rh = await um('SELECT competencia, saldo_min FROM bh_saldos_rh WHERE funcionario_id=? ORDER BY competencia DESC LIMIT 1', [f.id]);
  const fechado = Boolean(rh && rh.competencia >= ym);
  let acum = fechado ? 0 : (await D.saldoEstimado(un, f.id, D.somaDias(de, -1), escala)).estimado_min;
  const inicio = acum;
  const dias = [];
  const res_ = { dias_mes: Number(ate.slice(8)), semanas: new Set(), contrato_min: 0, feriados: { n: 0, min: 0 }, ferias: { n: 0, min: 0 }, emendas: { n: 0, min: 0 }, trabalhado_min: 0, saldo_mes_min: 0, pendentes: 0, revisar: 0 };
  let trocaLiquida = 0, trocas = 0;
  for (let d = de; d <= ate; d = D.somaDias(d, 1)) {
    const dow = D.diaSemana(d);
    res_.semanas.add(Math.floor((Date.parse(`${d}T00:00:00Z`) / 86400000 + 3) / 7));
    const previstoEscala = B.previstoDaEscala(escala[dow]);
    res_.contrato_min += previstoEscala;
    const ev = cal.get(d);
    const row = rows.get(d) || virt.get(d) || null;
    if (!rows.has(d) && ev && previstoEscala) {
      const k = ['Feriado', 'Dia Abonado'].includes(ev.tipo) ? 'feriados' : ev.tipo === 'Férias' ? 'ferias' : 'emendas';
      res_[k].n++; res_[k].min += virt.get(d)?.previsto_min ?? previstoEscala;
    }
    const item = { data: d, dow, previsto_escala_min: previstoEscala, evento: ev || null, linha: row, saldo_min: row ? row.saldo_min : 0, tem: Boolean(row) };
    if (row && !row.virtual) {
      const sit = B.situacaoDia(row.saldo_min, row, { credito: r.credito, debito: r.debito, aviso: r.aviso });
      item.situacao = sit;
      if (sit.pendente) res_.pendentes++;
      if (row.revisar) res_.revisar++;
      if (row.saldo_rh_min !== null && row.saldo_rh_min !== undefined && row.saldo_rh_min !== row.saldo_min) item.diverge_rh = true;
      if (acum < 0 && !row.abonado && row.saldo_min > r.extraMax && !['Hora extra acordada', 'Necessidade da unidade', 'Troca de horário'].includes(row.tipo)) item.acima_extra = true;
      if (row.tipo === 'Troca de horário') { trocas++; trocaLiquida += row.saldo_min; }
      res_.trabalhado_min += row.trabalhado_min;
    }
    if (row) { res_.saldo_mes_min += row.saldo_min; acum += row.saldo_min; }
    item.acumulado_min = acum;
    dias.push(item);
  }
  res_.semanas = res_.semanas.size;
  const a_trabalhar = res_.contrato_min - res_.feriados.min - res_.ferias.min - res_.emendas.min;
  res.json({
    pessoa: f, mes: ym, hoje, fechado, conferencia: (await um('SELECT c.conferido_em, c.observacao, p.nome por FROM bh_conferencias c LEFT JOIN funcionarios p ON p.id=c.conferido_por WHERE c.funcionario_id=? AND c.competencia=?', [f.id, ym])) || null, regras: r, dias, saldo_inicial_min: inicio,
    resumo: { ...res_, a_trabalhar_min: a_trabalhar, trocas, troca_liquida_min: trocaLiquida, saldo_final_min: acum, escala_vazia: !Object.keys(escala).length },
  });
});

// ----- Dia -----
function dadosDia(corpo) {
  const tipo = String(corpo?.tipo || 'Trabalho');
  if (!B.NOMES_TIPOS.includes(tipo)) throw new Erro('Tipo de lançamento inválido.');
  const d = { tipo };
  for (const k of ['e1', 's1', 'e2', 's2']) d[k] = hora(corpo?.[k], { e1: '1ª entrada', s1: '1ª saída', e2: '2ª entrada', s2: '2ª saída' }[k]);
  d.ajuste_min = duracao(corpo?.ajuste, 'o ajuste') ?? 0;
  d.saldo_manual_min = duracao(corpo?.saldo_manual, 'o saldo informado');
  d.saldo_rh_min = duracao(corpo?.saldo_rh, 'o saldo do RH');
  d.abonado = corpo?.abonado === null || corpo?.abonado === undefined || corpo?.abonado === '' ? undefined : (corpo.abonado ? 1 : 0);
  d.motivo = String(corpo?.motivo ?? '').trim().slice(0, 255) || null;
  d.acordado_com = String(corpo?.acordado_com ?? '').trim().slice(0, 120) || null;
  d.par_data = corpo?.par_data ? (dataValida(corpo.par_data) ? corpo.par_data : (() => { throw new Erro('Outro dia da troca: data inválida.'); })()) : null;
  d.turma_id = Number(corpo?.turma_id) > 0 ? Number(corpo.turma_id) : null;
  d.revisar = corpo?.revisar ? 1 : 0;
  if (d.tipo === 'Troca de horário' && !d.par_data) throw new Erro('Troca de horário: informe o outro dia da troca.');
  const marcou = ['e1', 's1', 'e2', 's2'].some((k) => d[k]);
  if (d.e1 && !d.s1 && !d.e2) throw new Erro('Informe também a 1ª saída.');
  if (d.e2 && !d.s2) throw new Erro('Informe também a 2ª saída.');
  if (!B.SEM_TRABALHO.has(tipo) && !marcou && !d.ajuste_min && d.saldo_manual_min === null) throw new Erro('Informe as marcações do ponto, o ajuste ou o saldo do dia; ou escolha o tipo da ocorrência (falta, atestado...).');
  return d;
}
async function salvarDia(req, f, data, d, origem = 'Manual') {
  const un = req.u.unidade_id;
  if (d.turma_id && !await um('SELECT id FROM turmas WHERE id=? AND unidade_id=?', [d.turma_id, un])) throw new Erro('Turma não encontrada nesta unidade.');
  const escala = await D.escalaDe(f.id);
  const ref = escala[D.diaSemana(data)] || null;
  const c = B.calcularDia(d, ref, await D.regras(un));
  await D.gravarDia(un, f.id, data, { ...d, marcas_txt: d.marcas_txt ?? ([d.e1, d.s1, d.e2, d.s2].filter(Boolean).join(' ') || null), previsto_min: c.previsto, trabalhado_min: c.trabalhado, saldo_min: c.saldo, abonado: c.abonado ? 1 : 0, origem }, req.u.id);
  return c;
}
router.put('/banco-horas/:fid/dia/:data', async (req, res) => {
  const f = await pessoa(req);
  if (!dataValida(req.params.data)) throw new Erro('Data inválida.');
  const c = await salvarDia(req, f, req.params.data, dadosDia(req.body));
  await reabrir(req, f, req.params.data);
  await auditar(req, 'alterar', 'bh_dias', f.id);
  res.json({ ok: true, saldo_min: c.saldo, previsto_min: c.previsto, trabalhado_min: c.trabalhado, abonado: c.abonado ? 1 : 0, ajustadas: c.ajustadas });
});
router.delete('/banco-horas/:fid/dia/:data', async (req, res) => {
  const f = await pessoa(req);
  if (!dataValida(req.params.data)) throw new Erro('Data inválida.');
  await q('DELETE FROM bh_dias WHERE funcionario_id=? AND data=?', [f.id, req.params.data]);
  await reabrir(req, f, req.params.data);
  await auditar(req, 'excluir', 'bh_dias', f.id);
  res.json({ ok: true });
});
// Prévia do cálculo (sem gravar), usada no formulário do dia
router.post('/banco-horas/:fid/calcular/:data', async (req, res) => {
  const f = await pessoa(req);
  if (!dataValida(req.params.data)) throw new Erro('Data inválida.');
  const escala = await D.escalaDe(f.id);
  const ref = escala[D.diaSemana(req.params.data)] || null;
  const d = { tipo: String(req.body?.tipo || 'Trabalho') };
  for (const k of ['e1', 's1', 'e2', 's2']) d[k] = B.minutos(req.body?.[k]) === null ? null : B.hhmm(B.minutos(req.body[k]));
  d.ajuste_min = B.lerDuracao(req.body?.ajuste) ?? 0;
  d.saldo_manual_min = B.lerDuracao(req.body?.saldo_manual);
  d.abonado = req.body?.abonado === null || req.body?.abonado === undefined ? undefined : (req.body.abonado ? 1 : 0);
  const r = await D.regras(req.u.unidade_id);
  const c = B.calcularDia(d, ref, r);
  const rows = await um('SELECT SUM(saldo_min) s FROM bh_dias WHERE funcionario_id=? AND data<?', [f.id, req.params.data]);
  res.json({ ...c, referencia: ref, situacao: B.situacaoDia(c.saldo, { abonado: c.abonado, motivo: req.body?.motivo, tipo: d.tipo }, { credito: r.credito, debito: r.debito, aviso: r.aviso }), previsto_escala: B.previstoDaEscala(ref), anterior_min: Number(rows?.s || 0) });
});

// ----- Ocorrência em período (atestado de vários dias, greve, enchente...) -----
router.post('/banco-horas/:fid/periodo', async (req, res) => {
  const f = await pessoa(req);
  const { de, ate } = req.body || {};
  if (!dataValida(de) || !dataValida(ate) || ate < de) throw new Erro('Informe o período (data inicial e final).');
  if (Date.parse(ate) - Date.parse(de) > 120 * 86400000) throw new Erro('O período passa de 120 dias.');
  const tipo = String(req.body?.tipo || '');
  if (!B.SEM_TRABALHO.has(tipo) || tipo === 'Compensação autorizada') throw new Erro('Escolha uma ocorrência: atestado, falta, ocorrência natural, férias, feriado, dia abonado, recesso, dispensa ou emenda.');
  const escala = await D.escalaDe(f.id);
  const existentes = new Set((await q('SELECT data FROM bh_dias WHERE funcionario_id=? AND data BETWEEN ? AND ?', [f.id, de, ate])).map((x) => String(x.data).slice(0, 10)));
  const motivo = String(req.body?.motivo ?? '').trim().slice(0, 255) || null;
  let criados = 0, ignorados = 0;
  for (let d = de; d <= ate; d = D.somaDias(d, 1)) {
    if (!B.previstoDaEscala(escala[D.diaSemana(d)])) continue; // só dias de escala
    if (existentes.has(d)) { ignorados++; continue; }
    await salvarDia(req, f, d, { tipo, abonado: req.body?.abonado === undefined || req.body?.abonado === null ? undefined : (req.body.abonado ? 1 : 0), motivo, ajuste_min: 0, saldo_manual_min: null, revisar: 0 });
    criados++;
  }
  await reabrir(req, f, de); if (ate.slice(0, 7) !== de.slice(0, 7)) await reabrir(req, f, ate);
  await auditar(req, 'criar', 'bh_dias', f.id);
  res.json({ criados, ignorados });
});

// ----- Importar a Justificativa de Ponto (texto copiado do PDF) -----
router.post('/banco-horas/:fid/importar', async (req, res) => {
  const f = await pessoa(req);
  const texto = String(req.body?.texto || '');
  if (texto.length > 200000) throw new Erro('O texto passa de 200 mil caracteres.');
  const lidos = B.lerJustificativa(texto);
  if (!lidos.length) throw new Erro('Não encontrei dias no texto. Abra a Justificativa de Ponto (PDF), selecione tudo (Ctrl+A), copie (Ctrl+C) e cole aqui.');
  const un = req.u.unidade_id;
  const escala = await D.escalaDe(f.id);
  const r = await D.regras(un);
  const gravar = req.body?.gravar === true;
  const sobrescrever = req.body?.sobrescrever === true;
  const existentes = new Map((await q('SELECT data, origem FROM bh_dias WHERE funcionario_id=? AND data BETWEEN ? AND ?', [f.id, lidos.map((x) => x.data).sort()[0], lidos.map((x) => x.data).sort().pop()])).map((x) => [String(x.data).slice(0, 10), x.origem]));
  const itens = [];
  for (const l of lidos) {
    const ref = escala[D.diaSemana(l.data)] || null;
    const previsto = B.previstoDaEscala(ref);
    if ((l.tipo === 'Férias' || l.tipo === 'Feriado') && !previsto) continue;
    const base = { tipo: l.tipo, e1: l.e1, s1: l.s1, e2: l.e2, s2: l.s2, abonado: l.abonado, ajuste_min: 0, saldo_manual_min: null };
    const temPar = Boolean(l.e1 && l.s1);
    let c = B.calcularDia(base, ref, r), manual = null, revisar = l.revisar, obs = l.obs;
    if (!temPar && !['Férias', 'Feriado', 'Falta'].includes(l.tipo) && l.saldo_rh_min !== null) { manual = l.saldo_rh_min; c = B.calcularDia({ ...base, saldo_manual_min: manual }, ref, r); revisar = 1; obs = obs || 'Sem marcações completas: usei o saldo do RH. Confira.'; }
    const diverge = l.saldo_rh_min !== null && c.saldo !== l.saldo_rh_min && !manual;
    if (diverge) { revisar = 1; obs = `${obs ? `${obs} ` : ''}Meu cálculo (${B.hm(c.saldo)}) difere do RH (${B.hm(l.saldo_rh_min)}).`.trim(); }
    if (!ref && !manual && !['Férias', 'Feriado'].includes(l.tipo) && temPar) obs = `${obs ? `${obs} ` : ''}Dia sem escala cadastrada: todo o tempo vira crédito.`.trim();
    const exist = existentes.get(l.data);
    const acao = exist ? (exist === 'Manual' && !sobrescrever ? 'Mantido (lançado à mão)' : 'Atualiza') : 'Novo';
    itens.push({ data: l.data, dow: l.dow, marcas: l.marcas_txt, tipo: l.tipo, motivo: l.motivo, saldo_rh_min: l.saldo_rh_min, saldo_min: c.saldo, previsto_min: c.previsto, revisar, obs, acao, justificar: l.justificar });
    if (gravar && !acao.startsWith('Mantido')) {
      await D.gravarDia(un, f.id, l.data, { tipo: l.tipo, e1: l.e1, s1: l.s1, e2: l.e2, s2: l.s2, marcas_txt: l.marcas_txt.slice(0, 120) || null, previsto_min: c.previsto, trabalhado_min: c.trabalhado, ajuste_min: 0, saldo_rh_min: l.saldo_rh_min, saldo_manual_min: manual, saldo_min: c.saldo, abonado: c.abonado ? 1 : 0, revisar, motivo: l.motivo || null, origem: 'Justificativa' }, req.u.id);
    }
  }
  if (gravar) { for (const m of new Set(itens.map((x) => x.data.slice(0, 7)))) await reabrir(req, f, m); await auditar(req, 'importar', 'bh_dias', f.id); }
  res.json({ gravado: gravar, total: itens.length, novos: itens.filter((x) => x.acao === 'Novo').length, atualizados: itens.filter((x) => x.acao === 'Atualiza').length, mantidos: itens.filter((x) => x.acao.startsWith('Mantido')).length, revisar: itens.filter((x) => x.revisar).length, itens });
});


// ----- Conferência do mês pela coordenação (se o docente mexer depois, a conferência é reaberta) -----
router.put('/banco-horas/:fid/conferencia/:ym', async (req, res) => {
  const f = await pessoa(req, true);
  if (!D.ehMes(req.params.ym)) throw new Erro('Mês inválido.');
  await q(`INSERT INTO bh_conferencias (unidade_id, funcionario_id, competencia, conferido_por, observacao) VALUES (?,?,?,?,?)
    ON DUPLICATE KEY UPDATE conferido_por=VALUES(conferido_por), conferido_em=NOW(), observacao=VALUES(observacao)`, [req.u.unidade_id, f.id, req.params.ym, req.u.id, String(req.body?.observacao ?? '').trim().slice(0, 255) || null]);
  await auditar(req, 'conferir', 'bh_conferencias', f.id);
  res.json({ ok: true });
});
router.delete('/banco-horas/:fid/conferencia/:ym', async (req, res) => {
  const f = await pessoa(req, true);
  await q('DELETE FROM bh_conferencias WHERE funcionario_id=? AND competencia=?', [f.id, req.params.ym]);
  await auditar(req, 'excluir', 'bh_conferencias', f.id);
  res.json({ ok: true });
});

// ----- Cartas (crédito, débito e compensação) -----
router.get('/banco-horas/:fid/carta', async (req, res) => {
  const f = await pessoa(req);
  const tipo = ['credito', 'debito', 'compensacao'].includes(req.query.tipo) ? req.query.tipo : null;
  if (!tipo || !D.ehMes(req.query.mes)) throw new Erro('Informe o tipo da carta e o mês.');
  const un = req.u.unidade_id, de = `${req.query.mes}-01`, ate = D.ultimoDiaDoMes(req.query.mes);
  const r = await D.regras(un);
  const limpa = (m) => String(m || '').replace(/^compensa[cç][aã]o\s*\/?\s*/i, '').trim();
  let itens, revisarFora = 0;
  if (tipo === 'compensacao') {
    itens = (await q("SELECT data, minutos, motivo, tipo FROM bh_compensacoes WHERE funcionario_id=? AND data BETWEEN ? AND ? AND situacao IN ('Solicitada','Autorizada','Realizada') ORDER BY data", [f.id, de, ate]))
      .map((x) => ({ data: String(x.data).slice(0, 10), minutos: x.minutos, texto: `${dtBR(x.data)} – ${B.hmCarta(x.minutos)}${x.tipo === 'Horas a mais' ? ' (horas a mais para quitar débito)' : ''}`, motivo: x.motivo || '' }));
  } else {
    const linhas = await q('SELECT * FROM bh_dias WHERE funcionario_id=? AND data BETWEEN ? AND ? ORDER BY data', [f.id, de, ate]);
    revisarFora = linhas.filter((x) => x.revisar && !x.abonado).length;
    itens = linhas.filter((x) => !x.revisar).map((x) => ({ x, s: B.situacaoDia(x.saldo_min, x, { credito: r.credito, debito: r.debito, aviso: r.aviso }) })).filter((y) => y.s.carta === tipo)
      .map(({ x }) => {
        const m = limpa(x.motivo);
        return { data: String(x.data).slice(0, 10), minutos: Math.abs(x.saldo_min), texto: `${dtBR(x.data)} – ${B.hmCarta(x.saldo_min)}${m ? ` (${m})` : ''}`, motivo: m };
      });
  }
  res.json({ tipo, mes: req.query.mes, nome: f.nome, matricula: f.matricula, unidade: req.u.unidade_nome, itens, revisar_fora: revisarFora, total_min: itens.reduce((s, x) => s + x.minutos, 0) });
});

// ----- Compensações da pessoa -----
router.post('/banco-horas/:fid/compensacoes', async (req, res) => {
  const f = await pessoa(req);
  const data = req.body?.data;
  if (!dataValida(data)) throw new Erro('Informe a data da compensação.');
  const minutos = Math.abs(duracao(req.body?.horas, 'as horas', true));
  if (!minutos || minutos > 12 * 60) throw new Erro('As horas devem estar entre 0:01 e 12:00 por dia.');
  const tipo = req.body?.tipo === 'Horas a mais' ? 'Horas a mais' : 'Folga';
  const motivo = String(req.body?.motivo ?? '').trim().slice(0, 255) || null;
  const r = await q('INSERT INTO bh_compensacoes (unidade_id, funcionario_id, data, minutos, tipo, motivo, solicitado_por) VALUES (?,?,?,?,?,?,?)', [req.u.unidade_id, f.id, data, minutos, tipo, motivo, req.u.id]);
  await auditar(req, 'criar', 'bh_compensacoes', r.insertId);
  res.status(201).json({ id: r.insertId, impacto: await impacto(req.u.unidade_id, f.id, data) });
});

module.exports = { router, impacto };
