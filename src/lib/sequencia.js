// Sequência das UCs (PO: "deve ser desenvolvida após a UC n" e/ou "em concomitância com as UCs ...").
//
// Cada UC pode declarar:
//   apos_ucs          UCs que precisam TERMINAR antes de ela começar
//   concomitante_ucs  UCs com as quais ela corre junto (os dias se intercalam na mesma linha do tempo da turma)
// Sem nenhuma declaração no curso, a sequência fica desligada e vale a ordem numérica de sempre.
//
// A turma tem uma aula por dia; "concomitância" significa dividir os dias. O resultado é um mapa
// (UC, dia da UC) -> posição (slot) na linha do tempo; a posição 0 é o primeiro dia de aula do curso.
const listar = (v) => String(v || '').split(',').map(Number).filter(Boolean);

/**
 * @param ucs     [{ id, numero, tipo, apos_ucs, concomitante_ucs }]
 * @param diasUc  Map ucId -> nº de dias de aula da UC
 * @returns { ativa, slots: Map('ucId:dia' -> posição), ordem: [ucId na ordem de início], inicio/fim por UC, avisos: [texto] }
 */
function sequenciar(ucs, diasUc) {
  const avisos = [];
  const porNumero = new Map(ucs.map((u) => [u.numero, u]));
  const apos = new Map(), conc = new Map();
  ucs.forEach((u) => { apos.set(u.id, new Set()); conc.set(u.id, new Set()); });
  const declaraConc = new Map(ucs.map((u) => [u.id, new Set()]));
  let ativa = false;
  for (const u of ucs) {
    for (const n of listar(u.apos_ucs)) {
      const o = porNumero.get(n);
      if (!o || o.id === u.id) { avisos.push(`UC ${u.numero}: "após a UC ${n}" não existe neste curso.`); continue; }
      apos.get(u.id).add(o.id); ativa = true;
    }
    for (const n of listar(u.concomitante_ucs)) {
      const o = porNumero.get(n);
      if (!o || o.id === u.id) { avisos.push(`UC ${u.numero}: "em concomitância com a UC ${n}" não existe neste curso.`); continue; }
      conc.get(u.id).add(o.id); conc.get(o.id).add(u.id); declaraConc.get(u.id).add(o.id); ativa = true;
    }
  }
  const vazio = { ativa: false, slots: new Map(), ordem: [], inicio: new Map(), fim: new Map(), avisos, total: 0 };
  if (!ativa) return vazio;

  // contradições: A após B e, ao mesmo tempo, A junto com B
  for (const u of ucs) for (const b of apos.get(u.id)) {
    if (conc.get(u.id).has(b)) avisos.push(`UC ${u.numero} e UC ${ucs.find((x) => x.id === b).numero}: uma UC não pode ser "após" e "em concomitância" com a outra. Escolha uma das duas.`);
  }

  // componentes de concomitância (para o ritmo das UCs acompanhantes)
  const comp = new Map();
  for (const u of ucs) {
    if (comp.has(u.id)) continue;
    const pilha = [u.id], membros = [];
    comp.set(u.id, u.id);
    while (pilha.length) { const x = pilha.pop(); membros.push(x); for (const y of conc.get(x)) if (!comp.has(y)) { comp.set(y, u.id); pilha.push(y); } }
  }
  const totalComp = new Map();
  for (const u of ucs) totalComp.set(comp.get(u.id), (totalComp.get(comp.get(u.id)) || 0) + (diasUc.get(u.id) || 0));
  const inicioComp = new Map();

  // acompanhante: declara concomitância com uma UC que não declara de volta (ex.: Projeto Integrador)
  const acompanhante = (u) => [...declaraConc.get(u.id)].some((o) => !declaraConc.get(o).has(u.id));

  const feitos = new Map(ucs.map((u) => [u.id, 0]));
  const total = (u) => diasUc.get(u.id) || 0;
  const terminou = (u) => feitos.get(u.id) >= total(u);
  const comecou = (u) => feitos.get(u.id) > 0;
  const slots = new Map(), inicio = new Map(), fim = new Map(), ordem = [];
  const terminadas = new Set(ucs.filter((u) => total(u) === 0).map((u) => u.id)); // terminadas antes do slot atual
  let t = 0;
  const totalGeral = ucs.reduce((s, u) => s + total(u), 0);
  let circular = false;

  while (t < totalGeral + 5) {
    const pendentes = ucs.filter((u) => !terminou(u));
    if (!pendentes.length) break;
    const elegivel = (u) => [...apos.get(u.id)].every((id) => terminadas.has(id));
    let ativas = pendentes.filter((u) => comecou(u));
    if (!ativas.length) {
      const primeira = pendentes.filter(elegivel)[0];
      if (!primeira) { circular = true; ativas = [pendentes[0]]; } else ativas = [primeira];
    }
    // traz as UCs prontas que correm junto com alguma ativa
    for (let mudou = true; mudou;) {
      mudou = false;
      for (const u of pendentes) {
        if (ativas.includes(u) || !elegivel(u)) continue;
        if (ativas.some((a) => conc.get(a.id).has(u.id))) { ativas.push(u); mudou = true; }
      }
    }
    const devidas = ativas.filter((u) => {
      if (!acompanhante(u) || !elegivel(u)) return false;
      const c = comp.get(u.id);
      if (!inicioComp.has(c)) return false;
      const previsto = Math.floor(((t - inicioComp.get(c) + 1) * total(u)) / totalComp.get(c));
      return feitos.get(u.id) < previsto;
    });
    const livres = ativas.filter((u) => !acompanhante(u));
    const base = devidas.length ? devidas : livres.length ? livres : ativas;
    const escolhida = base.slice().sort((a, b) => (feitos.get(a.id) / total(a)) - (feitos.get(b.id) / total(b)) || a.numero - b.numero)[0];
    const c = comp.get(escolhida.id);
    if (!inicioComp.has(c)) inicioComp.set(c, t);
    const dia = feitos.get(escolhida.id) + 1;
    feitos.set(escolhida.id, dia);
    slots.set(`${escolhida.id}:${dia}`, t);
    if (dia === 1) { inicio.set(escolhida.id, t); ordem.push(escolhida.id); }
    if (dia === total(escolhida)) { fim.set(escolhida.id, t); terminadas.add(escolhida.id); }
    t++;
  }
  if (circular) avisos.push('Sequência circular: as UCs se esperam umas às outras ("após"). Revise as UCs para o curso poder ser montado.');
  return { ativa: true, slots, ordem, inicio, fim, avisos, total: t };
}

/** Texto curto da sequência de uma UC, para listas e Plano Coletivo. */
function textoSequencia(uc) {
  const lista = (v) => { const l = listar(v); return l.length === 1 ? `UC ${l[0]}` : `UCs ${l.slice(0, -1).join(', ')} e ${l.at(-1)}`; };
  const p = [];
  if (listar(uc.apos_ucs).length) p.push(`após ${lista(uc.apos_ucs)}`);
  if (listar(uc.concomitante_ucs).length) p.push(`junto com ${lista(uc.concomitante_ucs)}`);
  return p.join(' · ');
}

module.exports = { sequenciar, textoSequencia, listar };
