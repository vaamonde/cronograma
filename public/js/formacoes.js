// Blocos do perfil do docente: treinamentos PDE, certificações (com vencimento) e carga 70/30.
import { h, icone, api, tentar, aviso, modal, dataBR, ajuda } from './base.js';

const EMISSORES = ['AWS', 'Google Cloud', 'Microsoft', 'Cisco', 'Furukawa', 'CompTIA', 'Red Hat', 'Senac / PDE'];
const TIPOS = ['Treinamento PDE', 'Certificação', 'Outro curso'];
const n1 = (v) => (v === null || v === undefined ? '' : String(Math.round(Number(v) * 10) / 10).replace('.', ','));
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function situacao(vence) {
  if (!vence) return ['Sem validade', 'secondary'];
  const dias = Math.round((new Date(`${vence}T12:00:00`) - new Date(`${hojeISO()}T12:00:00`)) / 864e5);
  return dias < 0 ? ['Vencida', 'danger'] : dias <= 60 ? [`Vence em ${dias} dia(s)`, 'warning'] : ['Em dia', 'success'];
}

export async function blocoFormacoes(funcId, { edita }) {
  const corpo = h('div');
  const desenhar = async () => {
    const itens = await api(`/funcionarios/${funcId}/formacoes`);
    corpo.replaceChildren(
      h('div', { class: 'd-flex align-items-center gap-2 mb-2' }, h('h2', { class: 'h6 mb-0 me-auto' }, 'Treinamentos PDE e certificações', ajuda('Registre treinamentos do PDE, certificações de fabricantes (AWS, Google Cloud, Microsoft, Cisco, Furukawa...) e outros cursos. Informe a data de vencimento para o sistema avisar o docente e a coordenação 60 dias antes.', 'Formações')),
        edita ? h('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => formulario(null) }, icone('plus-lg'), ' Adicionar') : null),
      itens.length ? h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle mb-0' },
        h('thead', {}, h('tr', {}, ['Tipo', 'Título', 'Emissor', 'Obtido', 'Vence', 'Situação', ''].map((c) => h('th', {}, c)))),
        h('tbody', {}, itens.map((f) => { const [t, cor] = situacao(f.vence_em); return h('tr', {}, h('td', {}, f.tipo), h('td', {}, f.titulo, f.registrado_ss ? h('span', { class: 'badge text-bg-light border ms-1', title: 'Registrado no Sistema SS' }, 'SS') : null), h('td', {}, f.emissor || ''), h('td', {}, dataBR(f.obtido_em)), h('td', {}, dataBR(f.vence_em)),
          h('td', {}, h('span', { class: `badge text-bg-${cor}` }, t)), h('td', { class: 'text-end' }, edita ? h('button', { type: 'button', class: 'btn btn-outline-secondary btn-sm', 'aria-label': `Editar ${f.titulo}`, onclick: () => formulario(f) }, icone('pencil-square')) : null)); }))))
        : h('p', { class: 'text-muted mb-0' }, 'Nada registrado.'));
  };
  function formulario(f) {
    const v = f || { tipo: 'Certificação', titulo: '', emissor: '', obtido_em: '', vence_em: '', registrado_ss: 0, observacao: '' };
    let m;
    const entrada = (nome, rotulo, tipo = 'text', extra = {}) => h('div', { class: extra.col || 'col-12' }, h('label', { class: 'form-label', for: `fm_${nome}` }, rotulo, extra.obrig ? ' *' : ''), h('input', { id: `fm_${nome}`, name: nome, type: tipo, class: 'form-control', value: v[nome] || '', required: extra.obrig, maxlength: extra.max, list: extra.list }));
    const form = h('form', { onsubmit: tentar(async () => {
      const e = form.elements;
      const body = { tipo: e.tipo.value, titulo: e.titulo.value, emissor: e.emissor.value, obtido_em: e.obtido_em.value || null, vence_em: e.vence_em.value || null, registrado_ss: e.registrado_ss.checked ? 1 : 0, observacao: e.observacao.value };
      await api(f ? `/formacoes/${f.id}` : `/funcionarios/${funcId}/formacoes`, { method: f ? 'PUT' : 'POST', body });
      aviso('Salvo.'); m.hide(); await desenhar();
    }) }, h('div', { class: 'row g-3' },
      h('div', { class: 'col-12' }, h('label', { class: 'form-label', for: 'fm_tipo' }, 'Tipo *'), h('select', { id: 'fm_tipo', name: 'tipo', class: 'form-select' }, TIPOS.map((t) => h('option', { value: t, selected: t === v.tipo }, t)))),
      entrada('titulo', 'Título', 'text', { obrig: true, max: 160 }), entrada('emissor', 'Fabricante / emissor', 'text', { max: 80, list: 'fm_emissores' }),
      h('datalist', { id: 'fm_emissores' }, EMISSORES.map((e) => h('option', { value: e }))),
      entrada('obtido_em', 'Obtido em', 'date', { col: 'col-6' }), entrada('vence_em', 'Vence em', 'date', { col: 'col-6' }),
      h('div', { class: 'col-12' }, h('div', { class: 'form-check form-switch' }, h('input', { type: 'checkbox', class: 'form-check-input', name: 'registrado_ss', id: 'fm_ss', checked: Boolean(Number(v.registrado_ss)) }), h('label', { class: 'form-check-label', for: 'fm_ss' }, 'Registrado no Sistema SS'))),
      entrada('observacao', 'Observação', 'text', { max: 255 })),
    h('div', { class: 'd-flex justify-content-end gap-2 mt-3' },
      f ? h('button', { type: 'button', class: 'btn btn-outline-danger me-auto', onclick: tentar(async () => { if (!window.confirm('Excluir este registro?')) return; await api(`/formacoes/${f.id}`, { method: 'DELETE' }); aviso('Excluído.'); m.hide(); await desenhar(); }) }, icone('trash'), ' Excluir') : null,
      h('button', { class: 'btn btn-primary' }, 'Salvar')));
    m = modal(f ? 'Editar formação' : 'Nova formação', form);
  }
  await desenhar();
  return h('div', { class: 'card card-body mb-3' }, corpo);
}

