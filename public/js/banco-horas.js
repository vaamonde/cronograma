// Banco de horas dos docentes (v2.10): só a coordenação. Panorama da unidade, ficha por docente (mês, saldos do RH,
// escala, compensações, cartas e importação da Justificativa de Ponto).
import { h, icone, api, tentar, aviso, modal, exportarCSV } from './base.js';
import { abas, selo, reler } from './abas.js';
import { pode } from './telas.js';

// ---------- formatos ----------
const hm = (min) => { const n = Math.abs(Math.round(min || 0)); return `${min < 0 ? '-' : ''}${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const hmSinal = (min) => (min > 0 ? `+${hm(min)}` : hm(min));
const corSaldo = (min) => (min > 0 ? 'text-success' : min < 0 ? 'text-danger' : 'text-muted');
const dBR = (d) => String(d).slice(0, 10).split('-').reverse().join('/');
const DOW = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeMes = (ym) => `${MESES[Number(ym.slice(5)) - 1]} de ${ym.slice(0, 4)}`;
const nomeMesCap = (ym) => { const t = nomeMes(ym); return t[0].toUpperCase() + t.slice(1); };
const somaMes = (ym, n) => { const [a, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(a, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const lerHm = (v) => { // "1:30", "-3:56", "90" -> minutos (para calcular no navegador)
  const m = /^([+-]?)(\d{1,3}):(\d{2})$/.exec(String(v || '').trim());
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : null;
};
const numero = (v, c = 'text-end') => h('td', { class: `${c} text-nowrap` }, v);
const saldoEl = (min, extra = '') => h('span', { class: `fw-semibold ${corSaldo(min)} ${extra}` }, hmSinal(min));
const cartao = (rot, valor, ajuda, cor = '') => h('div', { class: 'col-6 col-lg-3' }, h('div', { class: 'card card-body h-100 py-2' },
  h('div', { class: 'small text-muted' }, rot), h('div', { class: `fs-4 ${cor}` }, valor), ajuda ? h('div', { class: 'small text-muted' }, ajuda) : null));

// ---------- entrada ----------
export async function bancoHoras(param, aba, extra) {
  if (!pode('bancohoras')) return h('div', { class: 'alert alert-warning' }, 'Você não tem acesso ao banco de horas.');
  const todos = pode('bancohoras', 3);
  if (!todos) { // o docente acessa só o próprio banco de horas
    const d = await api('/banco-horas');
    const a2 = !param || param === 'compensacoes' || Number(param) !== d.proprio ? (param === 'compensacoes' ? 'compensacoes' : 'mes') : (aba || 'mes');
    return ficha(d.proprio, a2, Number(param) === d.proprio ? extra : undefined);
  }
  if (!param) return panorama();
  if (param === 'compensacoes') return compensacoes();
  return ficha(Number(param), aba || 'mes', extra);
}

// ---------- panorama ----------
async function panorama() {
  const d = await api('/banco-horas');
  const linhas = d.docentes;
  const imprimir = () => window.print();
  return h('section', {},
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-3' },
      h('h1', { class: 'h4 mb-0 me-auto' }, icone('hourglass-split'), ' Banco de Horas dos Docentes'),
      h('a', { class: 'btn btn-outline-primary btn-sm nao-imprime', href: '#/bancohoras/compensacoes' }, icone('calendar2-check'), ' Compensações', d.totais.pedidos ? h('span', { class: 'badge text-bg-warning ms-1' }, d.totais.pedidos) : null),
      h('button', { class: 'btn btn-outline-secondary btn-sm nao-imprime', onclick: imprimir }, icone('printer'), ' Imprimir'),
      h('button', { class: 'btn btn-outline-secondary btn-sm nao-imprime', onclick: () => exportarCSV(`banco-horas-${d.hoje}`, [
        { rotulo: 'Docente', texto: (x) => x.nome }, { rotulo: 'CH semanal', texto: (x) => x.ch_semanal ?? '' }, { rotulo: 'Saldo RH (competência)', texto: (x) => (x.rh_competencia ? `${hm(x.rh_saldo_min)} (${x.rh_competencia})` : '') },
        { rotulo: 'Saldo estimado hoje', texto: (x) => hm(x.estimado_min) }, { rotulo: 'Saldo do mês', texto: (x) => hm(x.mes_min) }, { rotulo: 'Dias a justificar', texto: (x) => x.pendentes }], linhas) }, icone('filetype-csv'), ' CSV')),
    h('div', { class: 'row g-2 mb-3' },
      cartao('Docentes controlados', linhas.length),
      cartao('Horas positivas (a compensar)', hm(d.totais.positivo), 'soma dos saldos > 0', d.totais.positivo ? 'text-success' : ''),
      cartao('Horas negativas (a pagar)', hm(d.totais.negativo), 'soma dos saldos < 0', d.totais.negativo ? 'text-danger' : ''),
      cartao('Pedidos de compensação', d.totais.pedidos, 'aguardando decisão', d.totais.pedidos ? 'text-warning' : '')),
    h('p', { class: 'small text-muted' }, 'O saldo estimado parte do último saldo oficial do RH (Intranet, sempre de meses atrás) e soma o que foi lançado depois. Informação restrita à coordenação.'),
    linhas.length ? h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle table-hover' },
      h('thead', {}, h('tr', {}, ['Docente', 'CH sem.', 'Saldo do RH', 'Estimado hoje', 'Mês atual', 'A justificar', 'Compensações', 'Mês anterior', ''].map((t, i) => h('th', { class: i > 0 && i < 7 ? 'text-end' : '' }, t)))),
      h('tbody', {}, linhas.map((x) => h('tr', { class: x.nivel === 'danger' ? 'table-danger' : x.nivel === 'warning' ? 'table-warning' : '' },
        h('td', {}, h('a', { href: `#/bancohoras/${x.id}` }, x.nome), x.sem_escala ? h('div', { class: 'small text-danger' }, icone('exclamation-triangle'), ' escala do RH não cadastrada') : null),
        numero(x.ch_semanal ?? ''),
        numero(x.rh_competencia ? h('span', {}, hm(x.rh_saldo_min), h('div', { class: 'small text-muted' }, x.rh_competencia)) : h('span', { class: 'text-muted' }, '—')),
        numero(saldoEl(x.estimado_min, 'fs-6')),
        numero(saldoEl(x.mes_min)),
        numero(x.pendentes ? selo(String(x.pendentes), 'warning') : '', 'text-end'),
        numero(x.compensacoes ? selo(`${x.compensacoes}${x.pedidos ? ` (${x.pedidos} a decidir)` : ''}`, x.pedidos ? 'warning' : 'info') : ''),
        h('td', {}, x.conferido_anterior ? selo('conferido', 'success') : h('a', { href: `#/bancohoras/${x.id}/mes/${x.mes_anterior}`, class: 'small' }, 'a conferir')),
        h('td', { class: 'text-end nao-imprime' }, h('a', { class: 'btn btn-sm btn-outline-primary', href: `#/bancohoras/${x.id}` }, 'Abrir')))))))
      : h('p', { class: 'text-muted' }, 'Nenhum docente no controle. Cadastre a equipe em Docentes e Equipe.'),
    d.fora.length ? h('details', { class: 'nao-imprime mt-3' }, h('summary', { class: 'small' }, 'Outras pessoas da equipe (fora do controle)'),
      h('div', { class: 'd-flex flex-wrap gap-2 mt-2' }, d.fora.map((x) => h('button', { class: 'btn btn-sm btn-outline-secondary', title: `Perfil: ${x.perfil}`, onclick: tentar(async () => { await api(`/banco-horas/${x.id}/ativar`, { method: 'POST', body: {} }); aviso(`${x.nome} entrou no controle.`); reler(); }) }, icone('plus'), ` ${x.nome}`)))) : null);
}

