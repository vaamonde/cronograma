// Quadro de Avisos: comunicados da coordenação e do apoio para toda a equipe (texto e imagem),
// com data e hora de publicação e de remoção. Quem publicou acompanha quem já leu; depois de encerrado fica só o registro.
import { h, icone, api, tentar, aviso, modal } from './base.js';
import { recarregar } from './cursos.js';
import { pode } from './telas.js';
import { abas, selo } from './abas.js';

const agoraLocal = (extraMin = 0) => {
  const d = new Date(Date.now() + extraMin * 60000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const quando = (v) => {
  if (!v) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(v);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : v;
};
const COR = { 'No ar': 'success', Agendado: 'info', Encerrado: 'secondary', Expirado: 'secondary' };

export async function avisos(sub) {
  const visao = ['agendados', 'historico'].includes(sub) ? sub : 'ativos';
  const d = await api(`/avisos?visao=${visao}`);
  const ITENS = [['ativos', 'No ar'], ['agendados', 'Agendados'], ['historico', 'Registro (encerrados)']];

  const leituras = async (a) => {
    const r = await api(`/avisos/${a.id}/leituras`);
    modal(`Leituras: ${a.titulo}`, h('div', {},
      h('p', { class: 'small text-muted' }, `${r.lidos.length} leram, ${r.faltam.length} ainda não leram.`),
      r.lidos.length ? h('div', {}, h('h3', { class: 'h6' }, 'Já leram'), h('ul', { class: 'small' }, r.lidos.map((x) => h('li', {}, `${x.nome} - ${quando(x.lido_em)}`)))) : null,
      r.faltam.length ? h('div', {}, h('h3', { class: 'h6' }, 'Ainda não leram'), h('ul', { class: 'small' }, r.faltam.map((x) => h('li', {}, x.nome)))) : null));
  };

  const formulario = (a) => {
    const novo = !a;
    let arquivoNovo = null; let tirarImagem = false;
    const previa = h('div', { class: 'mt-2' });
    const mostrarPrevia = () => {
      previa.replaceChildren();
      if (arquivoNovo) previa.append(h('img', { src: URL.createObjectURL(arquivoNovo), class: 'img-fluid rounded border', style: 'max-height:220px', alt: 'Prévia da imagem' }));
      else if (a?.tem_imagem && !tirarImagem) previa.append(h('img', { src: `/api/avisos/${a.id}/imagem?v=${Date.now()}`, class: 'img-fluid rounded border', style: 'max-height:220px', alt: 'Imagem atual' }));
      if (arquivoNovo || (a?.tem_imagem && !tirarImagem)) previa.append(h('div', {}, h('button', { type: 'button', class: 'btn btn-sm btn-link text-danger p-0 mt-1', onclick: () => { arquivoNovo = null; tirarImagem = true; arq.value = ''; mostrarPrevia(); } }, 'Remover imagem')));
    };
    const arq = h('input', { type: 'file', class: 'form-control', accept: 'image/png,image/jpeg,image/webp', 'aria-label': 'Imagem do aviso', onchange: () => {
      const f = arq.files[0];
      if (f && f.size > 5 * 1024 * 1024) { aviso('A imagem passa de 5 MB.', 'danger'); arq.value = ''; return; }
      arquivoNovo = f || null; tirarImagem = false; mostrarPrevia();
    } });
    const t = h('input', { class: 'form-control', name: 'titulo', maxlength: 160, required: true, value: a?.titulo || '' });
    const tx = h('textarea', { class: 'form-control', name: 'texto', rows: 7, maxlength: 8000, required: true }, a?.texto || '');
    const imp = h('input', { class: 'form-check-input', type: 'checkbox', id: 'av_imp', checked: Boolean(a?.importante) });
    const pub = h('input', { class: 'form-control', type: 'datetime-local', name: 'publicar_em', required: true, value: a ? a.publicar_em.slice(0, 16).replace(' ', 'T') : agoraLocal() });
    const exp = h('input', { class: 'form-control', type: 'datetime-local', name: 'expirar_em', value: a?.expirar_em ? a.expirar_em.slice(0, 16).replace(' ', 'T') : '' });
    let m;
    const form = h('form', { onsubmit: tentar(async () => {
      const corpo = { titulo: t.value, texto: tx.value, importante: imp.checked, publicar_em: pub.value, expirar_em: exp.value };
      const r = await api(novo ? '/avisos' : `/avisos/${a.id}`, { method: novo ? 'POST' : 'PUT', body: corpo });
      if (tirarImagem && a?.tem_imagem) await api(`/avisos/${r.id}/imagem`, { method: 'DELETE' });
      if (arquivoNovo) await api(`/avisos/${r.id}/imagem`, { method: 'POST', arquivo: arquivoNovo });
      aviso(novo ? 'Aviso publicado.' : 'Aviso salvo.'); m.hide(); recarregar();
    }) },
    h('div', { class: 'mb-3' }, h('label', { class: 'form-label', for: 'av_t' }, 'Título *'), Object.assign(t, { id: 'av_t' })),
    h('div', { class: 'mb-3' }, h('label', { class: 'form-label', for: 'av_x' }, 'Texto do aviso *'), Object.assign(tx, { id: 'av_x' })),
    h('div', { class: 'mb-3' }, h('label', { class: 'form-label', for: 'av_i' }, 'Imagem (opcional, PNG, JPG ou WEBP até 5 MB)'), Object.assign(arq, { id: 'av_i' }), previa),
    h('div', { class: 'row g-3 mb-3' },
      h('div', { class: 'col-12 col-md-6' }, h('label', { class: 'form-label' }, 'Entra no ar em *', pub), h('div', { class: 'form-text' }, 'Se for agora, o aviso aparece na hora e vira alerta para a equipe.')),
      h('div', { class: 'col-12 col-md-6' }, h('label', { class: 'form-label' }, 'Sai do ar em (opcional)', exp), h('div', { class: 'form-text' }, 'Em branco: fica até você encerrar. Depois de sair do ar, só você e a coordenação veem o registro.'))),
    h('div', { class: 'form-check form-switch mb-3' }, imp, h('label', { class: 'form-check-label', for: 'av_imp' }, 'Importante (destaque e alerta de atenção)')),
    h('div', { class: 'text-end' }, h('button', { class: 'btn btn-primary' }, novo ? 'Publicar' : 'Salvar')));
    m = modal(novo ? 'Novo aviso' : 'Editar aviso', form, { largo: true });
    mostrarPrevia();
  };

  const cartao = (a) => {
    const ativo = a.situacao === 'No ar';
    const marcarLido = tentar(async () => { await api(`/avisos/${a.id}/lido`, { method: 'POST' }); aviso('Leitura registrada.'); recarregar(); });
    return h('div', { class: 'col-12 col-xl-6' }, h('div', { class: `card h-100 ${a.importante && ativo ? 'border-warning border-2' : ''}` },
      a.tem_imagem ? h('img', { src: `/api/avisos/${a.id}/imagem`, class: 'card-img-top', style: 'max-height:260px;object-fit:cover', alt: `Imagem do aviso ${a.titulo}`, loading: 'lazy' }) : null,
      h('div', { class: 'card-body d-flex flex-column' },
        h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-1' }, a.importante ? selo('Importante', 'warning') : null, selo(a.situacao, COR[a.situacao] || 'secondary'),
          h('small', { class: 'text-muted ms-auto' }, `Publicado ${quando(a.publicar_em)}${a.expirar_em ? ` · sai ${quando(a.expirar_em)}` : ''}`)),
        h('h2', { class: 'h5' }, a.titulo),
        h('p', { class: 'mb-2', style: 'white-space:pre-wrap' }, a.texto),
        h('div', { class: 'small text-muted mb-2' }, `Por ${a.autor || 'usuário removido'}${a.encerrado_em ? ` · encerrado em ${quando(a.encerrado_em)}` : ''}`),
        h('div', { class: 'd-flex flex-wrap gap-2 mt-auto align-items-center' },
          ativo ? (a.lido ? h('span', { class: 'text-success small' }, icone('check2-circle'), ' Você já leu') : h('button', { class: 'btn btn-sm btn-success', onclick: marcarLido }, icone('check2'), ' Li e estou ciente')) : null,
          a.pode_ver_leituras ? h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: tentar(() => leituras(a)) }, icone('eye'), ` Leituras (${a.lidos}/${d.total_equipe})`) : null,
          a.pode_editar && a.situacao !== 'Encerrado' && a.situacao !== 'Expirado' ? h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => formulario(a) }, icone('pencil'), ' Editar') : null,
          a.pode_editar && (a.situacao === 'No ar' || a.situacao === 'Agendado') ? h('button', { class: 'btn btn-sm btn-outline-danger ms-auto', onclick: tentar(async () => {
            if (!window.confirm('Encerrar este aviso agora? Ele sai do ar e fica só no registro.')) return;
            await api(`/avisos/${a.id}/encerrar`, { method: 'POST' }); aviso('Aviso encerrado.'); recarregar();
          }) }, icone('x-octagon'), ' Encerrar agora') : null))));
  };

  const vazio = { ativos: 'Nenhum aviso no ar no momento.', agendados: 'Nenhum aviso agendado.', historico: 'Nenhum aviso encerrado para consultar.' }[visao];
  return h('section', {},
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-2' }, h('h1', { class: 'h4 me-auto mb-0' }, icone('megaphone'), ' Quadro de Avisos'),
      d.pode_publicar ? h('button', { class: 'btn btn-primary', onclick: () => formulario(null) }, icone('plus-lg'), ' Novo aviso') : null),
    h('p', { class: 'text-muted small' }, 'Informações importantes da instituição, das turmas e das aulas, publicadas pela coordenação e pelo apoio. Cada aviso no ar também chega como alerta (sino). ',
      visao === 'historico' ? 'O registro mostra os avisos que você publicou (a coordenação vê todos).' : ''),
    abas('avisos', ITENS, visao),
    h('div', { class: 'row g-3' }, ...(d.avisos.length ? d.avisos.map(cartao) : [h('p', { class: 'text-muted' }, vazio)])));
}

