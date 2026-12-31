import { h, icone, api, tentar, aviso, modal, dataBR } from './base.js';
import { campos, ler, texto } from './form.js';
import { lista } from './lista.js';
import { blocoArquivosSala } from './arquivos.js';
import { blocoHorarios } from './horarios.js';
import { anoPadrao, fixadorAno } from './preferencias.js';

export const ctx = { eu: null };
export const pode = (m, n = 1) => (ctx.eu.usuario.permissoes[m] || 0) >= n;
const recarregar = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
const colunas = (defs) => defs.filter((c) => c.lista).map((c) => ({ chave: c.nome, rotulo: c.rotulo, texto: (l) => texto(c, l[c.nome]) }));

function botaoExcluir(url, depois) {
  return h('button', { type: 'button', class: 'btn btn-outline-danger me-auto', onclick: tentar(async () => {
    if (!window.confirm('Excluir definitivamente este registro?')) return;
    await api(url, { method: 'DELETE' });
    aviso('Registro excluído.');
    depois();
  }) }, icone('trash'), ' Excluir');
}

// ---------- Edição genérica (unidades, anos, feriados, salas, documentos) ----------
export function editar(nome, reg) {
  const e = ctx.eu.entidades[nome];
  const comEscopo = ['feriados', 'documentos', 'feedbacks'].includes(nome);
  const bloqueado = !pode(nome, 2) || (comEscopo && reg && reg.unidade_id === null && !ctx.eu.usuario.todas_unidades);
  const corpo = campos(e.campos, reg || {});
  const geral = comEscopo && ctx.eu.usuario.todas_unidades ? h('div', { class: 'form-check form-switch mt-3' },
    h('input', { type: 'checkbox', class: 'form-check-input', id: 'geral', checked: reg ? reg.unidade_id === null : false }),
    h('label', { class: 'form-check-label', for: 'geral' }, 'Vale para todas as unidades')) : null;
  let m;
  const fechar = () => { m.hide(); recarregar(); };
  const form = h('form', { onsubmit: tentar(async () => {
    const body = ler(form, e.campos);
    if (geral) body.geral = geral.querySelector('input').checked;
    const r = await api(`/${nome}${reg ? `/${reg.id}` : ''}`, { method: reg ? 'PUT' : 'POST', body });
    aviso('Salvo.'); avisoAfetadas(r.afetadas);
    fechar();
  }) }, h('fieldset', { disabled: bloqueado }, corpo, geral,
    h('div', { class: 'd-flex gap-2 justify-content-end mt-4' },
      reg && pode(nome, 3) ? botaoExcluir(`/${nome}/${reg.id}`, fechar) : null,
      h('button', { class: 'btn btn-primary' }, 'Salvar'))));
  if (nome === 'feriados') avisoHorasAPagar(form);
  if (nome === 'unidades') ligarConsultas(form);
  if (nome === 'salas' && reg) form.append(blocoArquivosSala(reg, pode('salas', 2)));
  if (nome === 'unidades' && reg) form.append(blocoHorarios(reg, pode('unidades', 2)));
  m = modal(`${reg ? 'Editar' : 'Novo'} - ${e.titulo}`, form, { largo: true });
}

export function ligarConsultas(form) {
  const preencher = (d, chaves, sobrescrever) => chaves.forEach((k) => {
    const el = form.elements[k];
    if (d[k] && (sobrescrever || !el.value)) el.value = k === 'cep' ? String(d[k]).replace(/\D/g, '') : d[k];
  });
  const botao = (campo, rotulo, fn) => {
    const el = form.elements[campo];
    const grupo = h('div', { class: 'input-group' });
    el.replaceWith(grupo);
    grupo.append(el, h('button', { type: 'button', class: 'btn btn-outline-secondary', onclick: tentar(fn) }, rotulo));
  };
  botao('cep', 'Buscar', async () => {
    preencher(await api(`/cep/${encodeURIComponent(form.elements.cep.value.replace(/\D/g, ''))}`), ['logradouro', 'bairro', 'cidade', 'uf'], true);
    aviso('Endereço preenchido pelo CEP.');
  });
  botao('cnpj', 'Validar', async () => {
    const d = await api(`/cnpj/${encodeURIComponent(form.elements.cnpj.value.replace(/[.\-/\s]/g, ''))}`);
    preencher(d, ['razao_social', 'cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf'], false);
    aviso(`CNPJ encontrado. Situação: ${d.situacao || 'não informada'}.`);
  });
}