// ---------- compensações (todas) ----------
async function compensacoes() {
  const lista = await api('/banco-horas/compensacoes?situacao=todas');
  const COR = { Solicitada: 'warning', Autorizada: 'success', Recusada: 'danger', Realizada: 'primary', Cancelada: 'secondary' };
  const decidir = (c, sit) => {
    const obs = h('input', { class: 'form-control', maxlength: 255, placeholder: 'Observação (opcional)' });
    const lancar = h('input', { class: 'form-check-input', type: 'checkbox', checked: true, id: `lc${c.id}` });
    let m;
    const f = h('form', { onsubmit: tentar(async () => { await api(`/banco-horas/compensacoes/${c.id}`, { method: 'PUT', body: { situacao: sit, decisao_obs: obs.value, lancar: lancar.checked } }); aviso(`Pedido ${sit.toLowerCase()}.`); m.hide(); reler(); }) },
    c.impacto.aulas ? h('div', { class: 'alert alert-warning' }, icone('exclamation-triangle'), ` Esse dia tem ${c.impacto.aulas} aula(s) do docente (${c.impacto.turmas.join(', ')}). Remaneje ou troque o docente em Aulas e Agenda.`) : null,
    h('label', { class: 'form-label d-block' }, 'Observação', obs),
    sit === 'Autorizada' && c.tipo === 'Folga' ? h('div', { class: 'form-check mb-3' }, lancar, h('label', { class: 'form-check-label', for: `lc${c.id}` }, 'Lançar a folga no controle do dia (desconta do saldo)')) : null,
    h('div', { class: 'text-end' }, h('button', { class: 'btn btn-primary' }, `Confirmar: ${sit}`)));
    m = modal(`${c.nome}: ${dBR(c.data)}, ${hm(c.minutos)} h`, f);
  };
  return h('section', {},
    h('div', { class: 'd-flex align-items-center mb-3' }, h('h1', { class: 'h4 mb-0 me-auto' }, icone('calendar2-check'), ' Compensações'), h('a', { href: '#/bancohoras', class: 'btn btn-sm btn-outline-secondary' }, icone('arrow-left'), ' Banco de Horas')),
    h('p', { class: 'small text-muted' }, 'Pedidos de folga (usa o saldo positivo) ou de horas a mais (paga o saldo negativo). O sistema mostra as aulas do docente no dia para você remanejar antes de autorizar.'),
    lista.length ? h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle' },
      h('thead', {}, h('tr', {}, ['Docente', 'Data', 'Horas', 'Tipo', 'Situação', 'Aulas no dia', 'Motivo', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, lista.map((c) => h('tr', {},
        h('td', {}, h('a', { href: `#/bancohoras/${c.funcionario_id}/compensacoes` }, c.nome)), h('td', {}, dBR(c.data)), h('td', {}, hm(c.minutos)), h('td', {}, c.tipo),
        h('td', {}, selo(c.situacao, COR[c.situacao])),
        h('td', {}, c.impacto.aulas ? selo(`${c.impacto.aulas} aula(s): ${c.impacto.turmas.join(', ')}`, 'warning') : h('span', { class: 'text-muted' }, 'nenhuma')),
        h('td', { class: 'small' }, c.motivo || ''),
        h('td', { class: 'text-nowrap' },
          c.situacao === 'Solicitada' ? [h('button', { class: 'btn btn-sm btn-success me-1', onclick: () => decidir(c, 'Autorizada') }, 'Autorizar'), h('button', { class: 'btn btn-sm btn-outline-danger', onclick: () => decidir(c, 'Recusada') }, 'Recusar')]
            : c.situacao === 'Autorizada' ? [h('button', { class: 'btn btn-sm btn-primary me-1', onclick: () => decidir(c, 'Realizada') }, 'Realizada'), h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: () => decidir(c, 'Cancelada') }, 'Cancelar')] : null)))))) : h('p', { class: 'text-muted' }, 'Nenhum pedido de compensação.'));
}

// ---------- ficha ----------
async function ficha(fid, aba, extra) {
  const f = await api(`/banco-horas/${fid}`);
  const ym = /^\d{4}-\d{2}$/.test(extra || '') ? extra : f.hoje.slice(0, 7);
  const s = f.saldo;
  const ITENS = [['mes', 'Mês'], ['saldos', 'Saldos do RH'], ['escala', 'Escala do RH'], ['compensacoes', 'Compensações'], ['cartas', 'Cartas'], ['importar', 'Importar ponto']];
  const corpo = { mes: () => telaMes(f, ym), saldos: () => telaSaldos(f), escala: () => telaEscala(f), compensacoes: () => telaCompensacoes(f), cartas: () => telaCartas(f, ym), importar: () => telaImportar(f, ym) }[aba] || (() => telaMes(f, ym));
  return h('section', {},
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-2' },
      h('h1', { class: 'h4 mb-0 me-auto' }, icone('hourglass-split'), ` ${f.pessoa.nome}`, f.pessoa.matricula ? h('small', { class: 'text-muted fs-6' }, ` · ID ${f.pessoa.matricula}`) : null),
      pode('bancohoras', 3) ? h('a', { href: '#/bancohoras', class: 'btn btn-sm btn-outline-secondary nao-imprime' }, icone('arrow-left'), ' Todos os docentes') : null),
    h('div', { class: 'row g-2 mb-3 nao-imprime' },
      cartao('Saldo estimado hoje', hmSinal(s.estimado_min), 'RH + lançamentos depois do fechamento', corSaldo(s.estimado_min)),
      cartao('Último saldo do RH', s.rh_competencia ? hm(s.rh_saldo_min) : 'não informado', s.rh_competencia ? `fechamento de ${s.rh_competencia}` : 'registre em Saldos do RH'),
      cartao('Lançado depois do RH', hmSinal(s.lancado_min), s.desde ? `desde ${dBR(s.desde)}` : 'desde o início'),
      cartao('CH semanal (contrato)', f.pessoa.ch_semanal ? `${f.pessoa.ch_semanal} h` : '—')),
    !Object.keys(f.escala).length ? h('div', { class: 'alert alert-warning nao-imprime' }, icone('exclamation-triangle'), ' Cadastre a Escala do RH (aba "Escala do RH"): sem ela o previsto de cada dia fica zerado. ', h('a', { href: `#/bancohoras/${fid}/escala` }, 'Abrir agora')) : null,
    abas(`bancohoras/${fid}`, ITENS, aba), await corpo());
}