// Bloco do Painel: avisos no ar (os não lidos e importantes primeiro). Aparece só se houver aviso.
export async function blocoAvisos() {
  if (!pode('avisos')) return null;
  const d = await api('/avisos?visao=ativos');
  if (!d.avisos.length) return null;
  const ordem = [...d.avisos].sort((a, b) => Number(a.lido) - Number(b.lido) || Number(b.importante) - Number(a.importante));
  const itens = ordem.slice(0, 3);
  const caixa = h('div', { class: 'card card-body mb-3 border-primary' });
  const desenhar = () => caixa.replaceChildren(
    h('div', { class: 'd-flex align-items-center mb-2' }, h('h2', { class: 'h6 mb-0 me-auto' }, icone('megaphone'), ` Quadro de Avisos (${d.avisos.length})`), h('a', { href: '#/avisos', class: 'small' }, 'Ver todos')),
    ...itens.map((a) => h('div', { class: `border-start border-4 ps-3 mb-2 ${a.importante ? 'border-warning' : 'border-primary'} ${a.lido ? 'opacity-75' : ''}` },
      h('div', { class: 'd-flex flex-wrap gap-2 align-items-center' }, h('strong', {}, a.titulo), a.importante ? selo('Importante', 'warning') : null,
        h('small', { class: 'text-muted ms-auto' }, `${a.autor || ''} · ${quando(a.publicar_em)}`)),
      h('div', { class: 'small', style: 'white-space:pre-wrap;max-height:4.5em;overflow:hidden' }, a.texto),
      a.tem_imagem ? h('small', { class: 'text-muted' }, icone('image'), ' com imagem ') : null,
      a.lido ? h('small', { class: 'text-success' }, icone('check2-circle'), ' lido') : h('button', { class: 'btn btn-sm btn-link p-0', onclick: tentar(async () => { await api(`/avisos/${a.id}/lido`, { method: 'POST' }); a.lido = true; desenhar(); }) }, 'Li e estou ciente'))));
  desenhar();
  return caixa;
}
