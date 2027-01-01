import { h, dataBR, ajuda } from './base.js';

// Monta um formulário a partir da definição de campos do servidor
export function campos(defs, valores = {}, prefixo = 'f') {
  // Grade padrão do sistema: cada campo ocupa 3 linhas (rótulo, entrada, dica) alinhadas com os vizinhos da mesma fila
  const raiz = h('div', { class: 'form-grade' }, defs.map((c) => {
    const id = `${prefixo}_${c.nome}`;
    const v = valores[c.nome] ?? c.inicial ?? '';
    const col = { class: 'campo', style: `--c:${c.col || (c.tipo === 'bool' ? 4 : 12)}`, ...(c.se ? { 'data-se': c.se.campo, 'data-contem': c.se.contem } : {}) };
    const comum = { id, name: c.nome, required: c.obrig && c.tipo !== 'set' };
    const dica = h('div', { class: 'form-text campo-dica' }, c.dica || '');
    const rotulo = (tag = 'label', extra = {}) => h(tag, { class: 'form-label campo-rotulo', ...extra }, h('span', {}, c.rotulo, c.obrig ? ' *' : '', c.ajuda ? ajuda(c.ajuda, c.rotulo) : null));
    if (c.tipo === 'bool') {
      return h('div', col, h('div', { class: 'campo-rotulo', 'aria-hidden': 'true' }),
        h('div', { class: 'form-check form-switch campo-chave' },
          h('input', { ...comum, type: 'checkbox', class: 'form-check-input', checked: Boolean(Number(v)) }),
          h('label', { class: 'form-check-label', for: id }, c.rotulo), c.ajuda ? ajuda(c.ajuda, c.rotulo) : null), dica);
    }
    if (c.tipo === 'set') {
      const marcados = String(v).split(',');
      return h('div', { ...col, role: 'group', 'aria-label': c.rotulo }, rotulo('div'),
        h('div', { class: 'campo-opcoes' }, c.opcoes.map((o, i) => h('div', { class: 'form-check form-check-inline' },
          h('input', { type: 'checkbox', class: 'form-check-input', id: `${id}_${i}`, name: c.nome, value: o, checked: marcados.includes(o), 'data-set': true }),
          h('label', { class: 'form-check-label', for: `${id}_${i}` }, o)))), dica);
    }
    let entrada;
    if (c.tipo === 'enum') {
      entrada = h('select', { ...comum, class: 'form-select' }, h('option', { value: '' }, 'Selecione...'),
        c.opcoes.map((o) => { const val = typeof o === 'object' ? o.valor : o; return h('option', { value: val, selected: String(val) === String(v) }, typeof o === 'object' ? o.texto : o); }));
    } else if (c.tipo === 'area') {
      entrada = h('textarea', { ...comum, class: 'form-control', rows: c.max > 3000 ? 9 : 3, maxlength: c.max }, String(v));
    } else {
      const type = { int: 'number', dec: 'number', data: 'date', hora: 'time', email: 'email', url: 'url' }[c.tipo] || 'text';
      entrada = h('input', { ...comum, type, class: 'form-control', value: v, step: c.tipo === 'dec' ? 'any' : null, maxlength: c.tipo === 'texto' ? c.max || 160 : null });
    }
    return h('div', col, rotulo('label', { for: id }), entrada, dica);
  }));
  // Campos que só aparecem conforme outro campo (ex.: local externo quando o tipo da sala é Externa)
  for (const el of raiz.querySelectorAll('[data-se]')) {
    const origem = raiz.querySelector(`[name="${el.dataset.se}"]`);
    if (!origem) continue;
    const atualizar = () => { el.hidden = !String(origem.value).toLocaleLowerCase('pt-BR').includes(el.dataset.contem); };
    origem.addEventListener('change', atualizar);
    atualizar();
  }
  return raiz;
}

export function ler(form, defs) {
  const o = {};
  for (const c of defs) {
    if (c.tipo === 'set') o[c.nome] = [...form.querySelectorAll(`input[data-set][name="${c.nome}"]:checked`)].map((i) => i.value);
    else if (c.tipo === 'bool') o[c.nome] = form.elements[c.nome].checked;
    else o[c.nome] = form.elements[c.nome].value;
  }
  return o;
}

export function texto(c, v) {
  if (c.tipo === 'bool') return Number(v) ? 'Sim' : 'Não';
  if (v === null || v === undefined) return '';
  if (c.tipo === 'data') return dataBR(v);
  if (c.tipo === 'enum') { const o = c.opcoes.find((x) => typeof x === 'object' && String(x.valor) === String(v)); if (o) return o.texto; }
  if (c.tipo === 'set') return String(v).split(',').length === c.opcoes.length ? 'Todos' : String(v).replaceAll(',', ', ');
  if (c.tipo === 'cnpj') return String(v).replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
  return String(v);
}
