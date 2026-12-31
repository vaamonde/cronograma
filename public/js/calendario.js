// Calendário anual para planejamento (estilo "Calendário 365"): feriados, emendas, recesso e férias.
// Visões: mês, trimestre, semestre, ano e período livre (de um mês até outro). Semana de segunda a domingo, com o nº da semana do ano. Recesso conta como dia sem funcionamento da unidade.
import { h, icone, api, dataBR, modal } from './base.js';
import { ctx } from './telas.js';
import { anoPadrao, fixadorAno } from './preferencias.js';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const SEMANA = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const VISOES = [['mes', 'Mês'], ['trimestre', 'Trimestre'], ['semestre', 'Semestre'], ['ano', 'Ano'], ['periodo', 'Período']];
const TIPOS = [['feriado', 'Feriado', 'Feriados'], ['emenda', 'Emenda', 'Emendas'], ['recesso', 'Recesso', 'Recesso'], ['ferias', 'Férias dos cursos', 'Férias dos cursos'], ['outro', 'Outro dia sem aula', 'Outros sem aula']];
const iso = (a, m, d) => `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const classe = (tipo) => ({ Feriado: 'feriado', Emenda: 'emenda', Recesso: 'recesso', 'Férias': 'ferias' }[tipo] || 'outro');
const PERIODOS_DIA = ['Manhã', 'Tarde', 'Noite'];
// Visão "por período": cada dia mostra 3 barras (manhã, tarde, noite); vermelha = sem aula naquele período
const lerPeriodos = () => { try { return window.localStorage.getItem('cal-periodos') === '1'; } catch { return false; } };
const gravarPeriodos = (v) => { try { window.localStorage.setItem('cal-periodos', v ? '1' : '0'); } catch { /* sem armazenamento */ } };
const PESO = { feriado: 1, emenda: 2, recesso: 3, ferias: 4, outro: 5 };

// Semana ISO 8601 (segunda a domingo; a semana 1 é a que tem a primeira quinta-feira do ano), como no Calendário 365
function semanaIso(ano, mes, dia) {
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow + 3);
  const prim = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - prim) / 86400000 - 3 + ((prim.getUTCDay() + 6) % 7)) / 7);
}
// "3-8" -> [3, 8] (período livre, sempre dentro do mesmo ano)
const faixa = (ref) => { const m = /^(\d{1,2})-(\d{1,2})$/.exec(String(ref)); if (!m) return null; const a = Math.min(Math.max(+m[1], 1), 12), b = Math.min(Math.max(+m[2], 1), 12); return a <= b ? [a, b] : [b, a]; };
function intervalo(visao, ref) {
  if (visao === 'periodo') return faixa(ref) || [1, 12];
  if (visao === 'mes') return [ref, ref];
  if (visao === 'trimestre') return [(ref - 1) * 3 + 1, ref * 3];
  if (visao === 'semestre') return [(ref - 1) * 6 + 1, ref * 6];
  return [1, 12];
}
const limiteRef = { mes: 12, trimestre: 4, semestre: 2, ano: 1, periodo: 1 };

export async function calendario(anoParam, visaoParam, refParam) {
  const ano = Number(anoParam) || anoPadrao();
  const visao = VISOES.some((v) => v[0] === visaoParam) ? visaoParam : 'ano';
  const hojeMes = new Date().getFullYear() === ano ? new Date().getMonth() + 1 : 1;
  const refPadrao = { mes: hojeMes, trimestre: Math.ceil(hojeMes / 3), semestre: hojeMes > 6 ? 2 : 1, ano: 1, periodo: `${hojeMes}-${Math.min(hojeMes + 2, 12)}` }[visao];
  const ref = visao === 'periodo' ? (faixa(refParam) || faixa(refPadrao)).join('-') : Math.min(Math.max(Number(refParam) || refPadrao, 1), limiteRef[visao]);
  const [m1, m2] = intervalo(visao, ref);
  const dados = await api(`/calendario/${ano}`);

  const porData = new Map();
  for (const d of dados.dias) { const l = porData.get(d.data) || []; l.push(d); porData.set(d.data, l); }
  const tipoDoDia = (data) => (porData.get(data) || []).map((x) => classe(x.tipo)).sort((a, b) => PESO[a] - PESO[b])[0] || null;
  const diaTotal = (data) => (porData.get(data) || []).some((x) => ['Manhã', 'Tarde', 'Noite'].every((p) => String(x.periodos).split(',').includes(p)));
  const feriasDoDia = (data) => dados.ferias.filter((f) => f.inicio <= data && f.fim >= data);

  const porPeriodo = lerPeriodos();
  const periodosBloqueados = (data, dow) => {
    const ps = new Set((porData.get(data) || []).flatMap((x) => String(x.periodos).split(',')));
    return PERIODOS_DIA.map((p) => (dow === 6 ? ps.has('Sábado') : ps.has(p)));
  };
  const abrirDia = (data) => detalheDia(ano, data);
  const mini = (mes) => {
    const primeiro = (new Date(Date.UTC(ano, mes - 1, 1)).getUTCDay() + 6) % 7; // segunda = 0
    const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
    const celulas = [];
    const sem = (d) => h('div', { class: 'c365-sem', title: 'Semana do ano' }, String(semanaIso(ano, mes, d)));
    celulas.push(sem(1));
    for (let i = 0; i < primeiro; i++) celulas.push(h('div', { class: 'c365-dia vazio' }));
    for (let d = 1; d <= ultimo; d++) {
      if (d > 1 && (primeiro + d - 1) % 7 === 0) celulas.push(sem(d));
      const data = iso(ano, mes, d);
      const tipo = tipoDoDia(data);
      const dow = new Date(Date.UTC(ano, mes - 1, d)).getUTCDay();
      const fer = feriasDoDia(data);
      const dicas = [...(porData.get(data) || []).map((x) => `${x.tipo}: ${x.descricao}${diaTotal(data) ? '' : ` (parcial: ${x.periodos})`}`), ...fer.map((f) => `Férias: ${f.nome} (${f.situacao})`)];
      const bloqP = periodosBloqueados(data, dow);
      celulas.push(h('div', { role: 'button', tabindex: '0', onclick: () => abrirDia(data), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirDia(data); } }, 'aria-label': `Detalhes de ${dataBR(data)}`, class: `c365-dia ${porPeriodo && dow !== 0 ? 'com-per' : ''} ${tipo ? `t-${tipo}` : ''} ${tipo && !diaTotal(data) ? 'parcial' : ''} ${dow === 0 || dow === 6 ? 'fds' : ''} ${data === dados.hoje ? 'hoje' : ''} ${fer.length ? 'com-ferias' : ''}`, title: dicas.join('\n') || null },
        h('span', {}, String(d)),
        porPeriodo && dow !== 0 ? h('span', { class: 'c365-per' }, bloqP.map((b, i) => h('i', { class: b ? 'b' : '', title: `${PERIODOS_DIA[i]}: ${b ? 'sem aula' : 'normal'}` }))) : null));
    }
    return h('div', { class: visao === 'mes' || m1 === m2 ? 'col-12 col-lg-8 mx-auto' : visao === 'ano' ? 'col-12 col-sm-6 col-lg-4 col-xl-3' : 'col-12 col-md-6 col-xl-4' },
      h('div', { class: 'card card-body c365 p-2 h-100' },
        h('a', { class: 'h6 text-center text-decoration-none', href: `#/calendario/${ano}/mes/${mes}` }, MESES[mes - 1]),
        h('div', { class: 'c365-grade' }, h('div', { class: 'c365-cab', title: 'Semana do ano' }, 'Sem'), SEMANA.map((x, i) => h('div', { class: `c365-cab ${i >= 5 ? 'fds' : ''}` }, x)), celulas)));
  };

  // Resumo por mês: dias úteis (segunda a sexta sem dia sem funcionamento) e contagens por tipo
  const resumo = [];
  for (let m = m1; m <= m2; m++) {
    const r = { mes: m, uteis: 0, contagem: { feriado: 0, emenda: 0, recesso: 0, ferias: 0, outro: 0 } };
    const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate();
    for (let d = 1; d <= ultimo; d++) {
      const data = iso(ano, m, d);
      const dow = new Date(Date.UTC(ano, m - 1, d)).getUTCDay();
      const tipo = tipoDoDia(data);
      if (tipo) r.contagem[tipo]++;
      const fechado = tipo && ['feriado', 'emenda', 'recesso'].includes(tipo) && diaTotal(data);
      if (dow >= 1 && dow <= 5 && !fechado) r.uteis++;
    }
    resumo.push(r);
  }
  const soma = (f) => resumo.reduce((s, r) => s + f(r), 0);
  const eventos = dados.dias.filter((d) => Number(d.data.slice(5, 7)) >= m1 && Number(d.data.slice(5, 7)) <= m2);
  const nomeDia = (data) => new Date(`${data}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short' });
  const feriasPeriodo = dados.ferias.filter((f) => f.fim >= iso(ano, m1, 1) && f.inicio <= iso(ano, m2, new Date(Date.UTC(ano, m2, 0)).getUTCDate()));

  const titulo = visao === 'periodo' ? (m1 === m2 ? `${MESES[m1 - 1]} de ${ano}` : `${MESES[m1 - 1]} a ${MESES[m2 - 1]} de ${ano}`) : visao === 'mes' ? `${MESES[ref - 1]} de ${ano}` : visao === 'trimestre' ? `${ref}º trimestre de ${ano}` : visao === 'semestre' ? `${ref}º semestre de ${ano}` : `Ano ${ano}`;
  const ir = (a, v, r) => { window.location.hash = `#/calendario/${a}/${v}/${r}`; };
  const passo = (d) => {
    let r = ref + d, a = ano; const max = limiteRef[visao];
    if (visao === 'periodo') { // desloca o período pelo seu tamanho, passando de um ano para outro se preciso
      const n = m2 - m1 + 1; let ini = m1 + d * n;
      while (ini < 1) { ini += 12; a--; } while (ini > 12) { ini -= 12; a++; }
      return ir(a, visao, `${ini}-${Math.min(ini + n - 1, 12)}`);
    }
    if (visao === 'ano') { a += d; r = 1; } else if (r < 1) { a--; r = max; } else if (r > max) { a++; r = 1; }
    ir(a, visao, r);
  };
  const nova = (v) => { const mesBase = visao === 'ano' ? hojeMes : m1; return { mes: mesBase, trimestre: Math.ceil(mesBase / 3), semestre: mesBase > 6 ? 2 : 1, ano: 1, periodo: `${m1}-${m2}` }[v]; };

  return h('section', {},
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-2' },
      h('h1', { class: 'h4 me-auto mb-0' }, `Calendário anual - ${titulo}`),
      h('div', { class: 'd-flex flex-wrap gap-2 nao-imprime' },
        h('select', { class: 'form-select w-auto', 'aria-label': 'Ano', onchange: (e) => ir(e.target.value, visao, ref) }, Array.from({ length: 17 }, (_, i) => 2024 + i).concat(ano < 2024 || ano > 2040 ? [ano] : []).sort().map((a) => h('option', { value: a, selected: a === ano }, a))),
        fixadorAno(ano),
        h('button', { class: 'btn btn-outline-secondary', onclick: () => window.print() }, icone('printer'), ' Imprimir'))),
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-3 nao-imprime' },
      h('ul', { class: 'nav nav-pills' }, VISOES.map(([k, t]) => h('li', { class: 'nav-item' }, h('a', { class: `nav-link ${k === visao ? 'active' : ''}`, href: `#/calendario/${ano}/${k}/${k === visao ? ref : nova(k)}` }, t)))),
      h('div', { class: 'btn-group ms-auto' },
        h('button', { class: 'btn btn-outline-secondary', 'aria-label': 'Anterior', onclick: () => passo(-1) }, icone('chevron-left')),
        h('button', { class: 'btn btn-outline-secondary', onclick: () => { const hoje = new Date(); ir(hoje.getFullYear(), visao, { mes: hoje.getMonth() + 1, trimestre: Math.ceil((hoje.getMonth() + 1) / 3), semestre: hoje.getMonth() > 5 ? 2 : 1, ano: 1, periodo: `${hoje.getMonth() + 1}-${Math.min(hoje.getMonth() + 1 + (m2 - m1), 12)}` }[visao]); } }, 'Hoje'),
        h('button', { class: 'btn btn-outline-secondary', 'aria-label': 'Próximo', onclick: () => passo(1) }, icone('chevron-right')))),
    visao === 'periodo' ? h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-3 nao-imprime' },
      h('label', { for: 'cal-de', class: 'small' }, 'De'),
      h('select', { id: 'cal-de', class: 'form-select w-auto', onchange: (e) => ir(ano, 'periodo', `${e.target.value}-${Math.max(Number(e.target.value), m2)}`) }, MESES.map((n, i) => h('option', { value: i + 1, selected: i + 1 === m1 }, n))),
      h('label', { for: 'cal-ate', class: 'small' }, 'até'),
      h('select', { id: 'cal-ate', class: 'form-select w-auto', onchange: (e) => ir(ano, 'periodo', `${Math.min(m1, Number(e.target.value))}-${e.target.value}`) }, MESES.map((n, i) => h('option', { value: i + 1, selected: i + 1 === m2 }, n)))) : null,
    h('div', { class: 'd-flex flex-wrap gap-3 align-items-center mb-2 nao-imprime' },
      h('div', { class: 'form-check form-switch mb-0' },
        h('input', { type: 'checkbox', class: 'form-check-input', id: 'cal-per', checked: porPeriodo, onchange: (e) => { gravarPeriodos(e.target.checked); window.dispatchEvent(new HashChangeEvent('hashchange')); } }),
        h('label', { class: 'form-check-label', for: 'cal-per' }, 'Mostrar os períodos (manhã, tarde, noite)')),
      porPeriodo ? h('span', { class: 'small text-muted' }, 'Barras do dia: manhã, tarde e noite; vermelha = sem aula. Clique no dia para ver turmas e docentes.') : h('span', { class: 'small text-muted' }, 'Clique em um dia para ver o detalhe por período.'),
      porPeriodo && dados.horarios?.length ? h('span', { class: 'small text-muted' }, dados.horarios.map((x) => `${x.periodo} ${x.inicio}-${x.fim}`).join(' · ')) : null),
    h('div', { class: 'd-flex flex-wrap gap-3 small mb-2' }, TIPOS.map(([k, t]) => h('span', {}, h('span', { class: `leg365 t-${k}` }), ` ${t}`)),
      h('span', {}, h('span', { class: 'leg365 com-ferias' }), dados.equipe ? ' Dia com férias de docente(s)' : ' Suas férias')),
    h('div', { class: 'row g-2 mb-3' }, Array.from({ length: m2 - m1 + 1 }, (_, i) => mini(m1 + i))),
    h('div', { class: 'card card-body mb-3' }, h('h2', { class: 'h6' }, `Resumo - ${titulo}`),
      h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm mb-0' },
        h('thead', {}, h('tr', {}, ['Mês', 'Dias úteis', ...TIPOS.map((t) => t[2])].map((x) => h('th', {}, x)))),
        h('tbody', {}, resumo.map((r) => h('tr', {}, h('td', {}, MESES[r.mes - 1]), h('td', {}, String(r.uteis)), ...TIPOS.map(([k]) => h('td', {}, String(r.contagem[k]))))),
          resumo.length > 1 ? h('tr', { class: 'fw-bold' }, h('td', {}, 'Total'), h('td', {}, String(soma((r) => r.uteis))), ...TIPOS.map(([k]) => h('td', {}, String(soma((r) => r.contagem[k]))))) : null))),
      h('p', { class: 'small text-muted mt-2 mb-0' }, 'Dias úteis: segunda a sexta, descontados feriados, emendas e recesso (a unidade não funciona). Férias dos cursos são das turmas e não tiram dia útil da unidade. Dia marcado só em alguns períodos (parcial) não é descontado.')),
    h('div', { class: 'row g-3' },
      h('div', { class: 'col-lg-6' }, h('div', { class: 'card card-body h-100' }, h('h2', { class: 'h6' }, 'Feriados, emendas e dias sem aula'),
        eventos.length ? h('ul', { class: 'list-group list-group-flush' }, eventos.map((e) => h('li', { class: 'list-group-item px-0 d-flex gap-2 align-items-baseline' },
          h('span', { class: `leg365 t-${classe(e.tipo)}` }), h('strong', {}, `${dataBR(e.data)} ${nomeDia(e.data)}`), h('span', {}, `${e.tipo}: ${e.descricao}`), h('small', { class: 'text-muted ms-auto' }, String(e.periodos).split(',').length === 4 ? '' : e.periodos)))) : h('p', { class: 'text-muted mb-0' }, 'Nada lançado neste período.'))),
      h('div', { class: 'col-lg-6' }, h('div', { class: 'card card-body h-100' }, h('h2', { class: 'h6' }, dados.equipe ? 'Férias da equipe' : 'Minhas férias'),
        feriasPeriodo.length ? h('ul', { class: 'list-group list-group-flush' }, feriasPeriodo.map((f) => h('li', { class: 'list-group-item px-0 d-flex gap-2 flex-wrap' },
          dados.equipe ? h('strong', {}, f.nome) : null, h('span', {}, `${dataBR(f.inicio)} a ${dataBR(f.fim)}`), h('span', { class: `badge ms-auto text-bg-${f.situacao === 'Aprovada' ? 'success' : 'warning'}` }, f.situacao)))) : h('p', { class: 'text-muted mb-0' }, 'Sem férias neste período.')))));
}

