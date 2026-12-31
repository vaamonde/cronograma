// Inventário de equipamentos: ficha, histórico, saída temporária, substituição, baixa e chamados para a Manutenção.
import { h, icone, api, tentar, aviso, modal, dataBR, exportarCSV } from './base.js';
import { blocoFoto } from './foto-item.js';
import { duplicarEquipamento } from './duplicar.js';
import { ctx, pode } from './telas.js';
import { campos, ler } from './form.js';
import { lista } from './lista.js';
import { abas, selo, reler, dataHora } from './abas.js';
import { barras, indicador, cartao } from './graficos.js';

const ABAS = [['equipamentos', 'Equipamentos'], ['ficha', 'Ficha completa'], ['chamados', 'Chamados'], ['movimentos', 'Movimentações'], ['resumo', 'Resumo']];
const COR_SIT = { 'Em uso': 'success', 'Em manutenção': 'warning', 'Fora do laboratório': 'info', 'Substituído': 'secondary', 'Baixado': 'dark' };
const COR_STATUS = { Aberto: 'danger', 'Em atendimento': 'warning', Resolvido: 'success', Cancelado: 'secondary' };
const COR_PRIO = { Normal: 'secondary', Alta: 'warning', Urgente: 'danger' };
const filtro = { sala: '', situacao: '', tipo: '' };
let salasCache = null;
const salas = async () => (salasCache ||= (await api('/inventario/opcoes')).salas);

const defsEquip = (salasLista) => ctx.eu.entidades.equipamentos.campos.map((c) => (c.nome === 'sala_id'
  ? { ...c, tipo: 'enum', opcoes: salasLista.map((s) => ({ valor: String(s.id), texto: `${s.acronimo} - ${s.nome}` })) } : c));
const envolver = (aba, ...corpo) => h('section', {}, h('h1', { class: 'h4' }, 'Inventário de equipamentos'), abas('inventario', ABAS, aba), ...corpo);

export async function inventario(param = 'equipamentos', extra) {
  salasCache = null;
  if (param === 'equipamento') return ficha(extra);
  if (param === 'chamados') return chamados();
  if (param === 'movimentos') return movimentos();
  if (param === 'resumo') return resumo();
  return equipamentos(param === 'ficha');
}

