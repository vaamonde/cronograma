// Turmas, Plano Coletivo (PCTD), Afinidades e Modelos de Feedback
import { h, icone, api, tentar, aviso, modal, dataBR, copiarTexto } from './base.js';
import { campos, ler } from './form.js';
import { lista } from './lista.js';
import { cartaoUc, barraRecolher } from './recolher.js';
import { assistenteNova, montar, copiar as copiarTurma, copiarPlanoDe, importarCsv } from './turma-assistente.js';
import { ctx, pode, editar } from './telas.js';
import { editor, recarregar, voltarPara } from './cursos.js';
import { conferirCarga } from './carga-turma.js';
import { sincronizarAgenda } from './sincronizar.js';

const ent = (n) => ctx.eu.entidades[n];
const fmt = (n) => (n === null || n === undefined ? '' : String(Number(n)).replace('.', ','));
const selo = (t, cor) => h('span', { class: `badge text-bg-${cor}` }, t);
const resumo = (t, n = 70) => { const s = String(t || ''); return s.length > n ? `${s.slice(0, n)}…` : s; };
const hm = (t) => (t ? String(t).slice(0, 5) : '');

// ---------- Turmas ----------
export async function turmas(id, aba) {
  return id ? plano(Number(id)) : listaTurmas();
}
async function formTurma(reg) {
  const cursos = await api('/cursos');
  const defs = ent('turmas').campos.map((x) => (x.nome === 'curso_id'
    ? { ...x, tipo: 'enum', opcoes: cursos.filter((c) => c.situacao !== 'Encerrado' || c.id === reg?.curso_id).map((c) => ({ valor: c.id, texto: `${c.acronimo} - ${c.nome} (v${c.versao})` })) } : x));
  return editor({ titulo: reg ? `Editar turma ${reg.codigo}` : 'Nova turma', defs, valores: reg || {}, url: reg ? `/turmas/${reg.id}` : '/turmas',
    existe: Boolean(reg), nivel: 'turmas', podeExcluir: 'Excluir a turma apaga também o Plano Coletivo dela. Confirma?',
    depois: (r) => { if (reg && !window.location.hash.endsWith(String(reg.id))) window.location.hash = '#/turmas'; recarregar(); if (reg && (r?.mudou_docente || r?.mudou_sala)) sincronizarAgenda(reg.id, {}); },
    aposExcluir: () => voltarPara('#/turmas') });
}
async function listaTurmas() {
  const linhas = await api('/turmas');
  const cols = [
    { chave: 'codigo', rotulo: 'Turma', texto: (l) => l.codigo },
    { chave: 'curso_nome', rotulo: 'Curso', texto: (l) => `${l.curso_acronimo} - ${l.curso_nome}` },
    { chave: 'periodo', rotulo: 'Período', texto: (l) => l.periodo },
    { chave: 'horas_dia', rotulo: 'Horas/dia', texto: (l) => `${fmt(l.horas_dia)}h` },
    { chave: 'id_ss', rotulo: 'ID-SS', texto: (l) => l.id_ss || '' },
    { chave: 'data_inicio', rotulo: 'Início', texto: (l) => (l.data_inicio ? dataBR(l.data_inicio) : '') },
    { chave: 'termino_previsto', rotulo: 'Término previsto', texto: (l) => (l.termino_previsto ? dataBR(l.termino_previsto) : '') },
    { chave: 'alunos_ativos', rotulo: 'Alunos ativos / início', texto: (l) => `${l.alunos_ativos}${l.qtd_alunos_inicio ? ` / ${l.qtd_alunos_inicio}` : ''}` },
    { chave: 'situacao', rotulo: 'Situação', texto: (l) => l.situacao },
    { chave: 'aulas_cadastradas', rotulo: 'Aulas no plano', texto: (l) => l.aulas_cadastradas },
  ];
  return lista({ titulo: `Turmas - ${ctx.eu.usuario.unidade_acronimo}`, arquivo: 'turmas', colunas: cols, linhas,
    extras: pode('turmas', 2) && pode('planos', 3) ? [h('button', { class: 'btn btn-outline-secondary', onclick: () => importarCsv(recarregar) }, icone('upload'), ' Importar CSV'), h('button', { class: 'btn btn-success', onclick: tentar(async () => assistenteNova(await api('/cursos'))) }, icone('magic'), ' Turma nova (assistente)')] : [],
    novo: pode('turmas', 2) ? () => formTurma(null) : null, abrir: (l) => { window.location.hash = `#/turmas/${l.id}`; } });
}

