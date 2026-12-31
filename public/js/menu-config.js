// Menu lateral organizável: grupos que abrem e fecham, itens que mudam de posição ou de grupo.
// A organização é de cada usuário (preferências). Item novo do sistema aparece solto no fim do menu.
import { h, icone, modal, tentar, aviso } from './base.js';
import { salvarPreferencia } from './preferencias.js';

export const LAYOUT_PADRAO = [
  { i: 'painel' },
  { i: 'coordenador' },
  { g: 'Planejamento', id: 'plan', aberto: true, itens: ['anos', 'feriados', 'calendario', 'unidades'] },
  { g: 'Pessoas', id: 'pess', aberto: true, itens: ['funcionarios', 'bancohoras', 'alunos', 'afinidades', 'feedbacks'] },
  { g: 'Ensino', id: 'ens', aberto: true, itens: ['cursos', 'turmas', 'aulas', 'salas', 'reservas', 'projetos', 'parceiros'] },
  { g: 'Recursos', id: 'rec', aberto: true, itens: ['inventario', 'estoque'] },
  { g: 'Acompanhamento', id: 'acomp', aberto: true, itens: ['relatorios', 'alertas', 'logs'] },
  { g: 'Comunicação', id: 'com', aberto: true, itens: ['avisos', 'mensagens', 'chat'] },
  { g: 'Sistema', id: 'sis', aberto: true, itens: ['listas', 'configuracoes', 'grupos', 'aparencia', 'documentos', 'perfil'] },
];

// Junta a organização salva com o que o usuário pode ver hoje: o que não existe mais sai, o que é novo entra no fim
export function resolver(layout, rotas) {
  const disp = new Set(rotas);
  const base = Array.isArray(layout) && layout.length ? layout : LAYOUT_PADRAO;
  const usados = new Set();
  const out = [];
  for (const e of base) {
    if (e.i) { if (disp.has(e.i) && !usados.has(e.i)) { usados.add(e.i); out.push({ i: e.i }); } continue; }
    const itens = e.itens.filter((x) => disp.has(x) && !usados.has(x));
    itens.forEach((x) => usados.add(x));
    out.push({ g: e.g, id: e.id, aberto: e.aberto !== false, itens });
  }
  // item novo do sistema: entra no grupo padrão dele (se o grupo ainda existe no menu da pessoa); senão, no fim
  for (const r of rotas) {
    if (usados.has(r)) continue;
    const gp = LAYOUT_PADRAO.find((e) => e.itens?.includes(r));
    const alvo = gp && out.find((e) => e.id === gp.id);
    if (alvo) alvo.itens.push(r); else out.push({ i: r });
  }
  return out;
}

const gravar = (entradas) => salvarPreferencia({ menu_layout: entradas });

// Desenha os itens do menu; `info` = Map(rota -> [titulo, icone])
export function itensDoMenu(entradas, info) {
  const link = (r) => h('a', { class: 'nav-link', href: `#/${r}`, 'data-r': r }, icone(info.get(r)[1]), ` ${info.get(r)[0]}`);
  return entradas.map((e) => {
    if (e.i) return link(e.i);
    if (!e.itens.length) return null;
    const corpo = h('div', { class: `menu-grupo-corpo ${e.aberto ? '' : 'd-none'}` }, ...e.itens.map(link));
    const seta = h('span', { class: 'me-1' });
    const pintar = () => seta.replaceChildren(icone(e.aberto ? 'chevron-down' : 'chevron-right'));
    const cab = h('button', { type: 'button', class: 'nav-link menu-grupo-cab w-100 text-start', 'aria-expanded': String(e.aberto) }, seta, e.g);
    cab.addEventListener('click', async () => {
      e.aberto = !e.aberto; corpo.classList.toggle('d-none', !e.aberto); cab.setAttribute('aria-expanded', String(e.aberto)); pintar();
      try { await gravar(entradas.map(limpo)); } catch { /* a escolha vale nesta tela mesmo sem salvar */ }
    });
    pintar();
    return h('div', { class: 'menu-grupo', 'data-g': e.id }, cab, corpo);
  }).filter(Boolean);
}
const limpo = (e) => (e.i ? { i: e.i } : { g: e.g, id: e.id, aberto: e.aberto !== false, itens: [...e.itens] });

// Abre o grupo do item ativo (sem gravar)
export function abrirGrupoDe(nav, rota) {
  const a = nav.querySelector(`a[data-r="${rota}"]`);
  const corpo = a?.closest('.menu-grupo-corpo');
  if (corpo?.classList.contains('d-none')) { corpo.classList.remove('d-none'); corpo.previousElementSibling?.setAttribute('aria-expanded', 'true'); corpo.previousElementSibling?.querySelector('span')?.replaceChildren(icone('chevron-down')); }
}