/** Escolha de mês e ano (de 3 anos atrás até o próximo) para analisar relatórios e justificativas de qualquer período. */
function seletorMes(ym, aoMudar, anoAtual) {
  const [a, m] = ym.split('-');
  const anos = new Set([Number(anoAtual) - 3, Number(anoAtual) - 2, Number(anoAtual) - 1, Number(anoAtual), Number(anoAtual) + 1, Number(a)]);
  const mesSel = h('select', { class: 'form-select form-select-sm', style: 'width:auto', 'aria-label': 'Mês' }, MESES.map((n, i) => h('option', { value: String(i + 1).padStart(2, '0'), selected: String(i + 1).padStart(2, '0') === m }, n[0].toUpperCase() + n.slice(1))));
  const anoSel = h('select', { class: 'form-select form-select-sm', style: 'width:auto', 'aria-label': 'Ano' }, [...anos].sort().map((n) => h('option', { value: String(n), selected: String(n) === a }, String(n))));
  const mudou = () => aoMudar(`${anoSel.value}-${mesSel.value}`);
  mesSel.onchange = mudou; anoSel.onchange = mudou;
  return h('span', { class: 'd-inline-flex gap-1' }, mesSel, anoSel);
}

// ---------- aba Mês ----------
async function telaMes(f, ym) {
  const fid = f.pessoa.id;
  const d = await api(`/banco-horas/${fid}/mes/${ym}`);
  const r = d.resumo;
  const nav = h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-3 nao-imprime' },
    h('a', { class: 'btn btn-sm btn-outline-secondary', href: `#/bancohoras/${fid}/mes/${somaMes(ym, -1)}` }, icone('chevron-left')),
    seletorMes(ym, (novo) => { location.hash = `#/bancohoras/${fid}/mes/${novo}`; }, f.hoje.slice(0, 4)),
    h('a', { class: 'btn btn-sm btn-outline-secondary', href: `#/bancohoras/${fid}/mes/${somaMes(ym, 1)}` }, icone('chevron-right')),
    ym === f.hoje.slice(0, 7) ? null : h('a', { class: 'btn btn-sm btn-outline-primary', href: `#/bancohoras/${fid}/mes/${f.hoje.slice(0, 7)}` }, 'Mês atual'),
    h('div', { class: 'ms-auto d-flex gap-2 flex-wrap' },
      h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => ocorrenciaPeriodo(f, ym) }, icone('calendar-range'), ' Ocorrência em período'),
      h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: () => window.print() }, icone('printer'), ' Imprimir')));
  const conf = d.conferencia;
  const coordenador = pode('bancohoras', 3);
  const blocoConf = h('div', { class: `alert ${conf ? 'alert-success' : 'alert-secondary'} py-2 d-flex flex-wrap gap-2 align-items-center nao-imprime` },
    conf ? h('span', {}, icone('patch-check'), ` Mês conferido por ${conf.por || 'coordenação'} em ${dBR(conf.conferido_em)}${conf.observacao ? `: ${conf.observacao}` : ''}.`) : h('span', {}, coordenador ? 'Mês ainda não conferido pela coordenação.' : 'Aguardando a conferência da coordenação. Se você alterar algum dia depois, a conferência é reaberta.'),
    coordenador ? h('button', { class: `btn btn-sm ms-auto ${conf ? 'btn-outline-secondary' : 'btn-success'}`, onclick: tentar(async () => {
      if (conf) await api(`/banco-horas/${fid}/conferencia/${ym}`, { method: 'DELETE' });
      else { const o = window.prompt('Observação da conferência (opcional):', ''); if (o === null) return; await api(`/banco-horas/${fid}/conferencia/${ym}`, { method: 'PUT', body: { observacao: o } }); }
      reler();
    }) }, conf ? 'Reabrir conferência' : 'Marcar como conferido') : null);
  const CAL = { Feriado: 'info', 'Dia Abonado': 'info', Férias: 'primary', Recesso: 'warning', 'Dispensa da unidade': 'warning', 'Emenda de feriado': 'warning' };
  const linha = (x) => {
    const l = x.linha;
    const fimSemana = x.dow === 0 || (x.dow === 6 && !x.previsto_escala_min);
    const cls = ['Emenda de feriado', 'Recesso', 'Dispensa da unidade'].includes(x.evento?.tipo) && (!l || l.virtual) ? 'table-warning' : fimSemana && !l ? 'text-muted' : '';
    const sit = x.situacao;
    const marcas = l && !l.virtual ? [l.e1, l.s1, l.e2, l.s2].filter(Boolean).join(' → ') || l.marcas_txt || '' : '';
    return h('tr', { class: cls, role: 'button', onclick: () => editarDia(f, x, d), title: 'Clique para lançar ou corrigir o dia' },
      h('td', { class: 'text-nowrap' }, h('strong', {}, String(Number(x.data.slice(8)))), ` ${DOW[x.dow]}`),
      numero(x.previsto_escala_min ? hm(x.previsto_escala_min) : h('span', { class: 'text-muted' }, '—')),
      h('td', { class: 'small' }, marcas, l?.revisar ? h('span', { class: 'ms-1' }, selo('revisar', 'warning')) : null),
      h('td', {}, l ? h('span', {}, l.tipo, l.abonado ? h('small', { class: 'text-muted' }, ' (abonado)') : null) : x.evento ? selo(x.evento.tipo, CAL[x.evento.tipo]) : ''),
      numero(l ? saldoEl(l.saldo_min) : ''),
      numero(l ? hm(x.acumulado_min) : '', 'text-end text-muted'),
      h('td', { class: 'small' },
        l?.motivo || (x.evento && !l?.motivo ? x.evento.descricao : ''),
        l?.acordado_com ? h('div', { class: 'text-muted' }, `com ${l.acordado_com}`) : null,
        l?.par_data ? h('div', { class: 'text-muted' }, `troca com ${dBR(l.par_data)}`) : null,
        sit?.pendente ? h('div', {}, selo('justificar', 'warning')) : null,
        sit?.aviso === 'perto-limite' ? h('div', {}, selo(`perto do limite de ${d.regras.credito} min`, 'info')) : null,
        x.acima_extra ? h('div', {}, selo(`acima de ${hm(d.regras.extraMax)} extra com saldo negativo`, 'danger')) : null,
        x.diverge_rh ? h('div', {}, selo(`RH: ${hm(l.saldo_rh_min)}`, 'secondary')) : null));
  };
  return h('div', {},
    nav, blocoConf,
    h('div', { class: 'row g-2 mb-3' },
      cartao('Saldo do mês', hmSinal(r.saldo_mes_min), null, corSaldo(r.saldo_mes_min)),
      cartao(d.fechado ? 'Mês já fechado pelo RH' : 'Saldo ao fim do mês', d.fechado ? '—' : hmSinal(r.saldo_final_min), d.fechado ? 'conferir em Saldos do RH' : `começou em ${hmSinal(d.saldo_inicial_min)}`, d.fechado ? '' : corSaldo(r.saldo_final_min)),
      cartao('Horas trabalhadas', hm(r.trabalhado_min)),
      cartao('Dias a justificar', r.pendentes, r.revisar ? `${r.revisar} para revisar` : null, r.pendentes ? 'text-warning' : '')),
    h('div', { class: 'card card-body mb-3 small' },
      h('div', { class: 'fw-semibold mb-1' }, 'Carga do mês pelo contrato'),
      h('div', {}, `${r.dias_mes} dias, ${r.semanas} semanas no calendário. Pela escala: ${hm(r.contrato_min)} h`,
        r.feriados.n ? ` − feriados ${r.feriados.n} (${hm(r.feriados.min)})` : '', r.ferias.n ? ` − férias ${r.ferias.n} (${hm(r.ferias.min)})` : '',
        r.emendas.n ? ` − emendas, recessos e dispensas ${r.emendas.n} (${hm(r.emendas.min)})` : '', ` = ${hm(r.a_trabalhar_min)} h a trabalhar.`),
      r.emendas.n ? h('div', { class: 'text-warning-emphasis' }, icone('exclamation-triangle'), ` Emendas, recessos e dispensas: ${hm(r.emendas.min)} h ficam devendo e entram como débito no saldo (compensar no mês ou nos próximos).`) : null,
      r.trocas ? h('div', {}, `Trocas de horário: ${r.trocas} dia(s), líquido ${hmSinal(r.troca_liquida_min)}${r.troca_liquida_min ? ' (não se anulou: confira o outro dia da troca)' : ' (se anulam)'}.`) : null),
    h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle table-hover' },
      h('thead', {}, h('tr', {}, ['Dia', 'Previsto', 'Marcações', 'Tipo', 'Saldo', 'Acumulado', 'Motivo / avisos'].map((t, i) => h('th', { class: i === 1 || i === 4 || i === 5 ? 'text-end' : '' }, t)))),
      h('tbody', {}, d.dias.map(linha)))));
}

