// Preferências do usuário: tema (claro, escuro, automático, por horário), menu lateral recolhido e ano fixado.
// O tema da unidade vale para quem não escolheu o seu.
import { h, icone, api, tentar, aviso } from './base.js';
import { ctx, pode } from './telas.js';

export const TEMAS = [['claro', 'Claro', 'sun'], ['escuro', 'Escuro', 'moon-stars'], ['auto', 'Automático (igual ao aparelho)', 'circle-half'], ['horario', 'Por horário (escuro das 18h às 6h)', 'clock']];
let relogio = null;

const resolverEscuro = (modo) => modo === 'escuro' || (modo === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches) || (modo === 'horario' && (new Date().getHours() >= 18 || new Date().getHours() < 6));
export function aplicarTema(modo) {
  const m = ['claro', 'escuro', 'auto', 'horario'].includes(modo) ? modo : 'claro';
  document.documentElement.setAttribute('data-bs-theme', resolverEscuro(m) ? 'dark' : 'light');
  try { window.localStorage.setItem('tema', m); } catch { /* sem armazenamento */ }
  clearInterval(relogio);
  if (m === 'horario' || m === 'auto') relogio = setInterval(() => document.documentElement.setAttribute('data-bs-theme', resolverEscuro(m) ? 'dark' : 'light'), 300000);
}
export const temaDoUsuario = () => ctx.eu.preferencias?.tema || ctx.eu.aparencia?.tema_padrao || 'claro';
export function aplicarMenu(oculto) { document.body.classList.toggle('menu-oculto', Boolean(Number(oculto))); }

export async function salvarPreferencia(patch) {
  const novo = await api('/preferencias', { method: 'PUT', body: patch });
  ctx.eu.preferencias = { ...ctx.eu.preferencias, ...novo };
  return ctx.eu.preferencias;
}
export const anoPadrao = () => ctx.eu.preferencias?.ano_fixo || new Date().getFullYear();

// Botão que recolhe/mostra o menu lateral (computador); no celular o menu já abre sob demanda
export function botaoMenu() {
  const b = h('button', { class: 'btn btn-outline-light btn-sm d-none d-lg-inline-flex', 'aria-label': 'Mostrar ou ocultar o menu lateral', title: 'Mostrar ou ocultar o menu lateral' }, icone('layout-sidebar-inset'));
  b.addEventListener('click', tentar(async () => {
    const oculto = !document.body.classList.contains('menu-oculto');
    aplicarMenu(oculto);
    await salvarPreferencia({ menu_oculto: oculto });
  }));
  return b;
}

// Nome do usuário no topo: atalhos e preferências pessoais
export function menuUsuario(sair) {
  const u = ctx.eu.usuario;
  const botao = h('button', { class: 'btn btn-outline-light btn-sm d-flex align-items-center gap-1', 'data-bs-toggle': 'dropdown', 'aria-expanded': 'false', 'aria-label': 'Menu do usuário' }, icone('person-circle'), h('span', { class: 'd-none d-md-inline' }, u.nome));
  const atual = temaDoUsuario();
  const item = (ic, texto, href) => h('li', {}, h('a', { class: 'dropdown-item', href }, icone(ic), ` ${texto}`));
  const temaItens = TEMAS.map(([k, t, ic]) => h('li', {}, h('button', { class: `dropdown-item ${k === atual ? 'active' : ''}`, onclick: tentar(async () => {
    aplicarTema(k); await salvarPreferencia({ tema: k }); aviso(`Tema: ${t.split(' (')[0]}.`);
  }) }, icone(ic), ` ${t}`)));
  const menu = h('ul', { class: 'dropdown-menu dropdown-menu-end' },
    h('li', {}, h('h6', { class: 'dropdown-header' }, `${u.nome} · ${u.unidade_acronimo || ''}`)),
    item('person-gear', 'Meu perfil e senha', '#/perfil'),
    pode('alertas') ? item('bell', 'Alertas', '#/alertas') : null,
    pode('mensagens') ? item('envelope', 'Mensagens', '#/mensagens') : null,
    pode('chat') ? item('chat-dots', 'Chat', '#/chat') : null,
    h('li', { class: 'px-3 py-1 small text-muted', title: 'Registro de acesso para auditoria e LGPD' }, icone('clock-history'), ` Último login: ${u.login_anterior ? `${String(u.login_anterior).slice(0, 10).split('-').reverse().join('/')} ${String(u.login_anterior).slice(11, 16)}` : 'primeiro acesso'}`, h('br'),
      `Este acesso: ${u.login_em ? `${String(u.login_em).slice(0, 10).split('-').reverse().join('/')} ${String(u.login_em).slice(11, 16)}` : '-'}`),
    h('li', {}, h('hr', { class: 'dropdown-divider' })),
    h('li', {}, h('h6', { class: 'dropdown-header' }, 'Aparência')), ...temaItens,
    h('li', {}, h('button', { class: 'dropdown-item d-none d-lg-block', onclick: tentar(async () => { const o = !document.body.classList.contains('menu-oculto'); aplicarMenu(o); await salvarPreferencia({ menu_oculto: o }); }) }, icone('layout-sidebar-inset'), ' Mostrar/ocultar menu lateral')),
    h('li', {}, h('button', { class: 'dropdown-item', onclick: tentar(async () => { await salvarPreferencia({ tema: null }); aplicarTema(temaDoUsuario()); aviso('Voltou ao tema padrão da unidade.'); }) }, icone('arrow-counterclockwise'), ' Usar o tema da unidade')),
    h('li', {}, h('hr', { class: 'dropdown-divider' })),
    h('li', {}, h('button', { class: 'dropdown-item', onclick: sair }, icone('box-arrow-right'), ' Sair')));
  return h('div', { class: 'dropdown' }, botao, menu);
}

// Fixar o ano que o usuário quer ver sempre ao abrir Ano Letivo, Calendário e Feriados
export function fixadorAno(ano) {
  const fixo = ctx.eu.preferencias?.ano_fixo;
  const preso = fixo === ano;
  return h('button', { class: `btn ${preso ? 'btn-warning' : 'btn-outline-secondary'} nao-imprime`, title: preso ? 'Ano fixado: clique para voltar ao ano atual' : 'Fixar este ano como o que abre sempre', 'aria-pressed': String(preso),
    onclick: tentar(async () => { await salvarPreferencia({ ano_fixo: preso ? null : ano }); aviso(preso ? 'Agora abre sempre no ano atual.' : `Ano ${ano} fixado para você.`); window.dispatchEvent(new Event('hashchange')); }) },
  icone(preso ? 'pin-angle-fill' : 'pin-angle'), preso ? ' Ano fixado' : ' Fixar ano');
}
