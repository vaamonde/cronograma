// Comunicação interna: sino de alertas (ao lado do nome), tela de Alertas, Mensagens (e-mail interno) e Chat.
// Alunos não têm acesso a nada daqui. Tudo é exibido como texto puro.
import { h, icone, api, tentar, aviso, modal } from './base.js';
import { ctx, pode } from './telas.js';

const COR = { danger: 'danger', warning: 'warning', info: 'info' };
const ICONE = { danger: 'exclamation-octagon-fill', warning: 'exclamation-triangle-fill', info: 'info-circle-fill' };
const quando = (s) => {
  if (!s) return '';
  const d = new Date(String(s).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return String(s);
  const hoje = new Date();
  const mesmoDia = d.toDateString() === hoje.toDateString();
  return mesmoDia ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};
const crachaNum = (n, cor = 'danger') => (n > 0 ? h('span', { class: `badge rounded-pill text-bg-${cor} ms-1` }, n > 99 ? '99+' : String(n)) : null);

// ---------- limpeza de temporizadores ao trocar de tela ----------
const timers = new Set();
export function limparTela() { timers.forEach((t) => clearInterval(t)); timers.clear(); }
const repetir = (fn, ms) => { const t = setInterval(() => { if (!document.hidden) fn(); }, ms); timers.add(t); return t; };

// ---------- Sino ----------
let sinoEl = null, resumoAtual = null, onResumo = [];
export const aoAtualizarResumo = (fn) => onResumo.push(fn);
export async function atualizarResumo() {
  try { resumoAtual = await api('/alertas/resumo', { passivo: true }); } catch { return null; }
  onResumo.forEach((fn) => fn(resumoAtual));
  return resumoAtual;
}
export function sino() {
  const algum = pode('alertas') || pode('mensagens') || pode('chat');
  if (!algum) return null;
  const marca = h('span', { class: 'sino-marca' });
  const botao = h('button', { class: 'btn btn-outline-light btn-sm sino position-relative', 'aria-label': 'Alertas e mensagens', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'data-bs-toggle': 'dropdown', 'data-bs-auto-close': 'outside' }, icone('bell-fill'), marca);
  const lista = h('div', { class: 'lista-sino' });
  const rodape = h('div', { class: 'd-flex flex-wrap gap-2 p-2 border-top small' });
  const painelEl = h('div', { class: 'dropdown-menu dropdown-menu-end painel-sino p-0' }, h('div', { class: 'px-3 py-2 border-bottom fw-semibold' }, 'Alertas'), lista, rodape);
  const desenhar = (r) => {
    if (!r) return;
    const n = r.alertas.nao_lidos, m = r.mensagens.nao_lidas, c = r.chat.nao_lidas;
    marca.replaceChildren(...[crachaNum(n + m + c, r.alertas.criticos ? 'danger' : 'warning')].filter(Boolean));
    botao.setAttribute('title', `${n} alerta(s), ${m} mensagem(ns), ${c} no chat`);
    lista.replaceChildren(...(r.recentes.length ? r.recentes.map(itemSino) : [h('p', { class: 'text-muted small p-3 mb-0' }, 'Nenhum alerta pendente.')]));
    rodape.replaceChildren(...[
      pode('alertas') ? h('a', { href: '#/alertas' }, 'Ver todos', crachaNum(n, 'secondary')) : null,
      pode('mensagens') ? h('a', { href: '#/mensagens' }, icone('envelope'), ' Mensagens', crachaNum(m)) : null,
      pode('chat') ? h('a', { href: '#/chat' }, icone('chat-dots'), ' Chat', crachaNum(c)) : null,
      pode('alertas') && n ? h('button', { class: 'btn btn-link btn-sm p-0 ms-auto', onclick: tentar(async () => { await api('/alertas/ler-todos', { method: 'POST' }); await atualizarResumo(); }) }, 'Marcar todos como lidos') : null].filter(Boolean));
  };
  const itemSino = (a) => h('div', { class: `item-alerta ${a.lido ? "lido" : ""} ${COR[a.nivel] || ""}` },
    h('a', { href: `#/${a.rota || 'alertas'}`, class: 'text-reset text-decoration-none d-block', onclick: tentar(async () => { if (!a.lido) { await api(`/alertas/${a.id}/lido`, { method: 'POST', body: { lido: true } }); atualizarResumo(); } }) },
      h('div', { class: 'fw-semibold small' }, a.fixado ? icone('pin-angle-fill') : null, a.fixado ? ' ' : '', a.titulo), h('div', { class: 'small text-muted' }, a.texto)),
    h('div', { class: 'd-flex gap-1 mt-1' },
      h('button', { class: 'btn btn-sm btn-outline-secondary py-0', title: a.fixado ? 'Desafixar' : 'Fixar', onclick: tentar(async () => { await api(`/alertas/${a.id}/fixar`, { method: 'POST', body: { fixado: !a.fixado } }); atualizarResumo(); }) }, icone(a.fixado ? 'pin-angle-fill' : 'pin-angle')),
      h('button', { class: 'btn btn-sm btn-outline-secondary py-0', title: a.lido ? 'Marcar como não lido' : 'Marcar como lido', onclick: tentar(async () => { await api(`/alertas/${a.id}/lido`, { method: 'POST', body: { lido: !a.lido } }); atualizarResumo(); }) }, icone(a.lido ? 'envelope' : 'envelope-open'))));
  sinoEl = h('div', { class: 'dropdown' }, botao, painelEl);
  onResumo = [desenhar];
  atualizarResumo();
  if (window.__sinoTimer) clearInterval(window.__sinoTimer);
  window.__sinoTimer = setInterval(() => { if (!document.hidden && ctx.eu) atualizarResumo(); }, 60000);
  return sinoEl;
}

// Ícones de Mensagens e Chat no topo, iguais ao do sino, com o número de não lidas
export function atalhosTopo() {
  const mk = (modulo, rota, ic, rotulo, pegar) => {
    if (!pode(modulo)) return null;
    const marca = h('span', { class: 'sino-marca' });
    const a = h('a', { href: `#/${rota}`, class: 'btn btn-outline-light btn-sm sino position-relative', 'aria-label': rotulo, title: rotulo }, icone(ic), marca);
    const desenhar = (r) => { if (!r) return; const n = pegar(r); marca.replaceChildren(...[crachaNum(n, 'danger')].filter(Boolean)); a.title = `${rotulo}: ${n} não lida(s)`; };
    aoAtualizarResumo(desenhar);
    desenhar(resumoAtual);
    return a;
  };
  return [mk('mensagens', 'mensagens', 'envelope-fill', 'Mensagens', (r) => r.mensagens.nao_lidas), mk('chat', 'chat', 'chat-dots-fill', 'Chat', (r) => r.chat.nao_lidas)].filter(Boolean);
}

// ---------- Tela de Alertas ----------
const FILTROS = [['ativos', 'Ativos'], ['nao_lidos', 'Não lidos'], ['fixados', 'Fixados'], ['resolvidos', 'Resolvidos']];
let filtroAlerta = 'ativos';
export async function alertas() {
  const area = h('div');
  const carregar = tentar(async () => {
    const lista = await api(`/alertas?filtro=${filtroAlerta}`, { passivo: true });
    area.replaceChildren(...(lista.length ? lista.map((a) => h('div', { class: `card mb-2 border-start border-4 border-${COR[a.nivel] || 'secondary'} ${a.lido ? 'opacity-75' : ''}` },
      h('div', { class: 'card-body py-2 d-flex flex-wrap gap-2 align-items-start' },
        h('div', { class: `text-${COR[a.nivel]} fs-5` }, icone(ICONE[a.nivel] || 'info-circle-fill')),
        h('div', { class: 'flex-grow-1', style: 'min-width:14rem' }, h('div', { class: a.lido ? '' : 'fw-semibold' }, a.fixado ? icone('pin-angle-fill') : null, a.fixado ? ' ' : '', a.titulo), h('div', { class: 'small' }, a.texto), h('div', { class: 'small text-muted' }, `${a.resolvido ? 'Resolvido · ' : ''}atualizado ${quando(a.atualizado_em)}`)),
        h('div', { class: 'd-flex gap-1' },
          a.rota ? h('a', { href: `#/${a.rota}`, class: 'btn btn-sm btn-outline-primary' }, 'Abrir') : null,
          h('button', { class: 'btn btn-sm btn-outline-secondary', 'aria-label': a.fixado ? 'Desafixar' : 'Fixar', title: a.fixado ? 'Desafixar' : 'Fixar', onclick: tentar(async () => { await api(`/alertas/${a.id}/fixar`, { method: 'POST', body: { fixado: !a.fixado } }); await carregar(); atualizarResumo(); }) }, icone(a.fixado ? 'pin-angle-fill' : 'pin-angle')),
          h('button', { class: 'btn btn-sm btn-outline-secondary', title: a.lido ? 'Marcar como não lido' : 'Marcar como lido', onclick: tentar(async () => { await api(`/alertas/${a.id}/lido`, { method: 'POST', body: { lido: !a.lido } }); await carregar(); atualizarResumo(); }) }, icone(a.lido ? 'envelope' : 'envelope-open'), a.lido ? ' Não lido' : ' Lido'))))) : [h('p', { class: 'text-muted' }, 'Nenhum alerta nesta lista.')]));
  });
  const abas = h('ul', { class: 'nav nav-pills mb-3' }, FILTROS.map(([k, t]) => h('li', { class: 'nav-item' }, h('button', { class: `nav-link ${k === filtroAlerta ? 'active' : ''}`, onclick: (e) => { filtroAlerta = k; abas.querySelectorAll('.nav-link').forEach((b) => b.classList.remove('active')); e.currentTarget.classList.add('active'); carregar(); } }, t))));
  carregar();
  repetir(carregar, 60000);
  return h('section', {},
    h('div', { class: 'd-flex flex-wrap justify-content-between align-items-center gap-2 mb-2' }, h('h1', { class: 'h4 mb-0' }, 'Alertas'),
      h('div', { class: 'd-flex gap-2' },
        pode('aulas', 3) ? h('button', { class: 'btn btn-outline-primary btn-sm', onclick: tentar(async () => { await api('/alertas/verificar', { method: 'POST' }); await carregar(); atualizarResumo(); aviso('Verificação concluída.'); }) }, icone('arrow-repeat'), ' Verificar agora') : null,
        h('button', { class: 'btn btn-outline-secondary btn-sm', onclick: tentar(async () => { await api('/alertas/ler-todos', { method: 'POST' }); await carregar(); atualizarResumo(); }) }, icone('check2-all'), ' Marcar todos como lidos'))),
    h('p', { class: 'text-muted small' }, pode('aulas', 3) ? 'A coordenação vê todos os alertas da unidade (conflitos, aulas sem docente ou sala, UC atrasada, evasão...). O sistema verifica a cada 5 minutos e os alertas somem sozinhos quando o problema é resolvido.' : 'Você vê os alertas que envolvem as suas aulas. O sistema verifica a cada 5 minutos.'),
    abas, area);
}

// ---------- Mensagens (e-mail interno) ----------
const caixaEstado = { caixa: 'entrada', q: '' };
export async function mensagens() {
  const contatos = await api('/mensagens/contatos');
  const lista = h('div', { class: 'list-group lista-msg' });
  const leitura = h('div', { class: 'card card-body leitura-msg' }, h('p', { class: 'text-muted mb-0' }, 'Selecione uma mensagem.'));
  let atual = null;
  const carregar = tentar(async () => {
    const itens = await api(`/mensagens?caixa=${caixaEstado.caixa}&q=${encodeURIComponent(caixaEstado.q)}`, { passivo: true });
    lista.replaceChildren(...(itens.length ? itens.map((m) => h('button', { type: 'button', class: `list-group-item list-group-item-action ${atual === m.id ? 'active' : ''}`, onclick: () => abrir(m.id) },
      h('div', { class: 'd-flex justify-content-between gap-2' }, h('span', { class: `text-truncate ${m.lida ? '' : 'fw-bold'}` }, m.fixada ? icone('pin-angle-fill') : null, m.fixada ? ' ' : '', caixaEstado.caixa === 'enviadas' ? `Para: ${m.destino_texto || ''}` : m.remetente), h('small', {}, quando(m.enviada_em))),
      h('div', { class: `small text-truncate ${m.lida ? '' : 'fw-semibold'}` }, m.assunto))) : [h('div', { class: 'list-group-item text-muted' }, 'Nenhuma mensagem.')]));
  });
  const abrir = (id) => tentar(async () => {
    atual = id;
    const m = await api(`/mensagens/${id}`);
    leitura.replaceChildren(...[
      h('h2', { class: 'h5' }, m.assunto),
      h('div', { class: 'small text-muted mb-2' }, `De ${m.remetente} · ${quando(m.enviada_em)}`, h('br'), `Para: ${m.para || ''}`),
      h('div', { class: 'pre border rounded p-2 mb-2 bg-body-tertiary' }, m.corpo),
      m.minha ? h('div', { class: 'small text-muted mb-2' }, `Lida por: ${m.destinatarios.filter((d) => d.lida).map((d) => d.nome).join(', ') || 'ninguém ainda'}`) : null,
      h('div', { class: 'd-flex flex-wrap gap-2' },
        h('button', { class: 'btn btn-sm btn-primary', onclick: () => escrever({ resposta: m }) }, icone('reply'), ' Responder'),
        !m.minha ? h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: tentar(async () => { await api(`/mensagens/${m.id}/fixar`, { method: 'POST', body: { fixada: !m.fixada } }); await abrir(m.id); }) }, icone('pin-angle'), m.fixada ? ' Desafixar' : ' Fixar') : null,
        !m.minha ? h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: tentar(async () => { await api(`/mensagens/${m.id}/lida`, { method: 'POST', body: { lida: false } }); atual = null; leitura.replaceChildren(h('p', { class: 'text-muted mb-0' }, 'Marcada como não lida.')); await carregar(); atualizarResumo(); }) }, icone('envelope'), ' Não lida') : null,
        h('button', { class: 'btn btn-sm btn-outline-danger', onclick: tentar(async () => { await api(`/mensagens/${m.id}`, { method: 'DELETE' }); atual = null; leitura.replaceChildren(h('p', { class: 'text-muted mb-0' }, 'Mensagem excluída da sua caixa.')); await carregar(); }) }, icone('trash'), ' Excluir')),
    ].filter(Boolean));
    await carregar();
    atualizarResumo();
  })();
  function escrever({ resposta = null } = {}) {
    const assunto = h('input', { class: 'form-control', maxlength: 150, required: true, value: resposta ? (resposta.assunto.startsWith('Re: ') ? resposta.assunto : `Re: ${resposta.assunto}`) : '' });
    const corpo = h('textarea', { class: 'form-control', rows: 7, maxlength: 5000, required: true });
    const marcados = new Set(), gruposSel = new Set();
    if (resposta && resposta.remetente_id) marcados.add(resposta.remetente_id);
    const filtro = h('input', { class: 'form-control form-control-sm mb-2', placeholder: 'Buscar pessoa...', 'aria-label': 'Buscar pessoa' });
    const pessoas = h('div', { class: 'caixa-pessoas' });
    const desenharPessoas = () => {
      const t = filtro.value.trim().toLowerCase();
      pessoas.replaceChildren(...contatos.usuarios.filter((u) => !t || u.nome.toLowerCase().includes(t)).map((u) => h('label', { class: 'form-check d-block' },
        h('input', { type: 'checkbox', class: 'form-check-input', checked: marcados.has(u.id), onchange: (e) => (e.target.checked ? marcados.add(u.id) : marcados.delete(u.id)) }), ` ${u.nome} `, h('small', { class: 'text-muted' }, u.perfil))));
    };
    filtro.addEventListener('input', desenharPessoas);
    desenharPessoas();
    const form = h('form', { onsubmit: tentar(async (ev) => {
      ev.preventDefault();
      const r = await api('/mensagens', { method: 'POST', body: { assunto: assunto.value, corpo: corpo.value, para_usuarios: [...marcados], para_grupos: [...gruposSel], resposta_a: resposta?.id || null } });
      m.hide();
      aviso(`Mensagem enviada a ${r.destinatarios} pessoa(s).`);
      caixaEstado.caixa = 'enviadas'; await tela.recarregarAbas(); await carregar();
    }) },
    h('div', { class: 'mb-2' }, h('div', { class: 'form-label mb-1' }, 'Grupos'), h('div', {}, contatos.grupos.map((g) => h('label', { class: 'form-check form-check-inline' },
      h('input', { type: 'checkbox', class: 'form-check-input', onchange: (e) => (e.target.checked ? gruposSel.add(g.id) : gruposSel.delete(g.id)) }), ` ${g.nome} `, h('small', { class: 'text-muted' }, `(${g.membros})`))))),
    h('div', { class: 'mb-2' }, h('div', { class: 'form-label mb-1' }, 'Pessoas'), filtro, pessoas),
    h('label', { class: 'd-block mb-2' }, 'Assunto', assunto), h('label', { class: 'd-block mb-3' }, 'Mensagem (somente texto)', corpo),
    h('div', { class: 'text-end' }, h('button', { class: 'btn btn-primary' }, icone('send'), ' Enviar')));
    const m = modal(resposta ? 'Responder' : 'Nova mensagem', form, { largo: true });
  }
  const abas = h('ul', { class: 'nav nav-pills mb-2' });
  const tela = {
    recarregarAbas: async () => {
      abas.replaceChildren(...[['entrada', 'Entrada'], ['enviadas', 'Enviadas'], ['fixadas', 'Fixadas']].map(([k, t]) => h('li', { class: 'nav-item' }, h('button', { class: `nav-link ${k === caixaEstado.caixa ? 'active' : ''}`, onclick: async () => { caixaEstado.caixa = k; atual = null; await tela.recarregarAbas(); await carregar(); } }, t))));
    },
  };
  await tela.recarregarAbas();
  await carregar();
  repetir(carregar, 60000);
  const busca = h('input', { class: 'form-control form-control-sm mb-2', type: 'search', placeholder: 'Buscar no assunto ou texto...', 'aria-label': 'Buscar mensagens', value: caixaEstado.q });
  let tb; busca.addEventListener('input', () => { clearTimeout(tb); tb = setTimeout(() => { caixaEstado.q = busca.value.trim(); carregar(); }, 300); });
  return h('section', {},
    h('div', { class: 'd-flex justify-content-between align-items-center mb-2' }, h('h1', { class: 'h4 mb-0' }, 'Mensagens internas'),
      pode('mensagens', 2) || true ? h('button', { class: 'btn btn-primary btn-sm', onclick: () => escrever() }, icone('pencil-square'), ' Nova mensagem') : null),
    h('p', { class: 'text-muted small' }, 'Correio interno entre colaboradores, por pessoa ou por grupo. Somente texto. Alunos não têm acesso.'),
    h('div', { class: 'row g-3' }, h('div', { class: 'col-lg-5' }, abas, busca, lista), h('div', { class: 'col-lg-7' }, leitura)));
}

