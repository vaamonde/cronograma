// Projetos: Projeto Integrador por turma, serviços do Lab Maker e projetos internos.
// Lista, ficha com etapas e Gantt (SVG leve), equipe, orientações, materiais, horas, anexos, apresentação no Átrio, acervo e banco de ideias.
import { h, icone, api, tentar, aviso, modal, dataBR } from './base.js';
import { pode } from './telas.js';
import { selo, abas } from './abas.js';

// Guias dentro de uma janela (não mudam a rota)
function guias(itens, conteudo) {
  const alvo = h('div');
  const nav = h('ul', { class: 'nav nav-tabs flex-nowrap overflow-auto mb-3' });
  const ir = (k) => {
    nav.replaceChildren(...itens.map(([c, t]) => h('li', { class: 'nav-item' }, h('button', { type: 'button', class: `nav-link text-nowrap ${c === k ? 'active' : ''}`, onclick: () => ir(c) }, t))));
    alvo.replaceChildren(conteudo(k));
  };
  ir(itens[0][0]);
  return h('div', {}, nav, alvo);
}

const COR = { Proposta: 'secondary', Aprovado: 'info', 'Em andamento': 'primary', Pausado: 'warning', Concluído: 'success', Cancelado: 'dark' };
const COR_ETAPA = { Pendente: '#adb5bd', 'Em andamento': '#0d6efd', Concluída: '#198754' };
const NS = 'http://www.w3.org/2000/svg';
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const rotulo = (txt, el, extra) => h('label', { class: `form-label d-block w-100 mb-1 ${extra || ''}` }, txt, el);
const sel = (nome, itens, valor, vazio) => h('select', { class: 'form-select', name: nome }, vazio !== undefined ? h('option', { value: '' }, vazio) : null,
  itens.map(([v, t]) => h('option', { value: v, selected: String(v) === String(valor ?? '') }, t)));
const entrada = (nome, valor, extra = {}) => h('input', { class: 'form-control', name: nome, value: valor ?? '', ...extra });
const area = (nome, valor, rows = 3, extra = {}) => h('textarea', { class: 'form-control', name: nome, rows, ...extra }, valor ?? '');
const campo = (cl, r, el) => h('div', { class: cl }, rotulo(r, el));
const bloco = (titulo, ...filhos) => h('fieldset', { class: 'border rounded p-3 mb-3' },
  h('legend', { class: 'float-none w-auto px-2 fs-6 fw-semibold mb-0' }, titulo), h('div', { class: 'row g-3' }, ...filhos.filter(Boolean)));
const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (n) => Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const barra = (p) => h('div', { class: 'progress', style: 'height:8px;min-width:80px', role: 'progressbar', 'aria-valuenow': p, 'aria-valuemin': 0, 'aria-valuemax': 100 },
  h('div', { class: 'progress-bar', style: `width:${p}%` }));
const dias = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);
const NOME_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

// ---------- Gantt em SVG (sem biblioteca) ----------
export function gantt(etapas, projeto) {
  const com = etapas.filter((e) => e.inicio && e.fim);
  if (!com.length) return h('p', { class: 'text-muted small mb-0' }, 'Informe início e fim das etapas para ver o cronograma.');
  const todas = [...com.flatMap((e) => [e.inicio, e.fim]), projeto.data_inicio, projeto.data_fim].filter(Boolean).sort();
  const ini = todas[0], fim = todas[todas.length - 1];
  const total = Math.max(1, dias(ini, fim) + 1);
  const L = 170, W = 760, LH = 28, topo = 26, alt = topo + etapas.length * LH + 6;
  const x = (d) => L + (dias(ini, d) / total) * (W - L - 10);
  const el = (tag, at, txt) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) n.setAttribute(k, v); if (txt) n.textContent = txt; return n; };
  const svg = el('svg', { viewBox: `0 0 ${W} ${alt}`, width: '100%', role: 'img', 'aria-label': 'Cronograma das etapas do projeto', style: 'min-width:560px;max-height:420px' });
  // marcas de mês
  const d0 = new Date(`${ini}T12:00:00`); d0.setDate(1);
  for (let d = new Date(d0); d <= new Date(`${fim}T12:00:00`); d.setMonth(d.getMonth() + 1)) {
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
    const px = iso < ini ? L : x(iso);
    svg.append(el('line', { x1: px, x2: px, y1: 14, y2: alt - 4, stroke: '#dee2e6', 'stroke-width': 1 }));
    svg.append(el('text', { x: px + 3, y: 11, 'font-size': 10, fill: '#6c757d' }, `${NOME_MES[d.getMonth()]}/${String(d.getFullYear()).slice(2)}`));
  }
  etapas.forEach((e, i) => {
    const y = topo + i * LH;
    svg.append(el('text', { x: 4, y: y + 17, 'font-size': 11, fill: '#212529' }, e.nome.length > 26 ? `${e.nome.slice(0, 25)}…` : e.nome));
    if (!(e.inicio && e.fim)) { svg.append(el('text', { x: L + 4, y: y + 17, 'font-size': 10, fill: '#adb5bd' }, 'sem datas')); return; }
    const x1 = x(e.inicio), x2 = Math.max(x(e.fim) + (W - L - 10) / total, x1 + 4);
    const atrasada = e.status !== 'Concluída' && e.fim < hojeISO();
    const g = el('g', {});
    g.append(el('title', {}, `${e.nome}: ${dataBR(e.inicio)} a ${dataBR(e.fim)} - ${e.status} (${e.percentual}%)${atrasada ? ' - ATRASADA' : ''}`));
    g.append(el('rect', { x: x1, y: y + 4, width: x2 - x1, height: 16, rx: 3, fill: '#e9ecef', stroke: atrasada ? '#dc3545' : COR_ETAPA[e.status], 'stroke-width': atrasada ? 2 : 1 }));
    g.append(el('rect', { x: x1, y: y + 4, width: (x2 - x1) * (e.percentual / 100), height: 16, rx: 3, fill: COR_ETAPA[e.status] }));
    svg.append(g);
  });
  const hoje = hojeISO();
  if (hoje >= ini && hoje <= fim) {
    svg.append(el('line', { x1: x(hoje), x2: x(hoje), y1: 14, y2: alt - 4, stroke: '#dc3545', 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }));
    svg.append(el('text', { x: x(hoje) + 3, y: alt - 6, 'font-size': 10, fill: '#dc3545' }, 'hoje'));
  }
  return h('div', { class: 'overflow-auto border rounded bg-white p-1' }, svg);
}