// ---------- Plano Coletivo da turma ----------
async function plano(id) {
  const [d, prev] = await Promise.all([api(`/turmas/${id}/plano`), api(`/turmas/${id}`)]);
  const t = d.turma;
  const coord = pode('planos', 3);
  const alertas = d.avisos.filter((a) => a.nivel !== 'info'), infos = d.avisos.filter((a) => a.nivel === 'info');
  const sel = h('select', { class: 'form-select mw-100 w-auto mb-3', 'aria-label': 'Filtrar UC', onchange: () => desenhar() },
    h('option', { value: '' }, 'Todas as UCs'), d.ucs.filter((u) => u.conteudos.length).map((u) => h('option', { value: u.id }, `${u.chave} - ${resumo(u.nome)}`)));
  const area = h('div');
  const nomeDoc = (i) => d.docentes.find((x) => x.id === i)?.nome || '';
  const aulaForm = (k, a) => {
    const defs = [...(coord ? [{ nome: 'docente_id', rotulo: 'Docente', tipo: 'enum', col: 12,
      opcoes: [{ valor: '', texto: 'A definir' }, ...d.docentes.map((x) => ({ valor: x.id, texto: x.nome }))] },
      { nome: 'docente2_id', rotulo: 'Segundo docente (dupla docência)', tipo: 'enum', col: 12, dica: 'Dois docentes juntos na mesma aula, turma e sala. A aula conta como dada para os dois.',
        opcoes: [{ valor: '', texto: 'Sem dupla docência' }, ...d.docentes.map((x) => ({ valor: x.id, texto: x.nome }))] }] : []), ...ent('aulas').campos.filter((c) => coord || c.nome !== 'tema_dupla')];
    return editor({ titulo: `Aula ${a.numero}/${k.previstas} - ${k.chave} ${k.nome}`, defs, valores: a, url: `/plano/${a.id}`, existe: true, nivel: 'planos', depois: () => { recarregar(); if (coord) sincronizarAgenda(t.id, { conteudo_id: k.id }); },
      extra: (f) => h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary mt-3', onclick: () => { f.elements.executada.value = f.elements.planejada.value; } },
        icone('clipboard-check'), ' Executada = planejada') });
  };
  const gerar = (conteudo_id) => tentar(async () => {
    const r = await api(`/turmas/${t.id}/plano/gerar`, { method: 'POST', body: conteudo_id ? { conteudo_id } : {} });
    aviso(r.criadas ? `${r.aulas ?? r.criadas} aula(s) criada(s).` : 'Nenhuma aula nova: o plano já está completo.');
    recarregar();
  });
  const copiar = (conteudo_id) => tentar(async () => {
    const r = await api(`/turmas/${t.id}/plano/copiar`, { method: 'POST', body: conteudo_id ? { conteudo_id } : {} });
    aviso(`${r.copiadas} aula(s) marcada(s) como executadas conforme o planejado.`);
    recarregar();
  });
  const trocarDocente = (k, valor) => tentar(async () => {
    const r = await api(`/turmas/${t.id}/plano/docente`, { method: 'PUT', body: { conteudo_id: k.id, docente_id: valor } });
    r.avisos.forEach((x) => aviso(x, 'warning'));
    recarregar();
    sincronizarAgenda(t.id, { conteudo_id: k.id });
  });
  const trocarSala = (k, valor) => tentar(async () => {
    await api(`/turmas/${t.id}/plano/sala`, { method: 'PUT', body: { conteudo_id: k.id, sala_id: valor } });
    recarregar();
    sincronizarAgenda(t.id, { conteudo_id: k.id });
  });
  const trocarPrincipal = (u, valor) => tentar(async () => {
    const r = await api(`/turmas/${t.id}/uc/${u.id}/docente`, { method: 'PUT', body: { docente_id: valor } });
    aviso(r.plano_atualizado ? `Plano da UC atualizado em ${r.plano_atualizado} aula(s).` : 'Docente principal da UC salvo.');
    recarregar();
    sincronizarAgenda(t.id, { uc_id: u.id });
  });
  // docentes com afinidade com o conteúdo primeiro (avançado, intermediário, básico), depois os demais
  const docentesOrdenados = (k) => { const n = new Map((k.aptos || []).map((x) => [x.docente_id, x.nivel])); return [...d.docentes].sort((a, b) => (n.get(b.id) || 0) - (n.get(a.id) || 0) || a.nome.localeCompare(b.nome)); };
  const rotuloNivel = (k, id) => ({ 3: ' ★★★', 2: ' ★★', 1: ' ★' })[(k.aptos || []).find((x) => x.docente_id === id)?.nivel] || '';
  const desenhar = () => area.replaceChildren(...d.ucs.filter((u) => u.conteudos.length && (!sel.value || String(u.id) === sel.value)).map((u) => {
    const fecha = u.aulas_total === 0 ? null : u.horas_total >= Number(u.ch);
    return cartaoUc({ escopo: `plano:${t.id}`, id: u.id, padrao: d.ucs.length <= 4, forcar: Boolean(sel.value),
      titulo: h('span', {}, h('strong', {}, u.chave), ` ${u.nome}`, u.sequencia_texto ? h('span', { class: 'small text-muted ms-2' }, `(${u.sequencia_texto})`) : null),
      extras: [coord ? h('span', { class: 'small d-inline-flex align-items-center gap-1', onclick: (ev) => ev.stopPropagation() }, h('label', {}, /integrador/i.test(u.tipo || '') || /integrador/i.test(u.nome) ? 'Docente responsável:' : 'Docente principal:'),
        h('select', { class: 'form-select form-select-sm w-auto', 'aria-label': `Docente principal de ${u.chave}`, onchange: (ev) => trocarPrincipal(u, ev.target.value)(ev) },
          h('option', { value: '' }, t.docente_principal_id ? `Da turma (${nomeDoc(t.docente_principal_id)})` : 'A definir'), d.docentes.map((x) => h('option', { value: x.id, selected: u.principal_id === x.id }, x.nome)))) : (u.principal_id ? h('span', { class: 'small' }, `Principal: ${nomeDoc(u.principal_id)}`) : null),
        h('span', { class: 'small' }, u.dias_total && u.dias_total !== u.aulas_total
        ? `${u.aulas_total} aula(s) em ${u.dias_total} dia(s) de aula = ${fmt(u.horas_total)}h de ${fmt(u.ch)}h`
        : `${u.aulas_total} aula(s) × ${fmt(t.horas_dia)}h = ${fmt(u.horas_total)}h de ${fmt(u.ch)}h`),
        fecha === null ? selo('Sem aulas', 'secondary') : selo(fecha ? 'Fecha a carga' : 'Abaixo da carga', fecha ? 'success' : 'danger')],
      corpo: u.conteudos.map((k) => h('details', { class: 'border-top py-2', open: Boolean(sel.value) },
        h('summary', {}, h('strong', {}, k.chave), ` ${k.nome} · ${fmt(k.ch)}h`, ' ',
          selo(`${k.aulas.length}/${k.previstas} aulas`, k.aulas.length === k.previstas ? 'success' : k.aulas.length ? 'danger' : 'secondary'), ' ',
          h('small', { class: 'text-muted' }, `planejadas ${k.planejadas}, executadas ${k.executadas}`),
          k.docentes.length ? h('small', { class: 'ms-2' }, k.docentes.map(nomeDoc).join(k.dupla ? ' + ' : ', '), k.dupla ? [' ', selo('dupla docência', 'info')] : '') : null,
          k.afinidades.some((a) => a.nivel === 0) ? h('span', { class: 'ms-2', title: 'Docente sem afinidade registrada com este conteúdo' }, selo('sem afinidade', 'warning')) : null),
        h('div', { class: 'd-flex flex-wrap gap-2 align-items-center my-2' },
          coord ? h('select', { class: 'form-select form-select-sm w-auto', 'aria-label': `Docente de ${k.chave}`, onchange: (ev) => trocarDocente(k, ev.target.value)(ev) },
            h('option', { value: '' }, 'Docente a definir'), docentesOrdenados(k).map((x) => h('option', { value: x.id, selected: k.docentes[0] === x.id && (k.docentes.length === 1 || k.dupla) }, `${x.nome}${rotuloNivel(k, x.id)}`))) : null,
          coord && d.salas?.length ? h('select', { class: 'form-select form-select-sm w-auto', 'aria-label': `Sala de ${k.chave}`, title: 'Sala deste conteúdo (vazio: sala padrão da turma)', onchange: (ev) => trocarSala(k, ev.target.value)(ev) },
            h('option', { value: '' }, t.sala_id ? 'Sala padrão da turma' : 'Sala a definir'), d.salas.map((x) => h('option', { value: x.id, selected: k.sala_id === x.id }, x.acronimo))) : null,
          coord && !k.aulas.length ? h('button', { class: 'btn btn-sm btn-outline-primary', onclick: gerar(k.id) }, icone('magic'), ` Gerar ${k.previstas} aulas`) : null,
          coord && k.aulas.length ? h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: tentar(async () => { await api(`/turmas/${t.id}/plano/aula`, { method: 'POST', body: { conteudo_id: k.id } }); recarregar(); }) }, icone('plus-lg'), ' Aula') : null,
          pode('planos', 2) && k.aulas.length ? h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: copiar(k.id) }, icone('clipboard-check'), ' Executadas = planejadas') : null),
        k.aulas.length ? h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm table-hover align-middle bg-white cartoes mb-0' },
          h('thead', {}, h('tr', {}, ['Aula', 'Planejada', 'Executada', 'Recursos', 'Observações', 'Docente'].map((x) => h('th', {}, x)))),
          h('tbody', {}, k.aulas.map((a) => h('tr', { role: 'button', onclick: () => aulaForm(k, a) },
            [h('div', {}, `${a.numero}/${k.previstas}${a.horas ? ` · ${fmt(a.horas)}h` : ''}`, a.dividida ? h('div', { class: 'small text-muted' }, `Agenda: ${a.partes.map((x) => `${x.data ? dataBR(x.data).slice(0, 5) : `dia ${x.dia_uc}`} (${fmt(x.horas)}h)`).join(' + ')}`) : null), resumo(a.planejada, 60), resumo(a.executada, 60), resumo(a.recursos, 40), resumo(a.observacoes, 40), a.docente2_id ? h('span', {}, nomeDoc(a.docente_id), ' + ', nomeDoc(a.docente2_id), a.tema_dupla ? h('div', { class: 'small text-muted' }, `Dupla: ${a.tema_dupla}`) : null) : nomeDoc(a.docente_id)]
              .map((v, i) => h('td', { 'data-r': ['Aula', 'Planejada', 'Executada', 'Recursos', 'Observações', 'Docente'][i] }, v))))))) : h('p', { class: 'text-muted small mb-0' }, 'Sem aulas lançadas.'))) });
  }));
  desenhar();
  return h('section', {},
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-2' },
      h('a', { href: '#/turmas', class: 'btn btn-sm btn-outline-secondary' }, icone('arrow-left'), ' Turmas'),
      h('h1', { class: 'h4 mb-0 me-auto' }, `${t.codigo} - Plano Coletivo`),
      pode('alunos') ? h('a', { href: `#/alunos/${t.id}`, class: 'btn btn-outline-secondary' }, icone('people-fill'), ` Alunos (${prev.alunos_ativos})`) : null,
      pode('turmas', 2) ? h('button', { class: 'btn btn-outline-secondary', onclick: () => formTurma(t) }, icone('pencil-square'), ' Dados da turma') : null,
      coord ? h('button', { class: 'btn btn-primary', onclick: gerar(null) }, icone('magic'), ' Gerar aulas que faltam') : null,
      pode('aulas') ? h('button', { class: 'btn btn-outline-primary', onclick: () => conferirCarga(t, recarregar, { edita: coord && pode('aulas', 3) }) }, icone('clipboard-data'), ' Carga horária') : null,
      coord && pode('aulas', 3) ? h('button', { class: 'btn btn-success', onclick: tentar(async () => montar(t, () => { recarregar(); sincronizarAgenda(t.id, {}); })) }, icone('calendar-plus'), ' Gerar plano e aulas na agenda') : null,
      coord && pode('aulas', 3) ? h('button', { class: 'btn btn-outline-primary', title: 'Compara docente e sala do plano com as aulas já lançadas e corrige as que estiverem diferentes', onclick: tentar(async () => sincronizarAgenda(t.id, {}, { sempre: true, depois: recarregar })) }, icone('arrow-repeat'), ' Atualizar agenda pelo plano') : null,
      pode('turmas', 2) && coord && pode('aulas', 3) ? h('button', { class: 'btn btn-outline-secondary', onclick: () => copiarTurma(t) }, icone('copy'), ' Copiar turma') : null,
      coord ? h('button', { class: 'btn btn-outline-secondary', onclick: tentar(async () => copiarPlanoDe(t, recarregar)) }, icone('files'), ' Copiar plano de outra turma') : null,
      pode('planos', 2) ? h('button', { class: 'btn btn-outline-primary', onclick: copiar(null) }, icone('clipboard-check'), ' Executadas = planejadas') : null),
    h('p', { class: 'text-muted' }, [`${d.curso.acronimo} - ${d.curso.nome}`, t.periodo, `${fmt(t.horas_dia)}h por dia`, t.dias_semana.replaceAll(',', ', '),
      t.hora_entrada ? `${hm(t.hora_entrada)} às ${hm(t.hora_saida)}` : '', t.situacao,
      t.data_inicio ? `início ${dataBR(t.data_inicio)}` : '', prev.termino_previsto ? `término previsto ${dataBR(prev.termino_previsto)}` : ''].filter(Boolean).join(' · ')),
    d.ucs.some((u) => u.dias_total && u.dias_total !== u.aulas_total) ? h('div', { class: 'alert alert-info py-2 small' }, icone('info-circle'), ` Aulas de ${fmt(t.horas_dia)} h (${t.periodo}): cada aula do Plano é de ${fmt(d.curso.horas_dia_diurno)} h, igual à da manhã e da tarde, e pode ocupar partes de dois dias de aula. Em cada aula, a linha "Agenda" mostra as datas e as horas de cada dia. O que você escreve vale para a aula inteira.`) : null,
    alertas.length || infos.length ? h('details', { class: 'card card-body mb-3', open: alertas.length > 0 },
      h('summary', { class: 'fw-semibold' }, icone('bell'), ` Conferências (${alertas.length} alerta(s), ${infos.length} informação(ões))`),
      h('ul', { class: 'mb-0 mt-2 small' }, [...alertas, ...infos].map((a) => h('li', { class: a.nivel === 'danger' ? 'text-danger' : a.nivel === 'warning' ? 'text-warning-emphasis' : 'text-muted' }, a.texto)))) : null,
    h('div', { class: 'd-flex flex-wrap align-items-start' }, sel, barraRecolher(area)), area);
}

