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
module.exports = { resumoAno, intervalo, previsaoTermino, PERIODOS, MESES };