function formEquip(ss, valores, aoSalvar, titulo) {
  const defs = defsEquip(ss);
  const form = h('form', { onsubmit: tentar(async (ev) => { ev.preventDefault(); await aoSalvar(ler(form, defs)); m.hide(); }) },
    campos(defs, valores, 'eq'), h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-primary' }, 'Salvar')));
  const m = modal(titulo, form, { largo: true });
}

async function equipamentos(completo) {
  const ss = await salas();
  const dados = await api('/equipamentos');
  const linhas = dados.filter((e) => (!filtro.sala || String(e.sala_id) === filtro.sala) && (!filtro.situacao || e.situacao === filtro.situacao) && (!filtro.tipo || e.tipo === filtro.tipo)
    && (filtro.situacao || !['Baixado', 'Substituído'].includes(e.situacao)));
  const opt = (nome, itens, v) => h('select', { class: 'form-select', 'aria-label': nome, onchange: (e) => { filtro[v] = e.target.value; reler(); } }, h('option', { value: '' }, nome),
    itens.map(([val, t]) => h('option', { value: val, selected: filtro[v] === String(val) }, t)));
  const tipos = [...new Set(dados.map((e) => e.tipo))].sort();
  const extras = [opt('Todos os laboratórios', ss.map((s) => [s.id, s.acronimo]), 'sala'), opt('Em uso e fora de uso (padrão: sem baixados)', ctx.eu.entidades.equipamentos.campos.find((c) => c.nome === 'situacao').opcoes.map((o) => [o, o]), 'situacao'), opt('Todos os tipos', tipos.map((t) => [t, t]), 'tipo')];
  const base = [
    { rotulo: 'Laboratório', texto: (e) => e.sala || '' }, { rotulo: 'Posição', texto: (e) => e.posicao || '' }, { rotulo: 'Tipo', texto: (e) => e.tipo },
    { rotulo: 'Fabricante', texto: (e) => e.fabricante || '' }, { rotulo: 'Modelo', texto: (e) => e.modelo || '' }, { rotulo: 'Patrimônio', texto: (e) => e.patrimonio || '', no: (e) => (e.patrimonio ? h('strong', {}, e.patrimonio) : '') },
  ];
  const cols = completo ? [...base, { rotulo: 'Nº de série', texto: (e) => e.numero_serie || '' }, { rotulo: 'CPU', texto: (e) => e.cpu || '' }, { rotulo: 'RAM', texto: (e) => e.ram || '' }, { rotulo: 'Discos', texto: (e) => e.discos || '' },
    { rotulo: 'Placa de vídeo', texto: (e) => e.placa_video || '' }, { rotulo: 'Placas de rede', texto: (e) => e.placas_rede || '' }, { rotulo: 'Monitor', texto: (e) => e.monitor || '' }, { rotulo: 'Sistema', texto: (e) => e.sistema_operacional || '' },
    { rotulo: 'Situação', texto: (e) => e.situacao }, { rotulo: 'Protegido', texto: (e) => (e.protegido ? 'Sim' : 'Não') }]
    : [...base, { rotulo: 'Situação', texto: (e) => e.situacao, no: (e) => selo(e.situacao, COR_SIT[e.situacao] || 'secondary') },
      { rotulo: 'Obs.', texto: (e) => [e.protegido ? 'Protegido' : '', e.chamados_abertos ? `${e.chamados_abertos} chamado(s)` : ''].filter(Boolean).join(', '),
        no: (e) => h('span', {}, e.protegido ? h('span', { title: 'Equipamento educacional protegido', class: 'me-1' }, icone('lock-fill')) : null, e.chamados_abertos ? selo(`${e.chamados_abertos} chamado(s)`, 'danger') : null) }];
  const tela = lista({ titulo: completo ? 'Ficha completa por laboratório' : 'Equipamentos', colunas: cols, linhas, arquivo: completo ? 'inventario-ficha' : 'equipamentos', extras,
    abrir: (e) => { window.location.hash = `#/inventario/equipamento/${e.id}`; },
    novo: pode('inventario', 2) ? () => formEquip(ss, {}, async (d) => { const r = await api('/equipamentos', { method: 'POST', body: d }); aviso('Equipamento cadastrado.'); window.location.hash = `#/inventario/equipamento/${r.id}`; }, 'Novo equipamento') : null });
  tela.querySelector('h1')?.remove();
  return envolver(completo ? 'ficha' : 'equipamentos', tela);
}

async function ficha(id) {
  const e = await api(`/equipamentos/${Number(id) || 0}`);
  const ss = await salas();
  const editar = pode('inventario', 2) && (!e.protegido || pode('inventario', 3)) && !['Baixado', 'Substituído'].includes(e.situacao);
  const linha = (r, v) => (v ? h('div', { class: 'col-6 col-md-4' }, h('div', { class: 'small text-muted' }, r), h('div', {}, v)) : null);
  const pedir = (titulo, campos_, enviar, ok) => {
    const form = h('form', { onsubmit: tentar(async (ev) => { ev.preventDefault(); await enviar(Object.fromEntries(campos_.map((c) => [c.nome, form.elements[c.nome].value]))); m.hide(); aviso(ok); reler(); }) },
      campos_.map((c) => h('label', { class: 'd-block mb-2' }, c.rotulo, h('input', { class: 'form-control', name: c.nome, type: c.tipo || 'text', required: c.obrig, maxlength: 300, value: c.valor || '' }))),
      h('div', { class: 'text-end' }, h('button', { class: 'btn btn-primary' }, 'Confirmar')));
    const m = modal(titulo, form);
  };
  const saida = e.saidas.find((s) => !s.voltou_em);
  const botoes = [
    editar ? h('button', { class: 'btn btn-outline-primary', onclick: () => formEquip(ss, e, async (d) => { await api(`/equipamentos/${e.id}`, { method: 'PUT', body: d }); aviso('Equipamento atualizado.'); reler(); }, 'Editar equipamento') }, icone('pencil-square'), ' Editar') : null,
    pode('inventario', 2) && (!e.protegido || pode('inventario', 3)) ? h('button', { class: 'btn btn-outline-secondary', onclick: () => duplicarEquipamento(e, ss) }, icone('copy'), ' Duplicar') : null,
    editar ? h('button', { class: 'btn btn-outline-secondary', onclick: () => {
      const defs = defsEquip(ss).filter((c) => !['sala_id', 'posicao', 'situacao'].includes(c.nome));
      const form = h('form', { onsubmit: tentar(async (ev) => { ev.preventDefault(); const novo = ler(form, defs); const mot = form.elements.__motivo.value;
        const r = await api(`/equipamentos/${e.id}/substituir`, { method: 'POST', body: { motivo: mot, novo } }); m.hide(); aviso('Equipamento substituído. O novo ocupa o mesmo lugar.'); window.location.hash = `#/inventario/equipamento/${r.id}`; }) },
      h('p', { class: 'small text-muted' }, 'O equipamento atual vai para o histórico (substituído) e o novo assume o mesmo laboratório e a mesma posição.'),
      campos(defs, { ...e, patrimonio: '', numero_serie: '' }, 'sb'), h('label', { class: 'd-block my-2' }, 'Motivo da substituição *', h('input', { class: 'form-control', name: '__motivo', required: true, maxlength: 300 })),
      h('div', { class: 'text-end' }, h('button', { class: 'btn btn-primary' }, 'Substituir')));
      const m = modal('Substituir equipamento', form, { largo: true });
    } }, icone('arrow-left-right'), ' Substituir') : null,
    editar && !saida ? h('button', { class: 'btn btn-outline-secondary', onclick: () => pedir('Saída temporária', [{ nome: 'motivo', rotulo: 'Motivo *', obrig: true }, { nome: 'destino', rotulo: 'Destino' }, { nome: 'retorno_previsto', rotulo: 'Retorno previsto', tipo: 'date' }],
      (d) => api(`/equipamentos/${e.id}/saida`, { method: 'POST', body: { ...d, retorno_previsto: d.retorno_previsto || null } }), 'Saída registrada.') }, icone('box-arrow-right'), ' Saída temporária') : null,
    editar && saida ? h('button', { class: 'btn btn-success', onclick: tentar(async () => { await api(`/equipamentos/${e.id}/retorno`, { method: 'POST', body: {} }); aviso('Retorno registrado.'); reler(); }) }, icone('box-arrow-in-left'), ' Registrar retorno') : null,
    pode('inventario', 3) && !['Baixado'].includes(e.situacao) ? h('button', { class: 'btn btn-outline-danger', onclick: () => pedir('Dar baixa', [{ nome: 'motivo', rotulo: 'Motivo da baixa *', obrig: true }], (d) => api(`/equipamentos/${e.id}/baixa`, { method: 'POST', body: d }), 'Baixa registrada.') }, icone('archive'), ' Dar baixa') : null,
    h('button', { class: 'btn btn-warning', onclick: () => pedir('Abrir chamado para a Manutenção', [{ nome: 'titulo', rotulo: 'O que aconteceu? *', obrig: true }, { nome: 'descricao', rotulo: 'Detalhes' }],
      (d) => api('/chamados', { method: 'POST', body: { ...d, equipamento_id: e.id } }), 'Chamado aberto. A Manutenção foi avisada.') }, icone('tools'), ' Abrir chamado'),
  ].filter(Boolean);
  const tab = (cab, linhas) => h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm bg-white' }, h('thead', {}, h('tr', {}, cab.map((x) => h('th', {}, x)))), h('tbody', {}, linhas.length ? linhas : [h('tr', {}, h('td', { colspan: cab.length, class: 'text-muted' }, 'Nada registrado.'))])));
  return envolver('equipamentos',
    h('a', { href: '#/inventario/equipamentos', class: 'small nao-imprime' }, icone('arrow-left'), ' Equipamentos'),
    h('div', { class: 'card card-body my-2' },
      h('div', { class: 'd-flex flex-wrap justify-content-between gap-2 mb-2' },
        h('h2', { class: 'h5 mb-0' }, [e.fabricante, e.modelo].filter(Boolean).join(' ') || e.tipo, ' ', selo(e.situacao, COR_SIT[e.situacao] || 'secondary'), e.protegido ? h('span', { class: 'ms-2', title: 'Protegido: só a Manutenção/Almoxarifado altera ou move' }, icone('lock-fill')) : null),
        h('div', { class: 'd-flex flex-wrap gap-2 nao-imprime' }, botoes)),
      h('div', { class: 'd-flex flex-wrap gap-3' }, blocoFoto('equipamentos', e, 'inventario', editar, reler), h('div', { class: 'row g-2 flex-grow-1 align-content-start' }, linha('Tipo', e.tipo), linha('Classe', e.classe), linha('Laboratório', e.sala), linha('Posição', e.posicao), linha('Patrimônio (tombo)', e.patrimonio), linha('Nº de série', e.numero_serie),
        linha('CPU', e.cpu), linha('RAM', e.ram), linha('Discos', e.discos), linha('Placa de vídeo', e.placa_video), linha('Placas de rede', e.placas_rede), linha('Monitor', e.monitor), linha('Sistema operacional', e.sistema_operacional),
        e.substitui ? linha('Substituiu', h('a', { href: `#/inventario/equipamento/${e.substitui.id}` }, `${e.substitui.modelo || ''} ${e.substitui.patrimonio || '#' + e.substitui.id}`)) : null,
        e.substituido_por ? linha('Substituído por', h('a', { href: `#/inventario/equipamento/${e.substituido_por.id}` }, `${e.substituido_por.modelo || ''} ${e.substituido_por.patrimonio || '#' + e.substituido_por.id}`)) : null,
        linha('Observações', e.observacoes))),
      saida ? h('div', { class: 'alert alert-info mt-3 mb-0 py-2' }, `Fora do laboratório desde ${dataBR(saida.saiu_em)}: ${saida.motivo}${saida.retorno_previsto ? `. Retorno previsto ${dataBR(saida.retorno_previsto)}` : ''}.`) : null),
    h('h2', { class: 'h6 mt-3' }, 'Histórico'),
    tab(['Data/hora', 'Usuário', 'Evento', 'Descrição'], e.historico.map((x) => h('tr', {}, h('td', {}, dataHora(x.quando)), h('td', {}, x.usuario_nome || ''), h('td', {}, selo(x.tipo, 'light text-dark border')), h('td', {}, x.descricao)))),
    h('h2', { class: 'h6 mt-3' }, 'Chamados'),
    tab(['#', 'Título', 'Prioridade', 'Situação', 'Aberto em'], e.chamados.map((c) => h('tr', {}, h('td', {}, String(c.id)), h('td', {}, c.titulo), h('td', {}, selo(c.prioridade, COR_PRIO[c.prioridade])), h('td', {}, selo(c.status, COR_STATUS[c.status])), h('td', {}, dataHora(c.aberto_em))))));
}

let filtroChamado = 'abertos';
async function chamados() {
  const dados = await api(`/chamados?status=${filtroChamado}`);
  const ss = await salas();
  const eqs = pode('inventario') ? await api('/equipamentos').catch(() => []) : [];
  const listaEq = eqs.filter((x) => !['Baixado', 'Substituído'].includes(x.situacao));
  const filtroEq = h('input', { type: 'search', class: 'form-control form-control-sm mb-1', placeholder: 'Filtrar equipamentos (sala, modelo, patrimônio)...', 'aria-label': 'Filtrar equipamentos' });
  const tela = lista({ titulo: 'Chamados', arquivo: 'chamados', linhas: dados,
    colunas: [{ rotulo: 'Chamado', texto: (c) => `#${c.id} ${c.titulo}`, no: (c) => h('span', {}, h('strong', {}, `#${c.id}`), ' ', c.titulo, c.solucao ? h('div', { class: 'small text-muted' }, `Solução: ${c.solucao}`) : null) },
      { rotulo: 'Onde', texto: (c) => [c.modelo, c.patrimonio, c.sala, c.posicao].filter(Boolean).join(' / '), no: (c) => h('span', {}, [c.modelo, c.patrimonio].filter(Boolean).join(' / ') || '', h('div', { class: 'small text-muted' }, [c.sala, c.posicao].filter(Boolean).join(', '))) },
      { rotulo: 'Prioridade', texto: (c) => c.prioridade, no: (c) => selo(c.prioridade, COR_PRIO[c.prioridade]) }, { rotulo: 'Situação', texto: (c) => c.status, no: (c) => selo(c.status, COR_STATUS[c.status]) },
      { rotulo: 'Aberto', texto: (c) => `${c.aberto_nome || ''} ${dataHora(c.aberto_em)}`.trim(), no: (c) => h('span', {}, c.aberto_nome || '', h('div', { class: 'small text-muted' }, dataHora(c.aberto_em))) },
      { rotulo: 'Atendido por', texto: (c) => c.atendido_nome || '' }],
    extras: [h('select', { class: 'form-select', 'aria-label': 'Situação', onchange: (e) => { filtroChamado = e.target.value; reler(); } },
      [['abertos', 'Em aberto'], ['Resolvido', 'Resolvidos'], ['Cancelado', 'Cancelados'], ['', 'Todos']].map(([v, t]) => h('option', { value: v, selected: v === filtroChamado }, t)))],
    abrir: (c) => detalheChamado(c),
    novo: () => {
      const form = h('form', { onsubmit: tentar(async (ev) => { ev.preventDefault(); const el = form.elements;
        await api('/chamados', { method: 'POST', body: { titulo: el.titulo.value, descricao: el.descricao.value, prioridade: el.prioridade.value, equipamento_id: el.equipamento_id.value || null, sala_id: el.sala_id.value || null } });
        m.hide(); aviso('Chamado aberto. A Manutenção foi avisada.'); reler(); }) },
      h('div', { class: 'row g-3' },
        h('div', { class: 'col-12 col-md-8' }, h('label', { class: 'form-label mb-1', for: 'ch_titulo' }, 'O que está acontecendo? *'), h('input', { class: 'form-control', id: 'ch_titulo', name: 'titulo', required: true, maxlength: 160, placeholder: 'Ex.: projetor não liga' })),
        h('div', { class: 'col-12 col-md-4' }, h('label', { class: 'form-label mb-1', for: 'ch_prio' }, 'Prioridade'), h('select', { class: 'form-select', id: 'ch_prio', name: 'prioridade' }, ['Normal', 'Alta', 'Urgente'].map((p) => h('option', {}, p)))),
        h('div', { class: 'col-12' }, h('label', { class: 'form-label mb-1', for: 'ch_desc' }, 'Detalhes'), h('textarea', { class: 'form-control', id: 'ch_desc', name: 'descricao', rows: 3, maxlength: 3000 })),
        h('div', { class: 'col-12 col-md-6' }, h('label', { class: 'form-label mb-1', for: 'ch_sala' }, 'Sala ou laboratório'), h('select', { class: 'form-select', id: 'ch_sala', name: 'sala_id' }, h('option', { value: '' }, '-'), ss.map((s) => h('option', { value: s.id }, `${s.acronimo} - ${s.nome}`))), h('div', { class: 'form-text' }, 'Use quando o problema for da sala e não de um equipamento.')),
        h('div', { class: 'col-12 col-md-6' }, h('label', { class: 'form-label mb-1', for: 'ch_eq' }, 'Equipamento (opcional)'), filtroEq,
          h('select', { class: 'form-select', id: 'ch_eq', name: 'equipamento_id' }, h('option', { value: '' }, 'Nenhum / problema geral da sala'), listaEq.map((x) => h('option', { value: x.id, 'data-t': `${x.sala || ''} ${x.posicao || ''} ${x.modelo || x.tipo || ''} ${x.patrimonio || ''}`.toLowerCase() }, `${x.sala || '-'} · ${x.posicao || ''} · ${x.modelo || x.tipo} ${x.patrimonio || ''}`))))),
      h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-warning' }, 'Abrir chamado')));
      const m = modal('Novo chamado para a Manutenção', form, { largo: true });
      filtroEq.addEventListener('input', () => { const t = filtroEq.value.toLowerCase(); form.querySelectorAll('#ch_eq option[data-t]').forEach((o) => { o.hidden = Boolean(t) && !o.dataset.t.includes(t); }); });
    } });
  tela.querySelector('h1')?.remove();
  return envolver('chamados', tela);
}
function detalheChamado(c) {
  const pode2 = pode('inventario', 2);
  const form = h('form', { onsubmit: tentar(async (ev) => { ev.preventDefault(); const el = form.elements;
    await api(`/chamados/${c.id}`, { method: 'PUT', body: { status: el.status.value, prioridade: el.prioridade.value, solucao: el.solucao.value } }); m.hide(); aviso('Chamado atualizado.'); reler(); }) },
  h('p', {}, h('strong', {}, c.titulo), h('br'), h('span', { class: 'small text-muted' }, `Aberto por ${c.aberto_nome} em ${dataHora(c.aberto_em)}`)),
  c.descricao ? h('p', { class: 'pre' }, c.descricao) : null,
  h('div', { class: 'row g-3 mb-3' },
    h('label', { class: 'col-6' }, 'Situação', h('select', { class: 'form-select', name: 'status', disabled: !pode2 }, ['Aberto', 'Em atendimento', 'Resolvido', 'Cancelado'].map((s) => h('option', { selected: s === c.status }, s)))),
    h('label', { class: 'col-6' }, 'Prioridade', h('select', { class: 'form-select', name: 'prioridade', disabled: !pode2 }, ['Normal', 'Alta', 'Urgente'].map((s) => h('option', { selected: s === c.prioridade }, s))))),
  h('label', { class: 'd-block mb-3' }, 'Solução / andamento', h('textarea', { class: 'form-control', name: 'solucao', rows: 3, maxlength: 3000, disabled: !pode2 }, c.solucao || '')),
  pode2 ? h('div', { class: 'text-end' }, h('button', { class: 'btn btn-primary' }, 'Salvar')) : null);
  const m = modal(`Chamado #${c.id}`, form, { largo: true });
}

const mf = { de: '', ate: '', tipo: '' };
async function movimentos() {
  const dados = await api(`/inventario/movimentos?de=${mf.de}&ate=${mf.ate}&tipo=${encodeURIComponent(mf.tipo)}`);
  const tipos = ['Cadastro', 'Alteração', 'Mudança de local', 'Mudança de patrimônio', 'Situação', 'Saída temporária', 'Retorno', 'Chamado', 'Manutenção', 'Substituição', 'Baixa'];
  const tela = lista({ titulo: 'Movimentações dos equipamentos', arquivo: 'inventario-movimentacoes', linhas: dados,
    colunas: [{ rotulo: 'Data/hora', texto: (x) => dataHora(x.quando) }, { rotulo: 'Usuário', texto: (x) => x.usuario_nome || '' }, { rotulo: 'Evento', texto: (x) => x.tipo }, { rotulo: 'Equipamento', texto: (x) => `${x.modelo || x.equipamento_tipo} ${x.patrimonio || ''}`.trim(),
      no: (x) => h('a', { href: `#/inventario/equipamento/${x.equipamento_id}` }, `${x.modelo || x.equipamento_tipo} ${x.patrimonio || ''}`.trim()) }, { rotulo: 'Descrição', texto: (x) => x.descricao }],
    extras: [h('input', { type: 'date', class: 'form-control', 'aria-label': 'De', value: mf.de, onchange: (e) => { mf.de = e.target.value; reler(); } }), h('input', { type: 'date', class: 'form-control', 'aria-label': 'Até', value: mf.ate, onchange: (e) => { mf.ate = e.target.value; reler(); } }),
      h('select', { class: 'form-select', 'aria-label': 'Evento', onchange: (e) => { mf.tipo = e.target.value; reler(); } }, h('option', { value: '' }, 'Todos os eventos'), tipos.map((t) => h('option', { selected: t === mf.tipo }, t)))] });
  tela.querySelector('h1')?.remove();
  return envolver('movimentos', tela);
}

async function resumo() {
  const r = await api('/inventario/resumo');
  const total = r.por_sala.reduce((a, x) => a + Number(x.total), 0);
  return envolver('resumo',
    h('div', { class: 'row g-2 mb-3' }, indicador(total, 'Equipamentos ativos'), indicador(r.chamados_abertos, 'Chamados abertos', { nivel: r.chamados_abertos ? 'warning' : 'success', rota: 'inventario/chamados' }),
      indicador(r.fora_do_prazo.length, 'Fora do laboratório além do prazo', { nivel: r.fora_do_prazo.length ? 'danger' : 'success' }), indicador(r.por_sala.reduce((a, x) => a + Number(x.protegidos), 0), 'Protegidos (educacionais)')),
    h('div', { class: 'row g-3' },
      cartao('Equipamentos por laboratório', barras(r.por_sala.map((x) => ({ rotulo: x.sala, valor: Number(x.total), extra: `${x.desktops} desktop(s), ${x.notebooks} notebook(s), ${x.manutencao} em manutenção, ${x.fora} fora` })), { vazio: 'Nenhum equipamento.' })),
      cartao('Por tipo', barras(r.por_tipo.map((x) => ({ rotulo: x.tipo, valor: Number(x.total) })), { cor: '#5b8a99', vazio: 'Nenhum equipamento.' })),
      cartao('Por situação', barras(r.por_situacao.map((x) => ({ rotulo: x.situacao, valor: Number(x.total) })), { cor: '#8a6fb2' }))),
    h('div', { class: 'card card-body mt-3' }, h('div', { class: 'd-flex justify-content-between' }, h('h2', { class: 'h6' }, 'Resumo por laboratório'),
      h('div', { class: 'nao-imprime d-flex gap-2' }, h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: () => exportarCSV('inventario-resumo', [{ rotulo: 'Laboratório', texto: (x) => x.sala }, { rotulo: 'Total', texto: (x) => x.total }, { rotulo: 'Desktops', texto: (x) => x.desktops }, { rotulo: 'Notebooks', texto: (x) => x.notebooks }, { rotulo: 'Em manutenção', texto: (x) => x.manutencao }, { rotulo: 'Fora do laboratório', texto: (x) => x.fora }, { rotulo: 'Protegidos', texto: (x) => x.protegidos }], r.por_sala) }, 'CSV'),
        h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: () => window.print() }, 'Imprimir / PDF'))),
    h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm' }, h('thead', {}, h('tr', {}, ['Laboratório', 'Total', 'Desktops', 'Notebooks', 'Em manutenção', 'Fora do lab.', 'Protegidos'].map((x) => h('th', {}, x)))),
      h('tbody', {}, r.por_sala.map((x) => h('tr', {}, h('td', {}, x.sala), h('td', {}, String(x.total)), h('td', {}, String(x.desktops)), h('td', {}, String(x.notebooks)), h('td', {}, String(x.manutencao)), h('td', {}, String(x.fora)), h('td', {}, String(x.protegidos)))))))),
    r.fora_do_prazo.length ? h('div', { class: 'card card-body mt-3 border-danger' }, h('h2', { class: 'h6 text-danger' }, 'Fora do laboratório além do prazo'),
      h('ul', { class: 'mb-0' }, r.fora_do_prazo.map((x) => h('li', {}, h('a', { href: `#/inventario/equipamento/${x.id}` }, `${x.modelo || 'Equipamento'} ${x.patrimonio || ''}`), ` (${x.sala || '-'}): ${x.motivo}, devia voltar em ${dataBR(x.retorno_previsto)}`)))) : null);
}