// ---------- Lista ----------
export async function projetos(sub) {
  const raiz = h('div');
  const op = await api('/gestao-projetos/opcoes');
  const nivel = op.nivel;
  const f = { tipo: '', status: '', ativos: '1', meus: '' };
  const lista = h('div', { class: 'table-responsive' });

  async function carregar() {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
    const r = await api(`/gestao-projetos?${p}`);
    lista.replaceChildren(h('small', { class: 'text-muted d-block mb-1' }, `${r.length} projeto(s)`), h('table', { class: 'table table-hover align-middle bg-white cartoes' },
      h('thead', {}, h('tr', {}, ['Projeto', 'Tipo', 'Turma / Solicitante', 'Prazo', 'Evolução', 'Situação', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, ...(r.length ? r.map((x) => h('tr', {},
        h('td', { 'data-r': 'Projeto' }, h('strong', {}, x.titulo), x.orientador || x.lider ? h('small', { class: 'text-muted d-block' }, x.orientador || x.lider) : null),
        h('td', { 'data-r': 'Tipo' }, x.tipo),
        h('td', { 'data-r': 'Turma / Solicitante' }, x.turma || x.solicitante || '-'),
        h('td', { 'data-r': 'Prazo' }, x.data_fim ? dataBR(x.data_fim) : (x.entrega_prevista ? dataBR(x.entrega_prevista) : '-')),
        h('td', { 'data-r': 'Evolução' }, barra(x.percentual), h('small', { class: 'text-muted' }, `${x.percentual}%`)),
        h('td', { 'data-r': 'Situação' }, selo(x.status, COR[x.status]), x.tipo === 'Serviço Lab Maker' && x.viabilidade === 'A analisar' ? h('small', { class: 'd-block text-danger' }, 'Analisar viabilidade') : null),
        h('td', { 'data-r': '', class: 'text-end' }, h('button', { class: 'btn btn-sm btn-outline-secondary', 'aria-label': `Abrir ${x.titulo}`, onclick: () => ficha(x.id) }, icone('eye'))))) :
        [h('tr', {}, h('td', { colspan: 7, class: 'text-muted' }, 'Nenhum projeto neste filtro.'))]))));
  }
  const recarregar = tentar(async () => { await carregar(); });
  const filtro = (nome, itens, vazio) => h('select', { class: 'form-select form-select-sm', 'aria-label': vazio, onchange: (e) => { f[nome] = e.target.value; recarregar(e); } },
    h('option', { value: '' }, vazio), itens.map((i) => h('option', { value: i, selected: f[nome] === i }, i)));

  function novo() {
    const erro = h('div', { class: 'alert alert-danger py-1 d-none' });
    const alvo = h('div', { class: 'row g-2' });
    const tipo = sel('tipo', op.tipos.map((t) => [t, t]), 'Projeto Integrador');
    const desenhar = async () => {
      const t = tipo.value;
      const ideias = t === 'Projeto Integrador' ? await api('/gestao-projetos/ideias') : [];
      const pi = t === 'Projeto Integrador', lab = t === 'Serviço Lab Maker';
      alvo.replaceChildren(
        bloco('Identificação',
          pi ? campo('col-12 col-md-6', 'Turma *', sel('turma_id', op.turmas.map((x) => [x.id, x.codigo]), '', 'Selecione...')) : null,
          pi ? campo('col-12 col-md-6', 'Ideia do banco do docente (opcional)', sel('ideia_id', ideias.map((i) => [i.id, i.titulo]), '', 'Ideia própria')) : null,
          campo('col-12', 'Título *', entrada('titulo', '', { maxlength: 200, required: true }))),
        bloco('Responsáveis',
          pi ? campo('col-12 col-sm-6 col-lg-4', 'Modalidade', sel('modalidade', [['Individual', 'Individual'], ['Grupo', 'Grupo']], 'Grupo')) : null,
          campo('col-12 col-sm-6 col-lg-8', lab ? 'Líder' : 'Orientador', sel(lab ? 'lider_id' : 'orientador_id', op.professores.map((x) => [x.id, x.nome]), '', '-')),
          lab ? campo('col-12 col-lg-6', 'Solicitante *', entrada('solicitante', '', { maxlength: 160 })) : null,
          lab ? campo('col-12 col-lg-6', 'Contato do solicitante', entrada('solicitante_contato', '', { maxlength: 160, placeholder: 'e-mail ou telefone' })) : null),
        bloco('Prazos',
          campo('col-12 col-sm-6 col-lg-4', 'Início', entrada('data_inicio', '', { type: 'date' })),
          campo('col-12 col-sm-6 col-lg-4', 'Término', entrada('data_fim', '', { type: 'date' })),
          lab ? campo('col-12 col-sm-6 col-lg-4', 'Entrega prevista', entrada('entrega_prevista', '', { type: 'date' })) : null),
        bloco('Descrição',
          lab ? campo('col-12', 'Escopo (o que será feito)', area('escopo', '', 4, { maxlength: 8000 })) : null,
          campo('col-12', 'Resumo (é o que fica no acervo)', area('resumo', '', 5, { maxlength: 8000, placeholder: 'Qual problema o projeto resolve, para quem e como.' })),
          campo('col-12', 'Tecnologias', entrada('tecnologias', '', { maxlength: 300, placeholder: 'Ex.: Arduino, Python, impressão 3D (separe por vírgula)' }))));
    };
    tipo.addEventListener('change', () => tentar(desenhar)());
    const form = h('form', { onsubmit: async (ev) => {
      ev.preventDefault(); erro.classList.add('d-none');
      const corpo = { tipo: tipo.value };
      for (const el of form.elements) if (el.name && el.name !== 'tipo' && el.value !== '') corpo[el.name] = el.value;
      try { const r = await api('/gestao-projetos', { method: 'POST', body: corpo }); aviso('Projeto criado. Defina as etapas e a equipe.'); m.hide(); await carregar(); ficha(r.id); }
      catch (e) { erro.textContent = e.message; erro.classList.remove('d-none'); }
    } }, erro, h('div', { class: 'mb-2' }, rotulo('Tipo de projeto *', tipo)), alvo, h('div', { class: 'mt-3 text-end' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Criar projeto')));
    const m = modal('Novo projeto', form, { largo: 'xl' });
    desenhar();
  }

  const ABAS = [['lista', 'Projetos'], ['acervo', 'Acervo de PI'], ['ideias', 'Banco de ideias']];
  const atual = ['acervo', 'ideias'].includes(sub) ? sub : 'lista';
  const cabecalho = h('div', {}, h('h1', { class: 'h4 mb-3' }, icone('kanban'), ' Projetos'), abas('projetos', ABAS, atual));
  const filtros = () => h('div', {},
    h('div', { class: 'row g-2 mb-2 align-items-center' },
      h('div', { class: 'col-6 col-md-3' }, filtro('tipo', op.tipos, 'Todos os tipos')),
      h('div', { class: 'col-6 col-md-3' }, filtro('status', op.status, 'Todas as situações')),
      h('div', { class: 'col-auto form-check ms-2' }, h('label', { class: 'form-check-label small' }, h('input', { class: 'form-check-input', type: 'checkbox', checked: true, onchange: (e) => { f.ativos = e.target.checked ? '1' : ''; recarregar(e); } }), ' Só em aberto')),
      h('div', { class: 'col-auto form-check' }, h('label', { class: 'form-check-label small' }, h('input', { class: 'form-check-input', type: 'checkbox', onchange: (e) => { f.meus = e.target.checked ? '1' : ''; recarregar(e); } }), ' Só os meus')),
      nivel >= 2 ? h('div', { class: 'col text-end' }, h('button', { class: 'btn btn-primary btn-sm', onclick: novo }, icone('plus-lg'), ' Novo projeto')) : null),
    lista);
  if (atual === 'acervo') raiz.append(cabecalho, await acervo(op));
  else if (atual === 'ideias') raiz.append(cabecalho, await ideias(op));
  else { raiz.append(cabecalho, filtros()); await carregar(); if (/^\d+$/.test(sub || '')) setTimeout(() => ficha(Number(sub)).catch((e) => aviso(e.message, 'danger')), 0); }
  return raiz;

  // ---------- Ficha ----------
  async function ficha(id) {
    const p = await api(`/gestao-projetos/${id}`);
    const edita = p.pode_editar;
    const externo = p.tipo === 'Serviço Lab Maker';
    const recarga = async () => { m.hide(); await carregar().catch(() => {}); await ficha(id); };
    const acao = (fn, msg) => tentar(async () => { const r = await fn(); if (msg) aviso(msg); if (r?.aviso) aviso(r.aviso, 'warning'); await recarga(); });
    const linha = (t, v) => (v ? h('div', {}, h('strong', {}, `${t}: `), v) : null);

    const fato = (rot, val) => (val ? h('div', { class: 'col-6 col-lg-3' }, h('div', { class: 'small text-muted' }, rot), h('div', { class: 'fw-semibold' }, val)) : null);
    const periodo = p.data_inicio || p.data_fim ? `${p.data_inicio ? dataBR(p.data_inicio) : '?'} a ${p.data_fim ? dataBR(p.data_fim) : '?'}` : null;
    const tecs = String(p.tecnologias || '').split(',').map((x) => x.trim()).filter(Boolean);
    const topo = h('div', {},
      h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-3' }, selo(p.status, COR[p.status]), selo(p.tipo, 'light'),
        h('div', { class: 'flex-grow-1', style: 'max-width:260px' }, barra(p.percentual)), h('small', {}, `${p.percentual}% concluído`),
        edita ? h('button', { class: 'btn btn-sm btn-outline-primary ms-auto', onclick: () => { m.hide(); editar(p); } }, icone('pencil'), ' Editar') : null),
      h('div', { class: 'card card-body bg-body-tertiary border-0 mb-3' }, h('div', { class: 'row g-3' },
        fato('Turma', p.turma ? `${p.turma.codigo} (${p.turma.curso})` : null), fato('UC', p.uc?.nome), fato('Modalidade', p.modalidade),
        fato('Orientador', op.professores.find((x) => x.id === p.orientador_id)?.nome), fato('Líder', op.professores.find((x) => x.id === p.lider_id)?.nome), fato('Período', periodo),
        fato('Solicitante', externo ? [p.solicitante, p.parceiro?.nome].filter(Boolean).join(' - ') : null), fato('Contato', externo ? p.solicitante_contato : null),
        fato('Entrega prevista', externo && p.entrega_prevista ? dataBR(p.entrega_prevista) : null),
        fato('Viabilidade', externo ? [p.viabilidade, p.viabilidade_obs].filter(Boolean).join(': ') : null), fato('Ideia de origem', p.ideia?.titulo))),
      p.resumo ? h('div', { class: 'mb-3' }, h('div', { class: 'small text-muted' }, 'Resumo'), h('p', { class: 'mb-0', style: 'white-space:pre-wrap' }, p.resumo)) : null,
      externo && p.escopo ? h('div', { class: 'mb-3' }, h('div', { class: 'small text-muted' }, 'Escopo'), h('p', { class: 'mb-0', style: 'white-space:pre-wrap' }, p.escopo)) : null,
      tecs.length ? h('div', { class: 'd-flex flex-wrap gap-1 mb-2' }, tecs.map((x) => h('span', { class: 'badge text-bg-light border' }, x))) : null);

    // etapas
    const etapasEl = h('div', {}, gantt(p.etapas, p),
      h('div', { class: 'table-responsive mt-2' }, h('table', { class: 'table table-sm align-middle bg-white mb-1' },
        h('thead', {}, h('tr', {}, ['Etapa', 'Início', 'Fim', 'Situação', '%', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, ...p.etapas.map((e, i) => h('tr', {},
          h('td', {}, e.nome, e.responsavel ? h('small', { class: 'text-muted d-block' }, e.responsavel) : null), h('td', {}, dataBR(e.inicio) || '-'), h('td', {}, dataBR(e.fim) || '-'),
          h('td', {}, selo(e.status, e.status === 'Concluída' ? 'success' : e.status === 'Em andamento' ? 'primary' : 'secondary')), h('td', {}, `${e.percentual}%`),
          h('td', { class: 'text-end text-nowrap' }, edita ? [
            h('button', { class: 'btn btn-sm btn-link p-0 me-1', 'aria-label': 'Subir', disabled: i === 0, onclick: acao(() => api(`/gestao-projetos/${id}/etapas/${e.id}/mover`, { method: 'POST', body: { direcao: 'subir' } })) }, icone('arrow-up')),
            h('button', { class: 'btn btn-sm btn-link p-0 me-1', 'aria-label': 'Descer', disabled: i === p.etapas.length - 1, onclick: acao(() => api(`/gestao-projetos/${id}/etapas/${e.id}/mover`, { method: 'POST', body: { direcao: 'descer' } })) }, icone('arrow-down')),
            h('button', { class: 'btn btn-sm btn-outline-secondary me-1', 'aria-label': `Editar ${e.nome}`, onclick: () => formEtapa(e) }, icone('pencil')),
            h('button', { class: 'btn btn-sm btn-outline-danger', 'aria-label': `Excluir ${e.nome}`, onclick: () => { if (confirm(`Excluir a etapa "${e.nome}"?`)) acao(() => api(`/gestao-projetos/${id}/etapas/${e.id}`, { method: 'DELETE' }))(); } }, icone('trash'))] : null)))))),
      edita ? h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => formEtapa(null) }, icone('plus-lg'), ' Etapa') : null);
    function formEtapa(e) {
      const erro = h('div', { class: 'alert alert-danger py-1 d-none' });
      const form = h('form', { class: 'row g-2', onsubmit: async (ev) => {
        ev.preventDefault();
        const el = form.elements;
        try {
          await api(e ? `/gestao-projetos/${id}/etapas/${e.id}` : `/gestao-projetos/${id}/etapas`, { method: e ? 'PUT' : 'POST', body: { nome: el.nome.value, inicio: el.inicio.value, fim: el.fim.value, status: el.status.value, percentual: el.percentual.value, responsavel_id: el.responsavel_id.value, observacoes: el.observacoes.value } });
          aviso('Etapa salva.'); m2.hide(); await recarga();
        } catch (x) { erro.textContent = x.message; erro.classList.remove('d-none'); }
      } }, h('div', { class: 'col-12' }, erro),
      h('div', { class: 'col-12' }, rotulo('Nome *', entrada('nome', e?.nome, { maxlength: 160, required: true }))),
      h('div', { class: 'col-6' }, rotulo('Início', entrada('inicio', e?.inicio, { type: 'date' }))), h('div', { class: 'col-6' }, rotulo('Fim', entrada('fim', e?.fim, { type: 'date' }))),
      h('div', { class: 'col-6' }, rotulo('Situação', sel('status', op.status_etapa.map((s) => [s, s]), e?.status || 'Pendente'))), h('div', { class: 'col-6' }, rotulo('Evolução (%)', entrada('percentual', e?.percentual ?? 0, { type: 'number', min: 0, max: 100 }))),
      h('div', { class: 'col-12' }, rotulo('Responsável', sel('responsavel_id', op.professores.map((x) => [x.id, x.nome]), e?.responsavel_id, '-'))),
      h('div', { class: 'col-12' }, rotulo('Observações', entrada('observacoes', e?.observacoes, { maxlength: 500 }))),
      h('div', { class: 'col-12 text-end' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Salvar etapa')));
      const m2 = modal(e ? 'Editar etapa' : 'Nova etapa', form);
    }

    // equipe
    const equipeEl = h('div', {},
      h('ul', { class: 'list-group mb-2' }, ...(p.membros.length ? p.membros.map((x) => h('li', { class: 'list-group-item d-flex flex-wrap align-items-center gap-2' },
        icone(x.funcionario_id ? 'person-workspace' : 'person'), h('span', { class: 'flex-grow-1' }, x.nome, h('small', { class: 'text-muted ms-2' }, x.papel),
          x.funcionario_id && x.horas_alocadas !== null ? h('small', { class: 'ms-2' }, `${num(x.horas_feitas)} de ${num(x.horas_alocadas)} h`) : null),
        edita ? h('button', { class: 'btn btn-sm btn-outline-danger', 'aria-label': `Remover ${x.nome}`, onclick: acao(() => api(`/gestao-projetos/${id}/membros/${x.id}`, { method: 'DELETE' })) }, icone('x-lg')) : null)) : [h('li', { class: 'list-group-item text-muted' }, 'Ninguém na equipe ainda.')])),
      edita ? h('div', { class: 'd-flex gap-2' }, p.turma_id ? h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => addAluno() }, icone('plus-lg'), ' Aluno') : null,
        h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => addProfessor() }, icone('plus-lg'), ' Professor / apoio')) : null);
    async function addAluno() {
      const alunos = await api(`/gestao-projetos/alunos?turma_id=${p.turma_id}`);
      const ja = new Set(p.membros.map((x) => x.aluno_id));
      const s = sel('aluno_id', alunos.filter((a) => !ja.has(a.id)).map((a) => [a.id, a.nome]), '', 'Selecione...');
      const papel = sel('papel', ['Membro', 'Líder'].map((x) => [x, x]), 'Membro');
      const m2 = modal('Adicionar aluno', h('div', {}, rotulo('Aluno', s), rotulo('Papel', papel, 'mt-2'),
        h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-primary', onclick: tentar(async () => { await api(`/gestao-projetos/${id}/membros`, { method: 'POST', body: { aluno_id: s.value, papel: papel.value } }); m2.hide(); await recarga(); }) }, 'Adicionar'))));
    }
    function addProfessor() {
      const s = sel('funcionario_id', op.professores.map((x) => [x.id, x.nome]), '', 'Selecione...');
      const papel = sel('papel', ['Professor', 'Orientador', 'Líder', 'Apoio'].map((x) => [x, x]), 'Professor');
      const horas = entrada('horas_alocadas', '', { type: 'number', min: 0, max: 2000, step: '0.5' });
      const m2 = modal('Adicionar professor', h('div', {}, rotulo('Professor', s), rotulo('Papel', papel, 'mt-2'),
        rotulo('Horas alocadas no projeto (entram na carga 70/30)', horas, 'mt-2'),
        h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-primary', onclick: tentar(async () => { await api(`/gestao-projetos/${id}/membros`, { method: 'POST', body: { funcionario_id: s.value, papel: papel.value, horas_alocadas: horas.value } }); m2.hide(); await recarga(); }) }, 'Adicionar'))));
    }

    // orientações
    const orientEl = h('div', {},
      edita ? h('form', { class: 'row g-2 mb-3', onsubmit: (ev) => { ev.preventDefault(); const el = ev.target.elements; acao(() => api(`/gestao-projetos/${id}/orientacoes`, { method: 'POST', body: { data: el.data.value, descricao: el.descricao.value, percentual: el.percentual.value } }), 'Orientação registrada.')(); } },
        h('div', { class: 'col-6 col-md-3' }, rotulo('Data', entrada('data', hojeISO(), { type: 'date' }))), h('div', { class: 'col-6 col-md-3' }, rotulo('Evolução (%)', entrada('percentual', '', { type: 'number', min: 0, max: 100, placeholder: 'opcional' }))),
        h('div', { class: 'col-12' }, rotulo('Registro da orientação *', area('descricao', '', 2, { maxlength: 4000, required: true }))), h('div', { class: 'col-12' }, h('button', { class: 'btn btn-sm btn-primary', type: 'submit' }, 'Registrar'))) : null,
      h('ul', { class: 'list-unstyled mb-0' }, ...(p.orientacoes.length ? p.orientacoes.map((o) => h('li', { class: 'border-bottom py-2' },
        h('small', { class: 'text-muted' }, `${dataBR(o.data)}${o.registrado_por ? ` - ${o.registrado_por}` : ''}${o.percentual !== null ? ` - evolução ${o.percentual}%` : ''}`), h('div', { style: 'white-space:pre-wrap' }, o.descricao),
        edita ? h('button', { class: 'btn btn-sm btn-link text-danger p-0', onclick: () => { if (confirm('Excluir este registro?')) acao(() => api(`/gestao-projetos/${id}/orientacoes/${o.id}`, { method: 'DELETE' }))(); } }, 'Excluir') : null)) : [h('li', { class: 'text-muted' }, 'Nenhuma orientação registrada.')])));

    // materiais e horas
    const matEl = h('div', {},
      h('ul', { class: 'list-group mb-2' }, ...(p.materiais.length ? p.materiais.map((x) => h('li', { class: 'list-group-item d-flex align-items-center gap-2' },
        h('span', { class: 'flex-grow-1' }, `${num(x.quantidade)} ${x.unidade_medida} - ${x.material}`, h('small', { class: 'text-muted ms-2' }, x.local), x.estornado ? h('span', { class: 'ms-2' }, selo('Devolvido', 'secondary')) : null),
        edita && !x.estornado && pode('estoque', 2) ? h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: () => { if (confirm('Devolver este material ao estoque?')) acao(() => api(`/gestao-projetos/${id}/materiais/${x.id}/devolver`, { method: 'POST' }), 'Material devolvido ao estoque.')(); } }, 'Devolver') : null)) : [h('li', { class: 'list-group-item text-muted' }, 'Nenhum material baixado do estoque.')])),
      edita && pode('estoque', 2) ? h('button', { class: 'btn btn-sm btn-outline-primary', onclick: tentar(addMaterial) }, icone('box-arrow-down'), ' Baixar material do estoque') : null);
    async function addMaterial() {
      const o = await api('/estoque/opcoes');
      const mat = sel('material_id', o.materiais.filter((x) => x.ativo).map((x) => [x.id, `${x.nome} (${x.unidade_medida})`]), '', 'Selecione...');
      const loc = sel('local_id', o.locais.filter((x) => x.ativo).map((x) => [x.id, x.nome]), '', 'Selecione...');
      const qtd = entrada('quantidade', '', { type: 'number', min: 0.01, step: '0.01' });
      const m2 = modal('Baixar material do estoque', h('div', {}, rotulo('Material', mat), rotulo('Local de estoque', loc, 'mt-2'), rotulo('Quantidade', qtd, 'mt-2'),
        h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-primary', onclick: tentar(async () => { await api(`/gestao-projetos/${id}/materiais`, { method: 'POST', body: { material_id: mat.value, local_id: loc.value, quantidade: qtd.value } }); aviso('Saída registrada no estoque.'); m2.hide(); await recarga(); }) }, 'Baixar'))));
    }
    const horasEl = h('div', {},
      edita ? h('form', { class: 'row g-2 mb-3', onsubmit: (ev) => { ev.preventDefault(); const el = ev.target.elements; acao(() => api(`/gestao-projetos/${id}/horas`, { method: 'POST', body: { funcionario_id: el.funcionario_id.value || undefined, data: el.data.value, horas: el.horas.value, descricao: el.descricao.value } }), 'Horas lançadas.')(); } },
        h('div', { class: 'col-12 col-md-4' }, rotulo('Professor', sel('funcionario_id', op.professores.map((x) => [x.id, x.nome]), '', 'Eu'))), h('div', { class: 'col-6 col-md-2' }, rotulo('Data', entrada('data', hojeISO(), { type: 'date' }))),
        h('div', { class: 'col-6 col-md-2' }, rotulo('Horas *', entrada('horas', '', { type: 'number', min: 0.5, max: 24, step: '0.5', required: true }))), h('div', { class: 'col-12 col-md-4' }, rotulo('O que foi feito', entrada('descricao', '', { maxlength: 200 }))),
        h('div', { class: 'col-12' }, h('button', { class: 'btn btn-sm btn-primary', type: 'submit' }, 'Lançar horas'), h('small', { class: 'text-muted ms-2' }, 'As horas entram na carga semanal (70/30) do professor.'))) : null,
      h('ul', { class: 'list-group' }, ...(p.horas.length ? p.horas.map((x) => h('li', { class: 'list-group-item d-flex align-items-center gap-2' },
        h('span', { class: 'flex-grow-1' }, `${dataBR(x.data)} - ${x.professor}: ${num(x.horas)} h`, x.descricao ? h('small', { class: 'text-muted ms-2' }, x.descricao) : null),
        edita ? h('button', { class: 'btn btn-sm btn-outline-danger', 'aria-label': 'Excluir lançamento', onclick: acao(() => api(`/gestao-projetos/${id}/horas/${x.id}`, { method: 'DELETE' })) }, icone('trash')) : null)) : [h('li', { class: 'list-group-item text-muted' }, 'Nenhuma hora lançada.')])));

    // anexos
    const entrada_arq = h('input', { type: 'file', class: 'd-none', accept: 'application/pdf,image/png,image/jpeg,image/webp', onchange: tentar(async (ev) => {
      const a = ev.target.files[0]; if (!a) return;
      if (a.size > 15 * 1024 * 1024) throw new Error('O arquivo passa de 15 MB.');
      await api(`/gestao-projetos/${id}/arquivos?nome=${encodeURIComponent(a.name)}`, { method: 'POST', arquivo: a }); aviso('Anexo enviado.'); await recarga();
    }) });
    const anexosEl = h('div', {},
      h('ul', { class: 'list-group mb-2' }, ...(p.arquivos.length ? p.arquivos.map((x) => h('li', { class: 'list-group-item d-flex align-items-center gap-2' },
        icone('paperclip'), h('a', { class: 'flex-grow-1', href: `/api/gestao-projetos/${id}/arquivos/${x.id}`, target: '_blank', rel: 'noopener' }, x.nome_original, h('small', { class: 'text-muted ms-2' }, `${Math.max(1, Math.round(x.tamanho / 1024))} KB`)),
        edita ? h('button', { class: 'btn btn-sm btn-outline-danger', 'aria-label': `Excluir ${x.nome_original}`, onclick: () => { if (confirm('Excluir este anexo?')) acao(() => api(`/gestao-projetos/${id}/arquivos/${x.id}`, { method: 'DELETE' }))(); } }, icone('trash')) : null)) : [h('li', { class: 'list-group-item text-muted' }, 'Nenhum anexo.')])),
      edita ? [entrada_arq, h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => entrada_arq.click() }, icone('upload'), ' Anexar PDF ou imagem')] : null);

    // apresentação no Átrio (reserva)
    const reservaEl = h('div', {},
      p.reserva ? h('div', { class: 'alert alert-info py-2' }, `Reserva ${p.reserva.sala}: ${dataBR(p.reserva.data)}, ${p.reserva.hora_inicio.slice(0, 5)} às ${p.reserva.hora_fim.slice(0, 5)} - ${p.reserva.status}. `, h('a', { href: '#/reservas' }, 'Ver em Reservas')) : h('p', { class: 'text-muted small' }, 'Nenhuma apresentação reservada.'),
      edita && pode('reservas', 2) ? h('button', { class: 'btn btn-sm btn-outline-primary', onclick: tentar(reservar) }, icone('calendar2-check'), p.reserva ? ' Pedir outra reserva' : ' Reservar o Átrio para a apresentação') : null);
    async function reservar() {
      const espacos = await api('/reservas/espacos');
      const s = sel('sala_id', espacos.map((x) => [x.id, `${x.acronimo} - ${x.nome}`]), (espacos.find((x) => /átrio|atrio/i.test(`${x.nome} ${x.acronimo}`)) || {}).id, 'Selecione...');
      const d = entrada('data', '', { type: 'date', min: hojeISO() }), i = entrada('hora_inicio', '', { type: 'time' }), fm = entrada('hora_fim', '', { type: 'time' }), part = entrada('participantes', '', { type: 'number', min: 0 });
      const m2 = modal('Reservar espaço para a apresentação', h('div', { class: 'row g-2' }, h('div', { class: 'col-12' }, rotulo('Espaço', s)), h('div', { class: 'col-md-4' }, rotulo('Data', d)),
        h('div', { class: 'col-6 col-md-2' }, rotulo('Início', i)), h('div', { class: 'col-6 col-md-2' }, rotulo('Fim', fm)), h('div', { class: 'col-md-4' }, rotulo('Participantes', part)),
        h('div', { class: 'col-12 text-end mt-2' }, h('button', { class: 'btn btn-primary', onclick: tentar(async () => {
          const r = await api(`/gestao-projetos/${id}/reservar`, { method: 'POST', body: { sala_id: s.value, data: d.value, hora_inicio: i.value, hora_fim: fm.value, participantes: part.value } });
          aviso((r.avisos || []).some((a) => a.nivel === 'danger') ? 'Pedido enviado, mas há conflito: veja em Reservas.' : 'Pedido de reserva enviado para aprovação.', 'success'); m2.hide(); await recarga();
        }) }, 'Enviar pedido'))));
    }

    // serviço externo: viabilidade, aceite e relatório
    const servicoEl = !externo ? null : h('div', {},
      p.aceite_em ? h('div', { class: 'alert alert-success py-2' }, `Termo de aceite: ${p.aceite_nome} em ${dataBR(p.aceite_em)}${p.entregue_em ? ` (entregue em ${dataBR(p.entregue_em)})` : ''}${p.aceite_obs ? ` - ${p.aceite_obs}` : ''}`) : h('p', { class: 'text-muted small' }, 'Sem termo de aceite registrado. Ele é necessário para concluir o serviço.'),
      h('div', { class: 'd-flex flex-wrap gap-2' },
        edita ? h('button', { class: 'btn btn-sm btn-outline-success', onclick: aceite }, icone('patch-check'), ' Registrar entrega e aceite') : null,
        h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: tentar(relatorio) }, icone('file-earmark-text'), ' Relatório de horas e custo')));
    function aceite() {
      const nome = entrada('aceite_nome', p.aceite_nome, { maxlength: 160 }), em = entrada('aceite_em', p.aceite_em || hojeISO(), { type: 'date' }), obs = entrada('aceite_obs', p.aceite_obs, { maxlength: 500 });
      const m2 = modal('Entrega e termo de aceite', h('div', {}, rotulo('Quem aceitou (nome do solicitante) *', nome), rotulo('Data da entrega e do aceite', em, 'mt-2'), rotulo('Observações', obs, 'mt-2'),
        h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-primary', onclick: tentar(async () => { await api(`/gestao-projetos/${id}/aceite`, { method: 'POST', body: { aceite_nome: nome.value, aceite_em: em.value, entregue_em: em.value, aceite_obs: obs.value } }); aviso('Aceite registrado.'); m2.hide(); await recarga(); }) }, 'Registrar'))));
    }
    async function relatorio() {
      const r = await api(`/gestao-projetos/${id}/relatorio`);
      const doc = h('div', {}, h('h3', { class: 'h6' }, r.projeto.titulo), h('p', { class: 'small text-muted' }, `${r.projeto.tipo} - ${r.projeto.status}${r.projeto.solicitante ? ` - solicitante: ${r.projeto.solicitante}` : ''}`),
        h('table', { class: 'table table-sm' }, h('thead', {}, h('tr', {}, h('th', {}, 'Professor'), h('th', { class: 'text-end' }, 'Alocadas'), h('th', { class: 'text-end' }, 'Feitas'))),
          h('tbody', {}, ...r.professores.map((x) => h('tr', {}, h('td', {}, x.nome), h('td', { class: 'text-end' }, x.alocadas === null ? '-' : `${num(x.alocadas)} h`), h('td', { class: 'text-end' }, `${num(x.feitas)} h`))),
            h('tr', { class: 'fw-bold' }, h('td', {}, 'Total'), h('td', {}), h('td', { class: 'text-end' }, `${num(r.total_horas)} h`)))),
        r.materiais.length ? h('div', {}, h('strong', {}, 'Materiais usados'), h('ul', {}, ...r.materiais.map((x) => h('li', {}, `${num(x.quantidade)} ${x.unidade_medida} - ${x.nome}`)))) : null,
        h('table', { class: 'table table-sm w-auto' }, h('tbody', {}, h('tr', {}, h('td', {}, `Horas (${brl(r.valor_hora)}/h)`), h('td', { class: 'text-end' }, brl(r.custo_horas))), h('tr', {}, h('td', {}, 'Outros custos'), h('td', { class: 'text-end' }, brl(r.outros_custos))),
          h('tr', { class: 'fw-bold' }, h('td', {}, 'Custo total'), h('td', { class: 'text-end' }, brl(r.custo_total))))),
        h('small', { class: 'text-muted' }, 'O valor da hora é definido em Configurações > Projetos.'),
        h('div', { class: 'mt-3 text-end' }, h('button', { class: 'btn btn-outline-secondary btn-sm', onclick: () => window.print() }, icone('printer'), ' Imprimir')));
      modal('Relatório final de horas e custo', doc, { largo: true });
    }

    const painel = guias([['et', `Etapas (${p.etapas.length})`], ['eq', `Equipe (${p.membros.length})`], ['or', `Orientações (${p.orientacoes.length})`], ['ma', `Materiais (${p.materiais.length})`], ['ho', `Horas (${p.horas.length})`], ['an', `Anexos (${p.arquivos.length})`],
      ...(p.tipo === 'Projeto Integrador' ? [['re', 'Apresentação']] : []), ...(externo ? [['sv', 'Entrega e custo']] : [])],
    (k) => ({ et: etapasEl, eq: equipeEl, or: orientEl, ma: matEl, ho: horasEl, an: anexosEl, re: reservaEl, sv: servicoEl }[k]));
    const m = modal(p.titulo, h('div', {}, topo, h('div', { class: 'mt-3' }, painel)), { largo: 'xl' });
  }

  function editar(p) {
    const externo = p.tipo === 'Serviço Lab Maker';
    const erro = h('div', { class: 'alert alert-danger py-1 d-none' });
    const form = h('form', { onsubmit: async (ev) => {
      ev.preventDefault(); erro.classList.add('d-none');
      const corpo = {};
      for (const el of form.elements) if (el.name) corpo[el.name] = el.value;
      try { await api(`/gestao-projetos/${p.id}`, { method: 'PUT', body: corpo }); aviso('Projeto salvo.'); m.hide(); await carregar(); ficha(p.id); }
      catch (e) { erro.textContent = e.message; erro.classList.remove('d-none'); }
    } }, erro,
    bloco('Identificação',
      campo('col-12 col-md-8', 'Título *', entrada('titulo', p.titulo, { maxlength: 200, required: true })), campo('col-12 col-md-4', 'Situação', sel('status', op.status.map((s) => [s, s]), p.status)),
      p.tipo === 'Projeto Integrador' ? campo('col-12 col-sm-6', 'Turma', sel('turma_id', op.turmas.map((x) => [x.id, x.codigo]), p.turma_id)) : h('input', { type: 'hidden', name: 'turma_id', value: p.turma_id || '' }),
      h('input', { type: 'hidden', name: 'uc_id', value: p.uc_id || '' }),
      p.tipo === 'Projeto Integrador' ? campo('col-12 col-sm-6', 'Modalidade', sel('modalidade', [['Individual', 'Individual'], ['Grupo', 'Grupo']], p.modalidade || 'Grupo')) : null),
    bloco('Responsáveis',
      campo('col-12 col-sm-6', 'Orientador', sel('orientador_id', op.professores.map((x) => [x.id, x.nome]), p.orientador_id, '-')), campo('col-12 col-sm-6', 'Líder', sel('lider_id', op.professores.map((x) => [x.id, x.nome]), p.lider_id, '-')),
      externo ? campo('col-12 col-lg-6', 'Solicitante *', entrada('solicitante', p.solicitante, { maxlength: 160 })) : null, externo ? campo('col-12 col-lg-6', 'Contato do solicitante', entrada('solicitante_contato', p.solicitante_contato, { maxlength: 160 })) : null,
      externo ? campo('col-12', 'Parceiro (empresa ou instituição)', sel('parceiro_id', op.parceiros.map((x) => [x.id, x.nome]), p.parceiro_id, '-')) : null),
    bloco('Prazos',
      campo('col-12 col-sm-6 col-lg-4', 'Início', entrada('data_inicio', p.data_inicio, { type: 'date' })), campo('col-12 col-sm-6 col-lg-4', 'Término', entrada('data_fim', p.data_fim, { type: 'date' })),
      externo ? campo('col-12 col-sm-6 col-lg-4', 'Entrega prevista', entrada('entrega_prevista', p.entrega_prevista, { type: 'date' })) : null),
    externo ? bloco('Viabilidade e custos',
      campo('col-12 col-sm-6 col-lg-4', 'Viabilidade', sel('viabilidade', op.viabilidade.map((x) => [x, x]), p.viabilidade || 'A analisar')),
      campo('col-12 col-sm-6 col-lg-4', 'Outros custos (R$)', entrada('outros_custos', p.outros_custos, { type: 'number', min: 0, step: '0.01' })),
      campo('col-12', 'Observação da viabilidade', entrada('viabilidade_obs', p.viabilidade_obs, { maxlength: 500 }))) : null,
    bloco('Descrição',
      externo ? campo('col-12', 'Escopo', area('escopo', p.escopo, 4, { maxlength: 8000 })) : null,
      campo('col-12', 'Resumo (é o que fica no acervo)', area('resumo', p.resumo, 5, { maxlength: 8000 })),
      campo('col-12', 'Tecnologias', entrada('tecnologias', p.tecnologias, { maxlength: 300, placeholder: 'Separe por vírgula' }))),
    h('div', { class: 'd-flex justify-content-between' },
      nivel >= 3 ? h('button', { class: 'btn btn-outline-danger', type: 'button', onclick: tentar(async () => { if (!confirm('Excluir o projeto e seus registros?')) return; await api(`/gestao-projetos/${p.id}`, { method: 'DELETE' }); aviso('Projeto excluído.'); m.hide(); await carregar(); }) }, icone('trash'), ' Excluir') : h('span'),
      h('button', { class: 'btn btn-primary', type: 'submit' }, 'Salvar')));
    const m = modal('Editar projeto', form, { largo: 'xl' });
  }
}

// ---------- Acervo: só resumo e anexos ----------
async function acervo(op) {
  const f = { q: '', curso_id: '', ano: '' };
  const alvo = h('div', { class: 'row g-2' });
  async function carregar() {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
    const r = await api(`/gestao-projetos/acervo?${p}`);
    alvo.replaceChildren(...(r.length ? r.map((x) => h('div', { class: 'col-md-6' }, h('div', { class: 'card h-100' }, h('div', { class: 'card-body' },
      h('h2', { class: 'h6 card-title mb-1' }, x.titulo), h('small', { class: 'text-muted d-block mb-2' }, `${x.curso} - turma ${x.turma} - ${x.ano}${x.modalidade ? ` - ${x.modalidade}` : ''}`),
      x.resumo ? h('p', { class: 'small mb-2', style: 'white-space:pre-wrap' }, x.resumo.length > 400 ? `${x.resumo.slice(0, 400)}…` : x.resumo) : null,
      x.tecnologias ? x.tecnologias.split(',').map((t) => h('span', { class: 'badge text-bg-light border me-1' }, t.trim())) : null,
      x.anexos ? h('div', { class: 'small mt-2' }, icone('paperclip'), ` ${x.anexos} anexo(s) na ficha do projeto`) : null)))) : [h('p', { class: 'text-muted' }, 'Nenhum projeto concluído neste filtro.')]));
  }
  const ano = new Date().getFullYear();
  setTimeout(tentar(carregar), 0);
  return h('div', {},
    h('div', { class: 'row g-2 mb-3' },
      h('div', { class: 'col-md-5' }, h('input', { class: 'form-control form-control-sm', type: 'search', placeholder: 'Buscar por título, tecnologia ou resumo', 'aria-label': 'Buscar no acervo', oninput: (e) => { f.q = e.target.value; clearTimeout(acervo.t); acervo.t = setTimeout(tentar(carregar), 300); } })),
      h('div', { class: 'col-6 col-md-4' }, h('select', { class: 'form-select form-select-sm', 'aria-label': 'Curso', onchange: (e) => { f.curso_id = e.target.value; tentar(carregar)(); } }, h('option', { value: '' }, 'Todos os cursos'), op.cursos.map((c) => h('option', { value: c.id }, c.nome)))),
      h('div', { class: 'col-6 col-md-3' }, h('select', { class: 'form-select form-select-sm', 'aria-label': 'Ano', onchange: (e) => { f.ano = e.target.value; tentar(carregar)(); } }, h('option', { value: '' }, 'Todos os anos'), Array.from({ length: 8 }, (_, i) => ano - i).map((a) => h('option', { value: a }, a))))),
    alvo);
}

// ---------- Banco de ideias ----------
async function ideias(op) {
  const alvo = h('div');
  const nivel = op.nivel;
  async function carregar() {
    const r = await api('/gestao-projetos/ideias?todas=1');
    alvo.replaceChildren(h('ul', { class: 'list-group' }, ...(r.length ? r.map((i) => h('li', { class: `list-group-item ${i.ativo ? '' : 'text-muted'}` },
      h('div', { class: 'd-flex gap-2 align-items-start' }, h('div', { class: 'flex-grow-1' }, h('strong', {}, i.titulo), i.ativo ? null : h('span', { class: 'ms-2' }, selo('Inativa', 'secondary')),
        h('small', { class: 'd-block text-muted' }, [i.docente, i.curso, i.tecnologias].filter(Boolean).join(' - ') + (i.usos ? ` - usada em ${i.usos} projeto(s)` : '')), i.descricao ? h('div', { class: 'small', style: 'white-space:pre-wrap' }, i.descricao) : null),
      nivel >= 2 ? h('button', { class: 'btn btn-sm btn-outline-secondary', 'aria-label': `Editar ${i.titulo}`, onclick: () => form(i) }, icone('pencil')) : null))) : [h('li', { class: 'list-group-item text-muted' }, 'Nenhuma ideia cadastrada.')])));
  }
  function form(i) {
    const erro = h('div', { class: 'alert alert-danger py-1 d-none' });
    const f = h('form', { class: 'row g-2', onsubmit: async (ev) => {
      ev.preventDefault();
      const el = f.elements;
      try {
        await api(i ? `/gestao-projetos/ideias/${i.id}` : '/gestao-projetos/ideias', { method: i ? 'PUT' : 'POST', body: { titulo: el.titulo.value, descricao: el.descricao.value, tecnologias: el.tecnologias.value, curso_id: el.curso_id.value, ativo: el.ativo ? el.ativo.checked : true } });
        aviso('Ideia salva.'); m.hide(); await carregar();
      } catch (e) { erro.textContent = e.message; erro.classList.remove('d-none'); }
    } }, h('div', { class: 'col-12' }, erro), h('div', { class: 'col-12' }, rotulo('Título *', entrada('titulo', i?.titulo, { maxlength: 200, required: true }))),
    h('div', { class: 'col-12' }, rotulo('Descrição', area('descricao', i?.descricao, 3, { maxlength: 4000 }))), h('div', { class: 'col-md-6' }, rotulo('Tecnologias', entrada('tecnologias', i?.tecnologias, { maxlength: 300 }))),
    h('div', { class: 'col-md-6' }, rotulo('Curso (opcional)', sel('curso_id', op.cursos.map((c) => [c.id, c.nome]), i?.curso_id, 'Qualquer curso'))),
    i ? h('div', { class: 'col-12 form-check ms-2' }, h('label', { class: 'form-check-label' }, h('input', { class: 'form-check-input', type: 'checkbox', name: 'ativo', checked: Boolean(i.ativo) }), ' Ideia disponível para os alunos')) : null,
    h('div', { class: 'col-12 d-flex justify-content-between' }, i ? h('button', { class: 'btn btn-outline-danger', type: 'button', onclick: tentar(async () => { if (!confirm('Excluir esta ideia?')) return; await api(`/gestao-projetos/ideias/${i.id}`, { method: 'DELETE' }); m.hide(); await carregar(); }) }, icone('trash'), ' Excluir') : h('span'), h('button', { class: 'btn btn-primary', type: 'submit' }, 'Salvar')));
    const m = modal(i ? 'Editar ideia' : 'Nova ideia de projeto', f);
  }
  await carregar();
  return h('div', {}, h('p', { class: 'text-muted small' }, 'Ideias dos docentes para os alunos escolherem no Projeto Integrador. O aluno também pode propor uma ideia própria.'),
    nivel >= 2 ? h('button', { class: 'btn btn-sm btn-primary mb-2', onclick: () => form(null) }, icone('plus-lg'), ' Nova ideia') : null, alvo);
}