// Formulário de um dia (lançar, corrigir, excluir), com cálculo ao vivo
function editarDia(f, x, d) {
  const fid = f.pessoa.id, l = x.linha && !x.linha.virtual ? x.linha : null;
  const tipoInicial = l?.tipo || (x.evento && !l ? x.evento.tipo : 'Trabalho');
  const sel = h('select', { class: 'form-select', name: 'tipo' }, ['Trabalho', 'Hora extra acordada', 'Necessidade da unidade', 'Troca de horário', 'Compensação autorizada', 'Falta', 'Falta justificada', 'Atestado médico', 'Ocorrência natural', 'Férias', 'Feriado', 'Dia Abonado', 'Recesso', 'Dispensa da unidade', 'Emenda de feriado', 'Outro']
    .map((t) => h('option', { value: t, selected: t === tipoInicial }, t)));
  const hora = (n, rot) => h('label', { class: 'form-label d-block w-100' }, rot, h('input', { class: 'form-control', type: 'time', name: n, value: l?.[n] || '' }));
  const campo = (n, rot, v = '', extra = {}) => h('label', { class: 'form-label d-block w-100' }, rot, h('input', { class: 'form-control', name: n, value: v, ...extra }));
  const ajuste = campo('ajuste', 'Ajuste (h:mm, pode ser negativo)', l?.ajuste_min ? hm(l.ajuste_min) : '', { placeholder: 'ex.: -0:15' });
  const manual = campo('saldo_manual', 'Saldo do dia informado (h:mm)', l?.saldo_manual_min !== null && l?.saldo_manual_min !== undefined ? hm(l.saldo_manual_min) : '', { placeholder: 'só se for diferente do calculado' });
  const padraoAbona = ['Atestado médico', 'Férias', 'Feriado'].includes(tipoInicial) ? 1 : 0;
  const abonIni = l && Boolean(l.abonado) !== Boolean(padraoAbona) ? (l.abonado ? '1' : '0') : '';
  const abon = h('select', { class: 'form-select', name: 'abonado' }, [['', 'Padrão do tipo'], ['1', 'Sim (não gera débito)'], ['0', 'Não']].map(([v, t]) => h('option', { value: v, selected: v === abonIni }, t)));
  const motivo = campo('motivo', 'Motivo / justificativa', l?.motivo || '', { maxlength: 255, placeholder: 'ex.: Compensação / Necessidade Unidade / Turma TSC02' });
  const acordado = campo('acordado_com', 'Combinado com (coordenação)', l?.acordado_com || '', { maxlength: 120 });
  const par = h('label', { class: 'form-label d-block w-100' }, 'Outro dia da troca', h('input', { class: 'form-control', type: 'date', name: 'par_data', value: l?.par_data || '' }));
  const previa = h('div', { class: 'alert alert-secondary py-2 small' }, 'Calculando...');
  const form = h('form', {});
  const corpo = () => ({ tipo: sel.value, e1: form.e1.value, s1: form.s1.value, e2: form.e2.value, s2: form.s2.value, ajuste: ajuste.querySelector('input').value, saldo_manual: manual.querySelector('input').value, abonado: abon.value === '' ? null : abon.value === '1',
    motivo: motivo.querySelector('input').value, acordado_com: acordado.querySelector('input').value, par_data: par.querySelector('input').value });
  let vez = 0;
  const calcular = async () => {
    const minha = ++vez;
    try {
      const c = await api(`/banco-horas/${fid}/calcular/${x.data}`, { method: 'POST', body: corpo() });
      if (minha !== vez) return;
      const ref = c.referencia ? [c.referencia.e1, c.referencia.s1, c.referencia.e2, c.referencia.s2].filter(Boolean).join(' → ') : 'sem escala neste dia';
      previa.replaceChildren(h('div', {}, `Escala do RH: ${ref} (previsto ${hm(c.previsto)})`), h('div', {}, `Trabalhado ${hm(c.trabalhado)} · saldo do dia `, saldoEl(c.saldo), c.abonado ? ' (abonado)' : ''),
        c.ajustadas.length ? h('div', { class: 'text-muted' }, `Tolerância aplicada: ${c.ajustadas.map((a) => `${a.de}→${a.para}`).join(', ')}`) : null,
        c.situacao.pendente ? h('div', { class: 'text-warning-emphasis' }, icone('exclamation-triangle'), ' Esse saldo exige justificativa: preencha o motivo.') : null,
        c.situacao.aviso === 'perto-limite' ? h('div', { class: 'text-info-emphasis' }, `Crédito perto do limite de ${d.regras.credito} min por dia sem justificar.`) : null);
    } catch (e) { previa.textContent = e.message; }
  };
  const blocoSemTrabalho = ['Falta', 'Falta justificada', 'Atestado médico', 'Ocorrência natural', 'Férias', 'Feriado', 'Dia Abonado', 'Recesso', 'Dispensa da unidade', 'Emenda de feriado', 'Compensação autorizada'];
  const atualizarCampos = () => {
    const sem = blocoSemTrabalho.includes(sel.value);
    form.querySelectorAll('.marcas').forEach((e) => e.classList.toggle('d-none', sem));
    par.classList.toggle('d-none', sel.value !== 'Troca de horário');
    acordado.classList.toggle('d-none', !['Hora extra acordada', 'Necessidade da unidade', 'Troca de horário'].includes(sel.value));
  };
  let m;
  form.append(
    h('p', { class: 'small text-muted' }, `${DOW[x.dow]}, ${dBR(x.data)}${x.evento ? ` · ${x.evento.tipo}: ${x.evento.descricao}` : ''}`),
    h('label', { class: 'form-label d-block w-100' }, 'Tipo do dia', sel),
    h('div', { class: 'row g-2 marcas' }, [['e1', '1ª entrada'], ['s1', '1ª saída'], ['e2', '2ª entrada'], ['s2', '2ª saída']].map(([n, r]) => h('div', { class: 'col-6 col-md-3' }, hora(n, r)))),
    h('div', { class: 'form-text mb-2 marcas' }, 'Marque como no ponto. Dia de 8 h: entrada, saída para o intervalo, volta e saída. Dia de 4 h: só entrada e saída. Até 5 min de diferença da escala o sistema considera o horário da escala.'),
    h('div', { class: 'row g-2' }, h('div', { class: 'col-md-6' }, ajuste, h('button', { type: 'button', class: 'btn btn-sm btn-link p-0 mb-2', onclick: () => { ajuste.querySelector('input').value = '-0:15'; calcular(); } }, 'Descontar 15 min de intervalo (dia de 4 h)')), h('div', { class: 'col-md-6' }, manual)),
    h('div', { class: 'row g-2' }, h('div', { class: 'col-md-4' }, h('label', { class: 'form-label d-block w-100' }, 'Abonado', abon)), h('div', { class: 'col-md-8' }, motivo)),
    acordado, par, previa,
    h('div', { class: 'd-flex gap-2 justify-content-end' },
      l ? h('button', { type: 'button', class: 'btn btn-outline-danger me-auto', onclick: tentar(async () => { if (!window.confirm('Remover o lançamento deste dia?')) return; await api(`/banco-horas/${fid}/dia/${x.data}`, { method: 'DELETE' }); aviso('Lançamento removido.'); m.hide(); reler(); }) }, 'Remover') : null,
      h('button', { class: 'btn btn-primary' }, 'Salvar')));
  form.addEventListener('submit', tentar(async () => { const r = await api(`/banco-horas/${fid}/dia/${x.data}`, { method: 'PUT', body: corpo() }); aviso(`Dia salvo: saldo ${hmSinal(r.saldo_min)}.`); m.hide(); reler(); }));
  form.addEventListener('input', () => { clearTimeout(form._t); form._t = setTimeout(calcular, 250); });
  sel.addEventListener('change', () => { atualizarCampos(); calcular(); });
  m = modal(`Dia ${dBR(x.data)}`, form, { largo: true });
  atualizarCampos(); calcular();
}

