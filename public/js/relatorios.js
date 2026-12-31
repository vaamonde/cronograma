// Relatórios: mensal (calendário), previsões das UCs, aulas por UC e por conteúdo, estatísticas.
// Todos: impressão (Salvar como PDF pelo navegador) e exportação CSV. Só consulta: o lançamento continua em Aulas.
import { h, icone, api, tentar, dataBR, exportarCSV } from './base.js';
import { ctx } from './telas.js';
import { RELATORIOS_NOVOS, tela as telaNova } from './relatorios2.js';
import { RELATORIOS_GESTAO, telaGestao } from './relatorios3.js';
import { barras, colunas, rosca, indicador, progresso, cartao } from './graficos.js';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const DIAS_COL = ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const ORD = ['PRIMEIRA', 'SEGUNDA', 'TERCEIRA', 'QUARTA', 'QUINTA', 'SEXTA'];
const COR_SIT = { 'Concluída': 'success', 'Em andamento': 'primary', Planejada: 'info', 'Prevista': 'secondary', 'Não iniciada': 'secondary' };
const selo = (t, cor = 'secondary') => h('span', { class: `badge text-bg-${cor}` }, t);
const n1 = (v) => (v === null || v === undefined ? '' : String(Math.round(Number(v) * 10) / 10).replace('.', ','));
const agora = new Date();
const estado = { turma: '', mes: agora.getMonth() + 1, ano: agora.getFullYear(), visao: 'professor', curso: '', periodo: 'Manhã', inicio: '', dias: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'], modo: 'turma', de: '', ate: '', docente: '' };

const RELATORIOS = [
  ['mensal', 'Relatório mensal', 'calendar-month', 'Calendário do mês da turma, com duas visões: professor (conteúdo) e alunos/pais (UC).'],
  ['previsoes', 'Previsões das UCs', 'signpost-split', 'Início e término de cada UC em sequência, descontando feriados, emendas e férias. Dinâmico com as aulas lançadas.'],
  ['aulas-uc', 'Aulas dadas por UC', 'list-check', 'Conferência por turma: aulas previstas, dadas e o que falta (dias, horas e %).'],
  ['aulas-conteudo', 'Aulas dadas por conteúdo', 'list-nested', 'Mesmo padrão por conteúdo/competência, com os docentes que lecionaram.'],
  ['estatisticas', 'Estatísticas', 'bar-chart-line', 'Painel com gráficos e filtros: docentes, UCs, conteúdos, salas, alunos e evasão.'],
];

let opcoesCache = null;
const opcoes = async () => (opcoesCache ||= await api('/relatorios/opcoes'));

function imprimir(paisagem) {
  const estilo = h('style', {}, `@page { size: ${paisagem ? 'A4 landscape' : 'A4'}; margin: 10mm; }`);
  document.head.append(estilo);
  window.addEventListener('afterprint', () => estilo.remove(), { once: true });
  window.print();
}
const acoes = ({ csv, paisagem = false }) => h('div', { class: 'd-flex gap-2 nao-imprime' },
  h('button', { class: 'btn btn-outline-secondary btn-sm', onclick: () => imprimir(paisagem) }, icone('printer'), ' Imprimir / PDF'),
  csv ? h('button', { class: 'btn btn-outline-secondary btn-sm', onclick: csv }, icone('filetype-csv'), ' CSV') : null);
const cabecalho = (titulo, linhas) => h('div', { class: 'so-imprime mb-2' },
  h('h1', { class: 'h5 mb-0' }, titulo), ...linhas.map((l) => h('div', { class: 'small' }, l)),
  h('div', { class: 'small text-muted' }, `${ctx.eu.usuario.unidade_nome || ctx.eu.usuario.unidade_acronimo} · emitido em ${new Date().toLocaleString('pt-BR')} por ${ctx.eu.usuario.nome}`));

function moldura(chave, filtros, area, extra = null) {
  const info = RELATORIOS.find((r) => r[0] === chave);
  return h('section', {},
    h('div', { class: 'nao-imprime' },
      h('a', { href: '#/relatorios', class: 'small' }, icone('arrow-left'), ' Relatórios'),
      h('ul', { class: 'nav nav-tabs flex-nowrap overflow-auto my-2' }, RELATORIOS.map(([k, t]) => h('li', { class: 'nav-item' }, h('a', { class: `nav-link text-nowrap ${k === chave ? 'active' : ''}`, href: `#/relatorios/${k}` }, t)))),
      h('div', { class: 'd-flex flex-wrap justify-content-between align-items-start gap-2 mb-2' }, h('h1', { class: 'h4 mb-0' }, info[1]), extra)),
    h('div', { class: 'card card-body mb-3 nao-imprime' }, filtros), area);
}
const campo = (rotulo, el, col = 'col-6 col-md-3') => h('div', { class: col }, h('label', { class: 'form-label mb-1 small' }, rotulo), el);
const seletor = (itens, valor, onchange, vazio = null) => h('select', { class: 'form-select form-select-sm', onchange: (e) => onchange(e.target.value) },
  vazio !== null ? h('option', { value: '' }, vazio) : null, itens.map(([v, t]) => h('option', { value: v, selected: String(v) === String(valor) }, t)));
const turmaSel = (o, onchange, vazio = null) => seletor(o.turmas.map((t) => [t.id, `${t.codigo} (${t.periodo})${t.situacao === 'Encerrada' ? ' - encerrada' : ''}`]), estado.turma, (v) => { estado.turma = v; const t = o.turmas.find((x) => String(x.id) === String(v)); if (t?.data_inicio && t.data_inicio > new Date().toISOString().slice(0, 10)) { estado.ano = Number(t.data_inicio.slice(0, 4)); estado.mes = Number(t.data_inicio.slice(5, 7)); } onchange(); }, vazio);

export async function relatorios(param) {
  const o = await opcoes();
  if (!estado.turma && o.turmas.length) estado.turma = String(o.turmas.find((t) => t.situacao !== 'Encerrada')?.id || o.turmas[0].id);
  if (!estado.curso && o.cursos.length) estado.curso = String(o.cursos[0].id);
  if (RELATORIOS_NOVOS.some((r) => r[0] === param)) return telaNova(param, o);
  if (RELATORIOS_GESTAO.some((r) => r[0] === param)) return telaGestao(param, o);
  const tela = { mensal, previsoes, 'aulas-uc': aulasUc, 'aulas-conteudo': aulasConteudo, estatisticas }[param];
  if (!tela) {
    return h('section', {}, h('h1', { class: 'h4' }, 'Relatórios'),
      h('p', { class: 'text-muted' }, 'Todos podem consultar. Os dados vêm dos lançamentos em Aulas e Agenda; só a coordenação e o docente alteram esses lançamentos. Cada relatório pode ser impresso (ou salvo em PDF) e exportado em CSV.'),
      [['Planejamento e aulas', RELATORIOS], ['Dia a dia', RELATORIOS_NOVOS.filter((r) => r[4] === 'Dia a dia')], ['Acompanhamento de alunos', RELATORIOS_NOVOS.filter((r) => r[4] === 'Acompanhamento')], ['Docentes', RELATORIOS_NOVOS.filter((r) => r[4] === 'Docentes')], ['Gestão da unidade', RELATORIOS_GESTAO]].map(([grupo, itens]) => h('div', { class: 'mb-3' }, h('h2', { class: 'h6 text-uppercase text-muted' }, grupo),
        h('div', { class: 'row g-3' }, itens.map(([k, t, ic, d]) => h('div', { class: 'col-12 col-md-6 col-xl-4' },
          h('a', { href: `#/relatorios/${k}`, class: 'card card-body h-100 text-decoration-none' }, h('div', { class: 'fs-3', style: 'color:var(--cor)' }, icone(ic)), h('strong', {}, t), h('span', { class: 'text-muted small' }, d))))))));
  }
  return tela(o);
}

// ============ a) Mensal ============
function mensal(o) {
  const area = h('div');
  let dados = null;
  const gerar = tentar(async () => {
    if (!estado.turma) { area.replaceChildren(h('p', { class: 'text-muted' }, 'Nenhuma turma cadastrada.')); return; }
    dados = await api(`/relatorios/mensal?turma_id=${estado.turma}&ano=${estado.ano}&mes=${estado.mes}&visao=${estado.visao}`);
    desenhar();
  });
  const aluno = () => dados.visao === 'aluno';
  const bloco = (a) => {
    if (a.titulo) return h('div', { class: `rel-aula evento st-${a.status}` }, h('strong', {}, a.titulo), a.docente ? h('div', { class: 'pequeno' }, a.docente) : null, a.cancelada ? h('div', { class: 'pequeno' }, 'Cancelada') : null);
    const marcas = [a.marco ? selo(a.marco, 'dark') : null, a.dividida ? selo(`Turma dividida · Grupo ${a.grupo}`, 'warning') : null, a.modalidade === 'EAD' ? selo('EAD', 'info') : null, a.cancelada ? selo('Cancelada', 'secondary') : null].filter(Boolean);
    if (aluno()) {
      return h('div', { class: `rel-aula st-${a.status}` }, h('strong', {}, a.uc_chave), ` ${a.uc_nome || ''}`,
        h('div', { class: 'pequeno' }, [a.numero ? `Aula ${a.numero}/${a.previstas}` : null, a.uc_ch ? `CH ${n1(a.uc_ch)} h` : null, `${n1(a.horas)} h`].filter(Boolean).join(' · ')),
        h('div', { class: 'pequeno' }, [a.docente, a.sala].filter(Boolean).join(' · ')), marcas.length ? h('div', {}, ...marcas) : null);
    }
    return h('div', { class: `rel-aula st-${a.status}` }, a.conflito ? h('span', { class: 'text-danger', title: 'Conflito de docente, sala ou turma' }, icone('exclamation-octagon-fill'), ' ') : null,
      h('strong', {}, a.conteudo_chave), ` ${a.conteudo_nome || ''}`,
      h('div', { class: 'pequeno' }, [a.uc_chave, a.numero ? `Aula ${a.numero}/${a.previstas}` : null, a.numero_uc ? `UC ${a.numero_uc}/${a.previstas_uc}` : null, a.conteudo_ch ? `CH ${n1(a.conteudo_ch)} h` : null, `${n1(a.horas)} h`].filter(Boolean).join(' · ')),
      h('div', { class: 'pequeno' }, [a.docente, a.sala].filter(Boolean).join(' · ')),
      a.recursos ? h('div', { class: 'pequeno' }, `Recursos: ${a.recursos}`) : null,
      a.observacoes || a.motivo ? h('div', { class: 'pequeno fst-italic' }, [a.motivo, a.observacoes].filter(Boolean).join(' - ')) : null,
      marcas.length ? h('div', {}, ...marcas) : null);
  };
  function desenhar() {
    const t = dados.turma;
    const colunasDias = DIAS_COL.slice(0, dados.colunas);
    const tab = h('table', { class: 'rel-mensal' },
      h('thead', {}, h('tr', {}, h('th', { style: 'width:6.5rem' }, 'SEM'), colunasDias.map((c) => h('th', {}, c.toUpperCase())))),
      h('tbody', {}, dados.semanas.map((s) => h('tr', {},
        h('td', { class: 'sem' }, h('strong', {}, `${ORD[s.numero - 1] || `${s.numero}ª`} SEMANA`), h('div', {}, `SEMANA MÊS: ${String(s.numero).padStart(2, '0')}`), h('div', {}, `SEMANA ANO: ${s.semana_ano}`)),
        s.dias.map((d) => h('td', { class: `${d.no_mes ? '' : 'fora'} ${d.bloqueio ? 'bloq' : ''}` },
          h('div', { class: 'nd fw-semibold' }, String(d.dia).padStart(2, '0') + (d.no_mes ? '' : '')),
          d.bloqueio ? h('div', { class: 'pequeno text-warning-emphasis fw-semibold' }, d.bloqueio.descricao) : null,
          d.aulas.map(bloco)))))));
    const r = dados.resumo;
    area.replaceChildren(
      cabecalho(`Relatório mensal - ${MESES[dados.mes - 1]} de ${dados.ano} (${aluno() ? 'alunos e responsáveis' : 'docentes'})`, [`Turma ${t.codigo} · ${t.curso} · ${t.periodo} · ${n1(t.horas_dia)} h/dia`]),
      h('div', { class: 'd-flex flex-wrap justify-content-between align-items-center gap-2 mb-2' },
        h('div', { class: 'small text-muted' }, `${t.codigo} · ${t.curso} · ${t.periodo} · ${r.dias_aula} dia(s) de aula · ${n1(r.horas)} h${r.canceladas ? ` · ${r.canceladas} cancelada(s)` : ''}`),
        acoes({ paisagem: true, csv: () => exportarCSV(`mensal-${t.codigo}-${dados.ano}-${String(dados.mes).padStart(2, '0')}`, [
          { rotulo: 'Semana mês', texto: (x) => x.sm }, { rotulo: 'Semana ano', texto: (x) => x.sa }, { rotulo: 'Data', texto: (x) => dataBR(x.d.data) }, { rotulo: 'Dia', texto: (x) => DIAS_COL[(new Date(`${x.d.data}T00:00:00Z`).getUTCDay() + 6) % 7] },
          { rotulo: 'UC', texto: (x) => x.a.uc_chave || x.a.titulo || '' }, { rotulo: 'Unidade curricular', texto: (x) => x.a.uc_nome || '' },
          ...(aluno() ? [] : [{ rotulo: 'Conteúdo', texto: (x) => x.a.conteudo_chave || '' }, { rotulo: 'Conteúdo/competência', texto: (x) => x.a.conteudo_nome || '' }]),
          { rotulo: 'Aula', texto: (x) => (x.a.numero ? `${x.a.numero}/${x.a.previstas}` : '') }, { rotulo: 'Horas', texto: (x) => n1(x.a.horas) }, { rotulo: 'Docente', texto: (x) => x.a.docente || '' }, { rotulo: 'Sala', texto: (x) => x.a.sala || '' },
          { rotulo: 'Início/Fim', texto: (x) => x.a.marco || '' }, { rotulo: 'Turma dividida', texto: (x) => (x.a.dividida ? `Grupo ${x.a.grupo}` : 'Não') }, { rotulo: 'Situação', texto: (x) => x.a.status },
          ...(aluno() ? [] : [{ rotulo: 'Observações', texto: (x) => x.a.observacoes || '' }]),
        ], dados.semanas.flatMap((s) => s.dias.flatMap((d) => d.aulas.map((a) => ({ sm: s.numero, sa: s.semana_ano, d, a }))))) })),
      h('div', { class: 'table-responsive' }, tab));
  }
  const filtros = h('div', { class: 'row g-2 align-items-end' },
    campo('Turma', turmaSel(o, () => {}), 'col-12 col-md-4'),
    campo('Mês', seletor(MESES.map((m, i) => [i + 1, m]), estado.mes, (v) => { estado.mes = Number(v); }), 'col-6 col-md-2'),
    campo('Ano', h('input', { type: 'number', class: 'form-control form-control-sm', min: 2000, max: 2100, value: estado.ano, onchange: (e) => { estado.ano = Number(e.target.value); } }), 'col-6 col-md-2'),
    campo('Visão', seletor([['professor', 'Professor (conteúdo/competência)'], ['aluno', 'Alunos e responsáveis (UC)']], estado.visao, (v) => { estado.visao = v; }), 'col-12 col-md-3'),
    h('div', { class: 'col-12 col-md-1' }, h('button', { class: 'btn btn-primary btn-sm w-100', onclick: gerar }, 'Gerar')));
  gerar();
  return moldura('mensal', filtros, area);
}

// ============ b) Previsões das UCs ============
function previsoes(o) {
  const area = h('div');
  let dados = null;
  const gerar = tentar(async () => {
    const qs = estado.modo === 'turma' ? `turma_id=${estado.turma}` : `curso_id=${estado.curso}&periodo=${encodeURIComponent(estado.periodo)}&data_inicio=${estado.inicio}&dias_semana=${encodeURIComponent(estado.dias.join(','))}`;
    if (estado.modo === 'turma' ? !estado.turma : !estado.curso || !estado.inicio) { area.replaceChildren(h('p', { class: 'text-muted' }, estado.modo === 'turma' ? 'Escolha a turma.' : 'Escolha o curso, o período e a data de início.')); return; }
    dados = await api(`/relatorios/previsoes?${qs}`);
    desenhar();
  });
  function desenhar() {
    const p = dados.parametros, t = dados.totais;
    const titulo = p.turma ? `Turma ${p.turma.codigo}` : 'Planejamento de nova turma';
    const csvRows = dados.ucs;
    const maxDias = Math.max(...csvRows.map((u) => u.datas.length), 0);
    area.replaceChildren(
      cabecalho(`Previsões das UCs - ${titulo}`, [`${p.curso.acronimo} - ${p.curso.nome} · ${p.periodo} (${n1(p.horas_dia)} h/dia) · início ${dataBR(p.inicio)} · ${p.dias_semana.replaceAll(',', ', ')}`]),
      h('div', { class: 'row g-2 mb-3' },
        indicador(t.termino_previsto ? dataBR(t.termino_previsto) : '-', 'Término previsto do curso', { nivel: 'primary' }), indicador(t.dias_total, 'Dias de aula (total)'),
        indicador(t.dias_bloqueados, 'Dias sem aula no período'), indicador(`${n1(t.ch_ucs)} h`, `CH das UCs (curso ${n1(t.ch_curso)} h)`, { nivel: Math.abs(t.ch_ucs - t.ch_curso) > 0.01 ? 'warning' : 'success' }),
        indicador(`${t.dias_manha_tarde} / ${t.dias_noite}`, 'Dias: manhã-tarde / noite')),
      h('div', { class: 'mb-3' }, dados.validacoes.map((v) => h('div', { class: `alert alert-${v.nivel === 'danger' ? 'danger' : v.nivel === 'success' ? 'success' : v.nivel === 'info' ? 'info' : 'warning'} py-1 px-2 mb-1 small` }, v.texto))),
      h('div', { class: 'd-flex justify-content-between align-items-center mb-2' }, h('span', { class: 'small text-muted' }, p.turma ? 'Dinâmico: dias já lançados ficam onde estão e o restante é previsto em sequência a partir do último lançamento.' : 'Previsão se as UCs forem seguidas na ordem do curso.'),
        acoes({ paisagem: true, csv: () => exportarCSV(`previsoes-${p.turma?.codigo || p.curso.acronimo}`, [
          { rotulo: 'ID', texto: (u) => u.numero }, { rotulo: 'UC', texto: (u) => u.chave }, { rotulo: 'Unidade curricular', texto: (u) => u.nome }, { rotulo: 'Horas', texto: (u) => n1(u.ch) }, { rotulo: 'Dias', texto: (u) => u.dias },
          { rotulo: 'Início', texto: (u) => (u.inicio ? dataBR(u.inicio) : '') }, { rotulo: 'Término', texto: (u) => (u.fim ? dataBR(u.fim) : '') }, { rotulo: 'Situação', texto: (u) => u.situacao },
          ...Array.from({ length: maxDias }, (_, i) => ({ rotulo: `${i + 1}º dia`, texto: (u) => (u.datas[i] ? dataBR(u.datas[i].data) : '') })),
        ], csvRows) })),
      h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle tab-rel' },
        h('thead', {}, h('tr', {}, ['ID', 'UC', 'Unidade curricular', 'Horas', 'Dias', 'Início', 'Término', 'Situação', 'Dias (azul: lançado, laranja: previsto)'].map((x) => h('th', {}, x)))),
        h('tbody', {}, dados.ucs.map((u) => h('tr', { class: u.fora_de_ordem ? 'table-warning' : '' },
          h('td', {}, String(u.numero)), h('td', {}, h('strong', {}, u.chave)), h('td', { style: 'min-width:14rem' }, u.nome), h('td', {}, n1(u.ch)), h('td', {}, String(u.dias)),
          h('td', {}, u.inicio ? dataBR(u.inicio) : '-'), h('td', {}, u.fim ? dataBR(u.fim) : '-'),
          h('td', {}, selo(u.situacao, COR_SIT[u.situacao] || 'secondary'), u.fora_de_ordem ? h('div', { class: 'small text-warning-emphasis' }, 'fora de ordem') : null, u.excedente ? h('div', { class: 'small text-danger' }, `+${u.excedente} dia(s)`) : null),
          h('td', {}, h('details', {}, h('summary', { class: 'small' }, `${u.datas.length} dia(s)`), h('div', { class: 'datas-uc' }, u.datas.map((d, i) => h('span', { class: d.origem === 'prevista' ? 'prevista' : '', title: d.origem }, `${i + 1}º ${dataBR(d.data).slice(0, 5)}`)))))))))));
  }
  const modo = h('div', { class: 'btn-group btn-group-sm mb-2', role: 'group', 'aria-label': 'Modo' },
    [['turma', 'Turma existente (dinâmico)'], ['novo', 'Planejar nova turma']].map(([k, t]) => h('button', { type: 'button', class: `btn btn-outline-primary ${estado.modo === k ? 'active' : ''}`, onclick: () => { estado.modo = k; reconstruir(); } }, t)));
  const caixa = h('div');
  function reconstruir() {
    modo.querySelectorAll('button').forEach((b, i) => b.classList.toggle('active', (i === 0) === (estado.modo === 'turma')));
    caixa.replaceChildren(estado.modo === 'turma'
      ? h('div', { class: 'row g-2 align-items-end' }, campo('Turma', turmaSel(o, () => {}), 'col-12 col-md-5'), h('div', { class: 'col-auto' }, h('button', { class: 'btn btn-primary btn-sm', onclick: gerar }, 'Gerar')))
      : h('div', { class: 'row g-2 align-items-end' },
        campo('Curso', seletor(o.cursos.map((c) => [c.id, `${c.acronimo} v${c.versao} - ${c.nome}`]), estado.curso, (v) => { estado.curso = v; }), 'col-12 col-md-4'),
        campo('Período', seletor(['Manhã', 'Tarde', 'Noite'].map((x) => [x, x]), estado.periodo, (v) => { estado.periodo = v; }), 'col-6 col-md-2'),
        campo('Data de início', h('input', { type: 'date', class: 'form-control form-control-sm', value: estado.inicio, onchange: (e) => { estado.inicio = e.target.value; } }), 'col-6 col-md-2'),
        h('div', { class: 'col-12 col-md-4' }, h('div', { class: 'form-label mb-1 small' }, 'Dias de aula'), ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'].map((d) => h('div', { class: 'form-check form-check-inline' },
          h('input', { type: 'checkbox', class: 'form-check-input', id: `pd-${d}`, checked: estado.dias.includes(d), onchange: (e) => { estado.dias = e.target.checked ? [...estado.dias, d] : estado.dias.filter((x) => x !== d); } }), h('label', { class: 'form-check-label small', for: `pd-${d}` }, d.slice(0, 3))))),
        h('div', { class: 'col-auto' }, h('button', { class: 'btn btn-primary btn-sm', onclick: gerar }, 'Gerar'))));
  }
  reconstruir();
  if (estado.modo === 'turma') gerar();
  return moldura('previsoes', h('div', {}, modo, caixa), area);
}

