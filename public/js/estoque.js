// Estoque de materiais de consumo e ferramentas: saldo por local, lista de compras, solicitações, movimentações e locais.
import { h, icone, api, tentar, aviso, modal, dataBR } from './base.js';
import { blocoFoto } from './foto-item.js';
import { ctx, pode } from './telas.js';
import { campos, ler } from './form.js';
import { lista } from './lista.js';
import { abas, selo, reler, dataHora, n2 } from './abas.js';
import { indicador, barras, cartao } from './graficos.js';

const ABAS = [['materiais', 'Materiais'], ['comprar', 'Comprar'], ['solicitacoes', 'Solicitações'], ['movimentos', 'Movimentações'], ['locais', 'Locais']];
const COR_SIT = { Normal: 'success', 'Abaixo do mínimo': 'warning', Zerado: 'danger', Inativo: 'secondary' };
const COR_SOL = { Pendente: 'warning', Aprovada: 'info', Atendida: 'primary', Devolvida: 'success', Recebida: 'success', Negada: 'danger', Cancelada: 'secondary' };
const TIPOS = ['Entrada', 'Saída', 'Ajuste', 'Transferência', 'Descarte', 'Devolução', 'Compra'];
let opc = null;
const envolver = (aba, ...corpo) => h('section', {}, h('h1', { class: 'h4' }, 'Estoque de materiais'), abas('estoque', ABAS, aba), ...corpo);
const nivelLocal = (l) => (l.acesso === 'Mediante solicitação' ? 3 : 2);
const podeMover = (l) => pode('estoque', nivelLocal(l));

export async function estoque(param = 'materiais', extra) {
  opc = await api('/estoque/opcoes');
  if (param === 'material') return material(extra);
  if (param === 'comprar') return comprar();
  if (param === 'solicitacoes') return solicitacoes();
  if (param === 'movimentos') return movimentos();
  if (param === 'locais') return locais();
  return materiais();
}

const defsDe = (nome, trocar) => ctx.eu.entidades[nome].campos.map((c) => trocar[c.nome] || c);
const opcoesSalas = () => ({ sala_id: { ...ctx.eu.entidades.locais_estoque.campos.find((c) => c.nome === 'sala_id'), tipo: 'enum', opcoes: [{ valor: '', texto: '-' }, ...opc.salas.map((s) => ({ valor: String(s.id), texto: `${s.acronimo} - ${s.nome}` }))] } });

