// Gráficos simples em HTML/CSS (sem bibliotecas): barras, colunas empilhadas, rosca e indicadores.
// Cores seguras para daltonismo e sempre com número ao lado (o gráfico nunca é a única informação).
import { h } from './base.js';

export const CORES = ['#1f6fb2', '#2e9d6a', '#e0a21f', '#c8553d', '#7a5aa6', '#5b8a99', '#b5688f', '#8a8d93'];
const num = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10).replace('.', ','));

/** Indicador (número grande). nivel: danger | warning | success | null */
export function indicador(valor, rotulo, { nivel = null, rota = null, dica = null } = {}) {
  const corpo = [h('div', { class: `numero ${nivel ? `text-${nivel}` : ''}` }, String(valor)), h('div', { class: 'text-muted small' }, rotulo)];
  const card = rota
    ? h('a', { href: `#/${rota}`, class: 'card card-body h-100 text-decoration-none text-reset indicador', title: dica || rotulo }, ...corpo)
    : h('div', { class: 'card card-body h-100', title: dica || rotulo }, ...corpo);
  return h('div', { class: 'col-6 col-md-4 col-xl' }, card);
}

/** Barras horizontais. itens: [{ rotulo, valor, extra?: texto, parte?: valor destacado (ex.: horas fora da escala), href? }] */
export function barras(itens, { max = null, unidade = '', cor = CORES[0], corParte = CORES[3], vazio = 'Sem dados.' } = {}) {
  if (!itens.length) return h('p', { class: 'text-muted small mb-0' }, vazio);
  const teto = max ?? Math.max(...itens.map((i) => i.valor), 1);
  return h('div', { class: 'grafico-barras' }, itens.map((i) => {
    const pct = Math.min(100, (i.valor / teto) * 100);
    const rotulo = i.href ? h('a', { href: i.href, class: 'text-truncate' }, i.rotulo) : h('span', { class: 'text-truncate' }, i.rotulo);
    return h('div', { class: 'barra-linha', title: `${i.rotulo}: ${num(i.valor)}${unidade}${i.extra ? ` (${i.extra})` : ''}` },
      rotulo,
      h('div', { class: 'barra-trilho', role: 'img', 'aria-label': `${i.rotulo}: ${num(i.valor)}${unidade}` },
        h('div', { class: 'barra-preench', style: `width:${pct}%;background:${i.cor || cor}` },
          i.parte ? h('div', { class: 'barra-parte', style: `width:${Math.min(100, (i.parte / (i.valor || 1)) * 100)}%;background:${corParte}` }) : null)),
      h('span', { class: 'barra-valor' }, `${num(i.valor)}${unidade}`));
  }));
}

/** Colunas empilhadas. colunas: [{ rotulo, partes: [n1, n2, ...] }], legendas/cores na mesma ordem das partes */
export function colunas(cols, legendas, cores = [CORES[0], CORES[1], CORES[5]]) {
  const teto = Math.max(...cols.map((c) => c.partes.reduce((s, v) => s + v, 0)), 1);
  return h('div', {},
    h('div', { class: 'grafico-colunas', role: 'img', 'aria-label': legendas.join(', ') },
      cols.map((c) => {
        const total = c.partes.reduce((s, v) => s + v, 0);
        return h('div', { class: 'coluna', title: `${c.rotulo}: ${legendas.map((l, i) => `${l} ${c.partes[i]}`).join(', ')}` },
          h('span', { class: 'coluna-total' }, total ? String(total) : ''),
          h('div', { class: 'coluna-pilha', style: `height:${(total / teto) * 100}%` }, c.partes.map((v, i) => (v ? h('div', { style: `flex:${v};background:${cores[i % cores.length]}` }) : null))),
          h('span', { class: 'coluna-rotulo' }, c.rotulo));
      })),
    h('div', { class: 'legenda' }, legendas.map((l, i) => h('span', {}, h('i', { style: `background:${cores[i % cores.length]}` }), ` ${l}`))));
}

/** Rosca com legenda numérica. partes: [{ rotulo, valor }] */
export function rosca(partes, { centro = null, vazio = 'Sem dados.' } = {}) {
  const lista = partes.filter((p) => p.valor > 0);
  const total = lista.reduce((s, p) => s + p.valor, 0);
  if (!total) return h('p', { class: 'text-muted small mb-0' }, vazio);
  let acum = 0;
  const fatias = lista.map((p, i) => { const ini = (acum / total) * 360; acum += p.valor; return `${p.cor || CORES[i % CORES.length]} ${ini}deg ${(acum / total) * 360}deg`; });
  return h('div', { class: 'grafico-rosca' },
    h('div', { class: 'rosca', style: `background:conic-gradient(${fatias.join(',')})`, role: 'img', 'aria-label': lista.map((p) => `${p.rotulo} ${p.valor}`).join(', ') },
      h('div', { class: 'rosca-centro' }, centro ?? String(total))),
    h('ul', { class: 'legenda-lista' }, lista.map((p, i) => h('li', {}, h('i', { style: `background:${p.cor || CORES[i % CORES.length]}` }), ` ${p.rotulo}: `, h('strong', {}, String(p.valor)), ` (${Math.round((p.valor / total) * 100)}%)`))));
}

export function progresso(pct, { nivel = null } = {}) {
  return h('div', { class: 'progress', style: 'height:.6rem;min-width:5rem', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' },
    h('div', { class: `progress-bar ${nivel ? `bg-${nivel}` : pct >= 100 ? 'bg-success' : ''}`, style: `width:${Math.min(100, pct)}%` }));
}

export function cartao(titulo, corpo, { col = 'col-lg-6', icone: ic = null } = {}) {
  return h('div', { class: col }, h('div', { class: 'card card-body h-100' }, h('h2', { class: 'h6' }, titulo), corpo));
}
