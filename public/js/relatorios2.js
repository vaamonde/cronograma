// Relatórios da Etapa 08: Programação do Dia (e painéis de TV), Faltas por aluno e UC,
// Carga docente 70/30 e Certificações / formação MEC.
import { h, icone, api, tentar, aviso, modal, dataBR, exportarCSV } from './base.js';
import { ctx, pode } from './telas.js';

export const RELATORIOS_NOVOS = [
  ['programacao', 'Programação do Dia', 'tv', 'Quadro do dia por período, andar e sala; painéis para as TVs da unidade.', 'Dia a dia'],
  ['faltas', 'Faltas por aluno e UC', 'person-x', 'Horas de falta, limite de 25% e situação de cada aluno em cada UC.', 'Acompanhamento'],
  ['carga', 'Carga docente 70/30', 'speedometer2', 'Horas em sala e de planejamento por semana, contra a meta de cada docente.', 'Docentes'],
  ['formacoes', 'Certificações e formação', 'patch-check', 'Certificações a vencer, treinamentos PDE e requisito de formação do MEC.', 'Docentes'],
];
const selo = (t, cor = 'secondary') => h('span', { class: `badge text-bg-${cor}` }, t);
const n1 = (v) => (v === null || v === undefined ? '' : String(Math.round(Number(v) * 10) / 10).replace('.', ','));
const COR_ST = { Regular: 'success', 'Atenção': 'warning', 'Excedeu o limite': 'danger', 'Fora da UC': 'secondary', Equilibrada: 'success', Sobrecarga: 'danger', 'Acima da meta': 'warning', 'Abaixo da meta': 'info', Vencida: 'danger', 'Vence em até 60 dias': 'warning', 'Em dia': 'success' };
const acoes = (csv) => h('div', { class: 'd-flex gap-2 nao-imprime mb-2' },
  h('button', { class: 'btn btn-outline-secondary btn-sm', onclick: () => window.print() }, icone('printer'), ' Imprimir / PDF'),
  csv ? h('button', { class: 'btn btn-outline-secondary btn-sm', onclick: csv }, icone('filetype-csv'), ' CSV') : null);
const tabela = (cab, linhas) => h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm table-striped bg-white tab-rel align-middle' },
  h('thead', {}, h('tr', {}, cab.map((c) => h('th', {}, c)))), h('tbody', {}, linhas.length ? linhas : h('tr', {}, h('td', { colspan: cab.length, class: 'text-muted' }, 'Nada a mostrar.')))));
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function tela(chave, o) {
  const info = RELATORIOS_NOVOS.find((r) => r[0] === chave);
  const area = h('div', {}, h('p', { class: 'text-muted' }, 'Carregando...'));
  const cab = h('div', { class: 'nao-imprime' },
    h('a', { href: '#/relatorios', class: 'small' }, icone('arrow-left'), ' Relatórios'),
    h('ul', { class: 'nav nav-tabs flex-nowrap overflow-auto my-2' }, RELATORIOS_NOVOS.map(([k, t]) => h('li', { class: 'nav-item' }, h('a', { class: `nav-link text-nowrap ${k === chave ? 'active' : ''}`, href: `#/relatorios/${k}` }, t)))),
    h('h1', { class: 'h4' }, info[1]));
  const corpo = { programacao, faltas, carga, formacoes }[chave](area, o);
  Promise.resolve(corpo).catch((e) => area.replaceChildren(h('div', { class: 'alert alert-danger' }, e.message)));
  return h('section', {}, cab, h('div', { class: 'so-imprime mb-2' }, h('h1', { class: 'h5 mb-0' }, info[1]), h('div', { class: 'small text-muted' }, `${ctx.eu.usuario.unidade_nome || ctx.eu.usuario.unidade_acronimo} · emitido em ${new Date().toLocaleString('pt-BR')}`)), area);
}

