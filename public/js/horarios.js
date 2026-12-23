// Horários de funcionamento da unidade (dentro da janela de edição da unidade)
import { h, api, aviso, ajuda } from './base.js';

const PADRAO = [
  ['Semana', 'Funcionamento', 1, '08:00', '22:30'], ['Semana', 'Manhã', 1, '08:00', '12:00'], ['Semana', 'Tarde', 1, '13:30', '17:30'], ['Semana', 'Noite', 1, '19:00', '22:30'],
  ['Sábado', 'Funcionamento', 1, '08:00', '12:00'], ['Sábado', 'Manhã', 1, '08:00', '12:00'], ['Sábado', 'Tarde', 0, '13:30', '17:30'],
].map(([grupo, periodo, ativo, inicio, fim]) => ({ grupo, periodo, ativo, inicio, fim }));
const GRUPOS = [['Semana', 'Segunda a sexta'], ['Sábado', 'Sábado']];

export function blocoHorarios(unidade, podeEditar) {
  const area = h('div', { class: 'mt-2' });
  let dados = [];
  const erro = h('div', { class: 'alert alert-danger py-2 small', role: 'alert', hidden: true });
  const chave = (x) => `${x.grupo}|${x.periodo}`;
  const desenhar = () => {
    const linha = (x) => {
      const func = x.periodo === 'Funcionamento';
      return h('tr', {},
        h('td', {}, func ? h('strong', {}, 'Unidade aberta') : x.periodo),
        h('td', { class: 'text-center' }, func ? '' : h('input', { type: 'checkbox', class: 'form-check-input', 'data-k': chave(x), 'data-c': 'ativo', checked: Boolean(Number(x.ativo)), 'aria-label': `${x.periodo} ofertado` })),
        h('td', {}, h('input', { type: 'time', class: 'form-control form-control-sm', 'data-k': chave(x), 'data-c': 'inicio', value: x.inicio, required: true, 'aria-label': `${x.periodo} início` })),
        h('td', {}, h('input', { type: 'time', class: 'form-control form-control-sm', 'data-k': chave(x), 'data-c': 'fim', value: x.fim, required: true, 'aria-label': `${x.periodo} fim` })));
    };
    area.replaceChildren(
      ...GRUPOS.map(([g, rotulo]) => h('div', { class: 'mb-3' }, h('h3', { class: 'h6 mb-1' }, rotulo),
        h('table', { class: 'table table-sm align-middle mb-0' },
          h('thead', {}, h('tr', {}, ['Período', 'Ofertado', 'Início', 'Fim'].map((t) => h('th', {}, t)))),
          h('tbody', {}, dados.filter((x) => x.grupo === g).map(linha))))),
      erro,
      podeEditar ? h('div', { class: 'd-flex gap-2 justify-content-end' },
        h('button', { type: 'button', class: 'btn btn-outline-secondary btn-sm', onclick: () => { dados = PADRAO.map((p) => ({ ...p })); desenhar(); aviso('Horários padrão carregados. Clique em Salvar horários para gravar.', 'info'); } }, 'Restaurar padrão'),
        h('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: salvarComAviso }, 'Salvar horários')) : null);
  };
  // O erro aparece aqui mesmo (o aviso flutuante ficaria em cima do botão)
  const salvarComAviso = async () => {
    erro.hidden = true;
    try { await salvar(); } catch (e) { erro.textContent = e.message; erro.hidden = false; }
  };
  const salvar = async () => {
    const horarios = dados.map((x) => {
      const q = (c) => area.querySelector(`[data-k="${chave(x)}"][data-c="${c}"]`);
      return { grupo: x.grupo, periodo: x.periodo, ativo: x.periodo === 'Funcionamento' ? true : q('ativo').checked, inicio: q('inicio').value, fim: q('fim').value };
    });
    const r = await api(`/unidades/${unidade.id}/horarios`, { method: 'PUT', body: { horarios } });
    dados = r.horarios; desenhar();
    aviso('Horários da unidade salvos.');
  };
  api(`/unidades/${unidade.id}/horarios`).then((r) => { dados = r.horarios; desenhar(); }).catch((e) => aviso(e.message, 'danger'));
  return h('div', { class: 'border-top mt-3 pt-2' },
    h('h2', { class: 'h6 text-uppercase text-muted mb-0' }, 'Horários de funcionamento ', ajuda('Define quando a unidade abre e os períodos de aula. A escala dos docentes precisa caber no horário de funcionamento, e a agenda avisa quando a aula não cabe na jornada do docente. O sábado à tarde fica desligado até voltar a ser ofertado.', 'Horários de funcionamento')),
    h('p', { class: 'small text-muted' }, 'Padrão: manhã 08:00-12:00, tarde 13:30-17:30 e noite 19:00-22:30. Sábado: manhã; a tarde é opcional.'), area);
}
