import { h, icone, exportarCSV } from './base.js';

// Tabela com busca, ordenação, exportação CSV e impressão
export function lista({ titulo, colunas, linhas, novo, abrir, extras = [], arquivo }) {
  let filtro = '', ordem = null, asc = true;
  const corpo = h('tbody');
  const contagem = h('small', { class: 'text-muted' });
  const visiveis = () => {
    const t = filtro.toLocaleLowerCase('pt-BR');
    const r = linhas.filter((l) => !t || colunas.some((c) => c.texto(l).toLocaleLowerCase('pt-BR').includes(t)));
    if (ordem) r.sort((a, b) => (asc ? 1 : -1) * String(a[ordem.chave] ?? '').localeCompare(String(b[ordem.chave] ?? ''), 'pt-BR', { numeric: true }));
    return r;
  };
  const desenhar = () => {
    const r = visiveis();
    contagem.textContent = `${r.length} registro(s)`;
    corpo.replaceChildren(...(r.length ? r.map((l) => h('tr', {},
      colunas.map((c) => h('td', { 'data-r': c.rotulo }, c.no ? c.no(l) : c.texto(l))),
      abrir ? h('td', { 'data-r': '', class: 'text-end' }, h('button', { class: 'btn btn-sm btn-outline-secondary', 'aria-label': `Abrir ${colunas[0].texto(l)}`, onclick: () => abrir(l) }, icone('pencil-square'), ' Abrir')) : null,
    )) : [h('tr', {}, h('td', { colspan: colunas.length + 1, class: 'text-muted' }, 'Nenhum registro.'))]));
  };
  desenhar();
  return h('section', {},
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-3' },
      h('h1', { class: 'h4 me-auto mb-0' }, titulo),
      h('div', { class: 'd-flex flex-wrap gap-2 nao-imprime' }, extras,
        h('button', { class: 'btn btn-outline-secondary', onclick: () => exportarCSV(arquivo || titulo, colunas, visiveis()) }, icone('filetype-csv'), ' CSV'),
        h('button', { class: 'btn btn-outline-secondary', onclick: () => window.print() }, icone('printer'), ' Imprimir'),
        novo ? h('button', { class: 'btn btn-primary', onclick: novo }, icone('plus-lg'), ' Novo') : null)),
    h('input', { type: 'search', class: 'form-control mb-2 nao-imprime', placeholder: 'Pesquisar...', 'aria-label': 'Pesquisar', oninput: (e) => { filtro = e.target.value; desenhar(); } }),
    contagem,
    h('div', { class: 'table-responsive' }, h('table', { class: 'table table-hover align-middle bg-white cartoes' },
      h('thead', {}, h('tr', {}, colunas.map((c) => h('th', { role: 'button', title: 'Ordenar', onclick: () => { asc = ordem === c ? !asc : true; ordem = c; desenhar(); } }, c.rotulo)), h('th'))),
      corpo)));
}
