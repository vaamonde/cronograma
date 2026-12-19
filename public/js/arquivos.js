// Planta baixa e fotos de uma sala/laboratório (dentro da janela de edição da sala)
import { h, icone, api, tentar, aviso } from './base.js';

export function blocoArquivosSala(sala, podeEditar) {
  const area = h('div', { class: 'mt-2' });
  const carregar = async () => {
    const arqs = await api(`/salas/${sala.id}/arquivos`);
    const planta = arqs.find((a) => a.tipo === 'planta');
    const fotos = arqs.filter((a) => a.tipo === 'foto');
    const remover = (a) => (podeEditar ? h('button', { type: 'button', class: 'btn btn-sm btn-outline-danger', 'aria-label': 'Remover arquivo', onclick: tentar(async () => {
      if (!window.confirm('Remover este arquivo?')) return;
      await api(`/salas/${sala.id}/arquivos/${a.id}`, { method: 'DELETE' });
      carregar();
    }) }, icone('trash')) : null);
    const enviar = (tipo, aceita, rotulo) => (podeEditar ? h('input', { type: 'file', accept: aceita, class: 'form-control form-control-sm mt-2', 'aria-label': rotulo, onchange: tentar(async (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      await api(`/salas/${sala.id}/arquivos/${tipo}?nome=${encodeURIComponent(f.name)}`, { method: 'POST', arquivo: f });
      aviso('Arquivo enviado.');
      carregar();
    }) }) : null);
    area.replaceChildren(
      h('h3', { class: 'h6 mt-3' }, 'Planta baixa'),
      planta ? h('div', { class: 'd-flex gap-2 align-items-center' },
        planta.arquivo.endsWith('.pdf') ? h('a', { href: `/arquivos/salas/${planta.arquivo}`, target: '_blank', rel: 'noopener' }, icone('file-earmark-pdf'), ` ${planta.nome_original || 'Planta baixa (PDF)'}`)
          : h('a', { href: `/arquivos/salas/${planta.arquivo}`, target: '_blank', rel: 'noopener' }, h('img', { src: `/arquivos/salas/${planta.arquivo}`, alt: 'Planta baixa', style: 'max-height:140px;max-width:100%' })),
        remover(planta)) : h('p', { class: 'text-muted small mb-0' }, 'Nenhuma planta enviada.'),
      enviar('planta', 'image/png,image/jpeg,image/webp,application/pdf', 'Enviar planta baixa (PDF ou imagem até 6 MB)'),
      h('h3', { class: 'h6 mt-3' }, `Fotos (${fotos.length}/12)`),
      fotos.length ? h('div', { class: 'd-flex flex-wrap gap-2' }, fotos.map((a) => h('div', { class: 'text-center' },
        h('a', { href: `/arquivos/salas/${a.arquivo}`, target: '_blank', rel: 'noopener' }, h('img', { src: `/arquivos/salas/${a.arquivo}`, alt: a.legenda || 'Foto da sala', style: 'height:90px;border-radius:.4rem' })),
        h('div', {}, remover(a))))) : h('p', { class: 'text-muted small mb-0' }, 'Nenhuma foto enviada.'),
      enviar('foto', 'image/png,image/jpeg,image/webp', 'Enviar foto (até 6 MB)'));
  };
  carregar().catch((e) => aviso(e.message, 'danger'));
  return h('div', { class: 'border-top mt-3 pt-2' }, h('h2', { class: 'h6 text-uppercase text-muted mb-0' }, 'Arquivos do laboratório'),
    h('p', { class: 'small text-muted mb-0' }, 'Planta baixa e fotos. Futuramente ligadas ao inventário de equipamentos.'), area);
}
