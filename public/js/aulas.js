// Aulas e Agenda: lançamento, calendário com arrastar e soltar, remanejamento e conflitos.
// Conflitos nunca impedem o lançamento: sempre avisam quem ocupa o docente ou a sala.
import { h, icone, api, tentar, aviso, modal, dataBR, exportarCSV } from './base.js';
import { campos, ler } from './form.js';
import { ctx, pode } from './telas.js';
import { abrirChamada } from './chamada.js';
import { ajusteLote } from './turma-assistente.js';
import { conferirCarga } from './carga-turma.js';
import { blocoExterna } from './atividade-externa.js';

const recarregar = () => window.dispatchEvent(new HashChangeEvent('hashchange'));

const ent = (n) => ctx.eu.entidades[n];
const COR_ST = { Planejada: 'primary', Executada: 'success', Cancelada: 'secondary' };
const NIVEL = { danger: 3, warning: 2, info: 1 };
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const DIAS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const SEMANA = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const selo = (t, cor = 'secondary') => h('span', { class: `badge text-bg-${cor}` }, t);

const dt = (s) => new Date(`${s}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
const somar = (s, n) => { const d = dt(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const pior = (a) => (a.conflitos || []).reduce((m, c) => Math.max(m, NIVEL[c.nivel] || 0), 0);

export async function aulas(param) {
  if (param === 'agenda') return agenda();
  return param ? telaTurma(Number(param)) : escolherTurma();
}

function listaAvisos(lista, vazio) {
  if (!lista?.length) return vazio ? h('p', { class: 'text-muted small mb-0' }, vazio) : null;
  return h('div', {}, lista.map((c) => h('div', { class: `alert alert-${c.nivel === 'info' ? 'info' : c.nivel} py-1 px-2 mb-1 small` }, c.texto)));
}

// ---------- escolha da turma ----------
async function escolherTurma() {
  const turmas = await api('/turmas');
  return h('section', {},
    h('div', { class: 'd-flex flex-wrap justify-content-between align-items-center gap-2 mb-2' },
      h('h1', { class: 'h4 mb-0' }, `Aulas - ${ctx.eu.usuario.unidade_acronimo}`),
      h('div', { class: 'd-flex flex-wrap gap-2' }, pode('aulas', 3) ? h('button', { class: 'btn btn-outline-secondary', onclick: () => ajusteLote(recarregar) }, icone('calendar-check'), ' Ajustar calendário de todas as turmas') : null,
        h('a', { class: 'btn btn-outline-primary', href: '#/aulas/agenda' }, icone('calendar-week'), ' Agenda (docente, sala, período)'))),
    h('p', { class: 'text-muted' }, 'Escolha a turma para lançar, remanejar e acompanhar as aulas. Conflitos de docente, sala e calendário são avisados, nunca bloqueiam.'),
    h('div', { class: 'row g-3' }, turmas.length ? turmas.map((t) => h('div', { class: 'col-12 col-md-6 col-xl-4' },
      h('a', { href: `#/aulas/${t.id}`, class: 'card card-body text-decoration-none h-100' },
        h('div', { class: 'd-flex justify-content-between' }, h('strong', {}, t.codigo), selo(t.situacao)),
        h('div', { class: 'text-muted small' }, `${t.curso_acronimo} - ${t.curso_nome} · ${t.periodo}`),
        h('div', { class: 'text-muted small' }, `Início ${dataBR(t.data_inicio)} · ${String(t.dias_semana).replaceAll(',', ', ')}`)))) : [h('p', { class: 'text-muted' }, 'Nenhuma turma cadastrada ainda.')]));
}