export async function cadastro(nome) {
  const e = ctx.eu.entidades[nome];
  const linhas = await api(`/${nome}`);
  const cols = colunas(e.campos);
  const criar = pode(nome, 2) && (nome !== 'unidades' || ctx.eu.usuario.todas_unidades);
  return lista({ titulo: e.titulo, colunas: cols, linhas, novo: criar ? () => editar(nome) : null, abrir: (l) => editar(nome, l) });
}

// ---------- Ano letivo ----------
export async function anos(ano) {
  const regs = await api('/anos');
  const atual = Number(ano) || regs.find((r) => r.ano === anoPadrao())?.ano || regs[0]?.ano || anoPadrao();
  const { meses } = await api(`/anos/${atual}/resumo`);
  const reg = regs.find((r) => r.ano === atual);
  const cols = [
    ['Mês', (m) => h('span', {}, h('button', { type: 'button', class: 'btn btn-link p-0 align-baseline', title: 'Ver como chegou nestes números', onclick: tentar(async () => quadroMes(atual, m.mes)) }, m.nome), m.atipico ? ' ' : null, m.atipico ? h('span', { class: 'badge text-bg-warning', title: `${m.semanas} semanas: o planejamento fica fora do padrão de 5 semanas` }, 'Atípico') : null)], ['Início', (m) => dataBR(m.inicio)], ['Fim', (m) => dataBR(m.fim)],
    ['Dias', (m) => m.totalDias], ['Semanas', (m) => m.semanas], ['Seg-Sex', (m) => m.diasSemana], ['Sábados', (m) => m.uteis['Sábado']],
    ['Úteis manhã', (m) => m.uteis['Manhã'] + m.uteis['Sábado']], ['Úteis tarde', (m) => m.uteis['Tarde']], ['Úteis noite', (m) => m.uteis['Noite']],
  ];
  const soma = (f) => meses.reduce((s, m) => s + f(m), 0);
  return h('section', {},
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-3' },
      h('h1', { class: 'h4 me-auto mb-0' }, `Ano Letivo ${atual}`),
      h('select', { class: 'form-select w-auto nao-imprime', 'aria-label': 'Ano', onchange: (e) => { window.location.hash = `#/anos/${e.target.value}`; } },
        [...new Set([...regs.map((r) => r.ano), atual])].sort().map((a) => h('option', { value: a, selected: a === atual }, a))),
      fixadorAno(atual),
      h('a', { class: 'btn btn-outline-secondary nao-imprime', href: `#/calendario/${atual}/ano/1` }, icone('calendar-range'), ' Calendário'),
      pode('anos', 2) ? h('button', { class: 'btn btn-primary nao-imprime', onclick: () => editar('anos') }, icone('plus-lg'), ' Novo ano') : null,
      reg && pode('anos', 2) ? h('button', { class: 'btn btn-outline-secondary nao-imprime', onclick: () => editar('anos', reg) }, icone('pencil-square'), ' Editar') : null,
      h('button', { class: 'btn btn-outline-secondary nao-imprime', onclick: () => window.print() }, icone('printer'), ' Imprimir')),
    h('p', {}, reg ? h('span', { class: 'badge text-bg-secondary' }, reg.situacao) : h('span', { class: 'text-muted' }, 'Ano ainda não cadastrado; cálculo apenas para consulta.')),
    reg?.ptu ? h('p', { class: 'pre' }, reg.ptu) : null,
    h('table', { class: 'table table-sm table-striped bg-white cartoes' },
      h('thead', {}, h('tr', {}, cols.map(([r]) => h('th', {}, r)))),
      h('tbody', {}, meses.map((m) => h('tr', { class: m.atipico ? 'table-warning' : '' }, cols.map(([r, f]) => h('td', { 'data-r': r }, f(m))))),
        h('tr', { class: 'fw-bold' }, cols.map(([r, f], i) => h('td', { 'data-r': r }, i === 0 ? 'Total' : i < 3 || i === 4 ? '' : soma(f)))))),
    meses.some((m) => m.atipico) ? h('p', { class: 'alert alert-warning py-2' }, icone('exclamation-triangle'), ` Meses atípicos (mais de 5 semanas de aula): ${meses.filter((m) => m.atipico).map((m) => `${m.nome} (${m.semanas} semanas)`).join(', ')}. O planejamento desses meses fica fora do padrão; confira o cronograma das turmas.`) : null,
    h('p', { class: 'small text-muted' }, 'Úteis: segunda a sexta, descontados Feriados, Emendas e Recesso da unidade (a unidade fica fechada; férias das turmas e dias sem aula de curso não entram, pois cursos livres começam antes do retorno das férias dos técnicos). Semanas: semanas de segunda a domingo que têm dias no mês.'));
}

