// Contratos (CLT, PJ e PF) e escala semanal flexível 5x2 na ficha do funcionário
import { h, icone, api, tentar, aviso, modal, dataBR, ajuda } from './base.js';

const DIAS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const min = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const fmt = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
// Mesmas regras do servidor (o servidor é quem decide): cada período completo dentro da jornada vale 4 h
// (manhã+tarde = 8 h, tarde+noite = 8 h, um período = 4 h; o almoço/janta de 1 h já está nessa conta).
const PADRAO = [['Semana', 'Manhã', 1, '08:00', '12:00'], ['Semana', 'Tarde', 1, '13:30', '17:30'], ['Semana', 'Noite', 1, '19:00', '22:30'], ['Sábado', 'Manhã', 1, '08:00', '12:00'], ['Sábado', 'Tarde', 0, '13:30', '17:30']]
  .map(([grupo, periodo, ativo, inicio, fim]) => ({ grupo, periodo, ativo, inicio, fim }));
const janelas = (horarios, dia) => (horarios?.length ? horarios : PADRAO).filter((x) => x.grupo === (dia === 6 ? 'Sábado' : 'Semana') && x.periodo !== 'Funcionamento' && Number(x.ativo))
  .map((x) => [min(x.inicio), min(x.fim)]);
export const horasDia = (ent, sai, jan = janelas(null, 1)) => {
  const a = min(ent), b = min(sai);
  if (a === null || b === null || b <= a) return 0;
  const n = jan.filter(([i, e]) => a <= i && b >= e).length;
  return n ? n * 4 : (b - a) / 60;
};

// Escala: tabela com entrada/saída por dia, horas líquidas, dias trabalhados e descanso entre jornadas
export function blocoEscala(f, editavel, horarios = null) {
  const temEscala = Object.keys(f.escala || {}).length > 0;
  const legado = !temEscala && Object.keys(f.jornada || {}).length > 0;
  const linhas = DIAS.map((d, i) => {
    const e = f.escala?.[i + 1] || {};
    return { dia: i + 1, nome: d, ent: h('input', { type: 'time', class: 'form-control form-control-sm', 'data-esc': 'entrada', 'data-dia': i + 1, value: e.entrada || '', 'aria-label': `${d}: entrada` }),
      sai: h('input', { type: 'time', class: 'form-control form-control-sm', 'data-esc': 'saida', 'data-dia': i + 1, value: e.saida || '', 'aria-label': `${d}: saída` }), horas: h('td', { class: 'text-end' }) };
  });
  const resumo = h('p', { class: 'mb-1 mt-2' });
  const avisos = h('ul', { class: 'small text-danger mb-0' });
  const calcular = () => {
    let total = 0, dias = 0;
    const lista = [];
    for (const l of linhas) {
      const h1 = horasDia(l.ent.value, l.sai.value, janelas(horarios, l.dia));
      l.horas.textContent = h1 ? `${fmt(h1)} h` : '';
      if (l.ent.value && l.sai.value) { dias++; total += h1; lista.push(l); }
    }
    resumo.replaceChildren('Dias trabalhados: ', h('strong', { class: dias > 5 ? 'text-danger' : '' }, `${dias}`), ' de 5 · Total na semana: ', h('strong', {}, `${fmt(total)} h`));
    const msgs = [];
    if (dias > 5) msgs.push('Escala 5x2: no máximo 5 dias de trabalho e 2 de descanso.');
    for (let k = 1; k < lista.length; k++) {
      const x = lista[k - 1], y = lista[k];
      if (y.dia !== x.dia + 1) continue;
      const desc = (24 * 60 - min(x.sai.value) + min(y.ent.value)) / 60;
      if (desc < 11) msgs.push(`${x.nome} (saída ${x.sai.value}) e ${y.nome} (entrada ${y.ent.value}): só ${fmt(desc)} h de descanso; o mínimo é 11 h.`);
    }
    avisos.replaceChildren(...msgs.map((m) => h('li', {}, m)));
  };
  linhas.forEach((l) => { l.ent.oninput = calcular; l.sai.oninput = calcular; });
  const corpo = h('div', {},
    h('p', { class: 'small text-muted' }, 'Regra 5x2: cinco dias de trabalho e dois de descanso, com horários livres em cada dia. Entre a saída de um dia e a entrada do dia seguinte são necessárias pelo menos 11 horas. Cada período completo (manhã, tarde ou noite) conta 4 horas de trabalho, mesmo a noite, que tem 3,5 h em sala: manhã e tarde (08:00 às 17:30) ou tarde e noite (13:30 às 22:30) somam 8 h, e um período soma 4 h. O almoço ou a janta de 1 hora já está nessa conta.'),
    legado ? h('div', { class: 'alert alert-info py-2 small' }, `Esta jornada foi cadastrada só em horas por dia (${DIAS.map((d, i) => (f.jornada[i + 1] ? `${d} ${fmt(Number(f.jornada[i + 1]))}h` : null)).filter(Boolean).join(', ')}). Preencha entrada e saída para usar a escala flexível; enquanto isso, as horas atuais são mantidas.`) : null,
    h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle mb-0' },
      h('thead', {}, h('tr', {}, ['Dia', 'Entrada', 'Saída', 'Horas'].map((t, i) => h('th', { class: i === 3 ? 'text-end' : '' }, t)))),
      h('tbody', {}, linhas.map((l) => h('tr', {}, h('td', {}, l.nome), h('td', {}, l.ent), h('td', {}, l.sai), l.horas))))),
    resumo, avisos);
  calcular();
  // Valor a enviar ao salvar: null quando nada mudou na jornada antiga (para não apagar)
  const ler = () => {
    const algum = linhas.some((l) => l.ent.value || l.sai.value);
    if (legado && !algum) return undefined;
    return Object.fromEntries(linhas.filter((l) => l.ent.value || l.sai.value).map((l) => [l.dia, { entrada: l.ent.value, saida: l.sai.value }]));
  };
  return { no: h('fieldset', { disabled: !editavel }, corpo), ler };
}