function formEntidade(nome, defs, valores, aoSalvar, titulo) {
  const form = h('form', { onsubmit: tentar(async (ev) => { ev.preventDefault(); await aoSalvar(ler(form, defs)); m.hide(); }) },
    campos(defs, valores, nome.slice(0, 3)), h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-primary' }, 'Salvar')));
  const m = modal(titulo, form, { largo: true });
}

function select(nome, itens, valor, extra = {}) {
  return h('label', { class: 'd-block mb-2' }, nome, h('select', { class: 'form-select', name: extra.name, required: extra.obrig }, extra.vazio ? h('option', { value: '' }, extra.vazio) : null,
    itens.map(([v, t]) => h('option', { value: v, selected: String(v) === String(valor ?? '') }, t))));
}

// Janela de movimentação (entrada, saída, ajuste, transferência, descarte...)
function movimentar(mat, tipoInicial = 'Entrada', aposSalvar = reler) {
  const locaisOk = opc.locais.filter((l) => l.ativo && podeMover(l));
  if (!locaisOk.length) { aviso('Você não tem permissão para movimentar nenhum dos locais.', 'warning'); return; }
  const matsAtivos = opc.materiais.filter((x) => x.ativo);
  const dica = h('div', { class: 'form-text mb-2' });
  const form = h('form', { onsubmit: tentar(async (ev) => { ev.preventDefault(); const el = form.elements;
    await api('/estoque/movimentos', { method: 'POST', body: { tipo: el.tipo.value, material_id: el.material_id.value, local_id: el.local_id.value, local_destino_id: el.local_destino_id.value || null, quantidade: el.quantidade.value, motivo: el.motivo.value, turma_id: el.turma_id.value || null } });
    m.hide(); aviso('Movimentação registrada.'); aposSalvar(); }) },
  h('div', { class: 'row g-2' },
    h('div', { class: 'col-md-4' }, select('Tipo *', TIPOS.map((t) => [t, t]), tipoInicial, { name: 'tipo', obrig: true })),
    h('div', { class: 'col-md-8' }, select('Material *', matsAtivos.map((x) => [x.id, `${x.nome} (${x.unidade_medida})`]), mat?.id, { name: 'material_id', obrig: true })),
    h('div', { class: 'col-md-6' }, select('Local *', locaisOk.map((l) => [l.id, l.nome]), locaisOk[0].id, { name: 'local_id', obrig: true })),
    h('div', { class: 'col-md-6', 'data-destino': '' }, select('Local de destino (transferência)', locaisOk.map((l) => [l.id, l.nome]), '', { name: 'local_destino_id', vazio: '-' })),
    h('div', { class: 'col-md-4' }, h('label', { class: 'd-block mb-2' }, 'Quantidade *', h('input', { class: 'form-control', name: 'quantidade', type: 'number', step: 'any', min: 0, required: true, inputmode: 'decimal' }))),
    h('div', { class: 'col-md-8' }, h('label', { class: 'd-block mb-2' }, 'Motivo (obrigatório em ajuste e descarte)', h('input', { class: 'form-control', name: 'motivo', maxlength: 300 }))),
    h('div', { class: 'col-12' }, select('Turma (opcional, só para referência)', opc.turmas.map((t) => [t.id, t.codigo]), ini.turma_id || '', { name: 'turma_id', vazio: '-' }))),
  dica, h('div', { class: 'text-end' }, h('button', { class: 'btn btn-primary' }, 'Registrar')));
  const msgs = { Ajuste: 'Ajuste: informe a quantidade contada (o saldo passa a ser esse valor).', Descarte: 'Descarte: baixa o saldo. Informe o motivo.', Transferência: 'Transferência: tira do local e entra no destino.', 'Saída': 'Saída: retira do saldo do local.' };
  const atualiza = () => { dica.textContent = msgs[form.elements.tipo.value] || ''; };
  form.elements.tipo.addEventListener('change', atualiza); atualiza();
  const m = modal('Movimentar estoque', form);
}

async function materiais() {
  const [dados, r] = await Promise.all([api('/materiais'), api('/estoque/resumo')]);
  const defs = defsDe('materiais', {});
  const tela = lista({ titulo: 'Materiais', arquivo: 'estoque-materiais', linhas: dados,
    colunas: [{ rotulo: 'Material', texto: (x) => x.nome, no: (x) => h('strong', {}, x.nome) }, { rotulo: 'Categoria', texto: (x) => x.categoria }, { rotulo: 'Natureza', texto: (x) => x.natureza },
      { rotulo: 'Saldo', texto: (x) => `${n2(x.saldo)} ${x.unidade_medida}` }, { rotulo: 'Mínimo', texto: (x) => n2(x.estoque_minimo) }, { rotulo: 'Situação', texto: (x) => x.situacao_estoque, no: (x) => selo(x.situacao_estoque, COR_SIT[x.situacao_estoque]) },
      { rotulo: 'Onde está', texto: (x) => x.locais || '' }],
    abrir: (x) => { window.location.hash = `#/estoque/material/${x.id}`; },
    extras: [pode('estoque', 2) ? h('button', { class: 'btn btn-outline-primary', onclick: () => movimentar(null) }, icone('arrow-left-right'), ' Movimentar') : null],
    novo: pode('estoque', 2) ? () => formEntidade('materiais', defs, {}, async (d) => { const x = await api('/materiais', { method: 'POST', body: d }); aviso('Material cadastrado.'); window.location.hash = `#/estoque/material/${x.id}`; }, 'Novo material') : null });
  tela.querySelector('h1')?.remove();
  return envolver('materiais',
    h('div', { class: 'row g-2 mb-3' }, indicador(r.materiais, 'Materiais ativos'), indicador(r.abaixo_minimo, 'Abaixo do mínimo', { nivel: r.abaixo_minimo ? 'warning' : 'success', rota: 'estoque/comprar' }),
      indicador(r.zerados, 'Zerados', { nivel: r.zerados ? 'danger' : 'success', rota: 'estoque/comprar' }), indicador(r.pendentes, 'Solicitações pendentes', { nivel: r.pendentes ? 'warning' : 'success', rota: 'estoque/solicitacoes' })),
    tela);
}

async function material(id) {
  const x = await api(`/materiais/${Number(id) || 0}`);
  const defs = defsDe('materiais', {});
  const total = x.saldos.reduce((a, s) => a + Number(s.quantidade), 0);
  const tab = (cab, linhas) => h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm bg-white' }, h('thead', {}, h('tr', {}, cab.map((c) => h('th', {}, c)))), h('tbody', {}, linhas.length ? linhas : [h('tr', {}, h('td', { colspan: cab.length, class: 'text-muted' }, 'Nada registrado.'))])));
  return envolver('materiais',
    h('a', { href: '#/estoque/materiais', class: 'small nao-imprime' }, icone('arrow-left'), ' Materiais'),
    h('div', { class: 'card card-body my-2' },
      h('div', { class: 'd-flex flex-wrap justify-content-between gap-2' },
        h('h2', { class: 'h5 mb-0' }, x.nome, ' ', selo(`${n2(total)} ${x.unidade_medida}`, total <= 0 ? 'danger' : total < Number(x.estoque_minimo) ? 'warning' : 'success')),
        h('div', { class: 'd-flex flex-wrap gap-2 nao-imprime' },
          pode('estoque', 2) ? h('button', { class: 'btn btn-outline-primary', onclick: () => movimentar(x) }, icone('arrow-left-right'), ' Movimentar') : null,
          pode('estoque', 2) ? h('button', { class: 'btn btn-outline-secondary', onclick: () => formEntidade('materiais', defs, x, async (d) => { await api(`/materiais/${x.id}`, { method: 'PUT', body: d }); aviso('Material atualizado.'); reler(); }, 'Editar material') }, icone('pencil-square'), ' Editar') : null,
          h('button', { class: 'btn btn-outline-warning', onclick: () => solicitar({ tipo: 'Compra', material_id: x.id }) }, icone('cart-plus'), ' Solicitar compra'),
          pode('estoque', 3) ? h('button', { class: 'btn btn-outline-danger', onclick: tentar(async () => { if (!confirm('Excluir este material? Só é possível sem movimentações.')) return; await api(`/materiais/${x.id}`, { method: 'DELETE' }); aviso('Material excluído.'); window.location.hash = '#/estoque/materiais'; }) }, icone('trash'), ' Excluir') : null)),
      h('div', { class: 'd-flex flex-wrap gap-3 mt-2' }, blocoFoto('materiais', x, 'estoque', pode('estoque', 2), reler), h('div', { class: 'flex-grow-1' }, x.link_referencia ? h('div', { class: 'mb-2' }, h('a', { class: 'btn btn-outline-primary btn-sm', href: x.link_referencia, target: '_blank', rel: 'noopener noreferrer' }, icone('box-arrow-up-right'), ' Link de referência para compra')) : null,
      h('div', { class: 'row g-2' }, [['Categoria', x.categoria], ['Natureza', x.natureza], ['Estoque mínimo', n2(x.estoque_minimo)], ['Especificação', x.especificacao], ['Observações', x.observacoes], ['Situação', x.ativo ? 'Ativo' : 'Inativo']]
        .filter((p) => p[1]).map(([r, v]) => h('div', { class: 'col-6 col-md-4' }, h('div', { class: 'small text-muted' }, r), h('div', {}, v))))))),
    h('h2', { class: 'h6 mt-3' }, 'Saldo por local'),
    tab(['Local', 'Acesso', 'Quantidade'], x.saldos.map((s) => h('tr', {}, h('td', {}, s.local), h('td', {}, s.acesso), h('td', {}, `${n2(s.quantidade)} ${x.unidade_medida}`)))),
    h('h2', { class: 'h6 mt-3' }, 'Últimas movimentações'),
    tab(['Data/hora', 'Tipo', 'Local', 'Quantidade', 'Saldo', 'Usuário', 'Motivo'], x.movimentos.map((v) => h('tr', {}, h('td', {}, dataHora(v.quando)), h('td', {}, v.tipo), h('td', {}, v.destino ? `${v.local} → ${v.destino}` : v.local),
      h('td', {}, n2(v.quantidade)), h('td', {}, `${n2(v.saldo_antes)} → ${n2(v.saldo_depois)}`), h('td', {}, v.usuario_nome || ''), h('td', {}, v.motivo || '')))));
}

function solicitar(ini = {}) {
  const compra = ini.tipo === 'Compra';
  const edicao = Boolean(ini.id);
  const form = h('form', { onsubmit: tentar(async (ev) => { ev.preventDefault(); const el = form.elements;
    await api(edicao ? `/solicitacoes/${ini.id}` : '/solicitacoes', { method: edicao ? 'PUT' : 'POST', body: { tipo: el.tipo.value, material_id: el.material_id.value || null, local_id: el.local_id.value || null, quantidade: el.quantidade.value, descricao: el.descricao.value, turma_id: el.turma_id.value || null, necessidade: el.necessidade.value || null, justificativa: el.justificativa.value } });
    m.hide(); aviso(edicao ? 'Solicitação atualizada.' : 'Solicitação enviada.'); window.location.hash = '#/estoque/solicitacoes'; reler(); }) },
  h('div', { class: 'row g-2' },
    h('div', { class: 'col-md-4' }, select('Tipo *', [['Uso', 'Uso (retirar do almoxarifado)'], ['Compra', 'Compra']], ini.tipo || 'Uso', { name: 'tipo', obrig: true })),
    h('div', { class: 'col-md-8' }, select('Material', opc.materiais.filter((x) => x.ativo).map((x) => [x.id, `${x.nome} (${x.unidade_medida})`]), ini.material_id, { name: 'material_id', vazio: compra ? 'Item não cadastrado (descrever abaixo)' : 'Escolha...' })),
    h('div', { class: 'col-md-6' }, select('Local onde está (uso) ou destino (compra)', opc.locais.filter((l) => l.ativo).map((l) => [l.id, `${l.nome} (${l.acesso})`]), ini.local_id || '', { name: 'local_id', vazio: '-' })),
    h('div', { class: 'col-md-3' }, h('label', { class: 'd-block mb-2' }, 'Quantidade *', h('input', { class: 'form-control', name: 'quantidade', type: 'number', step: 'any', min: 0, required: true, value: ini.quantidade ?? '' }))),
    h('div', { class: 'col-md-3' }, h('label', { class: 'd-block mb-2' }, 'Necessário até', h('input', { class: 'form-control', name: 'necessidade', type: 'date', value: ini.necessidade ? String(ini.necessidade).slice(0, 10) : '' }))),
    h('div', { class: 'col-12' }, h('label', { class: 'd-block mb-2' }, 'Descrição (item não cadastrado)', h('input', { class: 'form-control', name: 'descricao', maxlength: 200, value: ini.descricao || '' }))),
    h('div', { class: 'col-md-6' }, select('Turma', opc.turmas.map((t) => [t.id, t.codigo]), '', { name: 'turma_id', vazio: '-' })),
    h('div', { class: 'col-md-6' }, h('label', { class: 'd-block mb-2' }, 'Justificativa', h('input', { class: 'form-control', name: 'justificativa', maxlength: 400, value: ini.justificativa || '' })))),
  h('div', { class: 'text-end mt-2' }, h('button', { class: 'btn btn-primary' }, edicao ? 'Salvar alterações' : 'Enviar solicitação')));
  const m = modal(edicao ? `Editar solicitação #${ini.id}` : 'Nova solicitação', form);
}

async function comprar() {
  const dados = await api('/estoque/comprar');
  const tela = lista({ titulo: 'Lista de compras (abaixo do mínimo ou zerados)', arquivo: 'estoque-comprar', linhas: dados,
    colunas: [{ rotulo: 'Material', texto: (x) => x.nome }, { rotulo: 'Categoria', texto: (x) => x.categoria }, { rotulo: 'Saldo', texto: (x) => `${n2(x.saldo)} ${x.unidade_medida}` }, { rotulo: 'Mínimo', texto: (x) => n2(x.estoque_minimo) },
      { rotulo: 'Falta', texto: (x) => `${n2(x.falta)} ${x.unidade_medida}`, no: (x) => h('strong', {}, `${n2(x.falta)} ${x.unidade_medida}`) }, { rotulo: 'Já solicitado', texto: (x) => (x.em_compra ? n2(x.em_compra) : '') },
      { rotulo: 'Link de compra', texto: (x) => x.link_referencia || '', no: (x) => (x.link_referencia ? h('a', { href: x.link_referencia, target: '_blank', rel: 'noopener noreferrer', onclick: (ev) => ev.stopPropagation() }, icone('box-arrow-up-right'), ' Abrir') : '') },
      { rotulo: 'Situação', texto: (x) => x.situacao_estoque, no: (x) => selo(x.situacao_estoque, COR_SIT[x.situacao_estoque]) }],
    abrir: (x) => solicitar({ tipo: 'Compra', material_id: x.id }) });
  tela.querySelector('h1').textContent = 'Lista de compras';
  return envolver('comprar', h('p', { class: 'small text-muted' }, 'Itens com saldo abaixo do mínimo cadastrado ou zerados. O botão Abrir cria uma solicitação de compra para o material.'), tela);
}

const sf = { status: 'abertas', tipo: '' };
async function solicitacoes() {
  const dados = await api(`/solicitacoes?status=${sf.status}&tipo=${sf.tipo}`);
  const agir = (s, acao, rotulo, perguntar) => tentar(async () => {
    const corpo = { acao };
    if (perguntar) { const r = prompt(perguntar); if (r === null) return; corpo.resposta = r; }
    await api(`/solicitacoes/${s.id}/acao`, { method: 'POST', body: corpo }); aviso(rotulo); reler();
  });
  const locOf = (s) => opc.locais.find((l) => l.id === s.local_id);
  const botoes = (s) => {
    const l = locOf(s); const nivel = s.tipo === 'Uso' && l ? nivelLocal(l) : 2; const ok = pode('estoque', nivel);
    const b = (txt, cls, f) => h('button', { class: `btn btn-sm ${cls}`, onclick: f }, txt);
    return h('div', { class: 'd-flex flex-wrap gap-1 nao-imprime' },
      ok && s.status === 'Pendente' ? b('Aprovar', 'btn-outline-success', agir(s, 'aprovar', 'Solicitação aprovada.')) : null,
      ok && s.status === 'Pendente' ? b('Negar', 'btn-outline-danger', agir(s, 'negar', 'Solicitação negada.', 'Motivo (opcional):')) : null,
      ok && s.tipo === 'Uso' && ['Pendente', 'Aprovada'].includes(s.status) ? b('Atender', 'btn-success', agir(s, 'atender', 'Retirada registrada no estoque.')) : null,
      ok && s.tipo === 'Compra' && ['Aprovada'].includes(s.status) ? b('Compra feita', 'btn-outline-primary', agir(s, 'atender', 'Marcada como comprada.')) : null,
      ok && s.tipo === 'Compra' && ['Aprovada', 'Atendida'].includes(s.status) && s.material_id ? b('Receber', 'btn-success', agir(s, 'receber', 'Entrada registrada no estoque.')) : null,
      ok && s.tipo === 'Uso' && s.status === 'Atendida' && s.natureza === 'Ferramenta' ? b('Devolver', 'btn-outline-primary', agir(s, 'devolver', 'Devolução registrada.')) : null,
      ['Pendente', 'Aprovada'].includes(s.status) && (pode('estoque', 2) || s.solicitante_id === ctx.eu.usuario.id) ? b('Editar', 'btn-outline-primary', () => solicitar(s)) : null,
      ['Pendente', 'Aprovada'].includes(s.status) && (pode('estoque', 2) || s.solicitante_id === ctx.eu.usuario.id) ? b('Cancelar', 'btn-outline-secondary', agir(s, 'cancelar', 'Solicitação cancelada.')) : null,
      ok && ['Atendida', 'Recebida', 'Devolvida'].includes(s.status) ? b('Estornar', 'btn-outline-warning', agir(s, 'estornar', 'Estornada: o estoque foi corrigido e a solicitação voltou a Pendente.', 'Motivo do estorno (obrigatório). O saldo do estoque será corrigido:')) : null,
      ok && ['Atendida', 'Recebida', 'Devolvida'].includes(s.status) ? b('Cancelar (desfaz)', 'btn-outline-danger', agir(s, 'cancelar', 'Solicitação cancelada e estoque corrigido.', 'Motivo do cancelamento (obrigatório). O saldo do estoque será corrigido:')) : null);
  };
  const tela = lista({ titulo: 'Solicitações', arquivo: 'estoque-solicitacoes', linhas: dados,
    colunas: [{ rotulo: '#', texto: (s) => String(s.id) }, { rotulo: 'Tipo', texto: (s) => s.tipo }, { rotulo: 'Item', texto: (s) => s.material || s.descricao || '' }, { rotulo: 'Quantidade', texto: (s) => `${n2(s.quantidade)} ${s.unidade_medida || ''}`.trim() },
      { rotulo: 'Local', texto: (s) => s.local || '' }, { rotulo: 'Turma', texto: (s) => s.turma || '' }, { rotulo: 'Necessário até', texto: (s) => dataBR(s.necessidade) || '' }, { rotulo: 'Solicitante', texto: (s) => s.solicitante_nome || '' },
      { rotulo: 'Situação', texto: (s) => s.status, no: (s) => selo(s.status, COR_SOL[s.status]) }, { rotulo: 'Resposta', texto: (s) => [s.resolvido_nome, s.resposta].filter(Boolean).join(': ') }, { rotulo: 'Ações', texto: () => '', no: botoes }],
    extras: [h('select', { class: 'form-select', 'aria-label': 'Situação', onchange: (e) => { sf.status = e.target.value; reler(); } }, [['abertas', 'Em aberto'], ['', 'Todas'], ['Pendente', 'Pendentes'], ['Recebida', 'Recebidas'], ['Negada', 'Negadas'], ['Cancelada', 'Canceladas']].map(([v, t]) => h('option', { value: v, selected: v === sf.status }, t))),
      h('select', { class: 'form-select', 'aria-label': 'Tipo', onchange: (e) => { sf.tipo = e.target.value; reler(); } }, [['', 'Uso e compra'], ['Uso', 'Uso'], ['Compra', 'Compra']].map(([v, t]) => h('option', { value: v, selected: v === sf.tipo }, t)))],
    novo: () => solicitar({}) });
  tela.querySelector('h1')?.remove();
  return envolver('solicitacoes', tela);
}

const mf = { de: '', ate: '', tipo: '', material_id: '', local_id: '' };
async function movimentos() {
  const qs = Object.entries(mf).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const dados = await api(`/estoque/movimentos?${qs}`);
  const sel = (rot, v, itens) => h('select', { class: 'form-select', 'aria-label': rot, onchange: (e) => { mf[v] = e.target.value; reler(); } }, h('option', { value: '' }, rot), itens.map(([val, t]) => h('option', { value: val, selected: String(val) === mf[v] }, t)));
  const tela = lista({ titulo: 'Movimentações', arquivo: 'estoque-movimentacoes', linhas: dados,
    colunas: [{ rotulo: 'Data/hora', texto: (v) => dataHora(v.quando) }, { rotulo: 'Tipo', texto: (v) => v.tipo }, { rotulo: 'Material', texto: (v) => v.material }, { rotulo: 'Local', texto: (v) => (v.destino ? `${v.local} → ${v.destino}` : v.local) },
      { rotulo: 'Quantidade', texto: (v) => `${n2(v.quantidade)} ${v.unidade_medida}` }, { rotulo: 'Saldo', texto: (v) => `${n2(v.saldo_antes)} → ${n2(v.saldo_depois)}` }, { rotulo: 'Turma', texto: (v) => v.turma || '' },
      { rotulo: 'Usuário', texto: (v) => v.usuario_nome || '' }, { rotulo: 'Motivo', texto: (v) => v.motivo || '', no: (v) => h('span', {}, v.estornado ? selo('Estornado', 'secondary') : null, v.estorno_de ? selo('Estorno', 'warning') : null, ' ', v.motivo || '') },
      { rotulo: 'Ações', texto: () => '', no: (v) => (pode('estoque', 2) && !v.estornado && !v.estorno_de && !v.solicitacao_id ? h('button', { class: 'btn btn-sm btn-outline-warning nao-imprime', onclick: tentar(async () => {
        const mot = prompt('Motivo do estorno (lançamento feito por engano):'); if (!mot) return;
        await api(`/estoque/movimentos/${v.id}/estornar`, { method: 'POST', body: { motivo: mot } }); aviso('Movimentação estornada.'); reler();
      }) }, 'Estornar') : null) }],
    extras: [h('input', { type: 'date', class: 'form-control', 'aria-label': 'De', value: mf.de, onchange: (e) => { mf.de = e.target.value; reler(); } }), h('input', { type: 'date', class: 'form-control', 'aria-label': 'Até', value: mf.ate, onchange: (e) => { mf.ate = e.target.value; reler(); } }),
      sel('Todos os tipos', 'tipo', TIPOS.map((t) => [t, t])), sel('Todos os materiais', 'material_id', opc.materiais.map((x) => [x.id, x.nome])), sel('Todos os locais', 'local_id', opc.locais.map((x) => [x.id, x.nome]))] });
  tela.querySelector('h1')?.remove();
  const por = new Map();
  dados.filter((v) => v.tipo === 'Descarte').forEach((v) => por.set(v.material, (por.get(v.material) || 0) + Number(v.quantidade)));
  return envolver('movimentos', mf.tipo === 'Descarte' && por.size ? cartao('Descartes no período', barras([...por].map(([rotulo, valor]) => ({ rotulo, valor })), { cor: '#b5651d' })) : null, tela);
}

async function locais() {
  const dados = await api('/estoque/locais');
  const defs = () => defsDe('locais_estoque', opcoesSalas());
  const salvar = (x) => async (d) => { await api(x ? `/estoque/locais/${x.id}` : '/estoque/locais', { method: x ? 'PUT' : 'POST', body: { ...d, sala_id: d.sala_id || null } }); aviso('Local salvo.'); reler(); };
  const tela = lista({ titulo: 'Locais de estoque', arquivo: 'estoque-locais', linhas: dados,
    colunas: [{ rotulo: 'Local', texto: (x) => x.nome }, { rotulo: 'Tipo', texto: (x) => x.tipo }, { rotulo: 'Acesso', texto: (x) => x.acesso, no: (x) => selo(x.acesso, x.acesso === 'Livre' ? 'success' : 'warning') }, { rotulo: 'Laboratório', texto: (x) => x.sala || '' },
      { rotulo: 'Responsável', texto: (x) => x.responsavel || '' }, { rotulo: 'Itens em estoque', texto: (x) => String(x.itens) }, { rotulo: 'Ativo', texto: (x) => (x.ativo ? 'Sim' : 'Não') }],
    abrir: pode('estoque', 3) ? (x) => formEntidade('locais_estoque', defs(), { ...x, sala_id: x.sala_id ? String(x.sala_id) : '' }, salvar(x), 'Editar local') : null,
    novo: pode('estoque', 3) ? () => formEntidade('locais_estoque', defs(), {}, salvar(null), 'Novo local') : null });
  tela.querySelector('h1')?.remove();
  return envolver('locais', h('p', { class: 'small text-muted' }, 'Livre: quem tem permissão de edição movimenta. Mediante solicitação (ex.: almoxarifado geral): só o Almoxarifado movimenta; os demais pedem.'), tela);
}
