// Regras de escala dos docentes (5x2 flexível) e horários de funcionamento da unidade. Sem acesso ao banco.
// 5x2: no máximo 5 dias trabalhados por semana (dois de descanso), com horários livres em cada dia,
// desde que haja pelo menos 11 horas entre a saída de um dia e a entrada do dia seguinte (CLT, art. 66).
const INTERVALO_MIN_H = 11;      // descanso mínimo entre jornadas
const HORAS_PERIODO = 4;         // cada período completo (manhã, tarde ou noite) vale 4 h de trabalho; a noite tem 3,5 h em sala e também vale 4 h
const JORNADA_MAX_H = 10;        // horas líquidas por dia
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

// Horários padrão (a unidade pode alterar em Unidades > Horários de funcionamento)
const PADRAO = [
  ['Semana', 'Funcionamento', 1, '08:00', '22:30'], ['Semana', 'Manhã', 1, '08:00', '12:00'], ['Semana', 'Tarde', 1, '13:30', '17:30'], ['Semana', 'Noite', 1, '19:00', '22:30'],
  ['Sábado', 'Funcionamento', 1, '08:00', '12:00'], ['Sábado', 'Manhã', 1, '08:00', '12:00'], ['Sábado', 'Tarde', 0, '13:30', '17:30'],
].map(([grupo, periodo, ativo, inicio, fim]) => ({ grupo, periodo, ativo, inicio, fim }));

const minutos = (t) => {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(t ?? '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2]);
};
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const norm = (t) => { const m = minutos(t); return m === null ? null : hhmm(m); };
const arred = (n) => Math.round(n * 100) / 100;

/** Janelas (em minutos) dos períodos ofertados no dia da semana (1..6), conforme os horários da unidade ou o padrão. */
function janelasDoDia(horarios, dia) {
  const grupo = dia === 6 ? 'Sábado' : 'Semana';
  return (horarios || PADRAO).filter((x) => x.grupo === grupo && x.periodo !== 'Funcionamento' && Number(x.ativo))
    .map((x) => ({ periodo: x.periodo, i: minutos(x.inicio), e: minutos(x.fim) })).filter((x) => x.i !== null && x.e !== null);
}

/**
 * Horas de trabalho do dia: cada período completo dentro da jornada vale 4 h (manhã+tarde = 8 h; tarde+noite = 8 h;
 * um período = 4 h). O almoço/janta de 1 h já está dentro dessa conta. Sem período completo, vale o tempo corrido.
 */
function horasLiquidas(entrada, saida, janelas = janelasDoDia(null, 1)) {
  const a = minutos(entrada), b = minutos(saida);
  if (a === null || b === null || b <= a) return 0;
  const n = janelas.filter((j) => a <= j.i && b >= j.e).length;
  return n ? n * HORAS_PERIODO : arred((b - a) / 60);
}

/** Mescla o que está gravado com o padrão: devolve sempre os 7 registros de horário da unidade. */
function mesclarHorarios(gravados = []) {
  return PADRAO.map((p) => {
    const g = gravados.find((x) => x.grupo === p.grupo && x.periodo === p.periodo);
    return g ? { grupo: p.grupo, periodo: p.periodo, ativo: Number(g.ativo) ? 1 : 0, inicio: norm(g.inicio), fim: norm(g.fim) } : { ...p };
  });
}

/** Valida os horários da unidade (lista no formato de mesclarHorarios). Retorna lista de erros. */
function validarHorarios(lista) {
  const erros = [];
  for (const grupo of ['Semana', 'Sábado']) {
    const rot = grupo === 'Semana' ? 'Segunda a sexta' : 'Sábado';
    const f = lista.find((x) => x.grupo === grupo && x.periodo === 'Funcionamento');
    const fi = minutos(f?.inicio), ff = minutos(f?.fim);
    if (fi === null || ff === null || ff <= fi) { erros.push(`${rot}: informe abertura e fechamento da unidade (fechamento depois da abertura).`); continue; }
    const ativos = [];
    for (const p of lista.filter((x) => x.grupo === grupo && x.periodo !== 'Funcionamento' && Number(x.ativo))) {
      const i = minutos(p.inicio), e = minutos(p.fim);
      if (i === null || e === null || e <= i) { erros.push(`${rot}, ${p.periodo}: horário inválido (o fim deve ser depois do início).`); continue; }
      if (i < fi || e > ff) erros.push(`${rot}, ${p.periodo} (${p.inicio} às ${p.fim}) fica fora do funcionamento da unidade (${f.inicio} às ${f.fim}).`);
      ativos.push({ periodo: p.periodo, i, e });
    }
    ativos.sort((x, y) => x.i - y.i);
    for (let k = 1; k < ativos.length; k++) if (ativos[k].i < ativos[k - 1].e) erros.push(`${rot}: ${ativos[k - 1].periodo} e ${ativos[k].periodo} se sobrepõem.`);
  }
  return erros;
}

/** Janela (em minutos) de um período de aula num dia da semana (1..6), conforme os horários da unidade; null se não ativo. */
function janelaPeriodo(horarios, dia, periodo) {
  const grupo = dia === 6 ? 'Sábado' : 'Semana';
  const nome = periodo === 'Sábado' ? 'Manhã' : periodo;
  const p = horarios.find((x) => x.grupo === grupo && x.periodo === nome);
  if (!p) return null;
  const i = minutos(p.inicio), e = minutos(p.fim);
  return i === null || e === null ? null : { inicio: i, fim: e, ativo: Boolean(Number(p.ativo)) };
}

/**
 * Valida a escala semanal. escala: { 1: {entrada, saida}, ... 6: ... } (dias em branco = folga).
 * horarios (opcional): horários da unidade, para exigir que a jornada caiba no funcionamento.
 * Retorna { itens: [{ dia, entrada, saida, horas }], erros: [] }.
 */
function validarEscala(escala = {}, horarios = null) {
  const erros = [], itens = [];
  for (const dia of [1, 2, 3, 4, 5, 6]) {
    const e = escala[dia] || escala[String(dia)] || {};
    const ent = String(e.entrada ?? '').trim(), sai = String(e.saida ?? '').trim();
    if (!ent && !sai) continue;
    const nome = DIAS[dia];
    const a = minutos(ent), b = minutos(sai);
    if (a === null || b === null) { erros.push(`${nome}: informe entrada e saída no formato HH:MM.`); continue; }
    if (b <= a) { erros.push(`${nome}: a saída deve ser depois da entrada.`); continue; }
    const horas = horasLiquidas(ent, sai, janelasDoDia(horarios, dia));
    if (horas > JORNADA_MAX_H) erros.push(`${nome}: jornada de ${String(horas).replace('.', ',')} h passa do máximo de ${JORNADA_MAX_H} h por dia.`);
    if (horarios) {
      const f = horarios.find((x) => x.grupo === (dia === 6 ? 'Sábado' : 'Semana') && x.periodo === 'Funcionamento');
      const fi = minutos(f?.inicio), ff = minutos(f?.fim);
      if (fi !== null && ff !== null && (a < fi || b > ff)) erros.push(`${nome}: ${hhmm(a)} às ${hhmm(b)} fica fora do funcionamento da unidade (${f.inicio} às ${f.fim}).`);
    }
    itens.push({ dia, entrada: hhmm(a), saida: hhmm(b), horas });
  }
  if (itens.length > 5) erros.push(`Escala 5x2: são ${itens.length} dias trabalhados; o máximo é 5, com 2 dias de descanso por semana.`);
  for (let k = 1; k < itens.length; k++) {
    const x = itens[k - 1], y = itens[k];
    if (y.dia !== x.dia + 1) continue;
    const descanso = (24 * 60 - minutos(x.saida) + minutos(y.entrada)) / 60;
    if (descanso < INTERVALO_MIN_H) erros.push(`${DIAS[x.dia]} (saída ${x.saida}) e ${DIAS[y.dia]} (entrada ${y.entrada}): só ${String(arred(descanso)).replace('.', ',')} h de descanso; o mínimo é ${INTERVALO_MIN_H} h entre uma jornada e a seguinte.`);
  }
  return { itens, erros };
}

/** Soma n meses a uma data AAAA-MM-DD (fim de mês é respeitado). */
function somarMeses(data, n) {
  const [a, m, d] = String(data).split('-').map(Number);
  const t = new Date(Date.UTC(a, m - 1 + n, 1));
  const ultimo = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, ultimo));
  return t.toISOString().slice(0, 10);
}
const br = (d) => String(d).split('-').reverse().join('/');

