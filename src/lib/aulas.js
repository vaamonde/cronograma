// Regras de calendário das aulas (datas, semanas, dias válidos e remanejamento). Sem acesso ao banco.
const NOMES = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const utc = (s) => Date.parse(`${s}T00:00:00Z`);
const dow = (s) => new Date(utc(s)).getUTCDay();
const somar = (s, dias) => iso(utc(s) + dias * 86400000);

// Semana do ano (ISO 8601), como ISOWEEKNUM da planilha
function semanaAno(s) {
  const d = new Date(utc(s));
  const dia = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dia + 3);
  const primeira = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - primeira) / 86400000 - 3 + ((primeira.getUTCDay() + 6) % 7)) / 7);
}
// Semana do mês: semanas de segunda a domingo que tocam o mês, contadas a partir de 1
function semanaMes(s) {
  const d = new Date(utc(s));
  const desloc = (new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).getUTCDay() + 6) % 7;
  return Math.ceil((d.getUTCDate() + desloc) / 7);
}

/** bloqueios: [{ data, periodos, tipo, descricao }] -> consulta se um dia está sem aula para o período */
function indiceBloqueios(lista) {
  const m = new Map();
  for (const f of lista) {
    const e = m.get(f.data) || [];
    e.push(f);
    m.set(f.data, e);
  }
  return (data, periodo) => {
    const chave = dow(data) === 6 ? 'Sábado' : periodo;
    return (m.get(data) || []).find((f) => String(f.periodos).split(',').includes(chave)) || null;
  };
}

/** Próximos `qtd` dias de aula da turma a partir de `desde` (inclusive), pulando dias sem aula.
 *  padrao: conjunto opcional de dias da semana (0-6) para lançar só em certos dias (ex.: seg, qua, sex). */
function diasValidos(turma, desde, qtd, bloqueado, padrao = null, limite = 1500) {
  const turmaDias = new Set(String(turma.dias_semana).split(',').map((n) => NOMES.indexOf(n)).filter((i) => i >= 0));
  const out = [];
  for (let d = desde, n = 0; out.length < qtd && n < limite; d = somar(d, 1), n++) {
    const w = dow(d);
    if (!turmaDias.has(w) || (padrao && !padrao.has(w)) || bloqueado(d, turma.periodo)) continue;
    out.push(d);
  }
  return out;
}

/**
 * Remanejamento por posição no calendário da turma. membros: [{ id, data }] ordenados por data.
 * Cada aula anda `n` dias de aula e nunca fica na mesma posição de outra (empurra quem estiver na frente).
 * Devolve Map id -> nova data. n pode ser 0 (só resolve colisões) ou negativo (adianta).
 */
function deslocarTurma(turma, membros, desde, n, bloqueado) {
  if (!membros.length) return new Map();
  const ultima = membros[membros.length - 1].data;
  const alcance = Math.ceil((utc(ultima) - utc(desde)) / 86400000) + 400;
  const validos = diasValidos(turma, desde, 1200, bloqueado, null, alcance + 400);
  const posDe = (d) => { const i = validos.findIndex((v) => v >= d); return i < 0 ? validos.length - 1 : i; };
  const novo = new Map();
  let anterior = -1;
  for (const m of [...membros].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id - b.id))) {
    let pos = Math.max(posDe(m.data) + n, 0, anterior + 1);
    if (pos >= validos.length) throw new Error('Não há dias de aula suficientes no calendário para este remanejamento.');
    novo.set(m.id, validos[pos]);
    anterior = pos;
  }
  return novo;
}

/** Remanejamento dentro de uma UC: cada aula assume o dia da seguinte e as últimas vão para os próximos dias do mesmo padrão. */
function deslocarSlots(turma, membros, n, bloqueado) {
  const ordem = [...membros].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id - b.id));
  if (!ordem.length || n <= 0) return new Map();
  const datas = ordem.map((m) => m.data);
  const padrao = new Set(datas.map(dow));
  const extra = diasValidos(turma, somar(datas[datas.length - 1], 1), n, bloqueado, padrao, 800);
  if (extra.length < n) throw new Error('Não há dias de aula suficientes no calendário para este remanejamento.');
  const novas = datas.concat(extra).slice(n);
  return new Map(ordem.map((m, i) => [m.id, novas[i]]));
}

module.exports = { NOMES, somar, dow, semanaAno, semanaMes, indiceBloqueios, diasValidos, deslocarTurma, deslocarSlots };