// ============ c) e d) Aulas dadas ============
const LINHA_TOTAL = (cols, rotulo, vals) => h('tr', { class: 'total' }, h('td', { colspan: cols }, rotulo), ...vals.map((v) => h('td', {}, v)));
function aulasDadas(chave, porConteudo) {
  return (o) => {
    const area = h('div');
    const gerar = tentar(async () => {
      if (!estado.turma) { area.replaceChildren(h('p', { class: 'text-muted' }, 'Escolha a turma.')); return; }
      const d = await api(`/relatorios/${chave}?turma_id=${estado.turma}`);
      const linhas = porConteudo ? d.conteudos : d.ucs, t = d.totais, tm = d.turma;
      const cab = porConteudo ? ['ID', 'Conteúdo', 'UC', 'Conteúdo/competência', 'CH', 'Prev. 4 h', 'Prev. 3,5 h', 'Prev. turma', 'Lançadas', 'Dadas', '%', 'Faltam (dias)', 'Faltam (h)', 'Situação', 'Docentes']
        : ['ID', 'UC', 'Unidade curricular', 'CH', 'Prev. 4 h', 'Prev. 3,5 h', 'Prev. turma', 'Lançadas', 'Dadas', '%', 'Faltam (dias)', 'Faltam (h)', 'Situação', 'Início', 'Fim'];
      const docs = (l) => l.docentes.map((x) => `${x.nome}: ${x.executadas}/${x.lancadas}`).join('; ');
      area.replaceChildren(
        cabecalho(`Aulas dadas por ${porConteudo ? 'conteúdo' : 'UC'} - Turma ${tm.codigo}`, [`${tm.curso} · ${tm.periodo} · ${n1(tm.horas_dia)} h/dia`]),
        h('div', { class: 'row g-2 mb-3' }, indicador(`${t.pct}%`, 'Executado do curso', { nivel: t.pct >= 100 ? 'success' : null }), indicador(t.executadas, 'Aulas dadas'), indicador(t.previstas, 'Aulas previstas'), indicador(t.faltam_dias, 'Faltam (dias)'), indicador(`${n1(t.faltam_horas)} h`, 'Faltam (horas)'), indicador(`${t.concluidas}/${t.ucs}`, 'UCs concluídas')),
        h('div', { class: 'd-flex justify-content-between align-items-center mb-2' }, h('span', { class: 'small text-muted' }, `"Dadas" = aulas executadas. "Lançadas" = planejadas + executadas. Previstas pela carga horária (${n1(tm.horas_dia)} h/dia). ${t.outros_dias ? `${t.outros_dias} dia(s) sem conteúdo (palestra, eventos) não entram na conta.` : ''}`),
          acoes({ paisagem: true, csv: () => exportarCSV(`${chave}-${tm.codigo}`, porConteudo ? [
            { rotulo: 'ID', texto: (l) => l.id }, { rotulo: 'Conteúdo', texto: (l) => l.chave }, { rotulo: 'UC', texto: (l) => l.uc_chave }, { rotulo: 'Conteúdo/competência', texto: (l) => l.nome }, { rotulo: 'CH', texto: (l) => n1(l.ch) }, { rotulo: 'Previstas 4h', texto: (l) => l.previstas_4h }, { rotulo: 'Previstas 3,5h', texto: (l) => l.previstas_35h },
            { rotulo: 'Previstas turma', texto: (l) => l.previstas }, { rotulo: 'Lançadas', texto: (l) => l.lancadas }, { rotulo: 'Dadas', texto: (l) => l.executadas }, { rotulo: '%', texto: (l) => l.pct }, { rotulo: 'Faltam dias', texto: (l) => l.faltam_dias }, { rotulo: 'Faltam horas', texto: (l) => n1(l.faltam_horas) }, { rotulo: 'Situação', texto: (l) => l.situacao }, { rotulo: 'Docentes', texto: docs }]
            : [{ rotulo: 'ID', texto: (l) => l.numero }, { rotulo: 'UC', texto: (l) => l.chave }, { rotulo: 'Unidade curricular', texto: (l) => l.nome }, { rotulo: 'CH', texto: (l) => n1(l.ch) }, { rotulo: 'Previstas 4h', texto: (l) => l.previstas_4h }, { rotulo: 'Previstas 3,5h', texto: (l) => l.previstas_35h },
              { rotulo: 'Previstas turma', texto: (l) => l.previstas }, { rotulo: 'Lançadas', texto: (l) => l.lancadas }, { rotulo: 'Dadas', texto: (l) => l.executadas }, { rotulo: '%', texto: (l) => l.pct }, { rotulo: 'Faltam dias', texto: (l) => l.faltam_dias }, { rotulo: 'Faltam horas', texto: (l) => n1(l.faltam_horas) }, { rotulo: 'Situação', texto: (l) => l.situacao },
              { rotulo: 'Início', texto: (l) => (l.inicio ? dataBR(l.inicio) : '') }, { rotulo: 'Fim', texto: (l) => (l.fim ? dataBR(l.fim) : '') }], linhas) })),
        h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle tab-rel' },
          h('thead', {}, h('tr', {}, cab.map((x) => h('th', {}, x)))),
          h('tbody', {}, linhas.map((l, i) => h('tr', {},
            h('td', {}, String(porConteudo ? i + 1 : l.numero)), h('td', {}, h('strong', {}, l.chave)), porConteudo ? h('td', {}, l.uc_chave) : null, h('td', { style: 'min-width:13rem' }, l.nome), h('td', {}, n1(l.ch)),
            h('td', {}, String(l.previstas_4h)), h('td', {}, String(l.previstas_35h)), h('td', {}, String(l.previstas)), h('td', {}, String(l.lancadas), l.excedente ? h('span', { class: 'text-danger', title: 'Lançadas além do previsto' }, ` +${l.excedente}`) : ''), h('td', {}, String(l.executadas)),
            h('td', { style: 'min-width:7rem' }, h('div', { class: 'd-flex align-items-center gap-1' }, progresso(l.pct), h('small', {}, `${l.pct}%`))), h('td', {}, String(l.faltam_dias)), h('td', {}, n1(l.faltam_horas)),
            h('td', {}, selo(l.situacao, COR_SIT[l.situacao] || 'secondary')),
            porConteudo ? h('td', { class: 'small' }, l.docentes.length ? l.docentes.map((x) => h('div', {}, `${x.nome}: ${x.executadas}/${x.lancadas}`)) : '-')
              : [h('td', {}, l.inicio ? dataBR(l.inicio) : '-'), h('td', {}, l.fim ? dataBR(l.fim) : '-')]))),
          h('tfoot', {}, LINHA_TOTAL(porConteudo ? 7 : 6, 'Total do curso (UCs)', [t.previstas, t.lancadas, t.executadas, `${t.pct}%`, t.faltam_dias, n1(t.faltam_horas), '', '', ...(porConteudo ? [] : [''])].slice(0, porConteudo ? 7 : 8))))));
    });
    gerar();
    return moldura(chave, h('div', { class: 'row g-2 align-items-end' }, campo('Turma', turmaSel(o, () => {}), 'col-12 col-md-5'), h('div', { class: 'col-auto' }, h('button', { class: 'btn btn-primary btn-sm', onclick: gerar }, 'Gerar'))), area);
  };
}
const aulasUc = aulasDadas('aulas-uc', false);
const aulasConteudo = aulasDadas('aulas-conteudo', true);