// Contratos: histórico CLT/PJ/PF com carência
export function blocoContratos(f, editavel, apagavel) {
  const recarregar = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  const cor = { CLT: 'primary', PJ: 'info', PF: 'secondary' };
  const hoje = new Date().toISOString().slice(0, 10);
  const situacao = (c) => (c.inicio > hoje ? 'Futuro' : !c.fim || c.fim >= hoje ? 'Vigente' : 'Encerrado');
  const form = (c) => {
    let m;
    const el = h('form', { class: 'row g-2', onsubmit: tentar(async () => {
      const x = el.elements;
      const body = { vinculo: x.vinculo.value, inicio: x.inicio.value, fim: x.fim.value || null, carencia_meses: x.carencia.value, observacao: x.obs.value };
      await api(c ? `/contratos/${c.id}` : `/funcionarios/${f.id}/contratos`, { method: c ? 'PUT' : 'POST', body });
      aviso('Contrato salvo.'); m.hide(); recarregar();
    }) },
    h('label', { class: 'col-md-4' }, 'Vínculo', h('select', { name: 'vinculo', class: 'form-select', required: true, onchange: () => atualizar() },
      [['CLT', 'CLT'], ['PJ', 'PJ (Pessoa Jurídica)'], ['PF', 'PF (Pessoa Física)']].map(([v, t]) => h('option', { value: v, selected: (c?.vinculo || 'CLT') === v }, t)))),
    h('label', { class: 'col-6 col-md-4' }, 'Início', h('input', { type: 'date', name: 'inicio', class: 'form-control', required: true, value: c?.inicio || '' })),
    h('label', { class: 'col-6 col-md-4' }, h('span', { id: 'ct_fim' }, 'Término'), h('input', { type: 'date', name: 'fim', class: 'form-control', value: c?.fim || '' })),
    h('label', { class: 'col-6 col-md-4', id: 'ct_car' }, 'Carência (meses)', ajuda('Tempo que a pessoa precisa esperar depois do fim de um contrato PJ ou PF para ser contratada de novo como PJ ou PF. Geralmente de 3 a 4 meses, ou conforme o contrato. Virar CLT não exige carência.', 'Carência'), h('input', { type: 'number', name: 'carencia', class: 'form-control', min: 0, max: 36, value: c?.carencia_meses ?? 3 })),
    h('label', { class: 'col-md-8' }, 'Observação', h('input', { name: 'obs', class: 'form-control', maxlength: 255, value: c?.observacao || '' })),
    h('div', { class: 'col-12 d-flex gap-2 justify-content-end mt-2' }, h('button', { class: 'btn btn-primary' }, 'Salvar contrato')));
    const atualizar = () => {
      const pj = el.elements.vinculo.value !== 'CLT';
      el.elements.fim.required = pj;
      el.querySelector('#ct_fim').textContent = pj ? 'Término (obrigatório)' : 'Término (opcional)';
      el.querySelector('#ct_car').style.display = pj ? '' : 'none';
    };
    atualizar();
    m = modal(c ? 'Editar contrato' : 'Novo contrato', el);
  };
  const tabela = f.contratos?.length ? h('table', { class: 'table table-sm cartoes' },
    h('thead', {}, h('tr', {}, ['Vínculo', 'Início', 'Término', 'Carência', 'Situação', 'Observação', ''].map((t) => h('th', {}, t)))),
    h('tbody', {}, f.contratos.map((c) => h('tr', {},
      h('td', { 'data-r': 'Vínculo' }, h('span', { class: `badge text-bg-${cor[c.vinculo]}` }, c.vinculo)),
      h('td', { 'data-r': 'Início' }, dataBR(c.inicio)), h('td', { 'data-r': 'Término' }, c.fim ? dataBR(c.fim) : 'Indeterminado'),
      h('td', { 'data-r': 'Carência' }, c.vinculo === 'CLT' ? '-' : `${c.carencia_meses} mês(es)`),
      h('td', { 'data-r': 'Situação' }, h('span', { class: `badge text-bg-${situacao(c) === 'Vigente' ? 'success' : situacao(c) === 'Futuro' ? 'warning' : 'secondary'}` }, situacao(c))),
      h('td', { 'data-r': 'Obs.' }, c.observacao || ''),
      h('td', { class: 'text-end text-nowrap' }, editavel ? h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary me-1', onclick: () => form(c) }, icone('pencil')) : null,
        apagavel ? h('button', { type: 'button', class: 'btn btn-sm btn-outline-danger', 'aria-label': 'Excluir contrato', onclick: tentar(async () => {
          if (!window.confirm('Excluir este contrato?')) return;
          await api(`/contratos/${c.id}`, { method: 'DELETE' }); recarregar();
        }) }, icone('trash')) : null))))) : h('p', { class: 'text-muted' }, 'Nenhum contrato cadastrado: o funcionário é tratado como CLT sem prazo.');
  return h('div', { class: 'card card-body mb-3' },
    h('h2', { class: 'h6 text-uppercase text-muted' }, 'Contratos (CLT, PJ e PF) ', ajuda('CLT não tem prazo. PJ e PF têm início e término: a turma precisa começar e terminar dentro do contrato, e a coordenação recebe alerta quando as aulas passam do fim. Depois do término há carência antes de um novo contrato PJ/PF; o profissional pode virar CLT. PJ e PF costumam atuar em cursos livres.', 'Contratos')),
    tabela, editavel ? h('div', {}, h('button', { type: 'button', class: 'btn btn-outline-primary btn-sm', onclick: () => form(null) }, icone('plus-lg'), ' Novo contrato')) : null);
}