// Quadro-resumo do mês (auditoria dos números do Ano Letivo)
async function quadroMes(ano, mes) {
  const d = await api(`/anos/${ano}/mes/${mes}`);
  const P = ['Manhã', 'Tarde', 'Noite', 'Sábado'];
  const fmtH = (n) => String(n).replace('.', ',');
  const resumo = (titulo, valor, nota, cor) => h('div', { class: 'col-6 col-md-3' }, h('div', { class: `card card-body py-2 h-100 border-0 border-start border-4 border-${cor} shadow-sm` },
    h('div', { class: 'small text-muted text-uppercase' }, titulo), h('div', { class: 'fs-3 fw-semibold lh-1 my-1' }, String(valor)), h('div', { class: 'small text-muted' }, nota)));
  const conta = (titulo, valor, equacao, horas, cor) => h('div', { class: 'col-12 col-md-4' }, h('div', { class: `card card-body py-2 h-100 border-0 border-start border-4 border-${cor} shadow-sm` },
    h('div', { class: 'small text-muted text-uppercase' }, titulo), h('div', { class: 'fs-3 fw-semibold lh-1 my-1' }, `${valor} dias`), h('div', { class: 'small' }, equacao), h('div', { class: 'small text-muted mt-1' }, horas)));
  const dm = (x) => `${x.slice(8)}/${x.slice(5, 7)}`;
  const nivel = { danger: 'danger', warning: 'warning', info: 'info' };
  const corpo = h('div', {},
    d.alertas.length ? h('div', { class: 'mb-3' }, d.alertas.map((a) => h('div', { class: `alert alert-${nivel[a.nivel] || 'info'} py-2 mb-2` }, icone(a.nivel === 'info' ? 'info-circle' : 'exclamation-triangle'), ` ${a.texto}`)))
      : h('div', { class: 'alert alert-success py-2' }, icone('check-circle'), ' Nenhum alerta para este mês.'),
    h('h3', { class: 'h6 mb-2' }, 'O mês em números'),
    h('div', { class: 'row g-2 mb-3' },
      resumo('Dias', d.totalDias, 'do mês', 'secondary'), resumo('Semanas', d.semanas.length, d.atipico ? 'mês atípico (padrão: 5)' : 'dentro do padrão (5)', d.atipico ? 'warning' : 'secondary'),
      resumo('Seg-Sex', d.diasSemana, `${d.domingos} domingo(s) fora da conta`, 'secondary'), resumo('Sábados', d.sabados, `${d.uteis['Sábado']} com aula (${d.bloqueados['Sábado']} bloqueado(s))`, 'secondary')),
    h('h3', { class: 'h6 mb-2' }, 'Dias úteis por período (já descontados feriados, emendas, abonos, recesso e dispensas)'),
    h('div', { class: 'row g-2 mb-2' },
      conta('Úteis manhã', d.uteis['Manhã'] + d.uteis['Sábado'], `${d.diasSemana} seg-sex − ${d.bloqueados['Manhã']} sem aula = ${d.uteis['Manhã']}  +  ${d.uteis['Sábado']} sábado(s) de manhã`, `${fmtH(d.horas['Manhã'])} h seg-sex + ${fmtH(d.horas['Sábado'])} h sábado`, 'warning'),
      conta('Úteis tarde', d.uteis['Tarde'], `${d.diasSemana} seg-sex − ${d.bloqueados['Tarde']} sem aula = ${d.uteis['Tarde']}`, `${fmtH(d.horas['Tarde'])} h (sem aula de sábado à tarde)`, 'info'),
      conta('Úteis noite', d.uteis['Noite'], `${d.diasSemana} seg-sex − ${d.bloqueados['Noite']} sem aula = ${d.uteis['Noite']}`, `${fmtH(d.horas['Noite'])} h`, 'primary')),
    h('p', { class: 'small text-muted' }, 'Úteis = dias de segunda a sexta menos os dias sem aula lançados em Feriados e Emendas para aquele período. Horas = dias úteis × 4 h (manhã e tarde), 3,5 h (noite) ou 4 h (sábado), como no padrão dos cursos.'),
    h('h3', { class: 'h6' }, 'Semana a semana (segunda a domingo)'),
    h('div', { class: 'table-responsive mb-3' }, h('table', { class: 'table table-sm' },
      h('thead', {}, h('tr', {}, ['Semana do ano', 'No mês', 'Seg-Sex', 'Manhã', 'Tarde', 'Noite', 'Sábado', 'Dias sem aula'].map((x) => h('th', {}, x)))),
      h('tbody', {}, d.semanas.map((w) => h('tr', {}, h('td', {}, String(w.numero)), h('td', {}, `${dm(w.de)} a ${dm(w.ate)}`), h('td', {}, String(w.diasSemana)),
        ...P.map((p) => h('td', {}, String(w.uteis[p]))), h('td', {}, w.bloqueios.map(dm).join(', ') || '-'))),
        h('tr', { class: 'fw-bold' }, h('td', {}, 'Total'), h('td', {}, `${d.totalDias} dias`), h('td', {}, String(d.diasSemana)), ...P.map((p) => h('td', {}, String(d.uteis[p]))), h('td', {}, String(d.dias.length)))))),
    h('h3', { class: 'h6' }, 'Dias sem aula lançados neste mês'),
    d.dias.length ? h('ul', { class: 'list-group list-group-flush mb-3' }, d.dias.map((x) => h('li', { class: 'list-group-item px-0' }, h('strong', {}, `${dm(x.data)} ${x.dia_semana}`), ` - ${x.eventos.map((e) => `${e.tipo}: ${e.descricao}`).join('; ')} `,
      h('span', { class: 'text-muted small' }, `(${x.periodos.join(', ') || 'sem período'}; ${x.efeito})`))))
      : h('p', { class: 'text-muted' }, 'Nenhum feriado, emenda ou recesso neste mês.'),
    d.ferias.length ? h('div', {}, h('h3', { class: 'h6' }, d.equipe ? 'Férias da equipe neste mês' : 'Suas férias neste mês'),
      h('ul', { class: 'list-group list-group-flush' }, d.ferias.map((f) => h('li', { class: 'list-group-item px-0' }, d.equipe ? h('strong', {}, `${f.nome} `) : null, `${dataBR(f.inicio)} a ${dataBR(f.fim)} · ${f.situacao}`)))) : null);
  modal(`Quadro-resumo - ${d.nome} de ${d.ano}`, corpo, { largo: true });
}

