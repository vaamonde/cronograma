// Relatórios de gestão (v2.9): visão da unidade toda. Um só formato de tela: filtros, indicadores e tabelas,
// com impressão (PDF pelo navegador) e CSV. Os dados vêm de /api/relatorios-g/:chave (só consulta).
import { h, icone, api, tentar, exportarCSV } from './base.js';
import { ctx, pode } from './telas.js';

const COR = { danger: 'danger', warning: 'warning', success: 'success', info: 'info', secondary: 'secondary' };
const ano = new Date().getFullYear();
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const maisDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// chave, título, ícone, descrição, grupo, filtros
export const RELATORIOS_GESTAO = [
  ['carga-planejada', 'Carga horária: planejada, lançada e executada', 'speedometer', 'Por turma e UC (e, se quiser, por conteúdo): carga prevista, horas lançadas, executadas, o que falta e o saldo.', 'Gestão', ['turma', 'conteudos']],
  ['frequencia-risco', 'Frequência e risco de reprovação por faltas', 'person-exclamation', 'Por turma: frequência média, quem já passou do limite de faltas e quem está perto, com faltas seguidas.', 'Gestão', ['turma']],
  ['ocupacao-salas', 'Ocupação de salas e laboratórios', 'door-open', 'Períodos ocupados e livres de cada espaço (aulas e reservas aprovadas), com horas livres.', 'Gestão', ['intervalo30', 'periodo']],
  ['agenda-docente', 'Agenda semanal do docente (70/30)', 'calendar-week', 'Aulas da semana por dia e período, horas em sala, projetos e horas para planejamento.', 'Gestão', ['docente', 'semana']],
  ['externas-ano', 'Atividades externas do ano', 'signpost-2', 'Horas, turmas, docentes acompanhantes, autorizações de menores e custo.', 'Gestão', ['ano']],
  ['coberturas', 'Coberturas de aula (docente que assumiu)', 'person-check', 'Aulas em que outro docente assumiu a turma, com o docente previsto, quem lecionou, o motivo e as horas por docente.', 'Gestão', ['intervalo90']],
  ['evasao', 'Evasão e conclusão', 'door-closed', 'Por turma e curso: matriculados, ativos, concluintes, saídas e motivos (sem nomes).', 'Gestão', ['curso-opt']],
  ['cobertura-afinidades', 'Cobertura de afinidades', 'diagram-3', 'Conteúdos sem docente apto ou com um só docente, por curso.', 'Gestão', ['curso']],
  ['equipamentos-uso', 'Uso de equipamentos', 'pc-display', 'Reservas com equipamento, chamados da manutenção e saídas temporárias.', 'Gestão', ['intervalo90']],
  ['projetos-resumo', 'Projetos: andamento, horas e custo', 'kanban', 'Projetos do ano, horas por professor e custo dos serviços do Lab Maker.', 'Gestão', ['ano']],
  ['horas-compensar', 'Horas a compensar (recesso, dispensa e emenda)', 'hourglass-split', 'Por docente e mês: horas de recesso, dispensa da unidade e emenda que ficam a pagar, com o dia a dia, o saldo do mês e o saldo estimado. O docente vê só o próprio.', 'Gestão', ['mes', 'docente-bh']],
  ['estoque-custo', 'Custo estimado dos materiais usados', 'cash-coin', 'Saídas e descartes do estoque no período vezes o preço médio: por material e por turma. Mostra também quais materiais ainda estão sem preço.', 'Gestão', ['intervalo30']],
  ['leituras-avisos', 'Leituras dos avisos', 'megaphone', 'Quem publicou, quando saiu do ar e quantos da equipe leram, para auditoria.', 'Gestão', ['intervalo90']],
];

const campo = (rotulo, el, col = 'col-6 col-md-3') => h('div', { class: col }, h('label', { class: 'form-label small mb-1' }, rotulo), el);
const entrada = (tipo, valor, fn) => h('input', { type: tipo, class: 'form-control form-control-sm', value: valor, onchange: (e) => fn(e.target.value) });
const seletor = (itens, valor, fn, vazio) => h('select', { class: 'form-select form-select-sm', onchange: (e) => fn(e.target.value) }, vazio ? h('option', { value: '' }, vazio) : null,
  itens.map(([v, t]) => h('option', { value: v, selected: String(v) === String(valor) }, t)));