export async function blocoCarga(funcId) {
  const r = await api(`/docentes/carga?docente=${funcId}&semanas=4`);
  const d = r.itens[0];
  if (!d) return null;
  const COR = { Equilibrada: 'success', Sobrecarga: 'danger', 'Acima da meta': 'warning', 'Abaixo da meta': 'info' };
  return h('div', { class: 'card card-body mb-3' },
    h('div', { class: 'd-flex align-items-center gap-2 mb-2' }, h('h2', { class: 'h6 mb-0 me-auto' }, 'Carga 70/30 (próximas 4 semanas)', ajuda('Percentual da carga horária semanal ocupado por aulas. A meta padrão é 70% em sala e 30% de planejamento (diário, feedback, treinamentos). Acima de 100% é sobrecarga.', 'Regra 70/30')), h('span', { class: `badge text-bg-${COR[d.situacao] || 'secondary'}` }, d.situacao)),
    d.ch_semanal === null ? h('p', { class: 'text-muted mb-0' }, 'Informe a carga horária semanal no cadastro para calcular.') : h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm mb-0' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Semana'), h('th', {}, 'Aulas'), h('th', {}, 'Esperado'), h('th', {}, 'Em sala'), h('th', {}, 'Planejamento'))),
      h('tbody', {}, d.semanas.map((s) => h('tr', {}, h('td', {}, dataBR(s.inicio)), h('td', {}, `${n1(s.aulas_h)} h`), h('td', {}, s.esperada_h === null ? '-' : `${n1(s.esperada_h)} h`), h('td', { class: s.situacao === 'Sobrecarga' ? 'text-danger fw-bold' : '' }, s.pct === null ? '-' : `${n1(s.pct)}%`), h('td', {}, s.plan_h === null ? '-' : `${n1(s.plan_h)} h`)))),
      h('tfoot', {}, h('tr', { class: 'fw-bold' }, h('td', { colspan: 3 }, `Média (meta ${d.meta}%)`), h('td', {}, d.media_pct === null ? '-' : `${n1(d.media_pct)}%`), h('td'))))));
}