// Janela "Organizar menu": setas, mover para outro grupo, renomear, criar e remover grupos
export function organizarMenu(entradas, info, depois) {
  let est = entradas.map(limpo);
  const area = h('div');
  const erro = h('div', { class: 'alert alert-danger d-none' });
  const trocar = (lista, i, d) => { const j = i + d; if (j < 0 || j >= lista.length) return; [lista[i], lista[j]] = [lista[j], lista[i]]; desenhar(); };
  const mover = (rota, destino) => {
    est.forEach((e) => { if (e.itens) e.itens = e.itens.filter((x) => x !== rota); });
    est = est.filter((e) => !(e.i === rota));
    if (destino === '') est.push({ i: rota });
    else est.find((e) => e.id === destino).itens.push(rota);
    desenhar();
  };
  const seta = (txt, aoClicar, desligado) => h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', 'aria-label': txt === '▲' ? 'Subir' : 'Descer', disabled: desligado, onclick: aoClicar }, txt);
  const destinos = (rota, atual) => h('select', { class: 'form-select form-select-sm w-auto', 'aria-label': `Mover ${info.get(rota)[0]} para`, onchange: (e) => mover(rota, e.target.value) },
    h('option', { value: '', selected: atual === '' }, 'Sem grupo'), ...est.filter((e) => e.g).map((e) => h('option', { value: e.id, selected: e.id === atual }, e.g)));
  const itemLinha = (rota, lista, i, atual) => h('div', { class: 'd-flex flex-wrap gap-2 align-items-center py-1 border-top' },
    h('span', { class: 'me-auto' }, icone(info.get(rota)[1]), ` ${info.get(rota)[0]}`), destinos(rota, atual),
    seta('▲', () => trocar(lista, i, -1), i === 0), seta('▼', () => trocar(lista, i, 1), i === lista.length - 1));
  function desenhar() {
    area.replaceChildren(...est.map((e, k) => {
      if (e.i) return h('div', { class: 'card card-body py-1 mb-2' }, itemLinha(e.i, est, k, ''));
      return h('div', { class: 'card card-body mb-2' },
        h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-1' },
          h('input', { class: 'form-control form-control-sm w-auto flex-grow-1', maxlength: 40, value: e.g, 'aria-label': 'Nome do grupo', oninput: (ev) => { e.g = ev.target.value; }, onchange: () => desenhar() }),
          seta('▲', () => trocar(est, k, -1), k === 0), seta('▼', () => trocar(est, k, 1), k === est.length - 1),
          h('button', { type: 'button', class: 'btn btn-sm btn-outline-danger', title: 'Remover o grupo (os itens ficam soltos no menu)', 'aria-label': 'Remover grupo', onclick: () => { est.splice(k, 1, ...e.itens.map((i) => ({ i }))); desenhar(); } }, icone('trash'))),
        e.itens.length ? e.itens.map((r, i) => itemLinha(r, e.itens, i, e.id)) : h('p', { class: 'text-muted small mb-0' }, 'Grupo vazio: mova itens para cá.'));
    }));
  }
  const novo = () => { let id; do { id = `g${Math.random().toString(36).slice(2, 8)}`; } while (est.some((e) => e.id === id)); est.push({ g: 'Novo grupo', id, aberto: true, itens: [] }); desenhar(); };
  const salvar = async (valor) => {
    erro.classList.add('d-none');
    try { await gravar(valor); aviso('Menu salvo.'); m.hide(); depois(); } catch (e) { erro.textContent = e.message; erro.classList.remove('d-none'); }
  };
  const corpo = h('div', {},
    h('p', { class: 'text-muted small' }, 'Use as setas para mudar a ordem e a lista "Mover para" para trocar um item de grupo. Os grupos abrem e fecham no menu. A organização é só sua.'),
    area, erro,
    h('div', { class: 'd-flex flex-wrap gap-2 mt-3' },
      h('button', { type: 'button', class: 'btn btn-outline-primary', onclick: novo }, icone('plus-lg'), ' Novo grupo'),
      h('button', { type: 'button', class: 'btn btn-outline-secondary', onclick: tentar(async () => { if (window.confirm('Voltar o menu para a organização padrão do sistema?')) await salvar(null); }) }, 'Restaurar padrão'),
      h('button', { type: 'button', class: 'btn btn-primary ms-auto', onclick: tentar(async () => salvar(est.map((e) => (e.g ? { ...e, g: e.g.trim() || 'Grupo' } : e)))) }, icone('check-lg'), ' Salvar')));
  const m = modal('Organizar menu', corpo, { largo: true });
  desenhar();
}