// ---------- Programação do Dia ----------
async function programacao(area) {
  const est = { data: hojeISO(), periodos: ['Manhã', 'Tarde', 'Noite'], encerradas: false };
  const lista = h('div'); const paineis = h('div', { class: 'nao-imprime' });
  const filtros = h('div', { class: 'card card-body mb-3 nao-imprime' });
  const ler = tentar(async () => {
    const r = await api(`/programacao?data=${est.data}&periodos=${est.periodos.join(',')}&encerradas=${est.encerradas ? 1 : 0}`);
    const csv = () => exportarCSV(`programacao-${est.data}`, ['Dia', 'Período', 'Horário', 'Curso', 'Turma', 'UC / Aula', 'Andar', 'Sala', 'Docente', 'Observação'], r.linhas.map((l) => [dataBR(r.data), l.periodo, l.horario, l.curso, `${l.turma} ${l.grupo}`.trim(), l.uc, l.andar, l.sala, l.docente, l.observacao]));
    const obs = (l) => h('span', {}, selo(l.observacao, l.cancelada ? 'secondary' : /encerrad|cancelad/i.test(l.observacao) ? 'danger' : /planejad|remanejad/i.test(l.observacao) ? 'warning' : 'success'),
      pode('aulas', 3) ? h('button', { class: 'btn btn-link btn-sm p-0 ms-1 nao-imprime', title: 'Alterar a observação mostrada na TV', 'aria-label': 'Alterar observação', onclick: () => editarObs(l, ler) }, icone('pencil')) : null);
    lista.replaceChildren(acoes(csv), h('p', { class: 'small text-muted' }, `${dataBR(r.data)} · ${r.linhas.length} aula(s)`),
      tabela(['Período', 'Horário', 'Curso', 'Turma', 'UC / Aula', 'Andar', 'Sala', 'Docente', 'Observação'],
        r.linhas.map((l) => h('tr', {}, h('td', {}, l.periodo), h('td', {}, l.horario), h('td', {}, l.curso, ' ', selo(l.tipo_curso, l.tipo_curso === 'Técnico' ? 'primary' : 'info')), h('td', {}, `${l.turma} ${l.grupo}`.trim()), h('td', {}, l.uc), h('td', {}, l.andar), h('td', {}, l.sala), h('td', {}, l.docente), h('td', {}, obs(l))))));
  });
  filtros.append(h('div', { class: 'row g-2 align-items-end' },
    h('div', { class: 'col-6 col-md-3' }, h('label', { class: 'form-label small mb-1', for: 'pd_data' }, 'Dia'), h('input', { id: 'pd_data', type: 'date', class: 'form-control form-control-sm', value: est.data, onchange: (e) => { est.data = e.target.value || hojeISO(); ler(); } })),
    h('div', { class: 'col-12 col-md-5' }, h('div', { class: 'small mb-1' }, 'Períodos'), ['Manhã', 'Tarde', 'Noite'].map((p) => h('div', { class: 'form-check form-check-inline' },
      h('input', { type: 'checkbox', class: 'form-check-input', id: `pd_${p}`, checked: true, onchange: (e) => { est.periodos = e.target.checked ? [...est.periodos, p] : est.periodos.filter((x) => x !== p); ler(); } }), h('label', { class: 'form-check-label', for: `pd_${p}` }, p)))),
    h('div', { class: 'col-12 col-md-4' }, h('div', { class: 'form-check form-switch' }, h('input', { type: 'checkbox', class: 'form-check-input', id: 'pd_enc', onchange: (e) => { est.encerradas = e.target.checked; ler(); } }), h('label', { class: 'form-check-label', for: 'pd_enc' }, 'Incluir cursos encerrados')))));
  area.replaceChildren(filtros, lista, paineis);
  await ler();
  if (pode('relatorios', 1)) await painelTV(paineis);
}

