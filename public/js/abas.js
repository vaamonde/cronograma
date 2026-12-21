import { h } from './base.js';

// Abas de uma tela (cada aba é uma rota: #/tela/aba)
export const abas = (base, itens, atual) => h('ul', { class: 'nav nav-tabs flex-nowrap overflow-auto mb-3 nao-imprime' },
  itens.map(([k, t]) => h('li', { class: 'nav-item' }, h('a', { class: `nav-link text-nowrap ${k === atual ? 'active' : ''}`, href: `#/${base}/${k}` }, t))));

export const selo = (t, cor = 'secondary') => h('span', { class: `badge text-bg-${cor}` }, t);
export const reler = () => window.dispatchEvent(new Event('hashchange'));
export const n2 = (v) => String(Math.round(Number(v) * 100) / 100).replace('.', ',');
export const dataHora = (s) => { if (!s) return ''; const [d, hr] = String(s).replace('T', ' ').split(' '); return `${d.split('-').reverse().join('/')} ${(hr || '').slice(0, 5)}`; };