// Depois de cadastrar feriado: quantas aulas já lançadas caem nele (a coordenação ajusta pelo calendário em lote)
const avisoAfetadas = (a) => {
  if (!a?.aulas) return;
  aviso(`Atenção: ${a.aulas} aula(s) já lançada(s) em ${a.turmas} turma(s) (${a.codigos.join(', ')}${a.turmas > a.codigos.length ? '...' : ''}) caem neste feriado. Use o ajuste de calendário em Aulas e Agenda para remanejar.`, 'warning');
};

// Aviso ao escolher Recesso, Emenda ou Dispensa: para o docente essas horas ficam a pagar (débito no banco de horas)
const TIPOS_A_PAGAR = ['Recesso', 'Emenda', 'Dispensa da unidade'];
function avisoHorasAPagar(form) {
  const sel = form.querySelector('select[name=tipo]');
  if (!sel) return;
  const caixa = h('div', { class: 'alert alert-warning small mt-2 mb-0' }, icone('exclamation-triangle'),
    ' Atenção: ', h('strong', {}, 'as horas deste dia ficam a pagar'), ' para os docentes (débito a compensar no banco de horas), mesmo sem aula. Para dia dado a todos sem cobrar horas, use o tipo "Dia Abonado" (só o Gerente Geral decide). Acompanhe em Relatórios > Horas a compensar.');
  const atualizar = () => { caixa.hidden = !TIPOS_A_PAGAR.includes(sel.value); };
  sel.addEventListener('change', atualizar); atualizar();
  (sel.closest('.col-12, [class*=col-]') || sel.parentElement).append(caixa);
}

