// Reservas de espaços: pedido, aprovação do responsável e visto da coordenação.
import { h, icone, api, tentar, aviso, modal, dataBR } from './base.js';
import { pode } from './telas.js';
import { selo, dataHora } from './abas.js';

const COR = { Solicitada: 'warning', 'Aguardando visto': 'info', Aprovada: 'success', Recusada: 'danger', Realizada: 'primary', Cancelada: 'secondary' };
const COR_AVISO = { danger: 'danger', warning: 'warning', info: 'info' };
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const somarDias = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const rotulo = (txt, el, extra) => h('label', { class: `form-label mb-1 ${extra || ''}` }, txt, el);
const sel = (nome, itens, valor, vazio) => h('select', { class: 'form-select', name: nome }, vazio ? h('option', { value: '' }, vazio) : null,
  itens.map(([v, t]) => h('option', { value: v, selected: String(v) === String(valor ?? '') }, t)));

function listaAvisos(avisos) {
  if (!avisos?.length) return null;
  return h('div', { class: 'mb-3' }, avisos.map((a) => h('div', { class: `alert alert-${COR_AVISO[a.nivel] || 'info'} py-1 px-2 mb-1 small` }, a.texto)));
}

export async function reservas() {
  const f = { de: hojeISO(), ate: somarDias(hojeISO(), 60), status: '', sala_id: '', minhas: false, pendentes: false };
  const espacos = await api('/reservas/espacos');
  const corpo = h('div', { class: 'table-responsive' });
  const quadro = h('div', { class: 'mb-2' });

  async function carregar() {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) p.set(k, v === true ? '1' : v);
    const r = await api(`/reservas?${p}`);
    quadro.replaceChildren(h('small', { class: 'text-muted' }, `${r.length} pedido(s)`));
    corpo.replaceChildren(h('table', { class: 'table table-hover align-middle bg-white cartoes' },
      h('thead', {}, h('tr', {}, ['Data', 'Horário', 'Espaço', 'Evento', 'Solicitante', 'Situação', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, ...(r.length ? r.map((x) => h('tr', {},
        h('td', { 'data-r': 'Data' }, dataBR(x.data)),
        h('td', { 'data-r': 'Horário' }, `${x.hora_inicio} às ${x.hora_fim}`),
        h('td', { 'data-r': 'Espaço' }, x.sala),
        h('td', { 'data-r': 'Evento' }, x.titulo, x.turma ? h('small', { class: 'text-muted d-block' }, `Turma ${x.turma}`) : null),
        h('td', { 'data-r': 'Solicitante' }, x.solicitante || '-'),
        h('td', { 'data-r': 'Situação' }, selo(x.status, COR[x.status]), x.acoes.some((a) => ['aprovar', 'visto'].includes(a)) ? h('small', { class: 'd-block text-danger' }, 'Aguarda você') : null),
        h('td', { 'data-r': '', class: 'text-end' }, h('button', { class: 'btn btn-sm btn-outline-secondary', 'aria-label': `Abrir ${x.titulo}`, onclick: () => detalhe(x.id) }, icone('eye'))))) :
        [h('tr', {}, h('td', { colspan: 7, class: 'text-muted' }, 'Nenhum pedido neste filtro.'))]))));
  }
  const recarregar = tentar(async () => { await carregar(); });

  async function detalhe(id) {
    const r = await api(`/reservas/${id}`);
    const motivo = h('input', { class: 'form-control form-control-sm', placeholder: 'Motivo (obrigatório para recusar)', maxlength: 255 });
    const agir = (acao, texto, cor) => h('button', { class: `btn btn-${cor}`, onclick: tentar(async () => {
      const ok = await api(`/reservas/${id}/decisao`, { method: 'POST', body: { acao, motivo: motivo.value } });
      aviso(`Pedido: ${ok.status}.`); m.hide(); await carregar();
    }) }, texto);
    const botoes = [];
    if (r.acoes.includes('aprovar')) botoes.push(agir('aprovar', r.responsavel_espaco ? 'Aprovar (responsável)' : 'Aprovar', 'success'));
    if (r.acoes.includes('visto')) botoes.push(agir('visto', 'Dar o visto', 'success'));
    if (r.acoes.includes('realizada')) botoes.push(agir('realizada', 'Marcar como realizada', 'primary'));
    if (r.acoes.includes('recusar')) botoes.push(agir('recusar', 'Recusar', 'outline-danger'));
    if (r.acoes.includes('cancelar')) botoes.push(agir('cancelar', 'Cancelar pedido', 'outline-secondary'));
    if (r.acoes.includes('editar')) botoes.push(h('button', { class: 'btn btn-outline-primary', onclick: () => { m.hide(); formulario(r); } }, icone('pencil'), ' Alterar'));
    const linha = (t, v) => (v ? h('div', {}, h('strong', {}, `${t}: `), v) : null);
    const conteudo = h('div', {},
      h('div', { class: 'mb-2' }, selo(r.status, COR[r.status]), r.motivo ? h('span', { class: 'ms-2 small text-muted' }, r.motivo) : null),
      linha('Espaço', `${r.sala} - ${r.sala_nome}`), linha('Responsável pelo espaço', r.responsavel_espaco || 'não definido (vai direto ao visto da coordenação)'),
      linha('Data', `${dataBR(r.data)}, das ${r.hora_inicio} às ${r.hora_fim}`), linha('Solicitante', r.solicitante), linha('Turma', r.turma),
      linha('Finalidade', r.finalidade), linha('Participantes', r.participantes), linha('Recursos', r.recursos),
      r.equipamentos.length ? linha('Equipamentos', r.equipamentos.map((e) => `${e.tipo} ${e.patrimonio || ''}`.trim()).join('; ')) : null,
      linha('Aprovado por', r.aprovador ? `${r.aprovador} em ${dataHora(r.aprovado_em)}` : null), linha('Visto da coordenação', r.visto_por ? `${r.visto_por} em ${dataHora(r.visto_em)}` : null),
      h('div', { class: 'mt-3' }, listaAvisos(r.conflitos)),
      botoes.length ? h('div', { class: 'mt-3' }, motivo, h('div', { class: 'd-flex flex-wrap gap-2 mt-2' }, ...botoes)) : null,
      h('details', { class: 'mt-3' }, h('summary', {}, 'Histórico'), h('ul', { class: 'small mt-2' }, ...r.historico.map((x) => h('li', {}, `${dataHora(x.criado_em)} - ${x.usuario || 'sistema'}: ${x.acao}${x.detalhe ? ` (${x.detalhe})` : ''}`)))));
    const m = modal(`Reserva #${r.id}: ${r.titulo}`, conteudo, { largo: true });
  }

  async function formulario(r) {
    const [equips, turmas] = await Promise.all([api('/reservas/equipamentos'), api('/turmas').catch(() => [])]);
    const marcados = new Set((r?.equipamentos || []).map((e) => e.id));
    const erro = h('div', { class: 'alert alert-danger py-1 d-none' });
    const form = h('form', { class: 'row g-2', onsubmit: async (ev) => {
      ev.preventDefault(); erro.classList.add('d-none');
      const el = form.elements;
      const corpoPedido = { sala_id: el.sala_id.value, titulo: el.titulo.value, finalidade: el.finalidade.value, data: el.data.value, hora_inicio: el.hora_inicio.value, hora_fim: el.hora_fim.value,
        participantes: el.participantes.value, turma_id: el.turma_id.value || null, recursos: el.recursos.value, equipamentos: [...form.querySelectorAll('[name=equip]:checked')].map((c) => c.value) };
      try {
        const ok = await api(r ? `/reservas/${r.id}` : '/reservas', { method: r ? 'PUT' : 'POST', body: corpoPedido });
        const bloqueio = (ok.avisos || []).filter((a) => a.nivel === 'danger').length;
        aviso(bloqueio ? 'Pedido enviado, mas há conflito: veja os detalhes antes da aprovação.' : 'Pedido enviado para aprovação.', bloqueio ? 'warning' : 'success');
        m.hide(); await carregar();
      } catch (e) { erro.textContent = e.message; erro.classList.remove('d-none'); }
    } },
      h('div', { class: 'col-md-6' }, rotulo('Espaço *', sel('sala_id', espacos.map((s) => [s.id, `${s.acronimo} - ${s.nome}${s.responsavel ? ` (resp.: ${s.responsavel})` : ''}`]), r?.sala_id, 'Selecione...'))),
      h('div', { class: 'col-md-6' }, rotulo('Título do evento *', h('input', { class: 'form-control', name: 'titulo', maxlength: 160, required: true, value: r?.titulo || '' }))),
      h('div', { class: 'col-md-4' }, rotulo('Data *', h('input', { class: 'form-control', type: 'date', name: 'data', required: true, min: hojeISO(), value: r?.data || '' }))),
      h('div', { class: 'col-6 col-md-2' }, rotulo('Início *', h('input', { class: 'form-control', type: 'time', name: 'hora_inicio', required: true, value: r?.hora_inicio || '' }))),
      h('div', { class: 'col-6 col-md-2' }, rotulo('Fim *', h('input', { class: 'form-control', type: 'time', name: 'hora_fim', required: true, value: r?.hora_fim || '' }))),
      h('div', { class: 'col-md-4' }, rotulo('Participantes', h('input', { class: 'form-control', type: 'number', min: 0, max: 5000, name: 'participantes', value: r?.participantes ?? '' }))),
      h('div', { class: 'col-md-6' }, rotulo('Turma (opcional)', sel('turma_id', (Array.isArray(turmas) ? turmas : []).map((t) => [t.id, t.codigo]), r?.turma_id, '-'))),
      h('div', { class: 'col-md-6' }, rotulo('Recursos necessários', h('input', { class: 'form-control', name: 'recursos', maxlength: 500, value: r?.recursos || '' }))),
      h('div', { class: 'col-12' }, rotulo('Finalidade', h('textarea', { class: 'form-control', name: 'finalidade', rows: 2, maxlength: 500 }, r?.finalidade || ''))),
      equips.length ? h('div', { class: 'col-12' }, h('details', {}, h('summary', {}, 'Equipamentos do Inventário (opcional)'),
        h('div', { class: 'row row-cols-1 row-cols-md-2 g-1 mt-1', style: 'max-height:200px;overflow:auto' }, ...equips.map((e) => h('div', { class: 'col' }, h('label', { class: 'form-check small' },
          h('input', { class: 'form-check-input', type: 'checkbox', name: 'equip', value: e.id, checked: marcados.has(e.id) }), ` ${e.tipo} ${e.patrimonio || ''} ${e.modelo || ''}${e.sala ? ` - ${e.sala}` : ''}`)))))) : null,
      h('div', { class: 'col-12' }, erro),
      h('div', { class: 'col-12 text-end' }, h('button', { class: 'btn btn-primary' }, r ? 'Salvar alteração' : 'Enviar pedido')));
    const m = modal(r ? `Alterar pedido #${r.id}` : 'Nova solicitação de uso de espaço', form, { largo: true });
  }

  const cx = (nome, texto) => h('label', { class: 'form-check form-check-inline mb-0' }, h('input', { class: 'form-check-input', type: 'checkbox', checked: f[nome], onchange: (e) => { f[nome] = e.target.checked; recarregar(); } }), ` ${texto}`);
  const tela = h('section', {},
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-3' },
      h('h1', { class: 'h4 me-auto mb-0' }, 'Reservas de espaços'),
      pode('reservas', 2) ? h('button', { class: 'btn btn-primary', onclick: tentar(() => formulario(null)) }, icone('plus-lg'), ' Nova solicitação') : null),
    h('p', { class: 'text-muted small' }, 'Espaços de uso sob solicitação (Átrio, biblioteca, Lab Maker aberto...): o responsável pelo espaço aprova e a coordenação dá o visto. Aulas fixas continuam na Agenda.'),
    h('div', { class: 'row g-2 align-items-end mb-2 nao-imprime' },
      h('div', { class: 'col-6 col-md-2' }, rotulo('De', h('input', { class: 'form-control', type: 'date', value: f.de, onchange: (e) => { f.de = e.target.value; recarregar(); } }))),
      h('div', { class: 'col-6 col-md-2' }, rotulo('Até', h('input', { class: 'form-control', type: 'date', value: f.ate, onchange: (e) => { f.ate = e.target.value; recarregar(); } }))),
      h('div', { class: 'col-6 col-md-3' }, rotulo('Espaço', h('select', { class: 'form-select', onchange: (e) => { f.sala_id = e.target.value; recarregar(); } }, h('option', { value: '' }, 'Todos'), espacos.map((s) => h('option', { value: s.id }, s.acronimo))))),
      h('div', { class: 'col-6 col-md-2' }, rotulo('Situação', h('select', { class: 'form-select', onchange: (e) => { f.status = e.target.value; recarregar(); } }, h('option', { value: '' }, 'Todas'), Object.keys(COR).map((s) => h('option', { value: s }, s))))),
      h('div', { class: 'col-12 col-md-3' }, cx('minhas', 'Só os meus'), cx('pendentes', 'Aguardando minha ação'))),
    quadro, corpo);
  await carregar();
  return tela;
}
