// Duplicar equipamento: cria vários iguais, mudando só patrimônio, posição e nº de série.
import { h, icone, api, tentar, aviso, modal } from './base.js';

export function duplicarEquipamento(e, salas) {
  let m;
  const salaSel = h('select', { class: 'form-select', id: 'dp_sala' }, h('option', { value: '' }, 'Sem laboratório'), salas.map((s) => h('option', { value: s.id, selected: s.id === e.sala_id }, `${s.acronimo} - ${s.nome}`)));
  const area = h('textarea', { class: 'form-control font-monospace', id: 'dp_linhas', rows: 8, placeholder: 'PAT-0002 ; Mesa 2\nPAT-0003 ; Mesa 3 ; SN12345' });
  const pre = h('input', { class: 'form-control', id: 'dp_pre', placeholder: 'Ex.: PAT-', maxlength: 30 });
  const ini = h('input', { class: 'form-control', id: 'dp_ini', type: 'number', min: 0, value: 1 });
  const qtd = h('input', { class: 'form-control', id: 'dp_qtd', type: 'number', min: 1, max: 100, value: 10 });
  const dig = h('input', { class: 'form-control', id: 'dp_dig', type: 'number', min: 1, max: 8, value: 4 });
  const posPre = h('input', { class: 'form-control', id: 'dp_pos', placeholder: 'Ex.: Mesa ', maxlength: 60 });
  const contador = h('div', { class: 'form-text' });
  const contar = () => { const n = area.value.split('\n').filter((l) => l.trim()).length; contador.textContent = `${n} item(ns) a criar.`; };
  area.addEventListener('input', contar); contar();
  const gerar = () => {
    const n = Math.min(100, Math.max(1, Number(qtd.value) || 1)); const i0 = Number(ini.value) || 0; const d = Math.min(8, Math.max(1, Number(dig.value) || 1));
    area.value = Array.from({ length: n }, (_, k) => [`${pre.value}${String(i0 + k).padStart(d, '0')}`, posPre.value ? `${posPre.value}${k + 1}` : ''].join(' ; ').replace(/ ; $/, '')).join('\n');
    contar();
  };
  const campo = (rotulo, el, col = 'col-6 col-md-3') => h('div', { class: col }, h('label', { class: 'form-label small', for: el.id }, rotulo), el);
  const form = h('form', { onsubmit: tentar(async (ev) => {
    ev.preventDefault();
    const itens = area.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [patrimonio, posicao, numero_serie] = l.split(';').map((x) => x.trim()); return { patrimonio: patrimonio || '', posicao: posicao || '', numero_serie: numero_serie || '' }; });
    if (!itens.length) throw new Error('Informe pelo menos um item.');
    const r = await api(`/equipamentos/${e.id}/duplicar`, { method: 'POST', body: { itens, sala_id: salaSel.value ? Number(salaSel.value) : 0 } });
    m.hide(); aviso(`${r.criados} equipamento(s) criado(s).`); window.location.hash = '#/inventario/equipamentos';
  }) },
  h('p', { class: 'small text-muted' }, `Copia o hardware de ${[e.fabricante, e.modelo].filter(Boolean).join(' ') || e.tipo} (CPU, RAM, discos, sistema, situação, foto). Cada linha vira um equipamento novo.`),
  h('div', { class: 'mb-3' }, h('label', { class: 'form-label', for: 'dp_sala' }, 'Laboratório dos novos equipamentos'), salaSel),
  h('div', { class: 'card card-body mb-3 bg-body-tertiary' }, h('div', { class: 'fw-semibold small mb-2' }, 'Gerar sequência (opcional)'),
    h('div', { class: 'row g-2 align-items-end' }, campo('Prefixo do patrimônio', pre), campo('Começa em', ini), campo('Quantidade', qtd), campo('Dígitos', dig), campo('Prefixo da posição', posPre, 'col-12 col-md-6'),
      h('div', { class: 'col-12 col-md-6' }, h('button', { type: 'button', class: 'btn btn-outline-primary', onclick: gerar }, icone('magic'), ' Gerar lista')))),
  h('label', { class: 'form-label', for: 'dp_linhas' }, 'Itens: um por linha, no formato  patrimônio ; posição ; nº de série'), area, contador,
  h('div', { class: 'form-text' }, 'Só o patrimônio é necessário. Posição e nº de série são opcionais. Patrimônios repetidos são recusados.'),
  h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-primary' }, icone('copy'), ' Criar equipamentos')));
  m = modal('Duplicar equipamento', form, { largo: true });
}
