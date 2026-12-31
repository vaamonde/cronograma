import { h, icone, exportarCSV } from './base.js';

// Tabela com busca, ordenação, exportação CSV e impressão
export function lista({ titulo, colunas, linhas, novo, abrir, extras = [], arquivo, selecao = null, rodape = null }) {
  let filtro = '', ordem = null, asc = true;
  const marcados = new Set(); // selecao: [{ rotulo, icone, classe, fazer(linhasMarcadas) }] liga a escolha de vários registros
  const barra = h('div', { class: 'alert alert-primary py-2 d-flex flex-wrap gap-2 align-items-center nao-imprime', hidden: true });
  const mestre = selecao ? h('input', { type: 'checkbox', class: 'form-check-input', 'aria-label': 'Marcar todos os visíveis', onchange: (e) => { visiveis().forEach((l) => { if (e.target.checked) marcados.add(l.id); else marcados.delete(l.id); }); desenhar(); } }) : null;
  const atualizarBarra = () => {
    barra.hidden = !marcados.size;
    barra.replaceChildren(h('strong', { class: 'me-auto' }, `${marcados.size} selecionado(s)`),
      ...(selecao || []).map((a) => h('button', { type: 'button', class: `btn btn-sm ${a.classe || 'btn-outline-primary'}`, onclick: () => a.fazer(linhas.filter((l) => marcados.has(l.id))) }, a.icone ? icone(a.icone) : null, ` ${a.rotulo}`)),
      h('button', { type: 'button', class: 'btn btn-sm btn-link', onclick: () => { marcados.clear(); desenhar(); } }, 'Limpar seleção'));
    if (mestre) { const v = visiveis(); mestre.checked = v.length > 0 && v.every((l) => marcados.has(l.id)); }
  };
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
      selecao ? h('td', { 'data-r': '', style: 'width:2rem' }, h('input', { type: 'checkbox', class: 'form-check-input', 'aria-label': 'Marcar', checked: marcados.has(l.id), onchange: (e) => { if (e.target.checked) marcados.add(l.id); else marcados.delete(l.id); atualizarBarra(); } })) : null,
      colunas.map((c) => h('td', { 'data-r': c.rotulo }, c.no ? c.no(l) : c.texto(l))),
      abrir ? h('td', { 'data-r': '', class: 'text-end' }, h('button', { class: 'btn btn-sm btn-outline-secondary', 'aria-label': `Abrir ${colunas[0].texto(l)}`, onclick: () => abrir(l) }, icone('pencil-square'), ' Abrir')) : null,
    )) : [h('tr', {}, h('td', { colspan: colunas.length + 2, class: 'text-muted' }, 'Nenhum registro.'))]));
    atualizarBarra();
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
    contagem, barra,
    h('div', { class: 'table-responsive' }, h('table', { class: 'table table-hover align-middle bg-white cartoes' },
      h('thead', {}, h('tr', {}, selecao ? h('th', { style: 'width:2rem' }, mestre) : null, colunas.map((c) => h('th', { role: 'button', title: 'Ordenar', onclick: () => { asc = ordem === c ? !asc : true; ordem = c; desenhar(); } }, c.rotulo)), h('th'))),
      corpo)));
}