function ocorrenciaPeriodo(f, ym) {
  const fid = f.pessoa.id;
  const tipo = h('select', { class: 'form-select' }, ['Atestado médico', 'Falta justificada', 'Falta', 'Ocorrência natural', 'Férias', 'Feriado', 'Dia Abonado', 'Recesso', 'Dispensa da unidade', 'Emenda de feriado'].map((t) => h('option', {}, t)));
  const de = h('input', { class: 'form-control', type: 'date', required: true, value: `${ym}-01` });
  const ate = h('input', { class: 'form-control', type: 'date', required: true, value: `${ym}-01` });
  const abon = h('select', { class: 'form-select' }, [['', 'Padrão do tipo'], ['1', 'Sim (não gera débito)'], ['0', 'Não (compensar depois)']].map(([v, t]) => h('option', { value: v }, t)));
  const motivo = h('input', { class: 'form-control', maxlength: 255, placeholder: 'ex.: Atestado de 3 dias; chuva/enchente; greve de transporte' });
  let m;
  const form = h('form', { onsubmit: tentar(async () => {
    const r = await api(`/banco-horas/${fid}/periodo`, { method: 'POST', body: { de: de.value, ate: ate.value, tipo: tipo.value, abonado: abon.value === '' ? null : abon.value === '1', motivo: motivo.value } });
    aviso(`${r.criados} dia(s) lançado(s)${r.ignorados ? `, ${r.ignorados} já tinham lançamento` : ''}.`); m.hide(); reler();
  }) },
  h('p', { class: 'small text-muted' }, 'Cria um lançamento para cada dia de escala do período (fins de semana e folgas ficam de fora). Dias que já têm lançamento não mudam.'),
  h('label', { class: 'form-label d-block' }, 'Tipo', tipo),
  h('div', { class: 'row g-2' }, h('div', { class: 'col-6' }, h('label', { class: 'form-label d-block' }, 'De', de)), h('div', { class: 'col-6' }, h('label', { class: 'form-label d-block' }, 'Até', ate))),
  h('label', { class: 'form-label d-block' }, 'Abonado pelo RH?', abon),
  h('label', { class: 'form-label d-block' }, 'Motivo', motivo),
  h('div', { class: 'text-end' }, h('button', { class: 'btn btn-primary' }, 'Lançar período')));
  m = modal('Ocorrência em período', form);
}