// ---------- tela da turma ----------
async function telaTurma(id) {
  let d = await api(`/turmas/${id}/aulas`);
  const coordena = pode('aulas', 3);
  const eu = ctx.eu.usuario.id;
  let aba = window.matchMedia('(max-width: 767px)').matches ? 'lista' : 'calendario', mes = null;
  const filtro = { uc: '', situacao: '', avisos: false };
  const area = h('div');
  const topo = h('div');
  const abas = h('ul', { class: 'nav nav-tabs mb-3' });

  const turma = () => d.turma;
  const bloqueio = (data) => {
    const t = turma();
    const sab = dt(data).getUTCDay() === 6;
    return d.bloqueios.find((b) => b.data === data && String(b.periodos).split(',').includes(sab ? 'Sábado' : t.periodo));
  };
  const podeEditar = (a) => coordena || (pode('aulas', 2) && (a.docente_id === eu || a.docente2_id === eu));
  const atualizar = async () => { d = await api(`/turmas/${id}/aulas`); desenhar(); };

  // ----- um cartão por dia: conteúdos que dividem a aula do dia aparecem juntos -----
  const fmtH = (n) => String(Number(n)).replace('.', ',');
  const mesmoDia = (x, a) => x.data === a.data && x.grupo === a.grupo && x.modalidade === a.modalidade && x.tipo === a.tipo && x.conteudo_id && a.conteudo_id && x.status !== 'Cancelada' && a.status !== 'Cancelada';
  const irmas = (a, base = d.aulas) => (a.conteudo_id && a.status !== 'Cancelada' ? base.filter((x) => mesmoDia(x, a)) : [a]);
  const fundir = (g) => {
    const un = (f) => [...new Set(g.map(f).filter(Boolean))];
    const status = un((x) => x.status);
    const vistos = new Set();
    return { ...g[0], _trechos: g, horas: g.reduce((s, x) => s + Number(x.horas), 0), numero: null, previstas: null, parte: null, partes_total: null, plano_aula_id: null,
      conteudo_chave: g.map((x) => x.conteudo_chave).join(' + '), conteudo_nome: g.map((x) => `${x.conteudo_nome} (${fmtH(x.horas)}h)`).join(' + '),
      uc_nome: un((x) => x.uc_nome).join(' + '), uc_ch: un((x) => x.uc_ch).join(' + '), conteudo_ch: g.map((x) => x.conteudo_ch).join(' + '),
      cobertura: g.some((x) => x.cobertura), docente_previsto_nome: un((x) => x.docente_previsto_nome).join(', '), motivo_cobertura: un((x) => x.motivo_cobertura).join('; '),
      docente_nome: un((x) => x.docentes_nomes).join(', '), docentes_nomes: un((x) => x.docentes_nomes).join(', '), sala_acronimo: un((x) => x.sala_acronimo).join(', '), status: status.length === 1 ? status[0] : status.join(' / '),
      motivo: un((x) => x.motivo).join('; '), recursos: un((x) => x.recursos).join('; '), observacoes: un((x) => x.observacoes).join('; '), marco: un((x) => x.marco).join('/'),
      conflitos: g.flatMap((x) => x.conflitos || []).filter((c) => { const k = `${c.nivel}|${c.texto}`; if (vistos.has(k)) return false; vistos.add(k); return true; }) };
  };
  const juntar = (lista) => {
    const vistos = new Set(), saida = [];
    for (const a of lista) {
      if (vistos.has(a.id)) continue;
      const g = irmas(a, lista);
      g.forEach((x) => vistos.add(x.id));
      saida.push(g.length > 1 ? fundir(g) : a);
    }
    return saida;
  };
  const abrir = (a) => (a._trechos ? formDia(a) : formAula(a));

  // ----- calendário mensal com arrastar e soltar -----
  const mover = async (a, data) => {
    if (a.data === data) return;
    let excecao = false;
    const b = bloqueio(data);
    if (b) {
      if (!window.confirm(`${dataBR(data)} é dia sem aula (${b.descricao}).\n\nManter a aula neste dia mesmo assim? (ficará marcada como exceção do calendário)`)) return;
      excecao = true;
    }
    const rs = [];
    for (const x of irmas(a)) rs.push(await api(`/aulas/${x.id}/mover`, { method: 'POST', body: { data, excecao, motivo: b ? 'Exceção do calendário' : undefined } })); // o dia inteiro se move junto
    const av = rs.flatMap((r) => r.avisos || []).filter((x) => x.nivel !== 'info');
    aviso(av.length ? `Movida para ${dataBR(data)}. Atenção: ${av.map((x) => x.texto).join(' ')}` : `Movida para ${dataBR(data)}.`, av.length ? 'warning' : 'success');
    await atualizar();
  };
  const chip = (a) => {
    const nivel = pior(a);
    const rotulo = a.conteudo_chave || a.titulo || a.tipo;
    const el = h('div', {
      class: `chip-aula st-${a.status} ${nivel === 3 ? 'cf-danger' : nivel === 2 ? 'cf-warning' : ''} ${a.modalidade === 'EAD' ? 'ead' : ''}`,
      role: 'button', tabindex: 0, draggable: coordena && a.status !== 'Cancelada' ? 'true' : null,
      title: [`${dataBR(a.data)} ${a.dia_semana}`, a.conteudo_nome, a.docentes_nomes || a.docente_nome, a.cobertura ? `Cobertura: ${a.docente_nome} no lugar de ${a.docente_previsto_nome}` : null, a.dupla && a.tema_dupla ? `Dupla docência: ${a.tema_dupla}` : null, a.sala_acronimo, ...a.conflitos.map((c) => `⚠ ${c.texto}`)].filter(Boolean).join('\n'),
      onclick: () => abrir(a), onkeydown: (e) => { if (e.key === 'Enter') abrir(a); },
      ondragstart: (e) => { e.dataTransfer.setData('text/plain', String(a.id)); e.dataTransfer.effectAllowed = 'move'; },
    },
    h('div', { class: 'd-flex justify-content-between gap-1' }, h('strong', {}, rotulo), a.numero && a.previstas ? h('span', {}, `${a.numero}/${a.previstas}`) : null),
    h('div', { class: 'chip-det' }, [Number(a.horas) !== Number(turma().horas_dia) ? `${String(Number(a.horas)).replace('.', ',')}h` : '', a.partes_total ? `parte ${a.parte}/${a.partes_total}` : '', a.grupo !== 'Todos' ? `Grupo ${a.grupo}` : '', a.modalidade === 'EAD' ? 'EAD' : a.sala_acronimo, a.docente_nome?.split(' ')[0]].filter(Boolean).join(' · ')),
    a.marco ? h('span', { class: 'badge text-bg-dark me-1' }, a.marco) : null,
    a.cobertura ? h('span', { class: 'badge text-bg-info me-1', title: `Cobertura: ${a.docente_nome} no lugar de ${a.docente_previsto_nome}` }, 'cobertura') : null,
    nivel >= 2 ? icone('exclamation-triangle-fill') : null);
    return el;
  };
  const calendario = () => {
    if (!mes) {
      const prox = d.aulas.find((a) => a.status === 'Planejada') || d.aulas[0];
      mes = (prox?.data || turma().data_inicio || hojeISO()).slice(0, 7);
    }
    const [ano, m] = mes.split('-').map(Number);
    const primeiro = `${mes}-01`;
    const inicio = somar(primeiro, -((dt(primeiro).getUTCDay() + 6) % 7));
    const ultimo = iso(new Date(Date.UTC(ano, m, 0)));
    const dias = [];
    for (let x = inicio; x <= ultimo || dias.length % 7 !== 0; x = somar(x, 1)) dias.push(x);
    const nav = (n) => () => { const dd = new Date(Date.UTC(ano, m - 1 + n, 1)); mes = iso(dd).slice(0, 7); desenhar(); };
    const celula = (dia) => {
      const doDia = d.aulas.filter((a) => a.data === dia);
      const b = bloqueio(dia);
      const fora = dia.slice(0, 7) !== mes;
      const fds = [0, 6].includes(dt(dia).getUTCDay());
      const td = h('div', { class: `dia-cal ${fora ? 'fora' : ''} ${b ? 'bloqueado' : ''} ${fds ? 'fds' : ''} ${dia === hojeISO() ? 'hoje' : ''}`, 'data-dia': dia,
        ondragover: (e) => { if (!coordena) return; e.preventDefault(); td.classList.add('alvo'); },
        ondragleave: () => td.classList.remove('alvo'),
        ondrop: tentar(async (e) => {
          e.preventDefault(); td.classList.remove('alvo');
          const a = d.aulas.find((x) => x.id === Number(e.dataTransfer.getData('text/plain')));
          if (a && coordena) await mover(a, dia);
        }) },
      h('div', { class: 'd-flex justify-content-between align-items-start' },
        h('span', { class: 'num-dia' }, String(Number(dia.slice(8)))),
        coordena && !fora ? h('button', { class: 'btn btn-sm btn-link p-0 nao-imprime', title: 'Nova aula neste dia', 'aria-label': `Nova aula em ${dataBR(dia)}`, onclick: () => formAula(null, { data: dia }) }, icone('plus-circle')) : null),
      b ? h('div', { class: 'motivo-bloqueio', title: `${b.tipo}: ${b.descricao}` }, b.descricao) : null,
      juntar(doDia).map(chip));
      return td;
    };
    return h('div', {},
      h('div', { class: 'd-flex align-items-center gap-2 mb-2' },
        h('button', { class: 'btn btn-outline-secondary btn-sm', 'aria-label': 'Mês anterior', onclick: nav(-1) }, icone('chevron-left')),
        h('strong', { class: 'flex-grow-1 text-center' }, `${MESES[m - 1]} de ${ano}`),
        h('button', { class: 'btn btn-outline-secondary btn-sm', onclick: () => { mes = hojeISO().slice(0, 7); desenhar(); } }, 'Hoje'),
        h('button', { class: 'btn btn-outline-secondary btn-sm', 'aria-label': 'Próximo mês', onclick: nav(1) }, icone('chevron-right'))),
      h('div', { class: 'cal-grade' }, DIAS.map((x) => h('div', { class: 'cab-cal' }, x)), dias.map(celula)),
      h('div', { class: 'small text-muted mt-2 d-flex flex-wrap gap-3' },
        h('span', {}, h('span', { class: 'leg st-Planejada' }), ' Planejada'), h('span', {}, h('span', { class: 'leg st-Executada' }), ' Executada'),
        h('span', {}, h('span', { class: 'leg st-Cancelada' }), ' Cancelada'), h('span', {}, h('span', { class: 'leg bloqueado' }), ' Dia sem aula (feriado, emenda...)'),
        d.aulas.length && juntar(d.aulas).some((a) => a._trechos) ? h('span', {}, icone('layout-split'), ' Cartão com dois conteúdos (A + B): o dia de aula é dividido entre eles; clique para ver cada um.') : null,
        coordena ? h('span', {}, icone('hand-index'), ' Arraste uma aula para outro dia para movê-la (no celular, toque na aula e use "Mover para").') : null));
  };

  // ----- lista (como a planilha) -----
  const visiveis = () => d.aulas.filter((a) => (!filtro.uc || String(a.uc_id) === filtro.uc) && (!filtro.situacao || a.status === filtro.situacao) && (!filtro.avisos || a.conflitos.some((c) => c.nivel !== 'info')));
  const COLS = [
    ['Dia', (a) => a.dia_efetivo ?? ''], ['Data', (a) => dataBR(a.data)], ['Dia da semana', (a) => a.dia_semana], ['Sem. ano', (a) => a.semana_ano], ['Sem. mês', (a) => a.semana_mes],
    ['Conteúdo', (a) => a.conteudo_chave || ''], ['UC', (a) => a.uc_nome || ''], ['CH UC', (a) => a.uc_ch ?? ''], ['Conteúdo da aula', (a) => a.conteudo_nome || a.titulo || a.tipo], ['CH conteúdo', (a) => a.conteudo_ch ?? ''],
    ['Início/Fim', (a) => a.marco || ''], ['Aulas prev.', (a) => a.previstas ?? ''], ['Aula nº', (a) => a.numero ?? ''], ['Parte', (a) => (a.partes_total ? `${a.parte}/${a.partes_total}` : '')], ['Grupo', (a) => a.grupo], ['Modalidade', (a) => a.modalidade],
    ['Docente', (a) => a.docentes_nomes || a.docente_nome || ''], ['Tema da dupla', (a) => a.tema_dupla || ''], ['Sala', (a) => a.sala_acronimo || ''], ['Situação', (a) => a.status], ['Motivo', (a) => a.motivo || ''], ['Recursos', (a) => a.recursos || ''], ['Observação', (a) => a.observacoes || ''],
  ];
  const tabela = () => {
    const linhas = juntar(visiveis());
    const fUc = h('select', { class: 'form-select form-select-sm w-auto mw-100', style: 'max-width:24rem', 'aria-label': 'Filtrar por UC', onchange: (e) => { filtro.uc = e.target.value; desenhar(); } },
      h('option', { value: '' }, 'Todas as UCs'), d.ucs.map((u) => h('option', { value: u.id, selected: String(u.id) === filtro.uc }, `${u.chave} - ${u.nome}`)));
    const fSt = h('select', { class: 'form-select form-select-sm w-auto', 'aria-label': 'Filtrar por situação', onchange: (e) => { filtro.situacao = e.target.value; desenhar(); } },
      h('option', { value: '' }, 'Todas as situações'), d.listas.status.map((s) => h('option', { value: s, selected: s === filtro.situacao }, s)));
    return h('div', {},
      h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-2' }, fUc, fSt,
        h('div', { class: 'form-check ms-1' }, h('input', { class: 'form-check-input', type: 'checkbox', id: 'so-avisos', checked: filtro.avisos, onchange: (e) => { filtro.avisos = e.target.checked; desenhar(); } }), h('label', { class: 'form-check-label', for: 'so-avisos' }, 'Só com avisos')),
        h('span', { class: 'text-muted small ms-auto' }, `${linhas.length} de ${juntar(d.aulas).length} aula(s)/dia(s)`),
        h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: () => exportarCSV(`aulas-${turma().codigo}`, COLS.map(([rotulo, texto]) => ({ rotulo, texto })), linhas) }, icone('download'), ' CSV')),
      h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm table-hover align-middle cartoes tab-aulas' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), COLS.map(([r]) => h('th', {}, r)))),
        h('tbody', {}, linhas.length ? linhas.map((a) => h('tr', { class: `${a.status === 'Cancelada' ? 'text-decoration-line-through text-muted' : ''}`, role: 'button', onclick: () => abrir(a) },
          h('td', { 'data-r': 'Aviso' }, pior(a) === 3 ? h('span', { class: 'text-danger', title: a.conflitos.map((c) => c.texto).join('\n') }, icone('exclamation-octagon-fill')) : pior(a) === 2 ? h('span', { class: 'text-warning', title: a.conflitos.map((c) => c.texto).join('\n') }, icone('exclamation-triangle-fill')) : ''),
          COLS.map(([r, f]) => h('td', { 'data-r': r }, r === 'Situação' ? selo(f(a), COR_ST[f(a)] || 'secondary') : String(f(a)))))) : [h('tr', {}, h('td', { colspan: COLS.length + 1, class: 'text-muted' }, 'Nenhuma aula lançada.'))]))));
  };

  // ----- resumo -----
  const pontaDia = (data, horas) => (data ? h('div', {}, h('div', { class: 'text-nowrap' }, `${DIAS[(dt(data).getUTCDay() + 6) % 7]} ${dataBR(data)}`), horas && Number(horas) < Number(turma().horas_dia) ? h('div', { class: 'small text-muted' }, `só ${String(Number(horas)).replace('.', ',')} h do dia`) : null) : '');
  const resumoTela = () => {
    const r = d.resumo;
    const barra = (v, tot) => h('div', { class: 'progress', style: 'height:.6rem;min-width:5rem' }, h('div', { class: `progress-bar ${v > tot ? 'bg-warning' : ''}`, style: `width:${Math.min(100, tot ? (v / tot) * 100 : 0)}%` }));
    return h('div', {},
      h('div', { class: 'row g-3 mb-3' }, [['Dias efetivos', r.dias_efetivos, 'dias de aula no calendário'], ['Aulas lançadas', r.aulas_lancadas ?? r.total, r.dias_efetivos !== (r.aulas_lancadas ?? r.total) ? `em ${r.dias_efetivos} dias de aula` : ''], ['Executadas', r.executadas, ''], ['Canceladas', r.canceladas, '']].map(([t, v, sub]) =>
        h('div', { class: 'col-6 col-md-3' }, h('div', { class: 'card card-body text-center py-2' }, h('div', { class: 'numero' }, String(v)), h('div', { class: 'small text-muted' }, t), sub ? h('div', { class: 'small text-muted' }, sub) : null)))),
      r.dias_efetivos !== (r.aulas_lancadas ?? r.total) ? h('p', { class: 'small text-muted' }, `Aula é a aula do conteúdo (a mesma em qualquer turno, ex.: 4 h); dia de aula é o dia no calendário. Com aulas de ${String(Number(turma().horas_dia)).replace('.', ',')} h, uma aula pode ocupar parte de dois dias, por isso há mais dias do que aulas (${r.lancamentos} lançamentos na agenda).`) : null,
      h('h2', { class: 'h6' }, 'Avisos'), listaAvisos(r.avisos, 'Nenhum aviso.'),
      h('h2', { class: 'h6 mt-3' }, 'Por UC (horas lançadas × carga horária)'),
      h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle' },
        h('thead', {}, h('tr', {}, ['UC', 'CH', 'Presencial (h)', 'EAD (h)', 'Aulas', 'Dias de aula', ''].map((x) => h('th', {}, x)))),
        h('tbody', {}, r.por_uc.map((u) => h('tr', {}, h('td', {}, `${u.chave} ${u.nome}`), h('td', {}, String(u.ch)), h('td', {}, String(u.horas_presencial)), h('td', {}, String(u.horas_ead)), h('td', {}, String(u.aulas)), h('td', {}, String(u.dias ?? u.aulas)), h('td', {}, barra(u.horas_presencial + u.horas_ead, u.ch)))))
      )),
      h('h2', { class: 'h6 mt-3' }, 'Por conteúdo / competência'),
      h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle' },
        h('thead', {}, h('tr', {}, ['Conteúdo', 'Aulas (lançadas / previstas)', 'Dias de aula previstos', 'Dias lançados', 'Executados', 'Cancelados', 'Início', 'Fim', ''].map((x) => h('th', {}, x)))),
        h('tbody', {}, r.por_conteudo.map((k) => h('tr', { class: k.agendadas === 0 ? 'text-muted' : '' }, h('td', {}, `${k.chave} ${k.nome}`), h('td', {}, `${k.aulas_lancadas ?? k.agendadas} / ${k.aulas_previstas ?? k.previstas}`), h('td', {}, String(k.previstas)), h('td', {}, String(k.agendadas)), h('td', {}, String(k.executadas)), h('td', {}, String(k.canceladas)),
          h('td', {}, pontaDia(k.inicio, k.inicio_horas)), h('td', {}, pontaDia(k.fim, k.fim_horas)), h('td', {}, barra(k.agendadas, k.previstas))))))),
      h('p', { class: 'small text-muted' }, 'Início e Fim mostram o dia da semana e, quando o conteúdo ocupa só parte do dia, as horas daquele dia. Em aulas de 3,5 h o último dia de um conteúdo costuma ser o primeiro do seguinte (o dia é dividido entre eles).'));
  };

  // ----- formulário da aula -----
  function defsAula(a) {
    const base = ent('agenda').campos;
    const opc = (nome, itens) => ({ ...base.find((c) => c.nome === nome), tipo: 'enum', opcoes: itens });
    const todos = base.map((c) => {
      if (c.nome === 'conteudo_id') return opc('conteudo_id', d.conteudos.map((k) => ({ valor: k.id, texto: `${k.chave} - ${k.nome} (${k.ch} h)` })));
      if (c.nome === 'docente_id') return opc('docente_id', d.docentes.map((x) => ({ valor: x.id, texto: x.nome })));
      if (c.nome === 'docente2_id') return opc('docente2_id', d.docentes.map((x) => ({ valor: x.id, texto: x.nome })));
      if (c.nome === 'sala_id') return opc('sala_id', d.salas.map((x) => ({ valor: x.id, texto: `${x.acronimo} - ${x.nome} (${x.capacidade_alunos ?? '?'})` })));
      return c;
    });
    return coordena ? todos : todos.filter((c) => ['status', 'motivo', 'recursos', 'observacoes'].includes(c.nome));
  }
  // Dia com mais de um conteúdo (a aula do dia é dividida): uma visão só, com acesso a cada trecho
  // Cobertura: outro docente assume a aula (ou o dia da turma) sem mexer no planejamento
  function cobrir(a, dia = false) {
    const docs = d.docentes;
    const sel = h('select', { class: 'form-select', id: 'cob-doc' }, h('option', { value: '' }, 'Escolha o docente...'),
      docs.map((x) => h('option', { value: x.id, selected: x.id === a.docente_previsto_id && a.cobertura }, `${x.nome}${x.id === (a.docente_previsto_id || a.docente_id) ? ' (previsto)' : ''}`)));
    const motivo = h('input', { class: 'form-control', id: 'cob-motivo', list: 'cob-motivos', maxlength: 200, placeholder: 'Ex.: Docente com atestado médico', value: a.motivo_cobertura || '' });
    const inteiro = h('input', { type: 'checkbox', class: 'form-check-input', id: 'cob-dia', checked: dia });
    let m;
    const corpo = h('div', {},
      h('p', { class: 'small text-muted' }, 'O docente escolhido passa a valer para esta aula: conta no 70/30, na carga, na escala e no banco de horas dele. O docente previsto no plano continua guardado e o plano não muda.'),
      h('label', { class: 'form-label', for: 'cob-doc' }, 'Quem lecionou / assumiu'), sel,
      h('label', { class: 'form-label mt-2', for: 'cob-motivo' }, 'Motivo'), motivo,
      h('datalist', { id: 'cob-motivos' }, ['Docente com atestado médico', 'Falta do docente', 'Docente em atividade externa', 'Troca combinada entre docentes', 'Docente em férias ou afastado'].map((x) => h('option', { value: x }))),
      h('div', { class: 'form-check mt-2' }, inteiro, h('label', { class: 'form-check-label', for: 'cob-dia' }, 'Cobrir todas as aulas do dia desta turma (mesmo período)')),
      h('div', { class: 'd-flex gap-2 justify-content-end mt-3' },
        h('button', { class: 'btn btn-outline-secondary', onclick: () => m.hide() }, 'Cancelar'),
        h('button', { class: 'btn btn-primary', onclick: tentar(async () => {
          if (!sel.value) { aviso('Escolha o docente.', 'warning'); return; }
          const r = await api(`/aulas/${a.id}/cobrir`, { method: 'POST', body: { docente_id: Number(sel.value), motivo: motivo.value, dia: inteiro.checked } });
          aviso(r.avisos.length ? `Cobertura registrada em ${r.atualizadas} aula(s). Atenção: ${r.avisos.join(' ')}` : `Cobertura registrada em ${r.atualizadas} aula(s).`, r.avisos.length ? 'warning' : 'success');
          m.hide(); await atualizar();
        }) }, icone('person-check'), ' Registrar cobertura')));
    m = modal(a.cobertura ? 'Alterar ou desfazer a cobertura' : 'Cobrir aula', corpo);
  }

  function formDia(a) {
    const ts = a._trechos;
    let m;
    const hoje = hojeISO();
    const todos = ts.every((x) => podeEditar(x));
    const corpo = h('div', {},
      listaAvisos(a.conflitos),
      h('p', { class: 'small text-muted' }, `A aula deste dia (${fmtH(a.horas)} h) é dividida entre ${ts.length} conteúdos. Eles aparecem juntos na agenda; cada um continua ligado ao seu conteúdo no Plano Coletivo.`),
      h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle' },
        h('thead', {}, h('tr', {}, ['Conteúdo', 'Horas', 'Docente', 'Sala', 'Situação', ''].map((x) => h('th', {}, x)))),
        h('tbody', {}, ts.map((t) => h('tr', {}, h('td', {}, `${t.conteudo_chave} ${t.conteudo_nome}`), h('td', {}, `${fmtH(t.horas)} h`), h('td', {}, t.docentes_nomes || t.docente_nome || 'A definir'), h('td', {}, t.sala_acronimo || ''),
          h('td', {}, selo(t.status, COR_ST[t.status] || 'secondary')),
          h('td', { class: 'text-end' }, h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => { m.hide(); formAula(t); } }, icone('pencil'), ' Editar'))))))),
      h('div', { class: 'd-flex flex-wrap gap-2 justify-content-end' },
        todos && ts.every((x) => x.status === 'Planejada') && a.data <= hoje ? h('button', { class: 'btn btn-outline-success', onclick: tentar(async () => {
          for (const t of ts) await api(`/aulas/${t.id}/situacao`, { method: 'POST', body: { status: 'Executada' } });
          aviso('Dia marcado como executado.'); m.hide(); await atualizar();
        }) }, icone('check-circle'), ' Marcar o dia como executado') : null,
        coordena ? h('button', { class: 'btn btn-outline-secondary', onclick: () => { m.hide(); cobrir(ts[0], true); } }, icone('person-check'), ' Cobrir o dia') : null,
        todos && ts.every((x) => x.status === 'Executada') ? h('button', { class: 'btn btn-outline-primary', onclick: tentar(async () => { m.hide(); await abrirChamada(ts[0].id, atualizar); }) }, icone('person-x'), ' Chamada do dia (faltas)') : null));
    m = modal(`${dataBR(a.data)} ${a.dia_semana} · ${a.conteudo_chave}`, corpo, { largo: true });
  }

  function formAula(a, inicial = {}) {
    const defs = defsAula(a);
    const novo = !a;
    const valores = a ? { ...a } : { data: hojeISO(), ...inicial };
    let m;
    const form = h('form', { onsubmit: tentar(async () => {
      const corpo = ler(form, defs);
      if (coordena && externa?.ativo()) corpo.externa = externa.valores();
      const r = await api(novo ? `/turmas/${id}/aulas` : `/aulas/${a.id}`, { method: novo ? 'POST' : 'PUT', body: corpo });
      const av = (r.avisos || []).filter((x) => x.nivel !== 'info');
      aviso(av.length ? `Salvo. Atenção: ${av.map((x) => x.texto).join(' ')}` : 'Salvo.', av.length ? 'warning' : 'success');
      m.hide(); await atualizar();
    }) });
    const histor = h('div', { class: 'small' });
    const externa = coordena ? blocoExterna({ aula: a, docentes: d.docentes, coordena, form, turmaId: novo ? id : a.turma_id }) : null;
    const moverPara = coordena && a ? h('div', { class: 'input-group input-group-sm mb-3' },
      h('span', { class: 'input-group-text' }, 'Mover para'), h('input', { type: 'date', class: 'form-control', id: 'mover-para', value: a.data, 'aria-label': 'Nova data' }),
      h('button', { type: 'button', class: 'btn btn-outline-primary', onclick: tentar(async () => { const nd = document.getElementById('mover-para').value; if (!nd) return; m.hide(); await mover(a, nd); }) }, 'Mover')) : null;
    form.append(
      a ? listaAvisos(a.conflitos) : null,
      a?.plano_aula_id ? h('p', { class: 'small text-muted' }, icone('link-45deg'), ' Ligada ao Plano Coletivo desta turma.') : null,
      a?.cobertura ? h('div', { class: 'alert alert-info py-2 small' }, icone('person-check'), ` Cobertura: ${a.docente_nome} no lugar de ${a.docente_previsto_nome}${a.motivo_cobertura ? ` (${a.motivo_cobertura})` : ''}. O plano não muda e a atualização automática pelo plano não mexe nesta aula.`) : null,
      a && coordena && a.status !== 'Cancelada' ? h('div', { class: 'mb-3' }, h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', onclick: () => { m.hide(); cobrir(a, false); } }, icone('person-check'), a.cobertura ? ' Alterar ou desfazer cobertura' : ' Cobrir aula (outro docente assumiu)')) : null,
      moverPara,
      h('fieldset', { disabled: !(novo ? coordena : podeEditar(a)) }, campos(defs, valores, 'au')),
      externa?.el,
      h('div', { class: 'd-flex flex-wrap gap-2 justify-content-end mt-4' },
        a && coordena ? h('button', { type: 'button', class: 'btn btn-outline-danger me-auto', onclick: tentar(async () => {
          if (!window.confirm('Excluir esta aula definitivamente? Prefira cancelar para manter o histórico.')) return;
          await api(`/aulas/${a.id}`, { method: 'DELETE' }); aviso('Aula excluída.'); m.hide(); await atualizar();
        }) }, icone('trash'), ' Excluir') : null,
        a && a.status === 'Planejada' && podeEditar(a) && a.data <= new Date().toISOString().slice(0, 10) ? h('button', { type: 'button', class: 'btn btn-outline-success', onclick: tentar(async () => {
          await api(`/aulas/${a.id}/situacao`, { method: 'POST', body: { status: 'Executada' } }); aviso('Aula marcada como executada.'); m.hide(); await atualizar();
        }) }, icone('check-circle'), ' Marcar executada') : null,
        a && a.status === 'Executada' && podeEditar(a) ? h('button', { type: 'button', class: 'btn btn-outline-primary', onclick: tentar(async () => { m.hide(); await abrirChamada(a.id, atualizar); }) }, icone('person-x'), ' Chamada (faltas)') : null,
        a && a.status !== 'Cancelada' && podeEditar(a) ? h('button', { type: 'button', class: 'btn btn-outline-warning', onclick: () => { m.hide(); formCancelar(a); } }, icone('x-circle'), ' Cancelar aula') : null,
        podeEditar(a || {}) || novo && coordena ? h('button', { class: 'btn btn-primary' }, 'Salvar') : null),
      a ? h('details', { class: 'mt-3', ontoggle: tentar(async (e) => {
        if (!e.target.open || histor.childElementCount) return;
        const x = await api(`/aulas/${a.id}`);
        histor.replaceChildren(...(x.historico.length ? x.historico.map((hh) => h('div', {}, `${new Date(hh.criado_em.replace(' ', 'T')).toLocaleString('pt-BR')} · ${hh.usuario || 'sistema'} · ${hh.acao}${hh.de_data ? ` ${dataBR(hh.de_data)}` : ''}${hh.para_data ? ` → ${dataBR(hh.para_data)}` : ''}${hh.detalhe ? ` · ${hh.detalhe}` : ''}`)) : [h('div', { class: 'text-muted' }, 'Sem histórico.')]));
      }) }, h('summary', { class: 'fw-semibold' }, 'Histórico'), histor) : null);
    m = modal(novo ? 'Nova aula / dia' : `${dataBR(a.data)} ${a.dia_semana}${a.conteudo_chave ? ` · ${a.conteudo_chave}` : ''}`, form, { largo: true });
    externa?.carregar().catch((e) => aviso(e.message, 'warning'));
  }

  // ----- cancelar (com reposição opcional) -----
  function formCancelar(a) {
    const prev = h('div', { class: 'mb-2' });
    const motivo = h('select', { class: 'form-select', id: 'c-motivo', required: true }, h('option', { value: '' }, 'Selecione o motivo...'), d.listas.motivo.map((x) => h('option', { value: x }, x)));
    const obs = h('textarea', { class: 'form-control', rows: 2, maxlength: 1000, id: 'c-obs' });
    const repor = h('input', { type: 'checkbox', class: 'form-check-input', id: 'c-repor', disabled: !coordena });
    const escopo = h('select', { class: 'form-select form-select-sm w-auto d-inline-block', id: 'c-escopo', disabled: !a.conteudo_id },
      h('option', { value: 'turma' }, 'Empurrar toda a turma'), h('option', { value: 'uc', disabled: !a.conteudo_id }, 'Empurrar só a UC'));
    const corpo = () => ({ motivo: motivo.value, observacoes: obs.value, repor: repor.checked, escopo: escopo.value });
    let m;
    const ver = tentar(async () => {
      const r = await api(`/aulas/${a.id}/cancelar?simular=1`, { method: 'POST', body: corpo() });
      prev.replaceChildren(r.repor ? h('div', { class: 'alert alert-info py-2 small' }, `Reposição em ${dataBR(r.repor.nova_data)}. ${r.repor.remanejadas} aula(s) seguinte(s) serão remanejadas.`) : h('div', { class: 'alert alert-secondary py-2 small' }, 'A aula será apenas cancelada (sem reposição).'));
    });
    const form = h('form', { onsubmit: tentar(async () => {
      const r = await api(`/aulas/${a.id}/cancelar`, { method: 'POST', body: corpo() });
      aviso(r.repor ? `Aula cancelada e reposta em ${dataBR(r.repor.nova_data)}.` : 'Aula cancelada.');
      m.hide(); await atualizar();
    }) },
    h('p', { class: 'mb-2' }, `Cancelar a aula de ${dataBR(a.data)}${a.conteudo_chave ? ` (${a.conteudo_chave}, aula ${a.numero ?? '-'})` : ''}?`),
    h('label', { class: 'form-label mb-1', for: 'c-motivo' }, 'Motivo *'), motivo,
    h('label', { class: 'form-label mb-1 mt-2', for: 'c-obs' }, 'Observação'), obs,
    coordena ? h('div', { class: 'form-check mt-3' }, repor, h('label', { class: 'form-check-label', for: 'c-repor' }, 'Repor a aula no próximo dia de aula e remanejar as seguintes')) : h('p', { class: 'small text-muted mt-3' }, 'A reposição é feita pela coordenação.'),
    coordena ? h('div', { class: 'mt-2' }, h('label', { class: 'me-2', for: 'c-escopo' }, 'Como remanejar:'), escopo) : null,
    h('div', { class: 'mt-3' }, prev),
    h('div', { class: 'd-flex gap-2 justify-content-end' },
      h('button', { type: 'button', class: 'btn btn-outline-secondary', onclick: ver }, icone('eye'), ' Pré-visualizar'),
      h('button', { class: 'btn btn-warning' }, 'Confirmar cancelamento')));
    m = modal('Cancelar aula', form);
  }

  // ----- lançar por período -----
  function formLancar() {
    const t = turma();
    const ult = d.aulas.filter((a) => a.status !== 'Cancelada').map((a) => a.data).sort().pop();
    const ja = (k) => d.resumo.por_conteudo.find((x) => x.id === k.id)?.agendadas || 0;
    const prev = h('div', { class: 'mb-2' });
    const marcas = d.conteudos.map((k) => h('input', { type: 'checkbox', class: 'form-check-input', value: k.id, id: `l-k${k.id}`, 'data-uc': k.uc_id, checked: false }));
    const ucs = d.ucs.map((u) => {
      const ks = d.conteudos.filter((k) => k.uc_id === u.id);
      return h('div', { class: 'mb-2' },
        h('div', { class: 'form-check fw-semibold' }, h('input', { type: 'checkbox', class: 'form-check-input', id: `l-u${u.id}`, onchange: (e) => ks.forEach((k) => { marcas.find((x) => Number(x.value) === k.id).checked = e.target.checked; }) }), h('label', { class: 'form-check-label', for: `l-u${u.id}` }, `${u.chave} ${u.nome}`)),
        ks.map((k) => h('div', { class: 'form-check ms-4' }, marcas.find((x) => Number(x.value) === k.id), h('label', { class: 'form-check-label', for: `l-k${k.id}` }, `${k.chave} ${k.nome} `, h('small', { class: 'text-muted' }, `(${ja(k)}/${k.previstas} aulas lançadas)`)))));
    });
    const dias = SEMANA.map((x) => h('div', { class: 'form-check form-check-inline' }, h('input', { type: 'checkbox', class: 'form-check-input', id: `l-d${x}`, value: x, checked: String(t.dias_semana).split(',').includes(x) }), h('label', { class: 'form-check-label', for: `l-d${x}` }, x.slice(0, 3))));
    const sel = (id, itens, vazio) => h('select', { class: 'form-select', id }, h('option', { value: '' }, vazio), itens.map(([v, tx]) => h('option', { value: v }, tx)));
    const docente = sel('l-doc', d.docentes.map((x) => [x.id, x.nome]), 'Sem docente definido');
    const sala = sel('l-sala', d.salas.map((x) => [x.id, `${x.acronimo} (${x.capacidade_alunos ?? '?'})`]), 'Sem sala definida');
    const grupo = sel('l-grupo', [['Todos', 'Turma toda'], ['A', 'Grupo A'], ['B', 'Grupo B']], null); grupo.firstChild.remove();
    const modal_ = sel('l-mod', [['Presencial', 'Presencial'], ['EAD', 'EAD']], null); modal_.firstChild.remove();
    const inicio = h('input', { type: 'date', class: 'form-control', id: 'l-ini', required: true, value: ult ? somar(ult, 1) : t.data_inicio });
    const qtd = h('input', { type: 'number', class: 'form-control', id: 'l-qtd', min: 1, max: 200, placeholder: 'Automático' });
    const horas = h('input', { type: 'number', class: 'form-control', id: 'l-h', min: 0.5, max: 12, step: 0.5, placeholder: `${t.horas_dia} (da turma)` });
    const corpo = () => ({ data_inicio: inicio.value, conteudo_ids: marcas.filter((x) => x.checked).map((x) => Number(x.value)), dias_semana: dias.map((x) => x.firstChild).filter((x) => x.checked).map((x) => x.value),
      docente_id: docente.value, sala_id: sala.value, grupo: grupo.value, modalidade: modal_.value, quantidade: qtd.value ? Number(qtd.value) : undefined, horas: horas.value ? Number(horas.value) : undefined });
    const mostrar = (r) => {
      const av = Object.entries(r.avisos || {}).map(([k, n]) => `${n} ${{ docente: 'conflito(s) de docente', sala: 'conflito(s) de sala', turma: 'dia(s) repetido(s)', calendario: 'aviso(s) de calendário', escala: 'aula(s) fora da escala', capacidade: 'aviso(s) de capacidade' }[k] || k}`);
      prev.replaceChildren(h('div', { class: `alert alert-${av.length ? 'warning' : 'info'} py-2 small mb-0` },
        r.criadas ? `${r.simulado ? 'Serão criadas' : 'Criadas'} ${r.dias && r.dias !== r.criadas ? `${r.dias} dia(s) de aula (${r.criadas} lançamentos de conteúdo)` : `${r.criadas} aula(s)`}, de ${dataBR(r.primeira)} a ${dataBR(r.ultima)}.` : 'Nenhuma aula nova: os conteúdos escolhidos já estão completos.', av.length ? ` Avisos: ${av.join('; ')}.` : ''));
    };
    let m;
    const form = h('form', { onsubmit: tentar(async () => {
      const r = await api(`/turmas/${id}/aulas/lancar`, { method: 'POST', body: corpo() });
      mostrar(r); aviso(r.dias && r.dias !== r.criadas ? `${r.dias} dia(s) de aula lançado(s) (${r.criadas} lançamentos de conteúdo).` : `${r.criadas} aula(s) lançada(s).`); m.hide(); await atualizar();
    }) },
    d.conteudos.some((k) => Math.round(Number(k.ch) * 10) % Math.round(Number(turma().horas_dia) * 10) !== 0) ? h('p', { class: 'small text-info-emphasis' }, icone('info-circle'), ` Aulas de ${fmtH(turma().horas_dia)} h: quando o conteúdo não fecha em dias inteiros (ex.: 4 h = 3,5 h + 0,5 h à noite), o dia é dividido entre dois conteúdos. O sistema lança um dia de aula por data; na Agenda cada dia é um cartão só.`) : null,
    h('p', { class: 'small text-muted' }, 'Escolha os conteúdos na ordem do curso. As aulas ocupam os dias de aula da turma a partir da data inicial, pulando feriados, emendas, dias sem aula da turma e dias já ocupados. Para uma UC que só acontece em alguns dias (ex.: seg, qua e sex) desmarque os outros dias da semana.'),
    h('fieldset', { class: 'border rounded p-2 mb-3 lista-lancar' }, h('legend', { class: 'fs-6 float-none w-auto px-1 mb-1' }, 'Conteúdos'), ucs),
    h('div', { class: 'row g-3' },
      h('div', { class: 'col-6 col-md-4' }, h('label', { class: 'form-label mb-1', for: 'l-ini' }, 'A partir de *'), inicio),
      h('div', { class: 'col-6 col-md-4' }, h('label', { class: 'form-label mb-1', for: 'l-qtd' }, 'Quantidade'), qtd, h('div', { class: 'form-text' }, 'Só com 1 conteúdo.')),
      h('div', { class: 'col-6 col-md-4' }, h('label', { class: 'form-label mb-1', for: 'l-h' }, 'Horas por aula'), horas),
      h('div', { class: 'col-12' }, h('div', { class: 'form-label mb-1' }, 'Dias da semana'), dias),
      h('div', { class: 'col-12 col-md-6' }, h('label', { class: 'form-label mb-1', for: 'l-doc' }, 'Docente'), docente),
      h('div', { class: 'col-12 col-md-6' }, h('label', { class: 'form-label mb-1', for: 'l-sala' }, 'Sala / laboratório'), sala),
      h('div', { class: 'col-6' }, h('label', { class: 'form-label mb-1', for: 'l-grupo' }, 'Grupo'), grupo),
      h('div', { class: 'col-6' }, h('label', { class: 'form-label mb-1', for: 'l-mod' }, 'Modalidade'), modal_)),
    h('div', { class: 'mt-3' }, prev),
    h('div', { class: 'd-flex gap-2 justify-content-end' },
      h('button', { type: 'button', class: 'btn btn-outline-secondary', onclick: tentar(async () => mostrar(await api(`/turmas/${id}/aulas/lancar?simular=1`, { method: 'POST', body: corpo() }))) }, icone('eye'), ' Pré-visualizar'),
      h('button', { class: 'btn btn-primary' }, 'Lançar aulas')));
    m = modal('Lançar aulas por período', form, { largo: true });
  }

  // ----- lançar EAD (dia fixo da semana, ex.: sexta) -----
  function formEad() {
    const t = turma();
    const uc = d.resumo.por_uc.filter((u) => u.ch_ead > 0);
    const prev = h('div', { class: 'mb-2' });
    const dia = h('select', { class: 'form-select', id: 'e-dia' }, SEMANA.map((x) => h('option', { value: x, selected: x === (t.dia_ead || 'Sexta') }, x)));
    const inicio = h('input', { type: 'date', class: 'form-control', id: 'e-ini', value: t.data_inicio || '' });
    const docente = h('select', { class: 'form-select', id: 'e-doc' }, h('option', { value: '' }, 'Sem docente definido'), d.docentes.map((x) => h('option', { value: x.id }, x.nome)));
    const horas = h('input', { type: 'number', class: 'form-control', id: 'e-h', min: 0.5, max: 12, step: 0.5, placeholder: `${t.horas_dia} (da turma)` });
    const corpo = () => ({ dia_semana: dia.value, data_inicio: inicio.value, docente_id: docente.value, horas: horas.value ? Number(horas.value) : undefined });
    const mostrar = (r) => {
      const av = Object.entries(r.avisos || {}).map(([k, n]) => `${n} aviso(s) de ${k}`);
      prev.replaceChildren(h('div', { class: `alert alert-${av.length ? 'warning' : 'info'} py-2 small mb-0` },
        r.criadas ? `${r.simulado ? 'Serão criadas' : 'Criadas'} ${r.criadas} aula(s) EAD (${r.horas} h), de ${dataBR(r.primeira)} a ${dataBR(r.ultima)}, sempre na ${r.dia_semana.toLowerCase()}.` : 'Nada a lançar: as horas EAD de todas as UCs já estão completas.',
        av.length ? ` ${av.join('; ')}.` : '', r.por_uc?.length ? h('ul', { class: 'mb-0 mt-1' }, r.por_uc.map((u) => h('li', {}, `${u.uc} ${u.nome}: ${u.aulas} aula(s), ${u.horas} h (${dataBR(u.primeira)} a ${dataBR(u.ultima)})`))) : null));
    };
    let m;
    const form = h('form', { onsubmit: tentar(async () => {
      const r = await api(`/turmas/${id}/aulas/lancar-ead`, { method: 'POST', body: corpo() });
      aviso(`${r.criadas} aula(s) EAD lançada(s).`); m.hide(); await atualizar();
    }) },
    h('p', { class: 'small text-muted' }, 'Cria as aulas EAD de cada UC que tem horas a distância ("Dessas, EAD"), sempre no dia da semana escolhido, a partir do começo da UC. Feriado, emenda, Reunião Pedagógica e outros dias sem aula são pulados: a aula vai para o próximo dia do EAD. Pode repetir: só cria o que falta.'),
    uc.length ? h('ul', { class: 'small' }, uc.map((u) => h('li', {}, `${u.chave} ${u.nome}: ${u.horas_ead} h lançadas de ${u.ch_ead} h de EAD`))) : h('div', { class: 'alert alert-warning py-2 small' }, 'Nenhuma UC deste curso tem horas EAD. Informe "Dessas, EAD (h)" nas UCs do curso.'),
    h('div', { class: 'row g-3' },
      h('div', { class: 'col-6 col-md-3' }, h('label', { class: 'form-label mb-1', for: 'e-dia' }, 'Dia da semana *'), dia),
      h('div', { class: 'col-6 col-md-3' }, h('label', { class: 'form-label mb-1', for: 'e-ini' }, 'A partir de *'), inicio),
      h('div', { class: 'col-6 col-md-3' }, h('label', { class: 'form-label mb-1', for: 'e-h' }, 'Horas por aula'), horas),
      h('div', { class: 'col-12 col-md-3' }, h('label', { class: 'form-label mb-1', for: 'e-doc' }, 'Docente'), docente)),
    h('div', { class: 'mt-3' }, prev),
    h('div', { class: 'd-flex gap-2 justify-content-end' },
      h('button', { type: 'button', class: 'btn btn-outline-secondary', onclick: tentar(async () => mostrar(await api(`/turmas/${id}/aulas/lancar-ead?simular=1`, { method: 'POST', body: corpo() }))) }, icone('eye'), ' Pré-visualizar'),
      h('button', { class: 'btn btn-primary' }, 'Lançar EAD')));
    m = modal('Lançar aulas EAD', form, { largo: true });
  }

  // ----- remanejar -----
  // ----- fechar período: marca como executadas as aulas planejadas até a data -----
  function formFechar() {
    const hoje = new Date().toISOString().slice(0, 10);
    const ate = h('input', { type: 'date', class: 'form-control', max: hoje, value: hoje, required: true });
    const previa = h('div', { class: 'small text-muted mt-2' });
    let m;
    const chamar = async (simular) => api(`/turmas/${turma().id}/aulas/executar${simular ? '?simular=1' : ''}`, { method: 'POST', body: { ate: ate.value } });
    const form = h('form', { onsubmit: tentar(async () => {
      const r = await chamar(false);
      aviso(`${r.alteradas ?? r.total ?? 0} aula(s) marcada(s) como executada(s).`);
      m.hide(); await atualizar();
    }) },
    h('p', { class: 'small' }, 'Marca como executadas todas as aulas planejadas até a data escolhida (não inclui canceladas). Os relatórios "Aulas dadas" usam essa situação.'),
    h('label', { class: 'd-block mb-2' }, 'Fechar até', ate), previa,
    h('div', { class: 'd-flex gap-2 justify-content-end mt-3' }, h('button', { type: 'button', class: 'btn btn-outline-secondary', onclick: tentar(async () => {
      const r = await chamar(true); previa.textContent = `${r.alteradas ?? r.total ?? 0} aula(s) seriam marcadas como executadas.`;
    }) }, 'Pré-visualizar'), h('button', { class: 'btn btn-success' }, 'Fechar período')));
    m = modal('Fechar período', form);
  }

  function formRemanejar() {
    const prox = d.aulas.find((a) => a.status === 'Planejada');
    const prev = h('div', { class: 'mb-2' });
    const desde = h('input', { type: 'date', class: 'form-control', id: 'r-desde', required: true, value: prox?.data || hojeISO() });
    const n = h('input', { type: 'number', class: 'form-control', id: 'r-n', min: -60, max: 60, value: 1, required: true });
    const escopo = h('select', { class: 'form-select', id: 'r-esc', onchange: () => { ucDiv.hidden = escopo.value !== 'uc'; } }, h('option', { value: 'turma' }, 'Toda a turma (todas as aulas a partir da data)'), h('option', { value: 'uc' }, 'Somente uma UC (preenche a lacuna)'));
    const uc = h('select', { class: 'form-select', id: 'r-uc' }, d.ucs.map((u) => h('option', { value: u.id }, `${u.chave} ${u.nome}`)));
    const ucDiv = h('div', { class: 'col-12', hidden: true }, h('label', { class: 'form-label mb-1', for: 'r-uc' }, 'UC'), uc);
    const motivo = h('select', { class: 'form-select', id: 'r-mot' }, h('option', { value: '' }, '(sem motivo)'), d.listas.motivo.map((x) => h('option', { value: x }, x)));
    const corpo = () => ({ desde: desde.value, n: Number(n.value), escopo: escopo.value, uc_id: escopo.value === 'uc' ? Number(uc.value) : undefined, motivo: motivo.value || undefined });
    const mostrar = (r) => prev.replaceChildren(h('div', { class: 'alert alert-info py-2 small mb-0' },
      r.alteradas ? [`${r.simulado ? 'Serão remanejadas' : 'Remanejadas'} ${r.alteradas} aula(s). Exemplos:`, h('ul', { class: 'mb-0' }, r.mudancas.slice(0, 6).map((x) => h('li', {}, `${dataBR(x.de)} → ${dataBR(x.para)}`)))] : 'Nenhuma aula será alterada.'));
    let m;
    const form = h('form', { onsubmit: tentar(async () => {
      const r = await api(`/turmas/${id}/aulas/deslocar`, { method: 'POST', body: corpo() });
      aviso(`${r.alteradas} aula(s) remanejada(s).`); m.hide(); await atualizar();
    }) },
    h('p', { class: 'small text-muted' }, 'Desloca as aulas planejadas em N dias de aula (positivo empurra para frente, negativo antecipa), respeitando feriados, emendas e os dias de aula da turma. Aulas executadas e canceladas não se movem, e aulas marcadas como exceção do calendário ficam onde estão.'),
    h('div', { class: 'row g-3' },
      h('div', { class: 'col-6' }, h('label', { class: 'form-label mb-1', for: 'r-desde' }, 'A partir de *'), desde),
      h('div', { class: 'col-6' }, h('label', { class: 'form-label mb-1', for: 'r-n' }, 'Dias de aula *'), n),
      h('div', { class: 'col-12' }, h('label', { class: 'form-label mb-1', for: 'r-esc' }, 'Abrangência'), escopo), ucDiv,
      h('div', { class: 'col-12' }, h('label', { class: 'form-label mb-1', for: 'r-mot' }, 'Motivo (histórico)'), motivo)),
    h('div', { class: 'mt-3' }, prev),
    h('div', { class: 'd-flex gap-2 justify-content-end' },
      h('button', { type: 'button', class: 'btn btn-outline-secondary', onclick: tentar(async () => mostrar(await api(`/turmas/${id}/aulas/deslocar?simular=1`, { method: 'POST', body: corpo() }))) }, icone('eye'), ' Pré-visualizar'),
      h('button', { class: 'btn btn-primary' }, 'Aplicar')));
    m = modal('Remanejar aulas', form);
  }

  const ajustar = tentar(async () => {
    const r = await api(`/turmas/${id}/aulas/ajustar-calendario?simular=1`, { method: 'POST', body: {} });
    if (!r.alteradas) return aviso('Nenhuma aula está em dia sem aula.', 'info');
    if (!window.confirm(`${r.alteradas} aula(s) serão remanejadas para dias válidos do calendário (primeira alteração: ${dataBR(r.mudancas[0].de)} → ${dataBR(r.mudancas[0].para)}). Confirmar?`)) return;
    const f = await api(`/turmas/${id}/aulas/ajustar-calendario`, { method: 'POST', body: {} });
    aviso(`${f.alteradas} aula(s) ajustada(s).`);
    await atualizar();
  });

  function desenhar() {
    const t = turma();
    const r = d.resumo;
    topo.replaceChildren(
      h('div', { class: 'd-flex flex-wrap justify-content-between align-items-start gap-2 mb-2' },
        h('div', {}, h('a', { href: '#/aulas', class: 'small' }, icone('arrow-left'), ' Turmas'), h('h1', { class: 'h4 mb-0' }, `Aulas - ${t.codigo}`),
          h('div', { class: 'text-muted small' }, `${t.curso_acronimo} - ${t.curso_nome} · ${t.periodo} · ${String(t.dias_semana).replaceAll(',', ', ')}${t.dia_ead ? ` (EAD: ${t.dia_ead})` : ''} · ${t.horas_dia} h/dia · ${r.dias_efetivos} dia(s) efetivo(s)`)),
        h('div', { class: 'd-flex flex-wrap gap-2 nao-imprime' },
          coordena ? [
            h('button', { class: 'btn btn-primary', onclick: formLancar }, icone('calendar-plus'), ' Lançar'),
            d.resumo.por_uc.some((u) => u.ch_ead > 0) ? h('button', { class: 'btn btn-outline-primary', onclick: formEad, title: 'Lançar as aulas EAD (dia fixo da semana)' }, icone('laptop'), ' Lançar EAD') : null,
            h('button', { class: 'btn btn-outline-primary', onclick: formRemanejar }, icone('arrow-left-right'), ' Remanejar'),
            h('button', { class: 'btn btn-outline-success', onclick: formFechar }, icone('check2-all'), ' Fechar período'),
            h('button', { class: 'btn btn-outline-primary', onclick: ajustar }, icone('calendar-check'), ' Ajustar ao calendário'),
            h('button', { class: 'btn btn-outline-primary', onclick: () => conferirCarga(t, atualizar, { edita: true }) }, icone('clipboard-data'), ' Carga horária'),
            h('button', { class: 'btn btn-outline-secondary', onclick: () => formAula(null, { tipo: 'Palestra Informativa', data: t.data_inicio, titulo: 'Palestra Informativa do Início do Curso', conta_dia: 0 }) }, icone('megaphone'), ' Palestra'),
            h('button', { class: 'btn btn-outline-secondary', onclick: () => formAula(null) }, icone('plus-lg'), ' Aula / dia')] : null,
          h('a', { class: 'btn btn-outline-secondary', href: '#/aulas/agenda' }, icone('calendar-week'), ' Agenda'))),
      ...(r.avisos.some((x) => x.nivel !== 'info') ? [h('div', { class: 'mb-2' }, listaAvisos(r.avisos.filter((x) => x.nivel !== 'info')))] : []));
    abas.replaceChildren(...[['calendario', 'Calendário'], ['lista', 'Lista'], ['resumo', 'Resumo']].map(([k, t2]) => h('li', { class: 'nav-item' },
      h('button', { class: `nav-link ${aba === k ? 'active' : ''}`, onclick: () => { aba = k; desenhar(); } }, t2))));
    area.replaceChildren(aba === 'calendario' ? calendario() : aba === 'lista' ? tabela() : resumoTela());
  }
  desenhar();
  return h('section', {}, topo, abas, area);
}

