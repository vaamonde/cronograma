const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const PERIODOS = ['Manhã', 'Tarde', 'Noite', 'Sábado'];
const SEMANAS_NORMAIS = 5;
const iso = (d) => d.toISOString().slice(0, 10);

/**
 * Resumo mensal do ano letivo.
 * feriados: [{ data:'AAAA-MM-DD', periodos:'Manhã,Tarde' }]
 * Úteis = segunda a sexta sem bloqueio no período. Sábado é contado à parte.
 * Semanas = semanas (segunda a domingo) tocadas pelo mês, como na planilha de planejamento. Mais de 5 = mês atípico.
 */
function resumoAno(ano, feriados = []) {
  const bloqueio = new Map();
  for (const f of feriados) {
    const set = bloqueio.get(f.data) || new Set();
    String(f.periodos).split(',').forEach((p) => set.add(p));
    bloqueio.set(f.data, set);
  }
  return MESES.map((nome, m) => {
    const inicio = new Date(Date.UTC(ano, m, 1));
    const fim = new Date(Date.UTC(ano, m + 1, 0));
    const r = {
      mes: m + 1, nome, abreviado: nome.slice(0, 3), inicio: iso(inicio), fim: iso(fim),
      totalDias: fim.getUTCDate(), diasSemana: 0, semanas: 0,
      uteis: { 'Manhã': 0, 'Tarde': 0, 'Noite': 0, 'Sábado': 0 },
    };
    const semanas = new Set();
    for (let d = 1; d <= r.totalDias; d++) {
      const dia = new Date(Date.UTC(ano, m, d));
      const s = dia.getUTCDay();
      semanas.add(Math.floor((dia.getTime() / 86400000 + 3) / 7));
      const b = bloqueio.get(iso(dia));
      if (s >= 1 && s <= 5) {
        r.diasSemana++;
        for (const p of ['Manhã', 'Tarde', 'Noite']) if (!b?.has(p)) r.uteis[p]++;
      } else if (s === 6 && !b?.has('Sábado')) r.uteis['Sábado']++;
    }
    r.semanas = semanas.size;
    r.atipico = r.semanas > SEMANAS_NORMAIS; // 6 semanas: o mês começa no fim de uma semana e termina no começo de outra
    return r;
  });
}

// Datas entre início e fim (inclusive), filtrando os dias da semana (0=Dom ... 6=Sáb)
function intervalo(inicio, fim, diasSemana) {
  const out = [];
  for (let t = Date.parse(inicio); t <= Date.parse(fim); t += 86400000) {
    const d = new Date(t);
    if (diasSemana.includes(d.getUTCDay())) out.push(iso(d));
  }
  return out;
}

const NOMES_DIA = { Domingo: 0, Segunda: 1, Terça: 2, Quarta: 3, Quinta: 4, Sexta: 5, Sábado: 6 };
/**
 * Previsão de término: percorre os dias de aula da turma a partir do início, pulando os dias sem aula.
 * feriados: [{ data, periodos }] já filtrados (da unidade e da própria turma).
 * Retorna { termino, dias_letivos, dias_bloqueados } ou null se faltar dado. É sempre uma previsão:
 * muda conforme novos dias sem aula são lançados.
 */
function previsaoTermino({ inicio, diasSemana, periodo, totalDias, feriados = [] }) {
  const dias = String(diasSemana || '').split(',').map((d) => NOMES_DIA[d]).filter((d) => d !== undefined);
  if (!inicio || !dias.length || !(totalDias > 0)) return null;
  const bloqueio = new Map();
  for (const f of feriados) bloqueio.set(f.data, new Set([...(bloqueio.get(f.data) || []), ...String(f.periodos).split(',')]));
  let restante = totalDias, bloqueados = 0, ultimo = null;
  for (let t = Date.parse(inicio), n = 0; restante > 0 && n < 3000; t += 86400000, n++) {
    const d = new Date(t);
    if (!dias.includes(d.getUTCDay())) continue;
    const b = bloqueio.get(iso(d));
    if (b?.has(d.getUTCDay() === 6 ? 'Sábado' : periodo)) { bloqueados++; continue; }
    restante--; ultimo = iso(d);
  }
  return restante > 0 ? null : { termino: ultimo, dias_letivos: totalDias, dias_bloqueados: bloqueados };
}

// Semana ISO 8601 (segunda a domingo; semana 1 = a que tem a primeira quinta-feira do ano)
function semanaIso(d) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7) + 3);
  const prim = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((t - prim) / 86400000 - 3 + ((prim.getUTCDay() + 6) % 7)) / 7);
}
const NOMES_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const HORAS_PADRAO = { 'Manhã': 4, 'Tarde': 4, 'Noite': 3.5, 'Sábado': 4 };

