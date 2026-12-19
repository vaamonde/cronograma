// Listas personalizáveis (tipos, situações, perfis...) e arquivos das salas
import { h, icone, api, tentar, aviso } from './base.js';
import { ctx, pode } from './telas.js';

const recarregar = () => window.dispatchEvent(new HashChangeEvent('hashchange'));

export async function listas() {
  const todas = await api('/listas');
  const edita = pode('listas', 2), exclui = pode('listas', 3);
  const cartao = (l) => {
    const entrada = h('input', { class: 'form-control', maxlength: 60, placeholder: 'Novo item', 'aria-label': `Novo item de ${l.titulo}` });
    const geral = ctx.eu.usuario.todas_unidades ? h('input', { type: 'checkbox', class: 'form-check-input', id: `g_${l.chave}` }) : null;
    return h('div', { class: 'col-12 col-lg-6' }, h('div', { class: 'card card-body h-100' },
      h('h2', { class: 'h6' }, l.titulo),
      h('div', { class: 'd-flex flex-wrap gap-2 mb-3' }, l.itens.map((i) => h('span', { class: `badge ${i.geral ? 'text-bg-secondary' : 'text-bg-primary'} d-inline-flex align-items-center gap-1 fs-6 fw-normal`, title: i.geral ? 'Vale para todas as unidades' : 'Somente desta unidade' },
        i.valor,
        exclui && i.id && i.editavel && !l.fixos.includes(i.valor) ? h('button', { class: 'btn-close btn-close-white ms-1', style: 'font-size:.6rem', 'aria-label': `Remover ${i.valor}`, onclick: tentar(async () => {
          if (!window.confirm(`Remover "${i.valor}" da lista?`)) return;
          await api(`/listas/item/${i.id}`, { method: 'DELETE' });
          aviso('Item removido.');
          recarregar();
        }) }) : null))),
      edita ? h('form', { class: 'd-flex flex-wrap gap-2 align-items-center', onsubmit: tentar(async (ev) => {
        ev.preventDefault();
        await api(`/listas/${l.chave}`, { method: 'POST', body: { valor: entrada.value, geral: Boolean(geral?.checked) } });
        aviso('Item adicionado.');
        recarregar();
      }) }, h('div', { class: 'flex-grow-1' }, entrada),
      geral ? h('div', { class: 'form-check' }, geral, h('label', { class: 'form-check-label small', for: `g_${l.chave}` }, 'Todas as unidades')) : null,
      h('button', { class: 'btn btn-primary' }, icone('plus-lg'), ' Adicionar')) : null));
  };
  return h('section', {},
    h('h1', { class: 'h4' }, 'Listas Personalizadas'),
    h('p', { class: 'text-muted' }, 'Crie novos tipos, situações e perfis para os cadastros. Azul: da unidade; cinza: padrão do sistema. Itens em uso ou usados pelo sistema não podem ser removidos.'),
    h('div', { class: 'row g-3' }, todas.map(cartao)));
}