// ============ e) Estatísticas ============
function estatisticas(o) {
  const area = h('div');
  const gerar = tentar(async () => {
    const qs = [estado.turma && estado.modoEst !== 'unidade' ? `turma_id=${estado.turma}` : '', estado.de ? `de=${estado.de}` : '', estado.ate ? `ate=${estado.ate}` : '', estado.docente ? `docente_id=${estado.docente}` : ''].filter(Boolean).join('&');
    const d = await api(`/relatorios/estatisticas?${qs}`);
    const t = d.totais, al = d.alunos;
    const escopo = d.filtros.turma ? `Turma ${d.filtros.turma.codigo}` : 'Toda a unidade';
    const dp = (x) => x.docentes.map((y) => ({ rotulo: y.nome, valor: y.horas, parte: y.horas_fora_escala, extra: `${y.aulas} aulas, ${y.horas_executadas} h executadas, ${y.horas_fora_escala} h fora da escala` }));
    area.replaceChildren(...[
      cabecalho(`Estatísticas - ${escopo}`, [[d.filtros.de && `de ${dataBR(d.filtros.de)}`, d.filtros.ate && `até ${dataBR(d.filtros.ate)}`].filter(Boolean).join(' ') || 'Todo o período']),
      h('div', { class: 'd-flex justify-content-end mb-2' }, acoes({ csv: () => exportarCSV(`estatisticas-${d.filtros.turma?.codigo || 'unidade'}`, [{ rotulo: 'Seção', texto: (x) => x[0] }, { rotulo: 'Item', texto: (x) => x[1] }, { rotulo: 'Aulas', texto: (x) => x[2] }, { rotulo: 'Executadas', texto: (x) => x[3] }, { rotulo: 'Horas', texto: (x) => x[4] }, { rotulo: 'Observação', texto: (x) => x[5] }], [
          ...d.docentes.map((x) => ['Docente', x.nome, x.aulas, x.executadas, x.horas, `${x.horas_fora_escala} h fora da escala`]), ...d.salas.map((x) => ['Sala', x.acronimo, x.aulas, '', x.horas, `${x.dias} dia(s)`]),
          ...(d.ucs || []).map((x) => ['UC', `${x.chave} ${x.nome}`, x.lancadas, x.executadas, '', `${x.pct}% de ${x.previstas} previstas`]), ...(d.conteudos || []).map((x) => ['Conteúdo', `${x.chave} ${x.nome}`, x.lancadas, x.executadas, '', x.docentes]),
          ...(d.turmas || []).map((x) => ['Turma', x.codigo, x.previstas, x.executadas, '', `${x.pct}% · ${x.ativos} aluno(s) ativo(s)`]), ...d.meses.map((x) => ['Mês', x.mes, x.planejadas + x.executadas + x.canceladas, x.executadas, '', `${x.canceladas} cancelada(s)`]),
          ...d.motivos.map((x) => ['Cancelamento', x.motivo, x.total, '', '', '']), ...al.situacoes.map((x) => ['Alunos', x.situacao, x.total, '', '', '']), ...d.evasao_por_uc.map((x) => ['Evasão por UC', `${x.chave} ${x.nome}`, x.saidas, '', '', ''])]) })),
      h('div', { class: 'row g-2 mb-3' }, indicador(t.aulas, 'Aulas lançadas'), indicador(t.executadas, 'Executadas', { nivel: 'success' }), indicador(t.planejadas, 'Planejadas'), indicador(t.canceladas, 'Canceladas', { nivel: t.canceladas ? 'warning' : null }),
        indicador(t.dias_efetivos, 'Dias efetivos'), indicador(`${t.horas_executadas_presencial} h`, 'Horas presenciais dadas'), indicador(`${t.horas_executadas_ead} h`, 'Horas EAD dadas'), indicador(`${al.evasao_pct}%`, 'Evasão', { nivel: al.evasao_pct >= 20 ? 'danger' : null, dica: `${al.saidas} saída(s) em ${al.base} aluno(s) no início` })),
      h('div', { class: 'row g-3' },
        cartao('Aulas por mês', d.meses.length ? colunas(d.meses.map((m) => ({ rotulo: `${m.mes.slice(5)}/${m.mes.slice(2, 4)}`, partes: [m.executadas, m.planejadas, m.canceladas] })), ['Executadas', 'Planejadas', 'Canceladas'], ['#2e9d6a', '#1f6fb2', '#8a8d93']) : h('p', { class: 'text-muted small mb-0' }, 'Sem aulas no período.')),
        cartao('Situação das aulas', rosca([{ rotulo: 'Executadas', valor: t.executadas, cor: '#2e9d6a' }, { rotulo: 'Planejadas', valor: t.planejadas, cor: '#1f6fb2' }, { rotulo: 'Canceladas', valor: t.canceladas, cor: '#8a8d93' }])),
        cartao('Horas por docente (vermelho: fora da escala, banco de horas)', barras(dp(d).slice(0, 12), { unidade: ' h' })),
        cartao('Ocupação das salas (horas)', barras(d.salas.slice(0, 12).map((s) => ({ rotulo: s.acronimo, valor: s.horas, extra: `${s.aulas} aulas em ${s.dias} dia(s), ${s.turmas} turma(s)` })), { unidade: ' h', cor: '#5b8a99' })),
        d.ucs ? cartao('Andamento das UCs (% das aulas previstas)', barras(d.ucs.map((u) => ({ rotulo: u.chave, valor: u.pct, extra: `${u.executadas}/${u.previstas} aulas`, cor: u.pct >= 100 ? '#2e9d6a' : '#1f6fb2' })), { max: 100, unidade: '%' }), { col: 'col-12' })
          : cartao('Andamento das turmas (% das aulas previstas)', barras(d.turmas.map((x) => ({ rotulo: x.codigo, valor: x.pct, extra: `${x.executadas}/${x.previstas} aulas · ${x.ativos} aluno(s)`, href: `#/aulas/${x.id}` })), { max: 100, unidade: '%' }), { col: 'col-12' }),
        cartao('Motivos de cancelamento', barras(d.motivos.map((m) => ({ rotulo: m.motivo, valor: m.total })), { cor: '#c8553d', vazio: 'Nenhuma aula cancelada.' })),
        cartao(`Alunos por situação (evasão ${al.evasao_pct}%)`, rosca(al.situacoes.map((s) => ({ rotulo: s.situacao, valor: s.total })), { vazio: 'Sem alunos.' })),
        cartao('Evasão por UC (saídas registradas)', barras(d.evasao_por_uc.map((e) => ({ rotulo: e.chave, valor: e.saidas, extra: e.nome })), { cor: '#c8553d', vazio: 'Nenhuma saída registrada por UC.' }))),
      d.conteudos ? h('div', { class: 'card card-body mt-3' }, h('h2', { class: 'h6' }, 'Conteúdos e docentes'), h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm tab-rel' },
        h('thead', {}, h('tr', {}, ['Conteúdo', 'Nome', 'Previstas', 'Lançadas', 'Dadas', '%', 'Docentes'].map((x) => h('th', {}, x)))),
        h('tbody', {}, d.conteudos.map((c) => h('tr', {}, h('td', {}, c.chave), h('td', {}, c.nome), h('td', {}, String(c.previstas)), h('td', {}, String(c.lancadas)), h('td', {}, String(c.executadas)), h('td', {}, `${c.pct}%`), h('td', {}, c.docentes || '-'))))))) : null].filter(Boolean));
  });
  const filtros = h('div', { class: 'row g-2 align-items-end' },
    campo('Turma', turmaSel(o, () => {}, 'Toda a unidade'), 'col-12 col-md-3'),
    campo('De', h('input', { type: 'date', class: 'form-control form-control-sm', value: estado.de, onchange: (e) => { estado.de = e.target.value; } })),
    campo('Até', h('input', { type: 'date', class: 'form-control form-control-sm', value: estado.ate, onchange: (e) => { estado.ate = e.target.value; } })),
    campo('Docente', seletor(o.docentes.map((x) => [x.id, x.nome]), estado.docente, (v) => { estado.docente = v; }, 'Todos'), 'col-12 col-md-3'),
    h('div', { class: 'col-auto' }, h('button', { class: 'btn btn-primary btn-sm', onclick: gerar }, 'Atualizar')));
  gerar();
  return moldura('estatisticas', filtros, area);
}

