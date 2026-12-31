// Banco de horas dos docentes (v2.10): motor de cálculo SEM acesso ao banco, para ser testado com dados reais.
// Regras tiradas da Justificativa de Ponto do RH (conferidas dia a dia em ago, out e nov/2026):
//  - cada marcação até 5 minutos do horário da escala vale o horário da escala (art. 58, §1º da CLT), desde que a soma dos
//    desvios do dia não passe de 10 minutos; acima disso vale o horário real;
//  - a escala do RH da noite termina às 22:26 (e não 22:30): 18:30 a 22:26 = 3h56, e o dia de 8 h = 7h56;
//  - crédito acima de 30 min no dia e débito acima de 15 min precisam de justificativa (carta).
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const ABREV = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'];

// Tipos de lançamento: abona = o dia não gera débito por padrão (férias, feriado, atestado)
const TIPOS = [
  { nome: 'Trabalho', abona: 0, ajuda: 'Dia normal: vale o que foi marcado no ponto.' },
  { nome: 'Hora extra acordada', abona: 0, ajuda: 'Cobertura de outro docente ou horas a mais, combinadas com a coordenação (informe com quem).' },
  { nome: 'Necessidade da unidade', abona: 0, ajuda: 'Horas a mais pedidas pela unidade (turma, projeto, evento).' },
  { nome: 'Troca de horário', abona: 0, ajuda: 'Muda o dia ou o período da escala. Informe o outro dia: as horas se anulam entre os dois dias.' },
  { nome: 'Compensação autorizada', abona: 0, ajuda: 'Folga usando o saldo positivo, autorizada pela coordenação.' },
  { nome: 'Falta', abona: 0, ajuda: 'Ausência sem abono: vira débito a compensar.' },
  { nome: 'Falta justificada', abona: 0, ajuda: 'Ausência justificada, mas ainda a compensar (marque Abonado se o gerente abonou).' },
  { nome: 'Atestado médico', abona: 1, ajuda: 'Um dia ou vários (use Ocorrência em período). Abonado por padrão.' },
  { nome: 'Ocorrência natural', abona: 0, ajuda: 'Chuva, enchente, greve, falta de transporte: anote o dia e compense depois.' },
  { nome: 'Férias', abona: 1, ajuda: 'Dia de férias: não gera débito.' },
  { nome: 'Feriado', abona: 1, ajuda: 'Feriado: não gera débito.' },
  { nome: 'Dia Abonado', abona: 1, ajuda: 'Dia dado pelo Gerente Geral a todos: sem aula e sem horas a pagar.' },
  { nome: 'Recesso', abona: 0, ajuda: 'Recesso ou ponto facultativo (ex.: Carnaval): sem aula, mas as horas ficam a pagar (débito a compensar).' },
  { nome: 'Dispensa da unidade', abona: 0, ajuda: 'Unidade dispensou o docente (ex.: falta de energia): sem aula, horas a compensar depois, com justificativa.' },
  { nome: 'Emenda de feriado', abona: 0, ajuda: 'Dia emendado: a carga do dia fica devendo e deve ser compensada.' },
  { nome: 'Outro', abona: 0, ajuda: 'Qualquer outra situação (explique no motivo).' },
];
const NOMES_TIPOS = TIPOS.map((t) => t.nome);
// Tipos em que o docente não trabalhou: as marcações são ignoradas
const SEM_TRABALHO = new Set(['Falta', 'Falta justificada', 'Atestado médico', 'Ocorrência natural', 'Férias', 'Feriado', 'Dia Abonado', 'Recesso', 'Dispensa da unidade', 'Emenda de feriado', 'Compensação autorizada']);