// ---------- agenda por período, docente, sala ou turma ----------
// Conteúdos da mesma UC, com o mesmo docente e sala no dia, aparecem em uma linha só (a aula do dia é dividida entre eles)
function unidas(lista) {
  const mapa = new Map(), saida = [];
  for (const a of lista) {
    if (!a.conteudo_id || a.status === 'Cancelada') { saida.push(a); continue; }
    const k = [a.turma_id, a.periodo, a.grupo, a.uc_id, a.docente_id, a.docente2_id, a.sala_id, a.status, a.modalidade].join('|');
    const g = mapa.get(k);
    if (g) { g.conteudo_nome = `${g.conteudo_nome} + ${a.conteudo_nome}`; g.conflitos = [...g.conflitos, ...a.conflitos.filter((c) => !g.conflitos.some((x) => x.texto === c.texto))]; } else { const c = { ...a }; mapa.set(k, c); saida.push(c); }
  }
  return saida;
}

async function agenda() {
  const ehCoord = pode('aulas', 3);
  const f = { de: hojeISO(), ate: somar(hojeISO(), 30), turma_id: '', docente_id: '', sala_id: '' };
  if (!ehCoord) f.docente_id = String(ctx.eu.usuario.id);
  let d = await api(`/aulas/agenda?de=${f.de}&ate=${f.ate}${f.docente_id ? `&docente_id=${f.docente_id}` : ''}`);
  const area = h('div');
  const filtros = h('div');
  const carregar = tentar(async () => {
    const qs = Object.entries(f).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    d = await api(`/aulas/agenda?${qs}`); lista();
  });
  const sel = (chave, rotulo, itens) => h('div', { class: 'col-12 col-sm-6 col-lg-3' }, h('label', { class: 'form-label mb-1 small', for: `ag-${chave}` }, rotulo),
    h('select', { class: 'form-select form-select-sm', id: `ag-${chave}`, onchange: (e) => { f[chave] = e.target.value; carregar(); } },
      h('option', { value: '' }, 'Todos'), itens.map(([v, tx]) => h('option', { value: v, selected: String(v) === f[chave] }, tx))));
  const data = (chave, rotulo) => h('div', { class: 'col-6 col-lg-2' }, h('label', { class: 'form-label mb-1 small', for: `ag-${chave}` }, rotulo),
    h('input', { type: 'date', class: 'form-control form-control-sm', id: `ag-${chave}`, value: f[chave], onchange: (e) => {
      if (!e.target.value) return;
      f[chave] = e.target.value;
      if (f.ate < f.de || (dt(f.ate) - dt(f.de)) / 86400000 > 93) { // mantém o período válido (até 93 dias)
        if (chave === 'de') f.ate = somar(f.de, 30); else f.de = somar(f.ate, -30);
        document.getElementById('ag-de').value = f.de; document.getElementById('ag-ate').value = f.ate;
      }
      carregar();
    } }));
  filtros.append(h('div', { class: 'row g-2 mb-3 align-items-end' }, data('de', 'De'), data('ate', 'Até'),
    sel('turma_id', 'Turma', d.turmas.map((x) => [x.id, x.codigo])), sel('docente_id', 'Docente', d.docentes.map((x) => [x.id, x.nome])), sel('sala_id', 'Sala / laboratório', d.salas.map((x) => [x.id, x.acronimo]))));
  function lista() {
    const dias = [...new Set(d.aulas.map((a) => a.data))];
    const bloq = (dia) => d.bloqueios.filter((b) => b.data === dia);
    const todosDias = [];
    for (let x = d.de; x <= d.ate && todosDias.length < 94; x = somar(x, 1)) if (d.aulas.some((a) => a.data === x) || bloq(x).length) todosDias.push(x);
    area.replaceChildren(
      h('div', { class: 'd-flex justify-content-between align-items-center mb-2' }, h('span', { class: 'text-muted small' }, `${d.aulas.length} aula(s) em ${dias.length} dia(s)`),
        h('button', { class: 'btn btn-sm btn-outline-secondary nao-imprime', onclick: () => exportarCSV('agenda-aulas', [
          { rotulo: 'Data', texto: (a) => dataBR(a.data) }, { rotulo: 'Dia', texto: (a) => a.dia_semana }, { rotulo: 'Período', texto: (a) => a.periodo }, { rotulo: 'Turma', texto: (a) => a.turma_codigo },
          { rotulo: 'Conteúdo', texto: (a) => a.uc_chave || a.titulo || a.tipo }, { rotulo: 'Docente', texto: (a) => a.docentes_nomes || a.docente_nome || '' }, { rotulo: 'Sala', texto: (a) => a.sala_acronimo || '' },
          { rotulo: 'Modalidade', texto: (a) => a.modalidade }, { rotulo: 'Situação', texto: (a) => a.status }, { rotulo: 'Recursos', texto: (a) => a.recursos || '' }], d.aulas) }, icone('download'), ' CSV')),
      ...(todosDias.length ? todosDias.map((dia) => h('div', { class: 'card mb-2' },
        h('div', { class: 'card-header py-1 d-flex justify-content-between' }, h('strong', {}, `${dataBR(dia)} · ${SEMANA[(dt(dia).getUTCDay() + 6) % 7] || 'Domingo'}`), h('span', { class: 'small text-muted' }, `Sem. ${d.aulas.find((a) => a.data === dia)?.semana_ano || ''}`)),
        h('ul', { class: 'list-group list-group-flush' },
          bloq(dia).map((b) => h('li', { class: 'list-group-item py-1 small bg-light' }, icone('calendar-x'), ` ${b.tipo}: ${b.descricao} (${String(b.periodos).replaceAll(',', ', ')})`)),
          unidas(d.aulas.filter((a) => a.data === dia)).map((a) => h('li', { class: `list-group-item py-2 ${a.status === 'Cancelada' ? 'text-muted text-decoration-line-through' : ''}` },
            h('div', { class: 'd-flex flex-wrap justify-content-between gap-2' },
              h('span', {}, h('a', { href: `#/aulas/${a.turma_id}`, class: 'fw-semibold' }, a.turma_codigo), ` · ${a.periodo} · ${a.uc_chave || a.titulo || a.tipo}${a.conteudo_nome ? ` - ${a.conteudo_nome}` : ''}${a.grupo !== 'Todos' ? ` · Grupo ${a.grupo}` : ''}`),
              h('span', { class: 'd-flex gap-1 flex-wrap' }, a.modalidade === 'EAD' ? selo('EAD', 'info') : null, selo(a.status, COR_ST[a.status] || 'secondary'))),
            h('div', { class: 'small text-muted' }, [a.docentes_nomes || a.docente_nome, a.dupla && a.tema_dupla ? `Dupla: ${a.tema_dupla}` : null, a.sala_acronimo, a.recursos ? `Recursos: ${a.recursos}` : ''].filter(Boolean).join(' · ') || 'Sem docente/sala'),
            listaAvisos(a.conflitos.filter((c) => c.nivel !== 'info'))))))) : [h('p', { class: 'text-muted' }, 'Nenhuma aula no período.')]));
  }
  lista();
  return h('section', {}, h('a', { href: '#/aulas', class: 'small' }, icone('arrow-left'), ' Turmas'), h('h1', { class: 'h4' }, 'Agenda de aulas'),
    h('p', { class: 'text-muted small' }, ehCoord ? 'Filtre por turma, docente ou sala para ver o planejamento e os conflitos (até 93 dias).' : 'Sua agenda de aulas. Para alterar a situação de uma aula abra a turma.'), filtros, area);
}