// ---------- Afinidades ----------
const NIVEIS = ['Sem afinidade', 'Básico', 'Intermediário', 'Avançado'];
const COR_N = ['light', 'info', 'primary', 'success'];
export async function afinidades(cursoId, visao = 'matriz') {
  const cursos = await api('/cursos');
  if (!cursos.length) return h('p', { class: 'text-muted' }, 'Cadastre um curso, suas UCs e conteúdos para registrar afinidades.');
  const id = Number(cursoId) || cursos[0].id;
  const d = await api(`/cursos/${id}/afinidades`);
  const nivel = (f, k) => d.matriz.find((m) => m.f === f && m.c === k)?.n || 0;
  const salvar = async (f, k, n) => {
    await api('/afinidades', { method: 'PUT', body: { funcionario_id: f, conteudo_id: k, nivel: n } });
    const i = d.matriz.findIndex((m) => m.f === f && m.c === k);
    if (i >= 0) d.matriz.splice(i, 1);
    if (n) d.matriz.push({ f, c: k, n });
    const ko = d.conteudos.find((x) => x.id === k); ko.aptos = d.matriz.filter((m) => m.c === k).length;
  };
  const edita = (f) => d.pode_todos || (pode('afinidades', 2) && f === d.eu);
  const cursoSel = h('select', { class: 'form-select mw-100 w-auto', 'aria-label': 'Curso', onchange: (ev) => { window.location.hash = `#/afinidades/${ev.target.value}/${visao}`; } },
    cursos.map((c) => h('option', { value: c.id, selected: c.id === id }, `${c.acronimo} - ${c.nome} (v${c.versao})`)));
  const abas = h('ul', { class: 'nav nav-pills' }, [['matriz', 'Matriz da equipe'], ['docente', 'Por docente']].map(([r, t]) =>
    h('li', { class: 'nav-item' }, h('a', { class: `nav-link ${visao === r ? 'active' : ''}`, href: `#/afinidades/${id}/${r}` }, t))));
  const legenda = h('p', { class: 'small text-muted' }, 'Afinidade não proíbe ninguém de lecionar: serve para avisar o docente e a coordenação e facilitar a alocação. Níveis: ',
    NIVEIS.slice(1).map((n, i) => selo(n, COR_N[i + 1])), '. Na matriz, clique na célula para mudar o nível.');
  let corpo;
  if (!d.conteudos.length) corpo = h('p', { class: 'text-muted' }, 'Este curso ainda não tem conteúdos cadastrados.');
  else if (visao === 'docente') {
    const lista = d.docentes.filter((x) => d.pode_todos || x.id === d.eu);
    const docSel = h('select', { class: 'form-select mw-100 w-auto mb-3', 'aria-label': 'Docente', onchange: () => desenhar() },
      lista.map((x) => h('option', { value: x.id, selected: x.id === d.eu }, x.nome)));
    const area = h('div');
    const desenhar = () => {
      const f = Number(docSel.value);
      area.replaceChildren(...d.ucs.filter((u) => d.conteudos.some((k) => k.uc_id === u.id)).map((u) => h('div', { class: 'card mb-3' }, h('div', { class: 'card-body' },
        h('div', { class: 'mb-2' }, h('strong', {}, u.chave), ` ${u.nome}`),
        d.conteudos.filter((k) => k.uc_id === u.id).map((k) => h('div', { class: 'd-flex flex-wrap gap-2 align-items-center border-top py-2' },
          h('div', { class: 'me-auto' }, `${k.numero}. ${k.nome}`, h('span', { class: 'small text-muted ms-2' }, `${k.aptos} docente(s) apto(s)`)),
          h('select', { class: 'form-select form-select-sm w-auto', 'aria-label': `Afinidade com ${k.nome}`, disabled: !edita(f),
            onchange: tentar(async (ev) => { await salvar(f, k.id, Number(ev.target.value)); aviso('Afinidade salva.'); desenhar(); }) },
            NIVEIS.map((n, i) => h('option', { value: i, selected: nivel(f, k.id) === i }, n)))))))));
    };
    corpo = lista.length ? h('div', {}, docSel, area) : h('p', { class: 'text-muted' }, 'Você não está na lista de docentes desta unidade.');
    if (lista.length) desenhar();
  } else {
    const ucs = d.ucs.filter((u) => d.conteudos.some((k) => k.uc_id === u.id));
    const cel = (f, k) => {
      const b = h('button', { type: 'button', class: 'btn btn-sm w-100 py-0', disabled: !edita(f), 'aria-label': `${k.nome}` });
      const pinta = () => { const n = nivel(f, k.id); b.className = `btn btn-sm w-100 py-0 btn-${n ? COR_N[n] : 'outline-secondary'}`; b.textContent = ['·', 'B', 'I', 'A'][n]; b.title = NIVEIS[n]; };
      b.onclick = tentar(async () => { await salvar(f, k.id, (nivel(f, k.id) + 1) % 4); pinta(); const c = document.getElementById(`apt${k.id}`); if (c) { c.textContent = k.aptos; c.className = k.aptos ? '' : 'text-danger fw-bold'; } });
      pinta();
      return h('td', { class: 'text-center p-0' }, b);
    };
    corpo = h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm table-bordered bg-white align-middle mb-0 text-nowrap' },
      h('thead', {}, h('tr', {}, h('th', { rowspan: 2, class: 'position-sticky start-0 bg-white' }, 'Docente'),
        ucs.map((u) => h('th', { colspan: d.conteudos.filter((k) => k.uc_id === u.id).length, class: 'text-center', title: u.nome }, u.chave))),
      h('tr', {}, ucs.flatMap((u) => d.conteudos.filter((k) => k.uc_id === u.id).map((k) => h('th', { class: 'text-center small fw-normal', title: k.nome, style: 'min-width:3.2rem' }, `${u.numero}.${k.numero}`))))),
      h('tbody', {}, d.docentes.map((f) => h('tr', {}, h('th', { class: `position-sticky start-0 bg-white ${f.id === d.eu ? 'text-primary' : ''}` }, f.nome),
        ucs.flatMap((u) => d.conteudos.filter((k) => k.uc_id === u.id).map((k) => cel(f.id, k)))))),
      h('tfoot', {}, h('tr', {}, h('th', { class: 'position-sticky start-0 bg-white' }, 'Docentes aptos'),
        ucs.flatMap((u) => d.conteudos.filter((k) => k.uc_id === u.id).map((k) => h('td', { class: 'text-center' }, h('span', { id: `apt${k.id}`, class: k.aptos ? '' : 'text-danger fw-bold' }, k.aptos))))))));
  }
  const lote = () => {
    const ucsCom = d.ucs.filter((u) => d.conteudos.some((k) => k.uc_id === u.id));
    const docs = d.docentes.filter((x) => d.pode_todos || x.id === d.eu);
    const marca = (nome, itens, rotulo, marcados) => h('div', { class: 'border rounded p-2 mb-2', style: 'max-height:14rem;overflow:auto' },
      itens.map((i) => h('div', { class: 'form-check' }, h('input', { type: 'checkbox', class: 'form-check-input', name: nome, value: i.id, id: `${nome}${i.id}`, checked: marcados(i) }),
        h('label', { class: 'form-check-label', for: `${nome}${i.id}` }, rotulo(i)))));
    const ate = (ini, fim) => { for (const c of form.querySelectorAll('input[name=uc]')) { const n = Number(c.dataset.n); c.checked = n >= ini && n <= fim; } };
    const de = h('input', { type: 'number', class: 'form-control form-control-sm', min: 1, 'aria-label': 'UC inicial', style: 'width:5rem' });
    const ateI = h('input', { type: 'number', class: 'form-control form-control-sm', min: 1, 'aria-label': 'UC final', style: 'width:5rem' });
    const nivelSel = h('select', { class: 'form-select', name: 'nivel', 'aria-label': 'Nível' }, NIVEIS.map((n, i) => h('option', { value: i, selected: i === 3 }, i === 0 ? 'Sem afinidade (remover)' : n)));
    let m;
    const form = h('form', { onsubmit: tentar(async (ev) => {
      ev.preventDefault();
      const pega = (n) => [...form.querySelectorAll(`input[name=${n}]:checked`)].map((x) => Number(x.value));
      const r = await api('/afinidades/lote', { method: 'PUT', body: { funcionario_ids: pega('doc'), uc_ids: pega('uc'), nivel: Number(nivelSel.value), so_vazias: form.elements.so_vazias.checked } });
      aviso(`${r.docentes} docente(s) x ${r.conteudos} conteúdo(s): ${r.alterados} afinidade(s) gravada(s).`);
      m.hide(); recarregar();
    }) },
    h('p', { class: 'small text-muted' }, 'Aplica o mesmo nível a vários docentes e várias UCs de uma vez. Depois ajuste só as exceções na matriz.'),
    h('div', { class: 'fw-semibold mb-1' }, '1. Docentes'),
    docs.length > 1 ? h('div', { class: 'mb-1 small' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); form.querySelectorAll('input[name=doc]').forEach((c) => { c.checked = true; }); } }, 'marcar todos'), ' · ',
      h('a', { href: '#', onclick: (e) => { e.preventDefault(); form.querySelectorAll('input[name=doc]').forEach((c) => { c.checked = false; }); } }, 'limpar')) : null,
    marca('doc', docs, (x) => x.nome, (x) => docs.length === 1 || x.id === d.eu && !d.pode_todos),
    h('div', { class: 'fw-semibold mb-1' }, '2. UCs'),
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center small mb-1' }, 'Da UC', de, 'até a UC', ateI,
      h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', onclick: () => ate(Number(de.value) || 0, Number(ateI.value) || 9999) }, 'Marcar faixa'),
      h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', onclick: () => ate(0, 9999) }, 'Todas'),
      h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', onclick: () => ate(1, 0) }, 'Limpar')),
    h('div', { class: 'border rounded p-2 mb-2', style: 'max-height:14rem;overflow:auto' }, ucsCom.map((u) => h('div', { class: 'form-check' },
      h('input', { type: 'checkbox', class: 'form-check-input', name: 'uc', value: u.id, id: `uc${u.id}`, 'data-n': u.numero }),
      h('label', { class: 'form-check-label', for: `uc${u.id}` }, `${u.chave} ${u.nome} `, h('span', { class: 'text-muted' }, `(${d.conteudos.filter((k) => k.uc_id === u.id).length} conteúdo(s))`))))),
    h('div', { class: 'fw-semibold mb-1' }, '3. Nível'), nivelSel,
    h('div', { class: 'form-check mt-2' }, h('input', { type: 'checkbox', class: 'form-check-input', name: 'so_vazias', id: 'so_vazias' }),
      h('label', { class: 'form-check-label', for: 'so_vazias' }, 'Só onde ainda não há afinidade (não muda o que já foi marcado)')),
    h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-primary' }, 'Aplicar')));
    m = modal('Aplicar afinidades em lote', form, { largo: true });
  };
  return h('section', {}, h('h1', { class: 'h4' }, 'Afinidades dos docentes'),
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-3' }, cursoSel, abas,
      d.conteudos.length && pode('afinidades', 2) ? h('button', { class: 'btn btn-outline-primary ms-auto', onclick: lote }, icone('stack'), ' Aplicar em lote') : null), legenda, corpo);
}