function celula(c) {
  if (c !== null && typeof c === 'object') {
    const txt = c.href ? h('a', { href: c.href }, c.t) : String(c.t);
    return h('td', {}, c.tom && COR[c.tom] && c.tom !== 'secondary' ? h('span', { class: `badge text-bg-${COR[c.tom]}` }, txt) : (c.tom === 'secondary' ? h('span', { class: 'text-muted' }, txt) : txt));
  }
  return h('td', {}, c === null || c === undefined ? '' : String(c));
}
const texto = (c) => (c !== null && typeof c === 'object' ? String(c.t) : c ?? '');

export function telaGestao(chave, o) {
  const info = RELATORIOS_GESTAO.find((r) => r[0] === chave);
  const [, titulo, , desc, , filtros] = info;
  const f = { turma_id: '', curso_id: '', ano, de: maisDias(-30), ate: hojeISO(), periodo: 'Todos', docente_id: '', semana: hojeISO(), conteudos: false, mes: hojeISO().slice(0, 7) };
  if (filtros.includes('intervalo90')) f.de = maisDias(-90);
  if (filtros.includes('curso')) f.curso_id = String(o.cursos[0]?.id || '');
  const area = h('div'); let ultimo = null;
  const ler = tentar(async () => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ turma_id: f.turma_id, curso_id: f.curso_id, ano: f.ano, de: f.de, ate: f.ate, periodo: f.periodo, docente_id: f.docente_id, semana: f.semana, mes: f.mes, conteudos: f.conteudos ? 1 : '' })) if (v) p.set(k, v);
    ultimo = await api(`/relatorios-g/${chave}?${p}`);
    desenhar();
  });
  const csv = () => {
    for (const s of ultimo.secoes) exportarCSV(`${chave}-${s.titulo.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30)}`, s.colunas, s.linhas.map((l) => l.map(texto)));
  };
  const desenhar = () => {
    const r = ultimo;
    area.replaceChildren(
      h('div', { class: 'd-flex gap-2 nao-imprime mb-2' }, h('button', { class: 'btn btn-outline-secondary btn-sm', onclick: () => window.print() }, icone('printer'), ' Imprimir / PDF'),
        r.secoes.some((s) => s.linhas.length) ? h('button', { class: 'btn btn-outline-secondary btn-sm', onclick: csv }, icone('filetype-csv'), r.secoes.length > 1 ? ' CSV (um por tabela)' : ' CSV') : null),
      r.resumo?.length ? h('div', { class: 'row g-2 mb-3' }, r.resumo.map((x) => h('div', { class: 'col-6 col-md-3 col-xl-2' }, h('div', { class: `card card-body py-2 ${x.tom ? `border-${COR[x.tom] || 'secondary'}` : ''}` },
        h('div', { class: 'small text-muted' }, x.rotulo), h('div', { class: 'fs-5 fw-semibold' }, String(x.valor)))))) : null,
      ...r.secoes.map((s) => h('div', { class: 'mb-4' }, h('h2', { class: 'h6' }, s.titulo), s.nota ? h('p', { class: 'small text-muted' }, s.nota) : null,
        h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm table-striped bg-white tab-rel align-middle' },
          h('thead', {}, h('tr', {}, s.colunas.map((c) => h('th', {}, c)))),
          h('tbody', { style: s.quebra ? 'white-space:pre-line' : '' }, s.linhas.length ? s.linhas.map((l) => h('tr', {}, l.map(celula))) : h('tr', {}, h('td', { colspan: s.colunas.length, class: 'text-muted' }, 'Nada a mostrar neste filtro.'))))))));
  };
  const turmasSel = () => seletor(o.turmas.map((t) => [t.id, `${t.codigo} (${t.periodo})${t.situacao === 'Encerrada' ? ' - encerrada' : ''}`]), f.turma_id, (v) => { f.turma_id = v; ler(); }, 'Todas as turmas em andamento');
  const cursosSel = (vazio) => seletor(o.cursos.map((c) => [c.id, `${c.acronimo} - ${c.nome} (v${c.versao})`]), f.curso_id, (v) => { f.curso_id = v; ler(); }, vazio);
  const mk = {
    turma: () => campo('Turma', turmasSel(), 'col-12 col-md-4'),
    conteudos: () => campo('Detalhe', h('div', { class: 'form-check form-switch mt-1' }, h('input', { type: 'checkbox', class: 'form-check-input', id: 'r3_cont', onchange: (e) => { f.conteudos = e.target.checked; ler(); } }), h('label', { class: 'form-check-label small', for: 'r3_cont' }, 'Mostrar os conteúdos')), 'col-6 col-md-3'),
    curso: () => campo('Curso', cursosSel(null), 'col-12 col-md-5'),
    'curso-opt': () => campo('Curso', cursosSel('Todos os cursos'), 'col-12 col-md-5'),
    ano: () => campo('Ano', entrada('number', f.ano, (v) => { f.ano = Number(v) || ano; ler(); }), 'col-6 col-md-2'),
    intervalo30: () => [campo('De', entrada('date', f.de, (v) => { f.de = v; ler(); })), campo('Até', entrada('date', f.ate, (v) => { f.ate = v; ler(); }))],
    intervalo90: () => [campo('De', entrada('date', f.de, (v) => { f.de = v; ler(); })), campo('Até', entrada('date', f.ate, (v) => { f.ate = v; ler(); }))],
    periodo: () => campo('Período', seletor(['Todos', 'Manhã', 'Tarde', 'Noite'].map((x) => [x, x]), f.periodo, (v) => { f.periodo = v; ler(); })),
    docente: () => (pode('aulas', 3) ? campo('Docente', seletor(o.docentes.map((d) => [d.id, d.nome]), f.docente_id, (v) => { f.docente_id = v; ler(); }, 'Primeiro da lista'), 'col-12 col-md-4') : null),
    mes: () => campo('Mês', entrada('month', f.mes, (v) => { f.mes = v; ler(); }), 'col-6 col-md-3'),
    'docente-bh': () => (pode('bancohoras', 3) ? campo('Docente', seletor(o.docentes.map((d) => [d.id, d.nome]), f.docente_id, (v) => { f.docente_id = v; ler(); }, 'Todos os docentes'), 'col-12 col-md-4') : null),
    semana: () => campo('Semana de (qualquer dia)', entrada('date', f.semana, (v) => { f.semana = v; ler(); })),
  };
  const painel = h('div', { class: 'card card-body mb-3 nao-imprime' }, h('p', { class: 'small text-muted mb-2' }, desc), h('div', { class: 'row g-2 align-items-end' }, filtros.flatMap((k) => [].concat(mk[k]())).filter(Boolean)));
  const cab = h('div', { class: 'nao-imprime' }, h('a', { href: '#/relatorios', class: 'small' }, icone('arrow-left'), ' Relatórios'),
    h('ul', { class: 'nav nav-tabs flex-nowrap overflow-auto my-2' }, RELATORIOS_GESTAO.map(([k, t]) => h('li', { class: 'nav-item' }, h('a', { class: `nav-link text-nowrap ${k === chave ? 'active' : ''}`, href: `#/relatorios/${k}` }, t.split(':')[0])))),
    h('h1', { class: 'h4' }, titulo));
  ler();
  return h('section', {}, cab, h('div', { class: 'so-imprime mb-2' }, h('h1', { class: 'h5 mb-0' }, titulo), h('div', { class: 'small text-muted' }, `${ctx.eu.usuario.unidade_nome || ctx.eu.usuario.unidade_acronimo} · emitido em ${new Date().toLocaleString('pt-BR')} por ${ctx.eu.usuario.nome}`)), painel, area);
}
