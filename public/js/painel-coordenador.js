// Painel do coordenador: indicadores, turmas em andamento, pendências de decisão, carga docente e alertas importantes.
import { h, icone, api, dataBR } from './base.js';
import { selo } from './abas.js';

const COR = { danger: 'danger', warning: 'warning', info: 'info' };
const barra = (p) => h('div', { class: 'progress', style: 'height:8px;min-width:70px', role: 'progressbar', 'aria-valuenow': p, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('div', { class: 'progress-bar', style: `width:${p}%` }));

export async function painelCoordenador() {
  const d = await api('/painel-coordenador');
  const k = d.kpis;
  const tile = (t, v, ic, alerta, rota) => h('div', { class: 'col-6 col-lg' }, h('a', { href: rota ? `#/${rota}` : '#', class: 'text-decoration-none text-reset' }, h('div', { class: `card card-body h-100 ${alerta ? 'border-danger' : ''}` },
    h('div', { class: 'text-muted small' }, icone(ic), ` ${t}`), h('div', { class: `fs-3 fw-semibold ${alerta ? 'text-danger' : ''}` }, v))));
  return h('section', {},
    h('div', { class: 'd-flex flex-wrap align-items-baseline gap-2 mb-3' }, h('h1', { class: 'h4 mb-0' }, 'Painel do coordenador'), h('small', { class: 'text-muted' }, `Hoje, ${dataBR(d.hoje)}`)),
    h('div', { class: 'row g-2 mb-3' },
      tile('Turmas em andamento', k.turmas, 'collection', false, 'turmas'), tile('Aulas hoje', k.aulas_hoje, 'calendar-day', false, 'aulas/agenda'),
      tile('Sem docente (14 dias)', k.sem_docente, 'person-x', k.sem_docente > 0, 'aulas/agenda'), tile('Sem fechamento (60 dias)', k.sem_fechamento, 'hourglass-split', k.sem_fechamento > 0, 'aulas/agenda'),
      tile('Alunos ativos', k.alunos_ativos, 'people-fill', false, 'alunos')),
    h('div', { class: 'row g-3 mb-3' },
      h('div', { class: 'col-lg-6' }, h('div', { class: 'card card-body h-100' }, h('h2', { class: 'h6' }, icone('check2-square'), ' Precisa da sua decisão'),
        d.pendencias.length ? h('div', { class: 'list-group list-group-flush' }, d.pendencias.map((p) => h('a', { href: `#/${p.rota}`, class: 'list-group-item list-group-item-action px-0 d-flex gap-2 align-items-center' }, selo(' ', COR[p.nivel]), p.texto))) : h('p', { class: 'text-muted mb-0' }, 'Nada pendente. Bom trabalho!'))),
      h('div', { class: 'col-lg-6' }, h('div', { class: 'card card-body h-100' }, h('h2', { class: 'h6' }, icone('bell'), ` Alertas importantes${d.alertas_total ? ` (${d.alertas_total} ativos)` : ''}`),
        d.alertas.length ? d.alertas.map((a) => h('a', { href: a.rota ? `#/${a.rota}` : '#/alertas', class: `alert alert-${COR[a.nivel]} py-2 mb-2 d-block text-decoration-none` }, h('strong', {}, a.titulo), h('div', { class: 'small' }, a.texto))) : h('p', { class: 'text-muted mb-0' }, 'Nenhum alerta urgente ou de atenção.')))),
    h('div', { class: 'card card-body mb-3' }, h('h2', { class: 'h6' }, icone('collection'), ' Turmas em andamento'),
      h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle mb-0 cartoes' },
        h('thead', {}, h('tr', {}, ['Turma', 'Curso', 'Período', 'Alunos', 'Aulas executadas', 'Lançamento', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, ...(d.turmas.length ? d.turmas.map((t) => {
          const pct = t.lancadas ? Math.round((t.executadas / t.lancadas) * 100) : 0;
          return h('tr', {},
            h('td', { 'data-r': 'Turma' }, h('strong', {}, t.codigo)), h('td', { 'data-r': 'Curso' }, t.curso), h('td', { 'data-r': 'Período' }, t.periodo), h('td', { 'data-r': 'Alunos' }, t.alunos),
            h('td', { 'data-r': 'Aulas executadas' }, barra(pct), h('small', { class: 'text-muted' }, `${t.executadas} de ${t.lancadas}`)),
            h('td', { 'data-r': 'Lançamento' }, !t.lancadas ? selo('Sem aulas lançadas', 'danger') : h('span', {}, `até ${dataBR(t.ultima)}`, t.atrasadas ? h('small', { class: 'd-block text-danger' }, `${t.atrasadas} aula(s) sem fechamento`) : null)),
            h('td', { 'data-r': '', class: 'text-end' }, h('a', { class: 'btn btn-sm btn-outline-secondary', href: `#/turmas/${t.id}`, 'aria-label': `Abrir turma ${t.codigo}` }, icone('eye'))));
        }) : [h('tr', {}, h('td', { colspan: 7, class: 'text-muted' }, 'Nenhuma turma em andamento.'))]))))),
    h('div', { class: 'card card-body' }, h('h2', { class: 'h6' }, icone('speedometer2'), ' Carga docente (próximas 2 semanas): acima da meta ou em sobrecarga'),
      d.carga.length ? h('ul', { class: 'list-group list-group-flush' }, d.carga.map((c) => h('li', { class: 'list-group-item px-0 d-flex justify-content-between' }, h('a', { href: `#/funcionarios/${c.id}` }, c.nome), h('span', {}, selo(c.situacao, c.situacao === 'Sobrecarga' ? 'danger' : 'warning'), c.media_pct !== null ? ` ${String(c.media_pct).replace('.', ',')}%` : '')))) : h('p', { class: 'text-muted mb-0' }, 'Nenhum docente acima da meta.')));
}
