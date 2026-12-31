// Reservas de espaços: pedido, aprovação do responsável e visto da coordenação.
import { h, icone, api, tentar, aviso, modal, dataBR } from './base.js';
import { pode } from './telas.js';
import { selo, dataHora } from './abas.js';

const COR = { Solicitada: 'warning', 'Aguardando visto': 'info', Aprovada: 'success', Recusada: 'danger', Realizada: 'primary', Cancelada: 'secondary' };
const COR_AVISO = { danger: 'danger', warning: 'warning', info: 'info' };
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const somarDias = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const rotulo = (txt, el, extra) => h('label', { class: `form-label d-block w-100 mb-1 ${extra || ''}` }, txt, el);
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
    const marcados = new Set((r?.equipamentos || []).map((e) => Number(e.id)));
    const erro = h('div', { class: 'alert alert-danger py-1 d-none' });
    // Seletor de equipamentos: busca, tipo e espaço; a seleção continua mesmo quando o filtro esconde o item
    const busca = h('input', { class: 'form-control form-control-sm', type: 'search', placeholder: 'Buscar por tipo, patrimônio ou modelo', 'aria-label': 'Buscar equipamento' });
    const tipos = [...new Set(equips.map((e) => e.tipo))].sort();
    const tipoSel = h('select', { class: 'form-select form-select-sm', 'aria-label': 'Filtrar por tipo' }, h('option', { value: '' }, 'Todos os tipos'), tipos.map((t) => h('option', { value: t }, t)));
    const soEspaco = h('input', { class: 'form-check-input', type: 'checkbox', id: 'so_espaco', checked: true });
    const listaEq = h('div', { class: 'list-group list-group-flush border rounded', style: 'max-height:220px;overflow:auto' });
    const resumoEq = h('div', { class: 'small text-muted' });
    const chips = h('div', { class: 'd-flex flex-wrap gap-1 mb-2' });
    const rotuloEq = (e) => `${e.tipo} ${e.patrimonio || ''} ${e.modelo || ''}`.replace(/\s+/g, ' ').trim();
    const desenharEq = () => {
      const sala = Number(form.elements.sala_id?.value) || 0;
      const txt = busca.value.trim().toLowerCase();
      const visiveis = equips.filter((e) => (!tipoSel.value || e.tipo === tipoSel.value)
        && (!soEspaco.checked || !sala || e.sala_id === sala)
        && (!txt || `${e.tipo} ${e.patrimonio || ''} ${e.modelo || ''} ${e.sala || ''}`.toLowerCase().includes(txt)));
      listaEq.replaceChildren(...(visiveis.length ? visiveis.slice(0, 150).map((e) => h('label', { class: 'list-group-item list-group-item-action py-1 small d-flex gap-2 align-items-center' },
        h('input', { class: 'form-check-input mt-0', type: 'checkbox', checked: marcados.has(Number(e.id)), onchange: (ev) => { if (ev.target.checked) marcados.add(Number(e.id)); else marcados.delete(Number(e.id)); desenharEq(); } }),
        h('span', { class: 'me-auto' }, rotuloEq(e)), e.sala ? h('span', { class: 'badge text-bg-light border' }, e.sala) : null))
        : [h('div', { class: 'list-group-item small text-muted' }, 'Nenhum equipamento com este filtro.')]));
      resumoEq.textContent = `${visiveis.length} equipamento(s) no filtro${visiveis.length > 150 ? ' (mostrando 150; refine a busca)' : ''} · ${marcados.size} selecionado(s)`;
      chips.replaceChildren(...equips.filter((e) => marcados.has(Number(e.id))).map((e) => h('span', { class: 'badge text-bg-primary d-inline-flex align-items-center gap-1' }, rotuloEq(e),
        h('button', { type: 'button', class: 'btn-close btn-close-white', style: 'font-size:.55rem', 'aria-label': `Remover ${rotuloEq(e)}`, onclick: () => { marcados.delete(Number(e.id)); desenharEq(); } }))));
    };
    for (const el of [busca, tipoSel, soEspaco]) el.addEventListener(el === busca ? 'input' : 'change', desenharEq);
    const bloco = (titulo, ...filhos) => h('fieldset', { class: 'col-12 border rounded p-3 mb-1' }, h('legend', { class: 'float-none w-auto px-2 fs-6 fw-semibold mb-2' }, titulo), h('div', { class: 'row g-2' }, ...filhos));
    const form = h('form', { class: 'row g-2', onsubmit: async (ev) => {
      ev.preventDefault(); erro.classList.add('d-none');
      const el = form.elements;
      const corpoPedido = { sala_id: el.sala_id.value, titulo: el.titulo.value, finalidade: el.finalidade.value, data: el.data.value, hora_inicio: el.hora_inicio.value, hora_fim: el.hora_fim.value,
        participantes: el.participantes.value, turma_id: el.turma_id.value || null, recursos: el.recursos.value, equipamentos: [...marcados] };
      try {
        const ok = await api(r ? `/reservas/${r.id}` : '/reservas', { method: r ? 'PUT' : 'POST', body: corpoPedido });
        const bloqueio = (ok.avisos || []).filter((a) => a.nivel === 'danger').length;
        aviso(bloqueio ? 'Pedido enviado, mas há conflito: veja os detalhes antes da aprovação.' : 'Pedido enviado para aprovação.', bloqueio ? 'warning' : 'success');
        m.hide(); await carregar();
      } catch (e) { erro.textContent = e.message; erro.classList.remove('d-none'); }
    } },
      bloco('1. Onde e quando',
        h('div', { class: 'col-12 col-lg-5' }, rotulo('Espaço *', sel('sala_id', espacos.map((s) => [s.id, `${s.acronimo} - ${s.nome}${s.responsavel ? ` (resp.: ${s.responsavel})` : ''}`]), r?.sala_id, 'Selecione...'))),
        h('div', { class: 'col-12 col-sm-6 col-lg-3' }, rotulo('Data *', h('input', { class: 'form-control', type: 'date', name: 'data', required: true, min: hojeISO(), value: r?.data || '' }))),
        h('div', { class: 'col-6 col-sm-3 col-lg-2' }, rotulo('Início *', h('input', { class: 'form-control', type: 'time', name: 'hora_inicio', required: true, value: r?.hora_inicio || '' }))),
        h('div', { class: 'col-6 col-sm-3 col-lg-2' }, rotulo('Fim *', h('input', { class: 'form-control', type: 'time', name: 'hora_fim', required: true, value: r?.hora_fim || '' })))),
      bloco('2. O evento',
        h('div', { class: 'col-md-8' }, rotulo('Título do evento *', h('input', { class: 'form-control', name: 'titulo', maxlength: 160, required: true, value: r?.titulo || '' }))),
        h('div', { class: 'col-6 col-md-2' }, rotulo('Participantes', h('input', { class: 'form-control', type: 'number', min: 0, max: 5000, name: 'participantes', value: r?.participantes ?? '' }))),
        h('div', { class: 'col-6 col-md-2' }, rotulo('Turma', sel('turma_id', (Array.isArray(turmas) ? turmas : []).map((t) => [t.id, t.codigo]), r?.turma_id, '-'))),
        h('div', { class: 'col-12' }, rotulo('Finalidade (para que será usado o espaço?)', h('textarea', { class: 'form-control', name: 'finalidade', rows: 3, maxlength: 500 }, r?.finalidade || '')))),
      bloco('3. Recursos necessários',
        h('div', { class: 'col-12' }, rotulo('Outros recursos (texto livre)', h('input', { class: 'form-control', name: 'recursos', maxlength: 500, placeholder: 'Ex.: microfone, extensão, 40 cadeiras, café', value: r?.recursos || '' }))),
        equips.length ? h('div', { class: 'col-12' }, h('div', { class: 'fw-semibold small mb-1' }, 'Equipamentos do Inventário (opcional)'),
          h('div', { class: 'row g-2 mb-2' }, h('div', { class: 'col-12 col-md-6' }, busca), h('div', { class: 'col-6 col-md-3' }, tipoSel),
            h('div', { class: 'col-6 col-md-3 d-flex align-items-center' }, h('div', { class: 'form-check mb-0' }, soEspaco, h('label', { class: 'form-check-label small', for: 'so_espaco' }, 'Só deste espaço')))),
          chips, listaEq, resumoEq) : null),
      h('div', { class: 'col-12' }, erro),
      h('div', { class: 'col-12 text-end' }, h('button', { class: 'btn btn-primary' }, r ? 'Salvar alteração' : 'Enviar pedido')));
    form.elements.sala_id.addEventListener('change', desenharEq);
    desenharEq();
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
