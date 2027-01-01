// Curso com EAD: das horas de cada UC, `ch_ead` acontece a distância (aulas EAD, num dia fixo da semana, ex.: sexta)
// e o restante é presencial. A distribuição de dias presenciais usa só as horas presenciais: os conteúdos da UC
// perdem a parte EAD de forma proporcional (em meias horas) e a última fatia fecha a conta.
const dec = (n) => Math.round(Number(n) * 10);

/** Ajusta (no lugar) ucs[].ch e conteudos[].ch para só o presencial. Guarda o original em ch_total. */
function aplicarEad(ucs, conteudos) {
  for (const u of ucs) {
    const ead = dec(u.ch_ead || 0);
    u.ch_total = Number(u.ch);
    if (!(ead > 0)) continue;
    const ks = conteudos.filter((k) => k.uc_id === u.id).sort((a, b) => a.numero - b.numero);
    const totalK = ks.reduce((s, k) => s + dec(k.ch), 0);
    const pres = Math.max(0, dec(u.ch) - ead);
    u.ch = pres / 10;
    if (!ks.length || totalK === 0) continue;
    const alvo = Math.max(0, Math.min(totalK, totalK - ead)); // presencial dos conteúdos
    let usado = 0;
    ks.forEach((k, i) => {
      k.ch_total = Number(k.ch);
      let novo = i === ks.length - 1 ? alvo - usado : Math.round((dec(k.ch) * alvo / totalK) / 5) * 5;
      novo = Math.max(0, Math.min(novo, alvo - usado));
      usado += novo;
      k.ch = novo / 10;
    });
  }
  return { ucs, conteudos };
}

module.exports = { aplicarEad };