// ---------- aba Saldos do RH ----------
async function telaSaldos(f) {
  const fid = f.pessoa.id;
  const lista = await api(`/banco-horas/${fid}/saldos-rh`);
  const hojeYM = f.hoje.slice(0, 7);
  const comp = h('input', { class: 'form-control', type: 'month', required: true, value: somaMes(hojeYM, -2) });
  const saldo = h('input', { class: 'form-control', required: true, placeholder: 'ex.: 12:30 ou -4:00' });
  const obs = h('input', { class: 'form-control', maxlength: 255, placeholder: 'ex.: Intranet, consulta de 31/12' });
  return h('div', {},
    h('p', { class: 'small text-muted' }, 'O RH informa o saldo oficial na Intranet, sempre de meses atrás. Registre aqui o último fechamento: ele passa a ser a base do saldo estimado de hoje. A coluna "Diferença" compara a variação do RH com o que você lançou no mês.'),
    h('form', { class: 'row g-2 align-items-end mb-3 nao-imprime', onsubmit: tentar(async () => {
      if (lerHm(saldo.value) === null) throw new Error('Informe o saldo no formato h:mm (use - para negativo).');
      await api(`/banco-horas/${fid}/saldos-rh/${comp.value}`, { method: 'PUT', body: { saldo: saldo.value, observacao: obs.value } }); aviso('Saldo do RH registrado.'); reler();
    }) },
    h('div', { class: 'col-6 col-md-3' }, h('label', { class: 'form-label d-block' }, 'Mês de fechamento', comp)), h('div', { class: 'col-6 col-md-2' }, h('label', { class: 'form-label d-block' }, 'Saldo oficial', saldo)),
    h('div', { class: 'col-12 col-md-5' }, h('label', { class: 'form-label d-block' }, 'Observação', obs)), h('div', { class: 'col-12 col-md-2' }, h('button', { class: 'btn btn-primary w-100' }, 'Registrar'))),
    lista.length ? h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle' },
      h('thead', {}, h('tr', {}, ['Mês', 'Saldo do RH', 'Variação no RH', 'Meu lançamento no mês', 'Diferença', 'Observação', ''].map((t, i) => h('th', { class: i > 0 && i < 5 ? 'text-end' : '' }, t)))),
      h('tbody', {}, lista.map((x) => h('tr', {}, h('td', {}, nomeMes(x.competencia)), numero(saldoEl(x.saldo_min)), numero(x.rh_variacao_min === null ? '—' : hmSinal(x.rh_variacao_min)), numero(hmSinal(x.nosso_mes_min)),
        numero(x.diferenca_min === null ? '—' : x.diferenca_min === 0 ? selo('confere', 'success') : selo(hmSinal(x.diferenca_min), 'warning')), h('td', { class: 'small' }, x.observacao || ''),
        h('td', { class: 'text-end nao-imprime' }, h('button', { class: 'btn btn-sm btn-outline-danger', title: 'Remover', onclick: tentar(async () => { if (!window.confirm('Remover este saldo do RH?')) return; await api(`/banco-horas/${fid}/saldos-rh/${x.competencia}`, { method: 'DELETE' }); reler(); }) }, icone('trash'))))))))
      : h('p', { class: 'text-muted' }, 'Nenhum saldo do RH registrado.'));
}