// ---------- Modelos de Feedback ----------
const marcar = (texto) => String(texto).split(/(\[[^\]]+\])/).map((p) => (/^\[[^\]]+\]$/.test(p) ? h('mark', { class: 'px-1' }, p) : p));
export async function feedbacks() {
  const lista = await api('/feedbacks');
  const tipos = [...new Set(lista.map((f) => f.tipo))];
  const sel = h('select', { class: 'form-select mw-100 w-auto', 'aria-label': 'Tipo', onchange: () => desenhar() }, h('option', { value: '' }, 'Todos os tipos'), tipos.map((t) => h('option', { value: t }, t)));
  const area = h('div', { class: 'row g-3' });
  const desenhar = () => area.replaceChildren(...lista.filter((f) => !sel.value || f.tipo === sel.value).map((f) => h('div', { class: 'col-12 col-lg-6' },
    h('div', { class: `card h-100 ${f.ativo ? '' : 'opacity-50'}` }, h('div', { class: 'card-body d-flex flex-column' },
      h('div', { class: 'd-flex gap-2 align-items-center mb-2' }, h('strong', { class: 'me-auto' }, f.titulo), selo(f.tipo, 'primary'), f.unidade_id === null ? selo('Geral', 'secondary') : null, f.ativo ? null : selo('Inativo', 'dark')),
      h('p', { class: 'mb-3' }, marcar(f.descricao)),
      h('div', { class: 'mt-auto d-flex gap-2' },
        h('button', { class: 'btn btn-sm btn-primary', onclick: tentar(async () => { await copiarTexto(f.descricao, 'Texto copiado. Complete os trechos entre [colchetes].'); }) }, icone('clipboard'), ' Copiar'),
        h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: () => editar('feedbacks', f) }, pode('feedbacks', 2) ? 'Editar' : 'Ver')))))));
  desenhar();
  return h('section', {}, h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-3' }, h('h1', { class: 'h4 mb-0 me-auto' }, 'Modelos de Feedback'), sel,
    pode('feedbacks', 2) ? h('button', { class: 'btn btn-primary', onclick: () => editar('feedbacks') }, icone('plus-lg'), ' Novo modelo') : null),
  h('p', { class: 'small text-muted' }, 'Modelos para o feedback do Sistema SS. Os trechos entre [colchetes] são para o docente completar antes de lançar.'), lista.length ? area : h('p', { class: 'text-muted' }, 'Nenhum modelo.'));
}
