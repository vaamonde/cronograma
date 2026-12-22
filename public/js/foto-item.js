// Foto de um equipamento ou material (uma por item). Clique na foto para ampliar.
import { h, icone, api, tentar, aviso, modal } from './base.js';

export function blocoFoto(rota, item, pasta, podeEditar, depois) {
  const url = item.foto ? `/arquivos/${pasta}/${encodeURIComponent(item.foto)}` : null;
  const enviar = podeEditar ? h('label', { class: 'btn btn-outline-secondary btn-sm mb-0' }, icone('camera'), item.foto ? ' Trocar foto' : ' Adicionar foto',
    h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, onchange: tentar(async (ev) => {
      const f = ev.target.files[0]; if (!f) return;
      if (f.size > 6 * 1024 * 1024) throw new Error('A foto precisa ter até 6 MB.');
      await api(`/${rota}/${item.id}/foto`, { method: 'POST', arquivo: f });
      aviso('Foto salva.'); depois();
    }) })) : null;
  const remover = podeEditar && item.foto ? h('button', { type: 'button', class: 'btn btn-outline-danger btn-sm', 'aria-label': 'Remover foto', onclick: tentar(async () => {
    if (!window.confirm('Remover a foto?')) return;
    await api(`/${rota}/${item.id}/foto`, { method: 'DELETE' }); aviso('Foto removida.'); depois();
  }) }, icone('trash')) : null;
  return h('div', { class: 'foto-item d-flex flex-column gap-2 align-items-start nao-imprime-fora' },
    url ? h('button', { type: 'button', class: 'btn p-0 border-0', 'aria-label': 'Ampliar foto', onclick: () => modal('Foto', h('img', { src: url, alt: 'Foto', class: 'img-fluid d-block mx-auto' }), { largo: true }) },
      h('img', { src: url, alt: 'Foto do item', style: 'height:110px;max-width:160px;object-fit:cover;border-radius:.4rem;border:1px solid var(--bs-border-color)' }))
      : h('div', { class: 'text-muted small d-flex align-items-center justify-content-center border rounded', style: 'height:110px;width:160px' }, icone('image'), h('span', { class: 'ms-1' }, 'Sem foto')),
    h('div', { class: 'd-flex gap-1' }, enviar, remover));
}