// ---------- aba Escala do RH ----------
async function telaEscala(f) {
  const fid = f.pessoa.id;
  const NOMES = ['', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  const inp = (dia, k, v) => h('input', { class: 'form-control form-control-sm', type: 'time', 'aria-label': `${NOMES[dia]} ${k}`, value: v || '', 'data-dia': dia, 'data-k': k });
  const linhas = [1, 2, 3, 4, 5, 6].map((dia) => {
    const e = f.escala[dia] || {};
    return h('tr', {}, h('td', {}, NOMES[dia]), ['e1', 's1', 'e2', 's2'].map((k) => h('td', {}, inp(dia, k, e[k]))), h('td', { class: 'text-end', 'data-prev': dia }, ''));
  });
  const tabela = h('table', { class: 'table table-sm align-middle' }, h('thead', {}, h('tr', {}, ['Dia', '1ª entrada', '1ª saída', '2ª entrada', '2ª saída', 'Previsto'].map((t, i) => h('th', { class: i === 5 ? 'text-end' : '' }, t)))), h('tbody', {}, linhas));
  const minutos = (t) => { const m = /^(\d{2}):(\d{2})$/.exec(t); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const atualizar = () => {
    let total = 0;
    for (const dia of [1, 2, 3, 4, 5, 6]) {
      const v = (k) => minutos(tabela.querySelector(`[data-dia="${dia}"][data-k="${k}"]`).value);
      const a = v('e1'), b = v('s1'), c = v('e2'), d = v('s2');
      const p = (a !== null && b !== null && b > a ? b - a : 0) + (c !== null && d !== null && d > c ? d - c : 0);
      total += p;
      tabela.querySelector(`[data-prev="${dia}"]`).textContent = p ? hm(p) : '—';
    }
    semanal.textContent = `Total da semana: ${hm(total)} h (contrato: ${f.pessoa.ch_semanal ? `${f.pessoa.ch_semanal} h` : 'não informado'})`;
  };
  const semanal = h('div', { class: 'fw-semibold mb-2' });
  tabela.addEventListener('input', atualizar);
  const desde = h('input', { class: 'form-control form-control-sm', type: 'date', style: 'max-width:11rem', value: '' });
  const sugerir = () => {
    for (const dia of [1, 2, 3, 4, 5, 6]) for (const k of ['e1', 's1', 'e2', 's2']) tabela.querySelector(`[data-dia="${dia}"][data-k="${k}"]`).value = f.sugestao[dia]?.[k] || '';
    atualizar();
    aviso('Sugestão aplicada a partir da escala 5x2 da ficha do docente. Confira e salve.', 'info');
  };
  atualizar();
  return h('div', {},
    h('p', { class: 'small text-muted' }, 'Pontos de referência do RH por dia: dia completo = 13:30 a 17:30 e 18:30 a 22:26 (7h56); só noite = 18:30 a 22:26 (3h56). O RH calcula a noite até 22:26, e não 22:30. As marcações até 5 minutos desses horários valem o horário da escala.'),
    semanal,
    h('div', { class: 'table-responsive' }, tabela),
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center nao-imprime' },
      h('button', { class: 'btn btn-outline-secondary btn-sm', disabled: !Object.keys(f.sugestao).length, title: Object.keys(f.sugestao).length ? '' : 'A ficha do docente não tem a escala 5x2 cadastrada', onclick: sugerir }, icone('magic'), ' Sugerir pela escala 5x2 da ficha'),
      h('label', { class: 'small ms-auto' }, 'Recalcular lançamentos a partir de ', desde),
      h('button', { class: 'btn btn-primary', onclick: tentar(async () => {
        const dias = [1, 2, 3, 4, 5, 6].map((dia) => ({ dia, ...Object.fromEntries(['e1', 's1', 'e2', 's2'].map((k) => [k, tabela.querySelector(`[data-dia="${dia}"][data-k="${k}"]`).value || null])) }));
        const r = await api(`/banco-horas/${fid}/escala`, { method: 'PUT', body: { dias, recalcular_desde: desde.value || undefined } });
        aviso(`Escala salva${r.recalculados ? `; ${r.recalculados} dia(s) recalculado(s)` : ''}.`); reler();
      }) }, 'Salvar escala')));
}

// ---------- aba Compensações da pessoa ----------
async function telaCompensacoes(f) {
  const fid = f.pessoa.id;
  const COR = { Solicitada: 'warning', Autorizada: 'success', Recusada: 'danger', Realizada: 'primary', Cancelada: 'secondary' };
  const data = h('input', { class: 'form-control', type: 'date', required: true });
  const horas = h('input', { class: 'form-control', required: true, placeholder: 'ex.: 4:00' });
  const tipo = h('select', { class: 'form-select' }, [['Folga', 'Folga (usa meu saldo positivo)'], ['Horas a mais', 'Horas a mais (paga saldo negativo)']].map(([v, t]) => h('option', { value: v }, t)));
  const motivo = h('input', { class: 'form-control', maxlength: 255, placeholder: 'ex.: Compensar emendas do feriado' });
  const s = f.saldo.estimado_min;
  return h('div', {},
    h('p', { class: 'small text-muted' }, 'Saldo positivo: o docente pode pedir folga, mas isso mexe no cronograma de aulas. Saldo negativo: a coordenação pode pedir cobertura de aulas ou o docente vai pagando as horas. O sistema avisa quando o dia tem aulas do docente.'),
    h('div', { class: `alert ${s < 0 ? 'alert-danger' : 'alert-success'} py-2` }, `Saldo estimado hoje: ${hmSinal(s)} h. ${s < 0 ? 'Sugestão: horas a mais ou cobertura de aulas.' : 'Disponível para folgas.'}`),
    h('form', { class: 'row g-2 align-items-end mb-3 nao-imprime', onsubmit: tentar(async () => {
      if (lerHm(horas.value) === null) throw new Error('Informe as horas no formato h:mm.');
      const r = await api(`/banco-horas/${fid}/compensacoes`, { method: 'POST', body: { data: data.value, horas: horas.value, tipo: tipo.value, motivo: motivo.value } });
      aviso(r.impacto.aulas ? `Pedido registrado. Atenção: ${r.impacto.aulas} aula(s) nesse dia (${r.impacto.turmas.join(', ')}).` : 'Pedido registrado. Sem aulas nesse dia.', r.impacto.aulas ? 'warning' : 'success'); reler();
    }) },
    h('div', { class: 'col-6 col-md-2' }, h('label', { class: 'form-label d-block' }, 'Data', data)), h('div', { class: 'col-6 col-md-2' }, h('label', { class: 'form-label d-block' }, 'Horas', horas)),
    h('div', { class: 'col-12 col-md-3' }, h('label', { class: 'form-label d-block' }, 'Tipo', tipo)), h('div', { class: 'col-12 col-md-3' }, h('label', { class: 'form-label d-block' }, 'Motivo', motivo)),
    h('div', { class: 'col-12 col-md-2' }, h('button', { class: 'btn btn-primary w-100' }, 'Registrar pedido'))),
    f.compensacoes.length ? h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle' },
      h('thead', {}, h('tr', {}, ['Data', 'Horas', 'Tipo', 'Situação', 'Aulas no dia', 'Motivo / decisão'].map((t) => h('th', {}, t)))),
      h('tbody', {}, f.compensacoes.map((c) => h('tr', {}, h('td', {}, dBR(c.data)), h('td', {}, hm(c.minutos)), h('td', {}, c.tipo), h('td', {}, selo(c.situacao, COR[c.situacao])),
        h('td', {}, c.impacto ? (c.impacto.aulas ? selo(`${c.impacto.aulas}: ${c.impacto.turmas.join(', ')}`, 'warning') : 'nenhuma') : ''), h('td', { class: 'small' }, [c.motivo, c.decisao_obs].filter(Boolean).join(' · ')))))),
    pode('bancohoras', 3) ? h('a', { href: '#/bancohoras/compensacoes', class: 'small nao-imprime' }, 'Decidir pedidos (todos os docentes)') : null) : h('p', { class: 'text-muted' }, 'Nenhum pedido registrado.'));
}

