// PO (Plano de Oferta) e PC (Plano de Curso) em PDF: envio, substituição e leitura na própria tela.
import { h, icone, api, tentar, aviso, modal } from './base.js';

const TIPOS = [['PO', 'Plano de Oferta (PO)'], ['PC', 'Plano de Curso (PC)']];
const tam = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export function verPdf(titulo, arquivo) {
  const url = `/arquivos/cursos/${encodeURIComponent(arquivo)}`;
  modal(titulo, h('div', {}, h('iframe', { src: url, title: titulo, class: 'w-100 border rounded', style: 'height:70vh' }),
    h('p', { class: 'small mt-2 mb-0' }, 'Se o PDF não aparecer neste aparelho, ', h('a', { href: url, target: '_blank', rel: 'noopener' }, 'abra em outra aba'), '.')), { largo: true });
}

export async function blocoPdf(curso, edita) {
  const area = h('div', { class: 'row g-2' });
  const carregar = async () => {
    const lista = await api(`/cursos/${curso.id}/arquivos`);
    area.replaceChildren(...TIPOS.map(([tipo, rotulo]) => {
      const a = lista.find((x) => x.tipo === tipo);
      return h('div', { class: 'col-12 col-md-6' }, h('div', { class: 'border rounded p-2 h-100' },
        h('div', { class: 'fw-semibold' }, icone('file-earmark-pdf'), ` ${rotulo}`),
        a ? h('div', { class: 'small text-muted' }, `${a.nome_original || a.arquivo} · ${tam(a.tamanho)}`) : h('div', { class: 'small text-muted' }, 'Nenhum PDF enviado.'),
        h('div', { class: 'd-flex flex-wrap gap-2 mt-2 align-items-center' },
          a ? h('button', { type: 'button', class: 'btn btn-outline-primary btn-sm', onclick: () => verPdf(`${curso.acronimo} - ${rotulo}`, a.arquivo) }, icone('eye'), ' Ver') : null,
          a ? h('a', { class: 'btn btn-outline-secondary btn-sm', href: `/arquivos/cursos/${encodeURIComponent(a.arquivo)}`, target: '_blank', rel: 'noopener' }, icone('box-arrow-up-right'), ' Nova aba') : null,
          edita ? h('label', { class: 'btn btn-outline-secondary btn-sm mb-0' }, icone('upload'), a ? ' Substituir' : ' Enviar PDF',
            h('input', { type: 'file', accept: 'application/pdf', hidden: true, onchange: tentar(async (ev) => {
              const f = ev.target.files[0]; if (!f) return;
              if (f.type !== 'application/pdf') throw new Error('Envie um arquivo PDF.');
              await api(`/cursos/${curso.id}/arquivos/${tipo}?nome=${encodeURIComponent(f.name)}`, { method: 'POST', arquivo: f });
              aviso('PDF enviado.'); await carregar();
            }) })) : null,
          a && edita ? h('button', { type: 'button', class: 'btn btn-outline-danger btn-sm', 'aria-label': `Remover ${rotulo}`, onclick: tentar(async () => { if (!window.confirm('Remover este PDF?')) return; await api(`/cursos/${curso.id}/arquivos/${tipo}`, { method: 'DELETE' }); aviso('PDF removido.'); await carregar(); }) }, icone('trash')) : null)));
    }));
  };
  await carregar();
  return h('details', { class: 'card card-body mb-3', open: false }, h('summary', { class: 'fw-semibold' }, icone('file-earmark-pdf'), ' PO e PC em PDF'), h('div', { class: 'mt-2' }, area, h('p', { class: 'small text-muted mt-2 mb-0' }, 'PDF até 15 MB. Cada tipo guarda um arquivo; enviar outro substitui o anterior.')));
}