function editarObs(l, recarregar) {
  const sugestoes = ['Em andamento', 'Curso planejado', 'Curso encerrado', 'Curso cancelado', 'Curso remanejado'];
  let m;
  const entrada = h('input', { class: 'form-control', maxlength: 120, list: 'obs_tv_sug', placeholder: 'Em branco = automático', value: '' });
  const form = h('form', { onsubmit: tentar(async () => { await api(`/aulas/${l.id}/obs-tv`, { method: 'PUT', body: { obs_tv: entrada.value } }); aviso('Observação salva.'); m.hide(); recarregar(); }) },
    h('p', { class: 'small' }, `${l.curso} - ${l.turma} (${l.periodo})`), h('label', { class: 'form-label', for: 'obs_tv_in' }, 'Observação na TV'), entrada,
    h('datalist', { id: 'obs_tv_sug' }, sugestoes.map((s) => h('option', { value: s }))),
    h('div', { class: 'form-text' }, 'Deixe em branco para o sistema escolher (aula cancelada, situação da turma ou "Em andamento").'), h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-primary' }, 'Salvar')));
  entrada.id = 'obs_tv_in';
  m = modal('Observação da TV', form);
}

async function painelTV(destino) {
  const itens = await api('/tv/paineis');
  const adm = pode('relatorios', 3);
  const link = (p) => `${window.location.origin}/tv/${p.token}`;
  const bloco = h('div', { class: 'card card-body' });
  const redesenhar = async () => { const novos = await api('/tv/paineis'); itens.splice(0, itens.length, ...novos); desenhar(); };
  const desenhar = () => bloco.replaceChildren(
    h('div', { class: 'd-flex gap-2 align-items-center mb-2' }, h('h2', { class: 'h6 me-auto mb-0' }, icone('tv'), ' Painéis para as TVs'), adm ? h('button', { class: 'btn btn-primary btn-sm', onclick: () => editarPainel(null, redesenhar) }, icone('plus-lg'), ' Novo painel') : null),
    h('p', { class: 'small text-muted' }, 'Cada painel tem um link secreto que abre sem login (use no navegador da TV). A tela mostra só curso, sala e observações, sem dados de alunos. Quem tiver o link vê a programação: use "Novo link" se ele vazar.'),
    itens.length ? h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle mb-0' },
      h('thead', {}, h('tr', {}, ['Painel', 'Modo', 'Períodos', 'Troca / linhas', 'Situação', ''].map((c) => h('th', {}, c)))),
      h('tbody', {}, itens.map((p) => h('tr', {}, h('td', {}, p.nome), h('td', {}, p.modo === 'Manual' ? `Manual (${p.periodo_fixo})` : p.modo), h('td', {}, p.periodos), h('td', {}, `${p.rotacao_seg}s / ${p.linhas}`), h('td', {}, selo(p.ativo ? 'Ativo' : 'Desativado', p.ativo ? 'success' : 'secondary')),
        h('td', { class: 'text-end text-nowrap' }, p.token ? [
          h('a', { class: 'btn btn-outline-primary btn-sm me-1', href: `/tv/${p.token}`, target: '_blank', rel: 'noopener' }, icone('box-arrow-up-right'), ' Abrir'),
          h('button', { class: 'btn btn-outline-secondary btn-sm me-1', onclick: tentar(async () => { try { await navigator.clipboard.writeText(link(p)); aviso('Link copiado.'); } catch { window.prompt('Copie o link:', link(p)); } }) }, icone('clipboard'), ' Link'),
          h('button', { class: 'btn btn-outline-secondary btn-sm me-1', onclick: () => editarPainel(p, redesenhar) }, icone('pencil-square')),
          h('button', { class: 'btn btn-outline-warning btn-sm me-1', title: 'Gera outro link e invalida o anterior', onclick: tentar(async () => { if (!window.confirm('Gerar novo link? O link atual deixará de funcionar nas TVs.')) return; await api(`/tv/paineis/${p.id}/novo-link`, { method: 'POST' }); aviso('Novo link gerado.'); await redesenhar(); }) }, icone('arrow-repeat'), ' Novo link'),
          h('button', { class: 'btn btn-outline-danger btn-sm', 'aria-label': 'Excluir painel', onclick: tentar(async () => { if (!window.confirm(`Excluir o painel "${p.nome}"?`)) return; await api(`/tv/paineis/${p.id}`, { method: 'DELETE' }); aviso('Painel excluído.'); await redesenhar(); }) }, icone('trash'))] : null))))))
      : h('p', { class: 'text-muted mb-0' }, 'Nenhum painel criado.'));
  desenhar();
  destino.replaceChildren(bloco);
}