/**
 * Valida um contrato novo/alterado contra os demais do mesmo docente.
 * c: { vinculo: 'CLT'|'PJ'|'PF', inicio, fim, carencia_meses, id? }; outros: contratos já gravados.
 */
function validarContrato(c, outros = []) {
  const erros = [];
  if (!['CLT', 'PJ', 'PF'].includes(c.vinculo)) return ['Escolha o vínculo: CLT, PJ ou PF.'];
  if (!c.inicio) return ['Informe a data de início do contrato.'];
  const determinado = c.vinculo !== 'CLT';
  if (determinado && !c.fim) erros.push('Contrato PJ ou PF precisa de data de término.');
  if (c.fim && c.fim < c.inicio) erros.push('O término não pode ser antes do início.');
  const fimDe = (x) => x.fim || '9999-12-31';
  const lista = outros.filter((x) => x.id !== c.id);
  const sobrepoe = lista.find((x) => x.inicio <= fimDe(c) && fimDe(x) >= c.inicio);
  if (sobrepoe) erros.push(`Este período se sobrepõe ao contrato ${sobrepoe.vinculo} de ${br(sobrepoe.inicio)}${sobrepoe.fim ? ` a ${br(sobrepoe.fim)}` : ' (sem término)'}.`);
  if (determinado) {
    // Carência: depois de um contrato PJ/PF encerrado, só novo PJ/PF após o prazo (virar CLT não exige carência)
    const anteriores = lista.filter((x) => x.fim && x.fim < c.inicio).sort((p, q) => (p.fim < q.fim ? 1 : -1));
    const ultimo = anteriores[0];
    if (ultimo && ultimo.vinculo !== 'CLT') {
      const livre = somarMeses(ultimo.fim, Number(ultimo.carencia_meses) || 0);
      if (c.inicio < livre) erros.push(`Carência: o contrato ${ultimo.vinculo} anterior terminou em ${br(ultimo.fim)} e a carência de ${ultimo.carencia_meses} mês(es) vai até ${br(livre)}. O novo contrato PJ/PF só pode começar a partir dessa data.`);
    }
  }
  return erros;
}

module.exports = { INTERVALO_MIN_H, HORAS_PERIODO, JORNADA_MAX_H, janelasDoDia, DIAS, PADRAO, minutos, hhmm, norm, horasLiquidas, mesclarHorarios, validarHorarios, janelaPeriodo, validarEscala, somarMeses, validarContrato };
