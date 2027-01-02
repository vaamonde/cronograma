// Cálculos de carga horária. Em décimos de hora, para não errar com 3,5h (ponto flutuante).
const dec = (n) => Math.round(Number(n) * 10);
const horas = (d) => d / 10;
// Aulas (dias) necessárias: sempre arredonda para cima, para nunca ficar abaixo da carga horária
const diasPara = (ch, porDia) => Math.ceil(dec(ch) / dec(porDia));

// Uma UC: dias por turno, limite de faltas e situação dos conteúdos
function calcularUc(uc, conteudos, curso) {
  const dia = Number(curso.horas_dia_diurno), noite = Number(curso.horas_dia_noturno);
  const ch = Number(uc.ch);
  const soma = horas(conteudos.reduce((s, c) => s + dec(c.ch), 0));
  const baseUc = (porDia) => diasPara(Math.max(ch, soma), porDia);
  const baseConteudo = (porDia) => (conteudos.length ? conteudos.reduce((s, c) => s + diasPara(c.ch, porDia), 0) : baseUc(porDia));
  // Automático: por conteúdo só onde todos os conteúdos fecham em dias inteiros naquele turno
  const fecha = (porDia) => conteudos.length > 0 && conteudos.every((c) => dec(c.ch) % dec(porDia) === 0);
  const porConteudoEm = (porDia) => curso.arredondamento === 'Por conteúdo' || (curso.arredondamento === 'Automático' && fecha(porDia));
  const dias = (porDia) => (porConteudoEm(porDia) ? baseConteudo(porDia) : baseUc(porDia));
  const diasDiurno = dias(dia), diasNoturno = dias(noite);
  const limiteFalta = horas(Math.floor(dec(ch) * (100 - Number(curso.frequencia_minima)) / 100));
  let situacao = 'Sem conteúdos';
  if (conteudos.length) situacao = dec(soma) < dec(ch) ? 'Incompleto' : dec(soma) > dec(ch) ? 'Excedente' : 'Completo';
  return {
    chave: `${curso.acronimo}-${uc.numero}`,
    dias_diurno: diasDiurno, dias_noturno: diasNoturno,
    modo_diurno: porConteudoEm(dia) ? 'Por conteúdo' : 'Por UC', modo_noturno: porConteudoEm(noite) ? 'Por conteúdo' : 'Por UC',
    por_conteudo: { diurno: baseConteudo(dia), noturno: baseConteudo(noite) }, por_uc: { diurno: baseUc(dia), noturno: baseUc(noite) },
    excesso_diurno: horas(diasDiurno * dec(dia) - dec(ch)), excesso_noturno: horas(diasNoturno * dec(noite) - dec(ch)),
    controla_frequencia: Boolean(uc.controla_frequencia),
    limite_falta_h: uc.controla_frequencia ? limiteFalta : null,
    limite_falta_dias_diurno: uc.controla_frequencia ? Math.floor(dec(limiteFalta) / dec(dia)) : null,
    limite_falta_dias_noturno: uc.controla_frequencia ? Math.floor(dec(limiteFalta) / dec(noite)) : null,
    soma_conteudos: soma, diferenca: horas(dec(soma) - dec(ch)), situacao,
  };
}

// Correquisito guardado como "1,2,3"; aceita "1, 2 e 3", "1-4" e "Nenhum"
function normalizarCorrequisito(texto, proprio) {
  const s = String(texto ?? '').trim();
  if (!s || /^(nenhum|n[aã]o tem|-)$/i.test(s)) return '';
  const nums = new Set();
  for (const parte of s.split(/\s*(?:,|;|\be\b)\s*/i).filter(Boolean)) {
    const m = /^(\d{1,3})(?:\s*(?:-|a|até)\s*(\d{1,3}))?$/i.exec(parte);
    if (!m) return null;
    const a = Number(m[1]), b = m[2] === undefined ? a : Number(m[2]);
    if (b < a || b - a > 200) return null;
    for (let i = a; i <= b; i++) nums.add(i);
  }
  if (nums.has(proprio)) return null;
  return [...nums].sort((x, y) => x - y).join(',');
}
const formatarCorrequisito = (v) => {
  const l = String(v || '').split(',').filter(Boolean);
  if (!l.length) return 'Nenhum';
  return l.length === 1 ? l[0] : `${l.slice(0, -1).join(', ')} e ${l.at(-1)}`;
};

module.exports = { calcularUc, diasPara, normalizarCorrequisito, formatarCorrequisito, dec, horas };