// ---------- Feriados ----------
export async function feriados(ano) {
  const atual = Number(ano) || anoPadrao();
  const e = ctx.eu.entidades.feriados;
  const linhas = await api(`/feriados?ano=${atual}`);
  const cols = colunas(e.campos);
  cols.splice(1, 0, { chave: 'data', rotulo: 'Dia', texto: (l) => new Date(`${l.data}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long' }) });
  cols.push({ chave: 'unidade_id', rotulo: 'Abrangência', texto: (l) => (l.unidade_id === null ? 'Todas' : ctx.eu.usuario.unidade_acronimo) });
  const lote = () => {
    const defs = [
      { nome: 'inicio', rotulo: 'De', tipo: 'data', obrig: true, col: 6 }, { nome: 'fim', rotulo: 'Até', tipo: 'data', obrig: true, col: 6 },
      ...e.campos.filter((c) => c.nome !== 'data'),
    ];
    let m;
    const form = h('form', { onsubmit: tentar(async () => {
      const body = ler(form, defs);
      if (form.elements.geral) body.geral = form.elements.geral.checked;
      const r = await api('/feriados/lote', { method: 'POST', body });
      aviso(`${r.criados} dia(s) lançado(s), ${r.ignorados} já existiam.`); avisoAfetadas(r.afetadas);
      m.hide(); recarregar();
    }) }, campos(defs, {}, 'l'),
    ctx.eu.usuario.todas_unidades ? h('div', { class: 'form-check form-switch mt-3' }, h('input', { type: 'checkbox', class: 'form-check-input', name: 'geral', id: 'lg' }), h('label', { class: 'form-check-label', for: 'lg' }, 'Vale para todas as unidades')) : null,
    h('p', { class: 'small text-muted mt-2' }, 'Lança de segunda a sexta; sábados entram se o período Sábado estiver marcado.'),
    h('div', { class: 'text-end' }, h('button', { class: 'btn btn-primary' }, 'Lançar')));
    avisoHorasAPagar(form);
    m = modal('Lançar período (férias, recesso...)', form, { largo: true });
  };
  const sugerir = async () => {
    const r = await api(`/feriados/sugestoes?ano=${atual}`);
    const marcas = new Map();
    let m;
    const grupos = [...new Set(r.itens.map((x) => x.grupo))];
    const corpo = h('form', { onsubmit: tentar(async () => {
      const ids = [...marcas.entries()].filter(([, c]) => c.checked).map(([id]) => id);
      const x = await api('/feriados/sugestoes', { method: 'POST', body: { ano: atual, ids, geral: Boolean(corpo.elements.geral?.checked) } });
      aviso(`${x.criados} dia(s) cadastrado(s)${x.ignorados ? `, ${x.ignorados} já existiam` : ''}.`); avisoAfetadas(x.afetadas);
      m.hide(); recarregar();
    }) },
    h('p', { class: 'small text-muted' }, `Feriados nacionais, móveis (Carnaval, Sexta-feira Santa, Corpus Christi), estadual e municipal de São Paulo para ${atual}. Confira e marque o que a unidade adota: pontos facultativos e emendas são decisão local. Datas já cadastradas ficam bloqueadas.`),
    ...grupos.map((g) => h('div', { class: 'mb-3' }, h('h3', { class: 'h6 mb-1' }, g),
      h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle mb-0' }, h('tbody', {}, r.itens.filter((x) => x.grupo === g).map((x) => {
        const c = h('input', { type: 'checkbox', class: 'form-check-input', checked: x.padrao && !x.existente, disabled: Boolean(x.existente), id: `sg_${x.id}`, 'aria-label': x.descricao });
        marcas.set(x.id, c);
        return h('tr', {}, h('td', { class: 'text-center', style: 'width:2.5rem' }, c),
          h('td', { class: 'text-nowrap' }, dataBR(x.data)), h('td', { class: 'text-muted' }, x.dia_semana),
          h('td', {}, x.descricao, x.existente ? h('span', { class: 'badge text-bg-secondary ms-2' }, `já cadastrado: ${x.existente}`) : null),
          h('td', {}, h('span', { class: 'badge text-bg-light border' }, x.tipo)));
      })))))),
    ctx.eu.usuario.todas_unidades ? h('div', { class: 'form-check form-switch mb-3' }, h('input', { type: 'checkbox', class: 'form-check-input', name: 'geral', id: 'sg_geral' }), h('label', { class: 'form-check-label', for: 'sg_geral' }, 'Feriados nacionais valem para todas as unidades')) : null,
    h('div', { class: 'text-end' }, h('button', { class: 'btn btn-primary' }, 'Cadastrar selecionados')));
    m = modal(`Sugestão de feriados de ${atual}`, corpo, { largo: true });
  };
  // Vários dias de uma vez: excluir ou alterar (útil quando o lançamento de Período foi feito sem querer)
  const excluirVarios = async (sel) => {
    if (!window.confirm(`Excluir ${sel.length} dia(s) selecionado(s)? Esta ação não pode ser desfeita.`)) return;
    const r = await api('/feriados/acao-lote', { method: 'POST', body: { acao: 'excluir', ids: sel.map((x) => x.id) } });
    aviso(`${r.afetados} dia(s) excluído(s).`); recarregar();
  };
  const alterarVarios = (sel) => {
    const defs = e.campos.filter((c) => ['tipo', 'descricao', 'periodos', 'aplica_a', 'hora_ini', 'hora_fim'].includes(c.nome)).map((c) => ({ ...c, obrig: false, inicial: undefined }));
    let m;
    const form = h('form', { onsubmit: tentar(async () => {
      const campos_ = {};
      for (const d of defs) { const v = ler(form, [d])[d.nome]; if (v !== '' && v !== null && v !== undefined && !(Array.isArray(v) && !v.length) && form.elements[`mudar_${d.nome}`].checked) campos_[d.nome] = v; }
      const r = await api('/feriados/acao-lote', { method: 'POST', body: { acao: 'alterar', ids: sel.map((x) => x.id), campos: campos_ } });
      aviso(`${r.afetados} dia(s) alterado(s).`); avisoAfetadas(r.afetadas); m.hide(); recarregar();
    }) },
    h('p', { class: 'small text-muted' }, `Marque os campos que devem mudar nos ${sel.length} dia(s) selecionado(s); os demais ficam como estão.`),
    ...defs.map((d) => h('div', { class: 'border rounded p-2 mb-2' },
      h('label', { class: 'form-check mb-1' }, h('input', { type: 'checkbox', class: 'form-check-input', name: `mudar_${d.nome}` }), h('span', { class: 'form-check-label' }, ` Alterar: ${d.rotulo}`)),
      campos([{ ...d, col: 12 }], {}, 'm'))),
    h('div', { class: 'text-end' }, h('button', { class: 'btn btn-primary' }, 'Aplicar aos selecionados')));
    m = modal('Alterar vários dias', form, { largo: true });
  };
  const seletor = h('select', { class: 'form-select w-auto', 'aria-label': 'Ano', onchange: (ev) => { window.location.hash = `#/feriados/${ev.target.value}`; } },
    [...new Set([...Array.from({ length: 17 }, (_, i) => new Date().getFullYear() - 2 + i), atual])].sort().map((a) => h('option', { value: a, selected: a === atual }, a)));
  return lista({
    titulo: `Feriados e dias sem aula - ${atual}`, arquivo: `feriados-${atual}`, colunas: cols, linhas,
    selecao: pode('feriados', 2) ? [{ rotulo: 'Alterar selecionados', icone: 'pencil-square', fazer: alterarVarios }, ...(pode('feriados', 3) ? [{ rotulo: 'Excluir selecionados', icone: 'trash', classe: 'btn-outline-danger', fazer: tentar(excluirVarios) }] : [])] : null,
    novo: pode('feriados', 2) ? () => editar('feriados') : null, abrir: (l) => editar('feriados', l),
    extras: [seletor, fixadorAno(atual), pode('feriados', 2) ? h('button', { class: 'btn btn-outline-primary', onclick: tentar(sugerir) }, icone('magic'), ' Sugerir feriados') : null, pode('feriados', 2) ? h('button', { class: 'btn btn-outline-primary', onclick: lote }, icone('calendar-range'), ' Período') : null],
  });
}

// ---------- Documentação ----------
export async function documentos() {
  const docs = await api('/documentos');
  const cats = [...new Set(docs.map((d) => d.categoria))];
  return h('section', {},
    h('div', { class: 'd-flex gap-2 align-items-center mb-3' }, h('h1', { class: 'h4 me-auto mb-0' }, 'Documentação e Procedimentos'),
      pode('documentos', 2) ? h('button', { class: 'btn btn-primary', onclick: () => editar('documentos') }, icone('plus-lg'), ' Novo') : null),
    cats.map((c) => [h('h2', { class: 'h6 text-uppercase text-muted mt-3' }, c),
      docs.filter((d) => d.categoria === c).map((d) => h('details', { class: 'card card-body mb-2' },
        h('summary', { class: 'fw-semibold' }, d.titulo),
        h('p', { class: 'pre mt-2' }, d.conteudo || ''),
        d.url ? h('a', { href: d.url, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir link externo') : null,
        pode('documentos', 2) ? h('button', { class: 'btn btn-sm btn-outline-secondary align-self-start mt-2', onclick: () => editar('documentos', d) }, 'Editar') : null))]),
    docs.length ? null : h('p', { class: 'text-muted' }, 'Nenhum documento cadastrado.'));
}