// Um dia, período a período: o que funciona, turmas e docentes (cada um vê o que lhe cabe)
async function detalheDia(ano, data) {
  const d = await api(`/calendario/${ano}/dia/${data}`);
  const sit = (p) => (p.funciona ? h('span', { class: 'badge text-bg-success' }, 'Aula normal') : h('span', { class: 'badge text-bg-danger' }, 'Sem aula'));
  const corpo = h('div', {},
    d.eventos.length ? h('div', { class: 'alert alert-warning py-2' }, d.eventos.map((e) => h('div', {}, h('strong', {}, `${e.tipo}: `), e.descricao, h('span', { class: 'small text-muted' }, ` (${String(e.periodos).split(',').join(', ')})`))))
      : h('p', { class: 'text-muted' }, 'Nenhum feriado, emenda ou recesso neste dia.'),
    d.periodos.length ? h('div', { class: 'row g-2 mb-3' }, d.periodos.map((p) => h('div', { class: 'col-4' }, h('div', { class: 'card card-body py-2 h-100' },
      h('div', { class: 'fw-semibold' }, p.nome), h('div', { class: 'small text-muted' }, p.inicio ? `${p.inicio} às ${p.fim}${p.horas ? ` · ${String(p.horas).replace('.', ',')} h` : ''}` : 'sem horário'), sit(p))))) : h('p', { class: 'text-muted' }, 'Domingo: a unidade não tem aulas.'),
    h('h3', { class: 'h6' }, d.escopo === 'seus' ? 'Suas aulas e da sua equipe neste dia' : 'Turmas com aula neste dia'),
    d.turmas.length ? h('div', { class: 'table-responsive mb-3' }, h('table', { class: 'table table-sm' },
      h('thead', {}, h('tr', {}, ['Turma', 'Curso', 'Período', 'Docente', 'Situação'].map((x) => h('th', {}, x)))),
      h('tbody', {}, d.turmas.map((t) => h('tr', { class: t.sem_aula ? 'table-danger' : '' }, h('td', {}, t.turma), h('td', {}, t.curso), h('td', {}, t.periodo), h('td', {}, t.docente || 'a definir'),
        h('td', {}, t.sem_aula ? 'Aula lançada em dia sem aula' : t.status)))))) : h('p', { class: 'text-muted' }, d.escopo === 'seus' ? 'Nenhuma aula lançada para você neste dia.' : 'Nenhuma aula lançada neste dia.'),
    d.docentes.length ? h('div', {}, h('h3', { class: 'h6' }, 'Docentes'),
      h('ul', { class: 'list-group list-group-flush' }, d.docentes.map((x) => h('li', { class: 'list-group-item px-0' }, h('strong', {}, x.nome), ` - ${x.situacao}`, x.escala ? h('span', { class: 'text-muted small' }, ` · escala do dia: ${x.escala}`) : h('span', { class: 'text-muted small' }, ' · sem escala cadastrada'))))) : null);
  modal(`${d.dia_semana.charAt(0).toUpperCase()}${d.dia_semana.slice(1)}, ${dataBR(d.data)}`, corpo, { largo: true });
}
