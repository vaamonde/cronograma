// Cartões de UC que abrem e fecham ao clicar no título (menos rolagem em Cursos e no Plano Coletivo)
import { h, icone } from './base.js';

const CHAVE = 'cronograma-uc-abertas';
const lembrados = () => { try { return JSON.parse(sessionStorage.getItem(CHAVE) || '{}'); } catch { return {}; } };
const lembrar = (k, v) => { try { const o = lembrados(); o[k] = v; sessionStorage.setItem(CHAVE, JSON.stringify(o)); } catch { /* sem armazenamento: vale só nesta tela */ } };

// escopo: identifica a tela (ex.: "cursos-conteudos:12"); padrao: aberto ou fechado na primeira vez; forcar: abre sempre (UC filtrada)
export function cartaoUc({ escopo, id, titulo, extras = [], corpo, padrao = true, forcar = false }) {
  const chave = `${escopo}:${id}`;
  const mem = lembrados();
  let aberto = forcar || (chave in mem ? Boolean(mem[chave]) : padrao);
  const area = h('div', { class: 'mt-2' }, ...[].concat(corpo).filter(Boolean));
  const seta = h('span', { class: 'me-2' });
  const botao = h('button', { type: 'button', class: 'btn btn-link p-0 text-start text-decoration-none text-body me-auto', title: 'Clique para recolher ou expandir' }, seta, titulo);
  const pintar = () => {
    area.classList.toggle('d-none', !aberto);
    seta.replaceChildren(icone(aberto ? 'chevron-down' : 'chevron-right'));
    botao.setAttribute('aria-expanded', String(aberto));
  };
  const cartao = h('div', { class: 'card mb-3', 'data-recolhivel': escopo },
    h('div', { class: 'card-body' }, h('div', { class: 'd-flex flex-wrap gap-2 align-items-center' }, botao, ...[].concat(extras).filter(Boolean)), area));
  cartao.definir = (v, guardar = true) => { aberto = v; if (guardar) lembrar(chave, v); pintar(); };
  botao.addEventListener('click', () => cartao.definir(!aberto));
  pintar();
  return cartao;
}

// Botões "Recolher todas" / "Expandir todas" para os cartões dentro de `area`
export function barraRecolher(area) {
  const todos = (v) => () => area.querySelectorAll('[data-recolhivel]').forEach((c) => c.definir?.(v));
  return h('div', { class: 'btn-group btn-group-sm mb-3 ms-2' },
    h('button', { type: 'button', class: 'btn btn-outline-secondary', onclick: todos(false) }, icone('arrows-collapse'), ' Recolher todas'),
    h('button', { type: 'button', class: 'btn btn-outline-secondary', onclick: todos(true) }, icone('arrows-expand'), ' Expandir todas'));
}