function editarPainel(p, depois) {
  const v = p || { nome: '', modo: 'Automático', periodo_fixo: '', periodos: 'Manhã,Tarde,Noite', rotacao_seg: 15, linhas: 8, mostrar_docente: 0, mostrar_encerradas: 0, ativo: 1 };
  let m;
  const sel = (nome, itens, atual) => h('select', { class: 'form-select', name: nome }, itens.map((i) => h('option', { value: i, selected: i === atual }, i)));
  const per = String(v.periodos).split(',');
  const form = h('form', { onsubmit: tentar(async () => {
    const f = form.elements;
    const body = { nome: f.nome.value, modo: f.modo.value, periodo_fixo: f.periodo_fixo.value || null, periodos: [...form.querySelectorAll('input[data-p]:checked')].map((x) => x.value).join(','),
      rotacao_seg: Number(f.rotacao_seg.value), linhas: Number(f.linhas.value), mostrar_docente: f.mostrar_docente.checked ? 1 : 0, mostrar_encerradas: f.mostrar_encerradas.checked ? 1 : 0, ativo: f.ativo.checked ? 1 : 0 };
    await api(p ? `/tv/paineis/${p.id}` : '/tv/paineis', { method: p ? 'PUT' : 'POST', body });
    aviso('Painel salvo.'); m.hide(); depois();
  }) }, h('div', { class: 'row g-3' },
    h('div', { class: 'col-12' }, h('label', { class: 'form-label' }, 'Nome do painel *'), h('input', { class: 'form-control', name: 'nome', required: true, maxlength: 80, value: v.nome, placeholder: 'Ex.: TV do hall - 1º andar' })),
    h('div', { class: 'col-md-6' }, h('label', { class: 'form-label' }, 'Modo *'), sel('modo', ['Automático', 'Manual', 'Todos'], v.modo), h('div', { class: 'form-text' }, 'Automático: mostra o período do horário atual. Manual: sempre o período fixo. Todos: todos os períodos marcados.')),
    h('div', { class: 'col-md-6' }, h('label', { class: 'form-label' }, 'Período fixo (modo Manual)'), h('select', { class: 'form-select', name: 'periodo_fixo' }, h('option', { value: '' }, '-'), ['Manhã', 'Tarde', 'Noite'].map((x) => h('option', { value: x, selected: x === v.periodo_fixo }, x)))),
    h('fieldset', { class: 'col-12' }, h('legend', { class: 'form-label fs-6 mb-1' }, 'Períodos exibidos *'), ['Manhã', 'Tarde', 'Noite'].map((x) => h('div', { class: 'form-check form-check-inline' }, h('input', { type: 'checkbox', class: 'form-check-input', id: `tvp_${x}`, 'data-p': 1, value: x, checked: per.includes(x) }), h('label', { class: 'form-check-label', for: `tvp_${x}` }, x)))),
    h('div', { class: 'col-6' }, h('label', { class: 'form-label' }, 'Troca de tela (segundos) *'), h('input', { class: 'form-control', type: 'number', name: 'rotacao_seg', min: 5, max: 120, required: true, value: v.rotacao_seg })),
    h('div', { class: 'col-6' }, h('label', { class: 'form-label' }, 'Linhas por tela *'), h('input', { class: 'form-control', type: 'number', name: 'linhas', min: 3, max: 40, required: true, value: v.linhas })),
    ...[['mostrar_docente', 'Mostrar o docente'], ['mostrar_encerradas', 'Mostrar cursos encerrados'], ['ativo', 'Painel ativo']].map(([n, t]) => h('div', { class: 'col-12 col-md-4' }, h('div', { class: 'form-check form-switch' }, h('input', { type: 'checkbox', class: 'form-check-input', name: n, id: `tv_${n}`, checked: Boolean(Number(v[n])) }), h('label', { class: 'form-check-label', for: `tv_${n}` }, t))))),
    h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-primary' }, 'Salvar')));
  m = modal(p ? 'Editar painel' : 'Novo painel de TV', form, { largo: true });
}

// ---------- Faltas por aluno e UC ----------
async function faltas(area, o) {
  const turmas = o.turmas;
  let turma = turmas.find((t) => t.situacao !== 'Encerrada')?.id || turmas[0]?.id || '';
  const saida = h('div');
  const ler = tentar(async () => {
    if (!turma) { saida.replaceChildren(h('p', { class: 'text-muted' }, 'Nenhuma turma cadastrada.')); return; }
    const r = await api(`/turmas/${turma}/frequencia`);
    const ucs = r.ucs.filter((u) => u.controla);
    const cel = (a, u) => {
      const x = a.ucs[u.id];
      if (!x || x.status === 'Fora da UC') return h('td', { class: 'cel-freq Fora' }, '-');
      const cls = x.status === 'Excedeu o limite' ? 'Excedeu' : x.status === 'Atenção' ? 'Atencao' : '';
      return h('td', { class: `cel-freq ${cls}`, title: `${x.status}: ${n1(x.faltas_h)} h de falta (limite ${n1(x.limite_h)} h), ${n1(x.abonadas_h)} h abonadas, frequência ${x.frequencia_pct == null ? 'sem aulas ainda' : `${n1(x.frequencia_pct)}%`}` }, `${n1(x.faltas_h)}/${n1(x.limite_h)}`);
    };
    const csv = () => exportarCSV(`faltas-${r.turma.codigo}`, ['Aluno', ...ucs.map((u) => `UC ${u.numero}`)], r.alunos.map((a) => [a.nome, ...ucs.map((u) => (a.ucs[u.id] ? `${n1(a.ucs[u.id].faltas_h)}/${n1(a.ucs[u.id].limite_h)} ${a.ucs[u.id].status}` : ''))]));
    saida.replaceChildren(acoes(csv),
      h('p', { class: 'small text-muted' }, 'Cada célula mostra horas de falta / limite da UC (25% da carga horária). Amarelo: atenção (80% do limite). Vermelho: excedeu. Falta abonada não conta. Só entram UCs com controle de frequência e aulas já executadas.'),
      ucs.length ? h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm table-bordered bg-white matriz-ucs align-middle' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Aluno'), ucs.map((u) => h('th', { class: 'text-center', title: u.nome }, `UC ${u.numero}`, h('div', { class: 'small fw-normal' }, `${n1(u.ch)} h`))))),
        h('tbody', {}, r.alunos.map((a) => h('tr', {}, h('td', {}, h('a', { href: `#/alunos/${turma}/${a.id}` }, a.nome_social || a.nome), a.grupo ? h('small', { class: 'text-muted ms-1' }, `Grupo ${a.grupo}`) : null, a.situacao !== 'Ativo' ? h('span', { class: 'ms-1' }, selo(a.situacao)) : null), ucs.map((u) => cel(a, u)))))))
        : h('p', { class: 'text-muted' }, 'Nenhuma UC desta turma controla frequência.'));
  });
  area.replaceChildren(h('div', { class: 'card card-body mb-3 nao-imprime' }, h('label', { class: 'form-label small mb-1', for: 'ft_turma' }, 'Turma'),
    h('select', { id: 'ft_turma', class: 'form-select form-select-sm w-auto', onchange: (e) => { turma = e.target.value; ler(); } }, turmas.map((t) => h('option', { value: t.id, selected: String(t.id) === String(turma) }, `${t.codigo} (${t.periodo})`)))), saida);
  await ler();
}