// ============ Painel: números e gráficos (usado na tela inicial) ============
const MES_CURTO = ['', 'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const TIPOS_CONF = { docente: 'Docente em duas turmas', sala: 'Sala ocupada', turma: 'Turma com duas aulas', ferias: 'Docente de férias', escala: 'Fora da escala' };
export async function blocoDashboard() {
  const d = await api('/dashboard');
  const k = d.kpis;
  const tipos = Object.entries(d.conflitos_por_tipo).map(([t, v]) => ({ rotulo: TIPOS_CONF[t] || t, valor: v }));
  return h('div', { class: 'mb-3' },
    h('div', { class: 'row g-2 mb-3' },
      indicador(k.turmas, 'Turmas em andamento', { rota: 'turmas' }), indicador(k.aulas_hoje, 'Aulas hoje', { rota: 'aulas' }), indicador(k.aulas_semana, 'Aulas na semana', { rota: 'aulas' }),
      indicador(k.alunos_ativos, 'Alunos ativos', { rota: 'alunos' }),
      indicador(k.atrasadas, 'Aulas sem fechamento', { nivel: k.atrasadas ? 'warning' : 'success', rota: 'aulas', dica: 'Aulas passadas ainda marcadas como planejadas' }),
      indicador(k.conflitos, 'Conflitos (30 dias)', { nivel: k.conflitos ? 'danger' : 'success', rota: 'alertas' }),
      indicador(k.sem_docente, 'Sem docente (15 dias)', { nivel: k.sem_docente ? 'warning' : 'success', rota: 'alertas' }),
      indicador(k.sem_sala, 'Sem sala (15 dias)', { nivel: k.sem_sala ? 'warning' : 'success', rota: 'alertas' })),
    h('div', { class: 'row g-3' },
      cartao(`Aulas por mês em ${d.ano}`, d.meses.length ? colunas(d.meses.map((m) => ({ rotulo: MES_CURTO[m.mes], partes: [m.executadas, m.planejadas, m.canceladas] })), ['Executadas', 'Planejadas', 'Canceladas'], ['#2e9d6a', '#1f6fb2', '#8a8d93']) : h('p', { class: 'text-muted small mb-0' }, 'Sem aulas lançadas.')),
      cartao('Andamento das turmas', barras(d.turmas.map((t) => ({ rotulo: t.codigo, valor: t.pct, extra: `${t.executadas}/${t.previstas} dias${t.atrasadas ? `, ${t.atrasadas} sem fechamento` : ''}`, href: '#/aulas', cor: t.atrasadas ? '#e0a21f' : '#1f6fb2' })).slice(0, 12), { max: 100, unidade: '%', vazio: 'Nenhuma turma em andamento.' })),
      cartao('Carga dos docentes (próximos 28 dias)', barras(d.carga_docentes.map((x) => ({ rotulo: x.nome, valor: x.horas })), { unidade: ' h', vazio: 'Sem aulas no período.' })),
      cartao('Ocupação das salas (próximos 28 dias)', barras(d.ocupacao_salas.map((x) => ({ rotulo: x.sala, valor: x.horas, extra: `${x.dias} dia(s)` })), { unidade: ' h', cor: '#5b8a99', vazio: 'Sem aulas no período.' })),
      tipos.length ? cartao('Conflitos por tipo (30 dias)', barras(tipos, { cor: '#c8553d' })) : null,
      d.pode_aulas ? cartao('Minhas próximas aulas', d.meus.length ? h('ul', { class: 'list-group list-group-flush' }, d.meus.map((a) => h('li', { class: 'list-group-item px-0 small' }, h('strong', {}, `${a.dia_semana.slice(0, 3)} ${dataBR(a.data).slice(0, 5)}`), ` ${a.periodo} · ${a.turma}${a.sala ? ` · ${a.sala}` : ''} · ${a.conteudo || a.titulo || a.tipo}`))) : h('p', { class: 'text-muted small mb-0' }, 'Nenhuma aula sua nos próximos 14 dias.')) : null));
}