// ---------- aba Cartas ----------
async function telaCartas(f, ym) {
  const fid = f.pessoa.id;
  const tipos = [['credito', 'Carta de crédito'], ['debito', 'Carta de débito'], ['compensacao', 'Carta de compensação']];
  const tipoSel = h('select', { class: 'form-select form-select-sm', style: 'max-width:15rem' }, tipos.map(([v, t]) => h('option', { value: v }, t)));
  const mes = h('input', { class: 'form-control form-control-sm', type: 'month', style: 'max-width:10rem', value: somaMes(f.hoje.slice(0, 7), 0) === ym ? somaMes(ym, -1) : ym });
  const area = h('div', {});
  const gerar = async () => {
    const c = await api(`/banco-horas/${fid}/carta?tipo=${tipoSel.value}&mes=${mes.value}`);
    const hoje = new Date();
    const cidade = h('input', { class: 'form-control form-control-sm d-inline-block nao-imprime', style: 'width:9rem', value: 'São Paulo' });
    const dt = h('input', { class: 'form-control form-control-sm d-inline-block nao-imprime', type: 'date', style: 'width:10rem', value: hoje.toISOString().slice(0, 10) });
    const cab = h('p', {});
    const extenso = () => { const [a, m, d] = dt.value.split('-'); return `${cidade.value}, ${d} de ${MESES[Number(m) - 1]} de ${a}`; };
    const atualizar = () => { cab.textContent = extenso(); };
    cidade.addEventListener('input', atualizar); dt.addEventListener('input', atualizar); atualizar();
    const frase = { credito: 'solicito que os créditos abaixo sejam lançados no meu banco de horas:', debito: 'solicito que as ausências abaixo relacionadas sejam lançadas a débito no meu banco de horas:',
      compensacao: 'solicito autorização para compensar as horas abaixo, conforme meu saldo no banco de horas:' }[c.tipo];
    const marcas = new Set(c.itens.map((_, i) => i));
    const lista = h('div', { class: 'mb-3', style: 'white-space:pre-wrap' });
    const pintarLista = () => { lista.textContent = c.itens.filter((_, i) => marcas.has(i)).map((x) => `${x.texto};`).join('\n'); };
    pintarLista();
    area.replaceChildren(
      h('div', { class: 'nao-imprime mb-2' },
        h('div', { class: 'small text-muted mb-2' }, `${c.itens.length} dia(s) em ${nomeMes(c.mes)}, total ${hm(c.total_min)} h. Desmarque os dias que não devem entrar na carta.${c.revisar_fora ? ` ${c.revisar_fora} dia(s) marcado(s) para revisar ficaram de fora: corrija-os na aba Mês.` : ''} Cidade e data podem ser editadas antes de imprimir.`),
        h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-2' }, cidade, dt, h('button', { class: 'btn btn-sm btn-primary ms-auto', onclick: () => window.print() }, icone('printer'), ' Imprimir / PDF')),
        c.itens.map((x, i) => h('div', { class: 'form-check' }, h('input', { class: 'form-check-input', type: 'checkbox', id: `ci${i}`, checked: true, onchange: (e) => { if (e.target.checked) marcas.add(i); else marcas.delete(i); pintarLista(); } }), h('label', { class: 'form-check-label', for: `ci${i}` }, x.texto)))),
      c.itens.length ? h('div', { class: 'carta card card-body', style: 'max-width:42rem' },
        cab, h('p', {}, 'À gerência do ', c.unidade || 'SENAC'),
        h('p', {}, `Eu, ${c.nome}${c.matricula ? `, ID ${c.matricula}` : ''}, funcionário (a) dessa unidade, ${frase}`),
        lista, h('p', { class: 'mt-4' }, 'Atenciosamente,'), h('p', { class: 'mt-5' }, '_____________________'), h('p', {}, 'Assinatura do funcionário'))
        : h('div', { class: 'alert alert-info' }, c.tipo === 'credito' ? `Nenhum dia com crédito acima do limite em ${nomeMes(c.mes)}.` : c.tipo === 'debito' ? `Nenhum dia com débito acima do limite em ${nomeMes(c.mes)}.` : `Nenhum pedido de compensação em ${nomeMes(c.mes)}.`));
  };
  const barra = h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-3 nao-imprime' }, tipoSel, mes, h('button', { class: 'btn btn-sm btn-outline-primary', onclick: tentar(gerar) }, 'Gerar carta'));
  const quem = h('div', { class: 'small text-muted nao-imprime mb-2' }, 'Crédito: dias com mais de 30 min a mais. Débito: dias com mais de 15 min a menos. Compensação: pedidos registrados na aba Compensações. As cartas seguem o modelo usado hoje no RH.');
  setTimeout(() => gerar().catch((e) => aviso(e.message, 'danger')), 0);
  return h('div', {}, barra, quem, area);
}

// ---------- aba Importar ponto ----------
function telaImportar(f) {
  const fid = f.pessoa.id;
  const texto = h('textarea', { class: 'form-control font-monospace', rows: 8, placeholder: 'Cole aqui o texto da Justificativa de Ponto...', 'aria-label': 'Texto da Justificativa de Ponto' });
  const saida = h('div', { class: 'mt-3' });
  const sobrescrever = h('input', { class: 'form-check-input', type: 'checkbox', id: 'imp_sob' });
  const rodar = async (gravar) => {
    if (!texto.value.trim()) throw new Error('Cole o texto da Justificativa de Ponto.');
    const r = await api(`/banco-horas/${fid}/importar`, { method: 'POST', body: { texto: texto.value, gravar, sobrescrever: sobrescrever.checked } });
    if (gravar) { aviso(`${r.novos} novo(s) e ${r.atualizados} atualizado(s).`); }
    saida.replaceChildren(
      h('div', { class: `alert ${gravar ? 'alert-success' : 'alert-info'} py-2` }, gravar ? 'Importado. ' : 'Prévia (nada foi gravado). ', `${r.total} dia(s): ${r.novos} novos, ${r.atualizados} atualizados, ${r.mantidos} mantidos (lançados à mão), ${r.revisar} para revisar.`),
      h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle small' },
        h('thead', {}, h('tr', {}, ['Dia', 'Marcações', 'Tipo', 'Saldo (sistema)', 'Saldo do RH', 'Ação', 'Observação'].map((t, i) => h('th', { class: i === 3 || i === 4 ? 'text-end' : '' }, t)))),
        h('tbody', {}, r.itens.map((x) => h('tr', { class: x.revisar ? 'table-warning' : '' }, h('td', { class: 'text-nowrap' }, `${dBR(x.data)} ${DOW[x.dow]}`), h('td', {}, x.marcas), h('td', {}, x.tipo, x.motivo ? h('div', { class: 'text-muted' }, x.motivo) : null),
          numero(saldoEl(x.saldo_min)), numero(x.saldo_rh_min === null ? '' : hmSinal(x.saldo_rh_min)), h('td', {}, x.acao), h('td', {}, x.obs || '')))))));
    if (gravar) setTimeout(reler, 1200);
  };
  return h('div', {},
    h('ol', { class: 'small text-muted' },
      h('li', {}, 'Abra a Justificativa de Ponto do mês (PDF) e selecione tudo (Ctrl+A), depois copie (Ctrl+C).'), h('li', {}, 'Cole aqui e clique em Ver prévia. O sistema lê marcações e saldo de cada dia e calcula pela escala do RH.'),
      h('li', {}, 'Dias em amarelo precisam de revisão (marcação ímpar ou diferença para o saldo do RH). Corrija depois na aba Mês.')),
    !Object.keys(f.escala).length ? h('div', { class: 'alert alert-warning py-2' }, 'Cadastre a escala do RH antes de importar, senão o previsto de cada dia fica zerado.') : null,
    texto,
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mt-2' },
      h('div', { class: 'form-check me-auto' }, sobrescrever, h('label', { class: 'form-check-label small', for: 'imp_sob' }, 'Substituir também os dias que lancei à mão')),
      h('button', { class: 'btn btn-outline-primary', onclick: tentar(() => rodar(false)) }, 'Ver prévia'),
      h('button', { class: 'btn btn-primary', onclick: tentar(() => rodar(true)) }, 'Importar')),
    saida);
}
