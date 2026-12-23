// Sugestão de feriados do ano (nacionais, móveis, estadual e municipal de São Paulo). Sem acesso ao banco.
// A instituição confere e escolhe o que cadastrar: pontos facultativos e emendas dependem de decisão local.
const PERIODOS_TODOS = 'Manhã,Tarde,Noite,Sábado';

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher), como AAAA-MM-DD. */
function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}
const somar = (data, n) => { const d = new Date(`${data}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diaSemana = (data) => new Date(`${data}T12:00:00Z`).getUTCDay(); // 0=domingo

const NAC = 'Nacional', EST = 'Estadual (São Paulo)', MUN = 'Municipal (São Paulo)', FAC = 'Ponto facultativo', EME = 'Emendas possíveis';

/** Lista de sugestões do ano: [{ id, data, descricao, tipo, grupo, periodos, padrao }] ordenada por data. */
function sugestoes(ano) {
  const p = pascoa(ano);
  const fixo = (id, mmdd, descricao, grupo, extra = {}) => ({ id, data: `${ano}-${mmdd}`, descricao, tipo: 'Feriado', grupo, periodos: PERIODOS_TODOS, padrao: true, ...extra });
  const movel = (id, dias, descricao, grupo, extra = {}) => ({ id, data: somar(p, dias), descricao, tipo: 'Feriado', grupo, periodos: PERIODOS_TODOS, padrao: true, ...extra });
  const lista = [
    fixo('confraternizacao', '01-01', 'Confraternização Universal', NAC),
    fixo('aniversario-sp', '01-25', 'Aniversário da cidade de São Paulo', MUN),
    movel('carnaval-segunda', -48, 'Carnaval (segunda-feira)', FAC, { tipo: 'Recesso' }),
    movel('carnaval-terca', -47, 'Carnaval (terça-feira)', FAC, { tipo: 'Recesso' }),
    movel('cinzas', -46, 'Quarta-feira de Cinzas (até as 14h)', FAC, { tipo: 'Recesso', periodos: 'Manhã', padrao: false }),
    movel('sexta-santa', -2, 'Paixão de Cristo (Sexta-feira Santa)', NAC),
    fixo('tiradentes', '04-21', 'Tiradentes', NAC),
    fixo('trabalho', '05-01', 'Dia do Trabalho', NAC),
    movel('corpus-christi', 60, 'Corpus Christi', MUN),
    fixo('revolucao', '07-09', 'Revolução Constitucionalista', EST),
    fixo('independencia', '09-07', 'Independência do Brasil', NAC),
    fixo('aparecida', '10-12', 'Nossa Senhora Aparecida', NAC),
    fixo('finados', '11-02', 'Finados', NAC),
    fixo('republica', '11-15', 'Proclamação da República', NAC),
    fixo('consciencia-negra', '11-20', 'Dia da Consciência Negra', ano >= 2024 ? NAC : MUN),
    fixo('vespera-natal', '12-24', 'Véspera de Natal', FAC, { tipo: 'Recesso', padrao: false }),
    fixo('natal', '12-25', 'Natal', NAC),
    fixo('vespera-ano-novo', '12-31', 'Véspera de Ano Novo', FAC, { tipo: 'Recesso', padrao: false }),
  ];
  // Emendas: feriado na terça-feira emenda a segunda; na quinta-feira, a sexta. Não são marcadas: é decisão da unidade.
  const datas = new Set(lista.map((x) => x.data));
  for (const f of lista.filter((x) => x.tipo === 'Feriado')) {
    const dia = diaSemana(f.data);
    const emenda = dia === 2 ? somar(f.data, -1) : dia === 4 ? somar(f.data, 1) : null;
    if (emenda && !datas.has(emenda)) lista.push({ id: `emenda-${f.id}`, data: emenda, descricao: `Emenda do feriado: ${f.descricao}`, tipo: 'Emenda', grupo: EME, periodos: PERIODOS_TODOS, padrao: false });
  }
  return lista.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id < b.id ? -1 : 1));
}

module.exports = { pascoa, sugestoes, GRUPO_NACIONAL: NAC };