// ---------- Chat ----------
let canalAtual = null;
export async function chat() {
  const contatos = await api('/mensagens/contatos').catch(() => ({ usuarios: [] }));
  const canaisEl = h('div', { class: 'list-group mb-2' });
  const msgsEl = h('div', { class: 'chat-area', role: 'log', 'aria-live': 'polite' });
  const titulo = h('div', { class: 'fw-semibold mb-2' }, 'Escolha uma conversa');
  const texto = h('input', { class: 'form-control', maxlength: 1000, placeholder: 'Mensagem (Enter envia)', 'aria-label': 'Mensagem', autocomplete: 'off' });
  const enviar = h('button', { class: 'btn btn-primary', 'aria-label': 'Enviar' }, icone('send-fill'));
  const painelMsg = h('div', { class: 'card card-body' }, titulo, msgsEl, h('form', { class: 'd-flex gap-2 mt-2', onsubmit: tentar(async (ev) => {
    ev.preventDefault();
    if (!canalAtual || !texto.value.trim()) return;
    const t = texto.value; texto.value = '';
    try { await api(`/chat/canais/${canalAtual}/mensagens`, { method: 'POST', body: { texto: t } }); } catch (e) { texto.value = t; throw e; }
    await buscar(true);
  }) }, texto, enviar));
  let ultimaId = 0, moderar = false, vez = 0;
  const bolha = (m) => h('div', { class: `bolha ${m.minha ? 'minha' : ''}`, 'data-id': m.id },
    h('div', { class: 'small text-muted' }, m.minha ? 'Você' : m.nome, ` · ${quando(m.criado_em)}`,
      (m.minha || moderar) ? h('button', { class: 'btn btn-link btn-sm p-0 ms-2 text-danger', title: 'Excluir', 'aria-label': 'Excluir mensagem', onclick: tentar(async () => { await api(`/chat/mensagens/${m.id}`, { method: 'DELETE' }); await buscar(false, true); }) }, icone('x-circle')) : null),
    h('div', { class: 'texto' }, m.texto));
  async function buscar(rolar = false, completo = false) {
    if (!canalAtual) return;
    const minha = ++vez, canal = canalAtual;
    const r = await api(`/chat/canais/${canal}/mensagens${completo || !ultimaId ? '' : `?depois=${ultimaId}`}`, { passivo: true });
    if (minha !== vez || canal !== canalAtual) return;
    moderar = r.pode_moderar;
    const proximoDoFim = msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 80;
    if (completo || !ultimaId) { msgsEl.replaceChildren(...r.mensagens.map(bolha)); } else if (r.mensagens.length) { msgsEl.append(...r.mensagens.map(bolha)); }
    if (r.mensagens.length) ultimaId = Math.max(ultimaId, ...r.mensagens.map((m) => m.id));
    if (!r.mensagens.length && !msgsEl.children.length) msgsEl.replaceChildren(h('p', { class: 'text-muted small' }, 'Nenhuma mensagem ainda. Diga olá!'));
    else msgsEl.querySelector('p.text-muted')?.remove();
    if (rolar || proximoDoFim || completo) msgsEl.scrollTop = msgsEl.scrollHeight;
    if (r.mensagens.length) { listarCanais(); atualizarResumo(); }
  }
  async function abrir(id, nome) {
    canalAtual = id; ultimaId = 0;
    titulo.textContent = nome;
    msgsEl.replaceChildren();
    await buscar(true, true);
    listarCanais();
    texto.focus();
  }
  async function listarCanais() {
    const canais = await api('/chat/canais', { passivo: true });
    canaisEl.replaceChildren(...canais.map((c) => h('button', { type: 'button', class: `list-group-item list-group-item-action d-flex justify-content-between align-items-center ${c.id === canalAtual ? 'active' : ''}`, onclick: tentar(() => abrir(c.id, c.nome)) },
      h('span', { class: 'text-truncate' }, icone(c.tipo === 'geral' ? 'megaphone' : c.tipo === 'grupo' ? 'people' : 'person'), ` ${c.nome}`), c.id !== canalAtual ? crachaNum(c.nao_lidas) : null)));
    if (!canalAtual && canais.length) abrir(canais[0].id, canais[0].nome);
  }
  const novo = h('select', { class: 'form-select form-select-sm', 'aria-label': 'Nova conversa', onchange: tentar(async (e) => {
    const id = Number(e.target.value); e.target.value = '';
    if (!id) return;
    const r = await api('/chat/direto', { method: 'POST', body: { usuario_id: id } });
    const nome = contatos.usuarios.find((u) => u.id === id)?.nome || 'Conversa';
    await listarCanais(); await abrir(r.id, nome);
  }) }, h('option', { value: '' }, '+ Conversa direta...'), contatos.usuarios.map((u) => h('option', { value: u.id }, u.nome)));
  canalAtual = null;
  await listarCanais();
  repetir(() => { buscar().catch(() => {}); listarCanais().catch(() => {}); }, 5000);
  return h('section', {},
    h('h1', { class: 'h4' }, 'Chat interno'),
    h('p', { class: 'text-muted small' }, 'Conversa geral da unidade, por grupo ou direta. A tela atualiza sozinha a cada poucos segundos. Alunos não têm acesso.'),
    h('div', { class: 'row g-3' }, h('div', { class: 'col-md-4 col-lg-3' }, canaisEl, novo), h('div', { class: 'col-md-8 col-lg-9' }, painelMsg)));
}