// ---------- Carga 70/30 ----------
async function carga(area) {
  let semanas = 4;
  const saida = h('div');
  const ler = tentar(async () => {
    const r = await api(`/docentes/carga?semanas=${semanas}`);
    const csv = () => exportarCSV('carga-docente', ['Docente', 'CH semanal', 'Meta sala %', 'Média sala %', 'Situação'], r.itens.map((d) => [d.nome, d.ch_semanal ?? '', d.meta, d.media_pct ?? '', d.situacao]));
    saida.replaceChildren(acoes(csv),
      h('p', { class: 'small text-muted' }, `Percentual das horas semanais de cada docente que está em sala de aula (aulas lançadas, descontando feriados, recesso e férias). A meta padrão é 70% em sala e 30% de planejamento; tolerância de ${r.margem} pontos. Acima de 100% é sobrecarga.`),
      tabela(['Docente', 'CH semanal', 'Meta sala', ...(r.itens[0]?.semanas || []).map((s) => `Sem. ${dataBR(s.inicio).slice(0, 5)}`), 'Média', 'Situação'],
        r.itens.map((d) => h('tr', {}, h('td', {}, d.nome), h('td', {}, d.ch_semanal === null ? '-' : `${n1(d.ch_semanal)} h`), h('td', {}, `${d.meta}%`),
          ...d.semanas.map((s) => h('td', { title: `${n1(s.aulas_h)} h de aula / ${n1(s.esperada_h)} h esperadas · planejamento ${n1(s.plan_h)} h`, class: s.situacao === 'Sobrecarga' ? 'text-danger fw-bold' : '' }, s.pct === null ? '-' : `${n1(s.pct)}%`)),
          h('td', {}, d.media_pct === null ? '-' : `${n1(d.media_pct)}%`), h('td', {}, selo(d.situacao, COR_ST[d.situacao] || 'secondary'))))));
  });
  area.replaceChildren(h('div', { class: 'card card-body mb-3 nao-imprime' }, h('label', { class: 'form-label small mb-1', for: 'cg_sem' }, 'Semanas a partir de hoje'),
    h('select', { id: 'cg_sem', class: 'form-select form-select-sm w-auto', onchange: (e) => { semanas = Number(e.target.value); ler(); } }, [2, 4, 8, 12].map((n) => h('option', { value: n, selected: n === semanas }, n)))), saida);
  await ler();
}