const minutos = (t) => {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(t ?? '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2]);
};
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
// 596 -> "9:56"; -236 -> "-3:56" (formato da Justificativa de Ponto)
const hm = (min) => { const n = Math.abs(Math.round(min || 0)); return `${min < 0 ? '-' : ''}${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
// 68 -> "01h08min" (formato das cartas)
const hmCarta = (min) => { const n = Math.abs(Math.round(min || 0)); return `${String(Math.floor(n / 60)).padStart(2, '0')}h${String(n % 60).padStart(2, '0')}min`; };
// "1:30", "-3:56", "+0:45", "90" (minutos) -> minutos
function lerDuracao(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null;
  const s = String(v).trim().replace(',', '.');
  const m = /^([+-]?)(\d{1,3}):(\d{2})$/.exec(s);
  if (m) return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  if (/^[+-]?\d+$/.test(s)) return Number(s);
  return null;
}

/** Previsto do dia (minutos) a partir dos pontos de referência da escala: (s1-e1) + (s2-e2). */
function previstoDaEscala(e) {
  if (!e) return 0;
  const a = minutos(e.e1), b = minutos(e.s1), c = minutos(e.e2), d = minutos(e.s2);
  let t = 0;
  if (a !== null && b !== null && b > a) t += b - a;
  if (c !== null && d !== null && d > c) t += d - c;
  return t;
}

// Janelas de cada período no dia, em minutos (a manhã vai até 14h: Quarta-feira de Cinzas)
const JANELAS = { Manhã: [0, 840], Tarde: [840, 1080], Noite: [1080, 1440] };

/** Quanto da escala do dia cai nos períodos do evento (periodos: 'Manhã,Tarde' ...). Dia todo ou Sábado: previsto inteiro. */
function previstoNoEvento(e, periodos, ini = null, fim = null) {
  const hi = minutos(ini), hf = minutos(fim);
  if (hi !== null || hf !== null) { // horário específico do evento (ex.: até as 14h): só a parte da escala dentro da janela
    if (!e) return 0;
    const a0 = hi ?? 0, b0 = hf ?? 1440;
    return [[minutos(e.e1), minutos(e.s1)], [minutos(e.e2), minutos(e.s2)]].filter(([a, b]) => a !== null && b !== null && b > a)
      .reduce((t, [a, b]) => t + Math.max(0, Math.min(b, b0) - Math.max(a, a0)), 0);
  }
  const ps = String(periodos || '').split(',').filter(Boolean);
  if (!ps.length || ps.includes('Sábado') || ['Manhã', 'Tarde', 'Noite'].every((p) => ps.includes(p))) return previstoDaEscala(e);
  if (!e) return 0;
  const trechos = [[minutos(e.e1), minutos(e.s1)], [minutos(e.e2), minutos(e.s2)]].filter(([a, b]) => a !== null && b !== null && b > a);
  let t = 0;
  for (const [a, b] of trechos) for (const p of ps) { const j = JANELAS[p]; if (j) t += Math.max(0, Math.min(b, j[1]) - Math.max(a, j[0])); }
  return t;
}

/**
 * Sugere os pontos de referência (e1, s1, e2, s2) a partir da entrada e saída da escala do docente.
 * Dia que cobre tarde e noite: 13:30-17:30 e 18:30-22:26; só noite: 18:30-22:26; demais: entrada e saída.
 * saidaNoite = fim da noite no cálculo do RH (22:26).
 */
function sugerirEscala(entrada, saida, saidaNoite = '22:26') {
  const a = minutos(entrada), b = minutos(saida);
  if (a === null || b === null || b <= a) return null;
  const fim = b >= minutos('22:00') ? saidaNoite : hhmm(b);
  if (a <= minutos('14:00') && b >= minutos('22:00')) return { e1: hhmm(a), s1: '17:30', e2: '18:30', s2: fim };
  if (a <= minutos('08:30') && b >= minutos('17:00')) return { e1: hhmm(a), s1: '12:00', e2: '13:30', s2: hhmm(b) };
  return { e1: hhmm(a), s1: fim, e2: null, s2: null };
}

/**
 * Minutos trabalhados nas marcações do dia, com a tolerância de 5 minutos em torno da escala.
 * marcas: { e1, s1, e2, s2 } (HH:MM ou null). ref: pontos de referência do dia ({ e1, s1, e2, s2 }) ou null.
 * Devolve { trabalhado, ajustadas: [{ marca, de, para }] }.
 */
function trabalhadoDasMarcas(marcas, ref, tol = 5, limiteDia = 10) {
  const itens = [['e1', 'e'], ['s1', 's'], ['e2', 'e'], ['s2', 's']].map(([k, tipo]) => ({ k, tipo, v: minutos(marcas?.[k]) }));
  const refs = { e: [], s: [] };
  if (ref) for (const [k, tipo] of [['e1', 'e'], ['s1', 's'], ['e2', 'e'], ['s2', 's']]) { const r = minutos(ref[k]); if (r !== null) refs[tipo].push(r); }
  const cand = [];
  for (const it of itens) {
    if (it.v === null) continue;
    let melhor = null;
    for (const r of refs[it.tipo]) { const d = Math.abs(it.v - r); if (d <= tol && (melhor === null || d < melhor.d)) melhor = { r, d }; }
    if (melhor && melhor.d > 0) cand.push({ k: it.k, de: it.v, para: melhor.r, d: melhor.d });
  }
  const somaDesvios = cand.reduce((s, c) => s + c.d, 0);
  const aplicar = somaDesvios <= limiteDia; // CLT: passou de 10 minutos no dia, conta tudo
  const val = {};
  for (const it of itens) val[it.k] = it.v;
  const ajustadas = [];
  if (aplicar) for (const c of cand) { val[c.k] = c.para; ajustadas.push({ marca: c.k, de: hhmm(c.de), para: hhmm(c.para) }); }
  let t = 0;
  if (val.e1 !== null && val.s1 !== null && val.s1 > val.e1) t += val.s1 - val.e1;
  if (val.e2 !== null && val.s2 !== null && val.s2 > val.e2) t += val.s2 - val.e2;
  return { trabalhado: t, ajustadas };
}

/**
 * Cálculo do dia.
 * d: { tipo, e1, s1, e2, s2, ajuste_min, saldo_manual_min, abonado }
 * ref: pontos de referência da escala do dia (ou null: sem escala = previsto 0)
 * Retorna { previsto, trabalhado, saldo, abonado, ajustadas }.
 */
function calcularDia(d, ref, opc = {}) {
  const tipo = d.tipo || 'Trabalho';
  const abonado = d.abonado === undefined || d.abonado === null ? Boolean(TIPOS.find((t) => t.nome === tipo)?.abona) : Boolean(Number(d.abonado));
  const semTrabalho = SEM_TRABALHO.has(tipo);
  const previsto = previstoDaEscala(ref);
  const r = semTrabalho ? { trabalhado: 0, ajustadas: [] } : trabalhadoDasMarcas(d, ref, opc.tolerancia ?? 5, opc.limiteDia ?? 10);
  const trabalhado = Math.max(0, r.trabalhado + (Number(d.ajuste_min) || 0));
  let saldo = abonado ? trabalhado : trabalhado - previsto;
  const manual = d.saldo_manual_min === null || d.saldo_manual_min === undefined || d.saldo_manual_min === '' ? null : Number(d.saldo_manual_min);
  if (manual !== null && Number.isFinite(manual)) saldo = manual;
  return { previsto, trabalhado, saldo, abonado, ajustadas: r.ajustadas, manual: manual !== null };
}

/** Situação do dia quanto à justificativa exigida pelo RH. */
function situacaoDia(saldo, { abonado, motivo, tipo }, p = { credito: 30, debito: 15, aviso: 25 }) {
  if (abonado) return { pendente: false, aviso: null };
  const texto = String(motivo || '').trim();
  if (saldo > p.credito) return { pendente: !texto, aviso: 'credito', carta: 'credito' };
  if (saldo < -p.debito) return { pendente: !texto && tipo !== 'Compensação autorizada', aviso: 'debito', carta: tipo === 'Compensação autorizada' ? null : 'debito' };
  if (saldo > p.aviso) return { pendente: false, aviso: 'perto-limite' };
  return { pendente: false, aviso: null };
}

// ===== Importação do texto da Justificativa de Ponto (copiado do PDF) =====
const RE_DATA = /^\s*(\d{2})\/(\d{2})\/(\d{2}|\d{4})\s+(SEG|TER|QUA|QUI|SEX|SAB|DOM)\b(.*)$/i;
const RE_HORA = /-?\b\d{1,2}:\d{2}\b/g;
const RE_AVISO = /^(Cr[eé]dito|D[eé]bito|Falta|[IÍ]mpar)\b\s*/i;

/**
 * Lê o texto copiado da Justificativa de Ponto e devolve os dias que têm algo a registrar.
 * Cada dia: { data, dow, marcas_txt, e1..s2, saldo_rh_min, justificar, motivo, tipo, abonado, revisar, obs }.
 * Dias zerados sem marcações (fim de semana, folga) são ignorados; férias e feriados entram como abonados.
 */
function lerJustificativa(texto, anoPadrao) {
  const linhas = String(texto || '').replace(/\r/g, '').split('\n');
  const out = [];
  let pendenteMotivo = '';
  for (const bruto of linhas) {
    const linha = bruto.replace(/\u00a0/g, ' ');
    const m = RE_DATA.exec(linha);
    if (!m) {
      const t = linha.trim();
      if (/^(F[EÉ]RIAS|FERIADO\b.*|ATESTADO.*|AFASTAMENTO.*|LICEN[CÇ]A.*)$/i.test(t)) pendenteMotivo = t;
      continue;
    }
    const ano = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const data = `${ano}-${m[2]}-${m[1]}`;
    const resto = m[5];
    const horas = [...resto.matchAll(RE_HORA)];
    let saldo = null, marcas = [], depois = resto;
    if (horas.length) {
      const ult = horas[horas.length - 1];
      saldo = lerDuracao(ult[0]);
      marcas = horas.slice(0, -1).map((x) => x[0]).filter((x) => !x.startsWith('-'));
      depois = resto.slice(ult.index + ult[0].length);
    }
    let justificar = '', motivo = depois.trim();
    const a = RE_AVISO.exec(motivo);
    if (a) { justificar = a[1].replace(/^cr.dito$/i, 'Crédito').replace(/^d.bito$/i, 'Débito').replace(/^.mpar$/i, 'Ímpar'); motivo = motivo.slice(a[0].length).trim(); }
    if (!motivo && pendenteMotivo) motivo = pendenteMotivo;
    pendenteMotivo = '';
    const ehFerias = /^F[EÉ]RIAS/i.test(motivo), ehFeriado = /^FERIADO/i.test(motivo);
    if (!marcas.length && !ehFerias && !ehFeriado && !justificar && !saldo) continue;
    let tipo = 'Trabalho', abonado = 0;
    if (ehFerias) { tipo = 'Férias'; abonado = 1; } else if (ehFeriado) { tipo = 'Feriado'; abonado = 1; }
    else if (/^falta/i.test(justificar)) tipo = 'Falta';
    else if (/atestado/i.test(motivo)) { tipo = 'Atestado médico'; abonado = 1; }
    else if (/troca de escala|troca de hor/i.test(motivo)) tipo = 'Troca de horário';
    else if (/necessidade unidade|necessidade da unidade/i.test(motivo)) tipo = 'Necessidade da unidade';
    // Pares de marcações: o 2º par que cai dentro do 1º é o intervalo declarado (não desconta); par solto = marcação ímpar
    const t = marcas.map(minutos);
    let e1 = null, s1 = null, e2 = null, s2 = null, revisar = 0, obs = '';
    if (tipo !== 'Férias' && tipo !== 'Feriado' && tipo !== 'Falta') {
      if (t.length === 2) { [e1, s1] = marcas; }
      else if (t.length === 4) {
        if (t[2] >= t[0] && t[3] <= t[1]) { [e1, s1] = marcas; obs = 'Intervalo declarado ignorado.'; } else { [e1, s1, e2, s2] = marcas; }
      } else if (t.length) { revisar = 1; obs = 'Marcações ímpares: confira o ponto.'; }
    }
    if (/^[IÍ]mpar/i.test(justificar)) { revisar = 1; obs = obs || 'O RH acusou marcação ímpar: confira e corrija.'; }
    out.push({ data, dow: ABREV.indexOf(m[4].toUpperCase()), marcas_txt: marcas.join(' '), e1, s1, e2, s2, saldo_rh_min: saldo, justificar, motivo: motivo.slice(0, 255), tipo, abonado, revisar, obs });
  }
  return out;
}

module.exports = { DIAS, ABREV, TIPOS, NOMES_TIPOS, SEM_TRABALHO, minutos, hhmm, hm, hmCarta, lerDuracao, previstoDaEscala, previstoNoEvento, sugerirEscala, trabalhadoDasMarcas, calcularDia, situacaoDia, lerJustificativa };