/**
 * Quadro-resumo de um mês: mostra como se chegou nos números de resumoAno (auditoria e planejamento).
 * Semanas = segunda a domingo; a primeira e a última podem estar cortadas pelo mês.
 * feriados: [{ data, tipo, descricao, periodos }] (Feriado, Emenda e Recesso da unidade).
 */
function detalheMes(ano, mes, feriados = [], horasPadrao = HORAS_PADRAO) {
  const doDia = new Map();
  for (const f of feriados) { const l = doDia.get(f.data) || []; l.push(f); doDia.set(f.data, l); }
  const totalDias = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const semanas = [];
  const dias = [];
  const uteis = { 'Manhã': 0, 'Tarde': 0, 'Noite': 0, 'Sábado': 0 };
  let diasSemana = 0, sabados = 0;
  for (let d = 1; d <= totalDias; d++) {
    const dia = new Date(Date.UTC(ano, mes - 1, d));
    const dow = dia.getUTCDay();
    const data = iso(dia);
    let sem = semanas[semanas.length - 1];
    if (!sem || dow === 1) {
      sem = { numero: semanaIso(dia), de: data, ate: data, dias: 0, diasSemana: 0, sabados: 0, uteis: { 'Manhã': 0, 'Tarde': 0, 'Noite': 0, 'Sábado': 0 }, bloqueios: [] };
      semanas.push(sem);
    }
    sem.ate = data; sem.dias++;
    const evs = doDia.get(data) || [];
    const bloq = new Set(evs.flatMap((e) => String(e.periodos).split(',')));
    if (evs.length) {
      const util = dow >= 1 && dow <= 5;
      dias.push({ data, dia_semana: NOMES_SEMANA[dow], eventos: evs.map((e) => ({ tipo: e.tipo, descricao: e.descricao })), periodos: [...bloq].filter((p) => PERIODOS.includes(p)),
        efeito: util ? 'tira aula dos períodos marcados' : dow === 6 ? (bloq.has('Sábado') ? 'tira o sábado' : 'sem efeito (sábado sem aula marcado)') : 'sem efeito (domingo)' });
      sem.bloqueios.push(data);
    }
    if (dow >= 1 && dow <= 5) {
      diasSemana++; sem.diasSemana++;
      for (const p of ['Manhã', 'Tarde', 'Noite']) if (!bloq.has(p)) { uteis[p]++; sem.uteis[p]++; }
    } else if (dow === 6) {
      sabados++; sem.sabados++;
      if (!bloq.has('Sábado')) { uteis['Sábado']++; sem.uteis['Sábado']++; }
    }
  }
  const bloqueados = { 'Manhã': diasSemana - uteis['Manhã'], 'Tarde': diasSemana - uteis['Tarde'], 'Noite': diasSemana - uteis['Noite'], 'Sábado': sabados - uteis['Sábado'] };
  const horas = Object.fromEntries(Object.entries(uteis).map(([p, n]) => [p, n * horasPadrao[p]]));
  const alertas = [];
  if (semanas.length > SEMANAS_NORMAIS) alertas.push({ nivel: 'warning', texto: `Mês atípico: toca ${semanas.length} semanas (o padrão do planejamento é ${SEMANAS_NORMAIS}). Confira a distribuição das aulas.` });
  for (const sm of semanas) {
    if (sm.diasSemana >= 3) {
      for (const p of ['Manhã', 'Tarde', 'Noite']) if (sm.uteis[p] === 0) alertas.push({ nivel: 'danger', texto: `Semana ${sm.numero}: nenhum dia de aula no período da ${p === 'Noite' ? 'noite' : p.toLowerCase()}.` });
    }
  }
  const parciais = dias.filter((x) => x.periodos.length && x.periodos.length < 3 && !x.periodos.includes('Sábado'));
  for (const x of parciais) alertas.push({ nivel: 'info', texto: `Dia parcial: ${x.data.slice(8)}/${x.data.slice(5, 7)} (${x.dia_semana}) sem aula só em ${x.periodos.join(' e ')}. Os outros períodos funcionam normalmente.` });
  const semEfeito = dias.filter((x) => x.efeito.startsWith('sem efeito'));
  for (const x of semEfeito) alertas.push({ nivel: 'info', texto: `${x.data.slice(8)}/${x.data.slice(5, 7)} (${x.dia_semana}) está lançado como ${x.eventos[0].tipo.toLowerCase()}, mas cai em ${x.dia_semana} e não reduz os dias de aula.` });
  return { ano, mes, nome: MESES[mes - 1], totalDias, diasSemana, sabados, domingos: totalDias - diasSemana - sabados, uteis, bloqueados, horas, horas_padrao: horasPadrao, semanas, dias, atipico: semanas.length > SEMANAS_NORMAIS, alertas };
}

module.exports = { resumoAno, detalheMes, semanaIso, intervalo, previsaoTermino, PERIODOS, MESES };