// ---------- Certificações e formação ----------
async function formacoes(area) {
  const r = await api('/docentes/formacoes');
  const csv = () => exportarCSV('certificacoes', ['Docente', 'Tipo', 'Título', 'Emissor', 'Obtido em', 'Vence em', 'Situação'], r.formacoes.map((f) => [f.docente, f.tipo, f.titulo, f.emissor || '', dataBR(f.obtido_em), dataBR(f.vence_em), f.situacao]));
  area.replaceChildren(acoes(csv),
    h('h2', { class: 'h6' }, 'Requisito de formação (MEC) - cursos técnicos'),
    h('p', { class: 'small text-muted' }, 'Docentes de curso técnico precisam de Licenciatura, Pedagogia ou Pós-graduação em Docência do Ensino Técnico. Pós em Docência do Ensino Superior não conta.'),
    tabela(['Docente', 'Formação em docência', 'Leciona em técnico (12 meses)', 'Situação'], r.mec.map((d) => h('tr', {}, h('td', {}, h('a', { href: `#/funcionarios/${d.id}` }, d.nome)), h('td', {}, d.formacao || '-'), h('td', {}, d.leciona_tecnico ? 'Sim' : 'Não'),
      h('td', {}, d.atende ? selo('Atende', 'success') : d.leciona_tecnico ? selo('Pendente', 'danger') : selo('Não exigido', 'secondary'))))),
    h('h2', { class: 'h6 mt-3' }, 'Certificações e treinamentos'),
    tabela(['Docente', 'Tipo', 'Título', 'Emissor', 'Obtido em', 'Vence em', 'Situação'], r.formacoes.map((f) => h('tr', {}, h('td', {}, h('a', { href: `#/funcionarios/${f.funcionario_id}` }, f.docente)), h('td', {}, f.tipo), h('td', {}, f.titulo), h('td', {}, f.emissor || ''), h('td', {}, dataBR(f.obtido_em)), h('td', {}, dataBR(f.vence_em)), h('td', {}, selo(f.situacao, COR_ST[f.situacao] || 'secondary'))))));
}
