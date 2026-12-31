import { h, icone, api, tentar, aviso, dataBR, definirExpiracao, modal } from './base.js';
import { iniciarSessao, pararSessao, avisarSaida } from './sessao.js';
import { ctx, pode, cadastro, anos, feriados, documentos, ligarConsultas } from './telas.js';
import { campos, ler } from './form.js';
import { cursos } from './cursos.js';
import { turmas, afinidades, feedbacks } from './docencia.js';
import { alunos } from './alunos.js';
import { aulas } from './aulas.js';
import { reservas } from './reservas.js';
import { projetos } from './projetos.js';
import { painelCoordenador } from './painel-coordenador.js';
import { inventario } from './inventario.js';
import { estoque } from './estoque.js';
import { logs } from './logs.js';
import { listas } from './listas.js';
import { configuracoes } from './configuracoes.js';
import { relatorios, blocoDashboard } from './relatorios.js';
import { avisos, blocoAvisos } from './avisos.js';
import { bancoHoras } from './banco-horas.js';
import { sino, atalhosTopo, alertas, mensagens, chat, limparTela } from './comunicacao.js';
import { aplicarTema, aplicarMenu, botaoMenu, menuUsuario, temaDoUsuario, salvarPreferencia } from './preferencias.js';
import { calendario } from './calendario.js';
import { resolver, itensDoMenu, abrirGrupoDe, organizarMenu } from './menu-config.js';
import { equipe, funcionario, grupos, tabelaFerias, formFerias, envioFoto } from './equipe.js';

const app = document.getElementById('app');
const tema = (a = {}) => {
  document.documentElement.style.setProperty('--cor', a.cor_primaria || '#004587');
  document.documentElement.style.setProperty('--cor-fundo', a.cor_fundo || '#eef2f7');
};

// ---------- Login ----------
async function telaLogin() {
  ctx.eu = null;
  document.querySelectorAll('.modal, .modal-backdrop').forEach((x) => x.remove());
  document.body.classList.remove('modal-open');
  document.body.removeAttribute('style');
  const unidades = await api('/publico/unidades');
  const versao = await api('/publico/versao').catch(() => null);
  const marca = h('div', { class: 'text-center mb-3' });
  const links = h('div', { class: 'mt-3 d-flex flex-wrap gap-2 justify-content-center' });
  const fundo = h('main', { class: 'login' });
  const select = h('select', { name: 'unidade', class: 'form-select', required: true },
    unidades.map((u) => h('option', { value: u.id }, `${u.acronimo} - ${u.nome}`)));
  const lembrada = localStorageSeguro('unidade');
  if (unidades.some((u) => String(u.id) === lembrada)) select.value = lembrada;
  const personalizar = async () => {
    const a = select.value ? await api(`/publico/aparencia/${select.value}`) : { links: [] };
    tema(a);
    fundo.style.backgroundImage = a.fundo ? `url("/arquivos/publico/${a.fundo}")` : '';
    marca.replaceChildren(...[a.logo ? h('img', { src: `/arquivos/publico/${a.logo}`, alt: 'Logotipo', class: 'logo-login mb-2' }) : h('div', { class: 'display-5', style: 'color:var(--cor)' }, icone('calendar3')),
      h('h1', { class: 'h4 mb-0' }, a.titulo || 'Cronograma de Aulas'),
      h('p', { class: 'text-muted mb-0' }, a.subtitulo || 'Cursos Técnicos e Livres'),
      a.mensagem ? h('p', { class: 'small mt-2 mb-0 pre' }, a.mensagem) : null].filter(Boolean));
    links.replaceChildren(...(a.links || []).map((l) => h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer', class: 'btn btn-sm btn-outline-secondary' }, l.titulo)));
  };
  select.addEventListener('change', tentar(personalizar));
  const form = h('form', { onsubmit: tentar(async () => {
    const el = form.elements;
    await api('/publico/entrar', { method: 'POST', body: { usuario: el.usuario.value, senha: el.senha.value, unidade_id: select.value } });
    try { window.localStorage.setItem('unidade', select.value); } catch { /* sem armazenamento */ }
    await iniciar();
  }) },
  h('label', { class: 'd-block mb-2' }, 'Login ou e-mail', h('input', { name: 'usuario', class: 'form-control', required: true, autocomplete: 'username', autocapitalize: 'none' })),
  h('label', { class: 'd-block mb-2' }, 'Senha', h('input', { name: 'senha', type: 'password', class: 'form-control', required: true, autocomplete: 'current-password' })),
  unidades.length ? h('label', { class: 'd-block mb-3' }, 'Unidade', select)
    : h('p', { class: 'small text-muted' }, 'Primeiro acesso: entre com o usuário administrador para cadastrar a unidade.'),
  h('button', { class: 'btn btn-primary w-100' }, 'Entrar'));
  await personalizar();
  const creditos = h('footer', { class: 'text-center small text-muted mt-3 pt-3 border-top' },
    h('div', {}, 'Desenvolvimento: ', h('strong', {}, 'Robson Vaamonde'), ' · Projeto Bora para Prática'),
    h('div', { class: 'd-flex justify-content-center gap-3 mt-1' },
      h('a', { href: 'https://www.linkedin.com/in/robson-vaamonde-0b029028/', target: '_blank', rel: 'noopener noreferrer' }, icone('linkedin'), ' LinkedIn'),
      h('a', { href: 'https://github.com/vaamonde', target: '_blank', rel: 'noopener noreferrer' }, icone('github'), ' GitHub')),
    h('button', { type: 'button', class: 'btn btn-link btn-sm text-muted', onclick: direitosDeUso }, 'Direitos de uso e privacidade'),
    versao ? h('div', { class: 'small text-muted' }, `Versão ${versao.versao} · atualizado em ${quandoAtualizou(versao)}`) : null);
  fundo.append(h('div', { class: 'card shadow' }, h('div', { class: 'card-body p-4' }, marca, form, links, creditos)));
  app.replaceChildren(fundo);
}
function direitosDeUso() {
  modal('Direitos de uso e privacidade', h('div', {},
    h('p', {}, 'Sistema de Cronogramas de Aulas, desenvolvido por Robson Vaamonde (Projeto Bora para Prática). Software livre distribuído sob a licença MIT: é permitido usar, copiar, modificar e distribuir, mantendo o aviso de direitos autorais e sem garantias.'),
    h('p', {}, 'Proteção legal: Lei nº 9.609/1998 (programas de computador) e Lei nº 9.610/1998 (direitos autorais). Marcas e nomes de terceiros pertencem aos seus titulares.'),
    h('p', {}, 'Dados pessoais de funcionários e alunos são tratados conforme a LGPD (Lei nº 13.709/2018), apenas para a gestão acadêmica e com acesso por perfil. Cada consulta a dados de alunos é registrada. Dúvidas ou pedidos sobre seus dados: procure a coordenação da unidade.'),
    h('p', { class: 'small text-muted mb-0' }, 'Uso restrito a usuários autorizados. O acesso e as alterações são registrados em trilha de auditoria.')));
}
function localStorageSeguro(k) { try { return window.localStorage.getItem(k); } catch { return null; } }

// ---------- Painel ----------
async function painel() {
  const d = await api('/painel');
  const quadro = await blocoAvisos().catch((e) => { console.error(e); return null; });
  const grafico = pode('relatorios') ? await blocoDashboard().catch((e) => { console.error(e); return null; }) : null;
  return h('section', {},
    h('h1', { class: 'h4' }, `Olá, ${ctx.eu.usuario.nome.split(' ')[0]}`),
    quadro,
    grafico,
    h('div', { class: 'row g-3 mb-3' }, Object.entries(d.totais).map(([k, v]) => h('div', { class: 'col-6 col-lg-3' }, h('div', { class: 'card card-body h-100' }, h('div', { class: 'numero' }, v), h('div', { class: 'text-muted' }, k))))),
    d.blocos?.length ? h('div', { class: 'row g-3 mb-3' }, d.blocos.map((b) => h('div', { class: 'col-lg-6' }, h('div', { class: 'card card-body h-100' }, h('h2', { class: 'h6' }, icone(b.icone), ` ${b.titulo}`),
      b.itens.length ? h('div', { class: 'list-group list-group-flush' }, b.itens.map((i) => h('a', { href: `#/${i.rota}`, class: `list-group-item list-group-item-action px-0 ${i.nivel === 'warning' ? 'text-warning-emphasis' : ''}` }, i.texto))) : h('p', { class: 'text-muted mb-0' }, 'Nada por aqui.'))))) : null,
    h('div', { class: 'row g-3' },
      h('div', { class: 'col-lg-7' }, h('div', { class: 'card card-body' }, h('h2', { class: 'h6' }, icone('bell'), ' Alertas'),
        d.alertas.length ? d.alertas.map((a) => h('a', { href: `#/${a.rota}`, class: `alert alert-${a.nivel} py-2 mb-2 d-block text-decoration-none` }, a.texto)) : h('p', { class: 'text-muted mb-0' }, 'Nenhum alerta.'))),
      h('div', { class: 'col-lg-5' }, h('div', { class: 'card card-body' }, h('h2', { class: 'h6' }, icone('calendar-event'), ' Próximos dias sem aula'),
        d.proximos.length ? h('ul', { class: 'list-group list-group-flush' }, d.proximos.map((p) => h('li', { class: 'list-group-item px-0' }, h('strong', {}, dataBR(p.data)), ` ${p.descricao} `, h('small', { class: 'text-muted' }, `(${p.periodos.split(',').length === 4 ? 'dia todo' : p.periodos.replaceAll(',', ', ')})`)))) : h('p', { class: 'text-muted mb-0' }, 'Nada lançado.')))));
}

// ---------- Primeira unidade ----------
function primeiraUnidade() {
  const defs = ctx.eu.entidades.unidades.campos;
  const form = h('form', { class: 'card card-body', onsubmit: tentar(async () => {
    await api('/unidades', { method: 'POST', body: ler(form, defs) });
    aviso('Unidade cadastrada.');
    window.location.hash = '#/painel';
    await iniciar();
  }) },
  h('h1', { class: 'h5' }, 'Cadastre a primeira unidade'),
  campos(defs),
  h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-primary' }, 'Salvar e continuar')));
  ligarConsultas(form);
  return form;
}

// ---------- Meu perfil ----------
function formSenha(obrigatoria) {
  const form = h('form', { class: 'card card-body mb-3', style: 'max-width:32rem', onsubmit: tentar(async () => {
    const el = form.elements;
    if (el.nova.value !== el.confirma.value) throw new Error('A confirmação não confere.');
    await api('/eu/senha', { method: 'POST', body: { atual: el.atual.value, nova: el.nova.value } });
    aviso('Senha alterada.');
    await iniciar();
  }) },
  h('h2', { class: 'h6' }, obrigatoria ? 'Defina sua senha pessoal para continuar' : 'Alterar senha'),
  [['atual', 'Senha atual', 'current-password'], ['nova', 'Nova senha (mín. 10, com letras e números)', 'new-password'], ['confirma', 'Confirmar nova senha', 'new-password']]
    .map(([n, r, a]) => h('label', { class: 'mb-2' }, r, h('input', { name: n, type: 'password', class: 'form-control', required: true, autocomplete: a }))),
  h('button', { class: 'btn btn-primary mt-2' }, 'Alterar senha'));
  return form;
}
async function perfil() {
  const p = await api('/eu/perfil');
  const defs = ctx.eu.entidades.funcionarios.campos.filter((c) => ['email_pessoal', 'celular', 'telefone'].includes(c.nome));
  const contato = h('form', { class: 'card card-body mb-3', onsubmit: tentar(async () => {
    await api('/eu/perfil', { method: 'PUT', body: Object.fromEntries(defs.map((c) => [c.nome, contato.elements[c.nome].value])) });
    aviso('Contatos atualizados.');
  }) }, h('h2', { class: 'h6' }, 'Meus contatos'),
  h('div', { class: 'row g-2' }, defs.map((c) => h('label', { class: 'col-md-4' }, c.rotulo, h('input', { name: c.nome, class: 'form-control', value: p[c.nome] || '' })))),
  h('div', {}, h('button', { class: 'btn btn-primary mt-3' }, 'Salvar')));
  const emailAlertas = pode('alertas') ? h('div', { class: 'card card-body mb-3' }, h('h2', { class: 'h6' }, 'Alertas por e-mail'),
    h('div', { class: 'form-check form-switch' },
      h('input', { class: 'form-check-input', type: 'checkbox', id: 'alerta_email', checked: Boolean(ctx.eu.preferencias?.alerta_email), onchange: tentar(async (ev) => { await salvarPreferencia({ alerta_email: ev.target.checked }); aviso(ev.target.checked ? 'Você receberá o resumo dos alertas por e-mail.' : 'Você não receberá mais alertas por e-mail.'); }) }),
      h('label', { class: 'form-check-label', for: 'alerta_email' }, ' Receber por e-mail o resumo dos alertas importantes'), h('div', { class: 'form-text' }, `Enviado para o seu e-mail institucional${p.email ? ` (${p.email})` : ''}, só se a unidade tiver o envio de e-mail ativado.`))) : null;
  return h('section', {},
    h('h1', { class: 'h4' }, 'Meu perfil'),
    h('p', {}, `${p.nome} - ${p.perfil}${p.ch_semanal ? ` - ${p.ch_semanal}h semanais` : ''}`),
    h('label', { class: 'mb-3 d-block', style: 'max-width:22rem' }, 'Minha foto', envioFoto(ctx.eu.usuario.id, () => aviso('Foto salva.'))),
    contato, emailAlertas,
    h('div', { class: 'card card-body mb-3' }, h('h2', { class: 'h6' }, 'Minhas férias (sujeitas à aprovação da coordenação)'),
      tabelaFerias(p.ferias, { excluir: (f) => f.situacao === 'Solicitada' }), formFerias(ctx.eu.usuario.id)),
    formSenha(false));
}

// ---------- Aparência do login ----------
async function aparencia(unidadeSel) {
  const todas = await api('/publico/unidades');
  const unidades = ctx.eu.usuario.todas_unidades ? todas : todas.filter((u) => u.id === ctx.eu.usuario.unidade_id);
  const id = Number(unidadeSel) || ctx.eu.usuario.unidade_id;
  const a = await api(`/publico/aparencia/${id}`);
  const links = h('div');
  const linha = (l = {}) => {
    const el = h('div', { class: 'row g-2 mb-2', 'data-link': true },
      h('div', { class: 'col-md-4' }, h('input', { class: 'form-control', 'data-t': true, placeholder: 'Título', 'aria-label': 'Título do link', value: l.titulo || '' })),
      h('div', { class: 'col' }, h('input', { class: 'form-control', 'data-u': true, type: 'url', placeholder: 'https://...', 'aria-label': 'Endereço', value: l.url || '' })),
      h('div', { class: 'col-auto' }, h('button', { type: 'button', class: 'btn btn-outline-danger', 'aria-label': 'Remover link', onclick: () => el.remove() }, icone('x-lg'))));
    return el;
  };
  links.append(...a.links.map(linha));
  const txt = (nome, rotulo, max) => h('label', { class: 'd-block mb-2' }, rotulo, h('input', { name: nome, class: 'form-control', maxlength: max, value: a[nome] || '' }));
  const form = h('form', { class: 'card card-body mb-3', onsubmit: tentar(async () => {
    const el = form.elements;
    await api(`/aparencia/${id}`, { method: 'PUT', body: {
      titulo: el.titulo.value, subtitulo: el.subtitulo.value, mensagem: el.mensagem.value, cor_primaria: el.cor_primaria.value, cor_fundo: el.cor_fundo.value, tema_padrao: el.tema_padrao.value,
      links: [...links.querySelectorAll('[data-link]')].map((x) => ({ titulo: x.querySelector('[data-t]').value, url: x.querySelector('[data-u]').value })) } });
    aviso('Aparência salva.');
    if (id === ctx.eu.usuario.unidade_id) await iniciar();
  }) },
  txt('titulo', 'Título', 80), txt('subtitulo', 'Subtítulo', 160), txt('mensagem', 'Mensagem / avisos', 600),
  h('div', { class: 'd-flex gap-4 mb-3' },
    h('label', {}, 'Cor principal', h('input', { type: 'color', name: 'cor_primaria', class: 'form-control form-control-color', value: a.cor_primaria || '#004587' })),
    h('label', {}, 'Cor de fundo', h('input', { type: 'color', name: 'cor_fundo', class: 'form-control form-control-color', value: a.cor_fundo || '#eef2f7' }))),
  h('label', { class: 'd-block mb-3' }, 'Tema padrão da unidade', h('select', { name: 'tema_padrao', class: 'form-select' }, [['claro', 'Claro'], ['escuro', 'Escuro'], ['auto', 'Automático (igual ao aparelho)'], ['horario', 'Por horário (escuro das 18h às 6h)']].map(([v, t]) => h('option', { value: v, selected: (a.tema_padrao || 'claro') === v }, t))),
    h('span', { class: 'form-text' }, 'Vale para quem não escolheu um tema em seu perfil (menu no nome do usuário).')),
  h('h2', { class: 'h6' }, 'Links úteis (procedimentos, sistemas externos)'), links,
  h('div', {}, h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', onclick: () => links.append(linha()) }, icone('plus-lg'), ' Link')),
  h('div', { class: 'text-end' }, h('button', { class: 'btn btn-primary' }, 'Salvar')));
  const imagem = (qual, rotulo) => h('div', { class: 'col-md-6' }, h('div', { class: 'card card-body h-100' }, h('h2', { class: 'h6' }, rotulo),
    a[qual] ? h('img', { src: `/arquivos/publico/${a[qual]}`, alt: rotulo, class: 'logo-login align-self-start mb-2' }) : h('p', { class: 'text-muted' }, 'Sem imagem.'),
    h('input', { type: 'file', class: 'form-control', accept: 'image/png,image/jpeg,image/webp', 'aria-label': rotulo, onchange: tentar(async (ev) => {
      await api(`/aparencia/${id}/${qual}`, { method: 'POST', arquivo: ev.target.files[0] }); aviso('Imagem salva.'); rota();
    }) }),
    a[qual] ? h('button', { class: 'btn btn-sm btn-outline-danger mt-2 align-self-start', onclick: tentar(async () => { await api(`/aparencia/${id}/${qual}`, { method: 'DELETE' }); rota(); }) }, 'Remover') : null));
  return h('section', {},
    h('h1', { class: 'h4' }, 'Aparência do Login'),
    h('select', { class: 'form-select mb-3', 'aria-label': 'Unidade', onchange: (e) => { window.location.hash = `#/aparencia/${e.target.value}`; } },
      unidades.map((u) => h('option', { value: u.id, selected: u.id === id }, `${u.acronimo} - ${u.nome}`))),
    form, h('div', { class: 'row g-3' }, imagem('logo', 'Logotipo'), imagem('fundo', 'Imagem de fundo')));
}

// Data e hora da última execução do instalar.sh/atualizar.sh (se o arquivo não existir, só a data da versão)
const quandoAtualizou = (v) => (v.atualizado ? `${dataBR(v.atualizado.data)} ${v.atualizado.hora}` : dataBR(v.data));

// ---------- Navegação ----------
const MENU = [
  ['painel', 'Painel', 'speedometer2', null, painel],
  ['coordenador', 'Painel do coordenador', 'clipboard2-pulse', 'aulas', () => painelCoordenador(), 3],
  ['anos', 'Ano Letivo', 'calendar3', 'anos', anos],
  ['feriados', 'Feriados e Emendas', 'calendar-x', 'feriados', feriados],
  ['calendario', 'Calendário anual', 'calendar-range', 'anos', (x, y, z) => calendario(x, y, z)],
  ['unidades', 'Unidades', 'building', 'unidades', () => cadastro('unidades')],
  ['funcionarios', 'Docentes e Equipe', 'people', 'funcionarios', (x) => (x && x !== 'minhas' ? funcionario(x) : equipe(x))],
  ['cursos', 'Cursos e UCs', 'mortarboard', 'cursos', cursos],
  ['turmas', 'Turmas e Plano Coletivo', 'collection', 'turmas', turmas],
  ['alunos', 'Alunos', 'people-fill', 'alunos', (x, y) => alunos(x, y)],
  ['aulas', 'Aulas e Agenda', 'calendar-week', 'aulas', (x) => aulas(x)],
  ['reservas', 'Reservas de Espaços', 'calendar2-check', 'reservas', () => reservas()],
  ['parceiros', 'Parceiros', 'building-check', 'parceiros', () => cadastro('parceiros')],
  ['projetos', 'Projetos', 'kanban', 'gprojetos', (x) => projetos(x)],
  ['inventario', 'Inventário', 'pc-display', 'inventario', (x, y) => inventario(x, y)],
  ['estoque', 'Estoque de Materiais', 'box-seam', 'estoque', (x, y) => estoque(x, y)],
  ['relatorios', 'Relatórios', 'bar-chart-line', 'relatorios', (x) => relatorios(x)],
  ['logs', 'Logs de Auditoria', 'journal-check', 'logs', logs],
  ['alertas', 'Alertas', 'bell', 'alertas', alertas],
  ['avisos', 'Quadro de Avisos', 'megaphone', 'avisos', (x) => avisos(x)],
  ['bancohoras', 'Banco de Horas', 'hourglass-split', 'bancohoras', (x, y, z) => bancoHoras(x, y, z)],
  ['mensagens', 'Mensagens', 'envelope', 'mensagens', mensagens],
  ['chat', 'Chat', 'chat-dots', 'chat', chat],
  ['afinidades', 'Afinidades', 'diagram-3', 'afinidades', afinidades],
  ['feedbacks', 'Modelos de Feedback', 'chat-square-text', 'feedbacks', feedbacks],
  ['salas', 'Salas e Laboratórios', 'door-open', 'salas', () => cadastro('salas')],
  ['listas', 'Listas Personalizadas', 'list-check', 'listas', listas],
  ['configuracoes', 'Configurações', 'sliders', 'listas', configuracoes],
  ['grupos', 'Grupos e Permissões', 'shield-lock', 'acessos', grupos],
  ['aparencia', 'Aparência do Login', 'palette', 'aparencia', aparencia],
  ['documentos', 'Documentação', 'journal-text', null, documentos],
  ['perfil', 'Meu perfil', 'person-gear', null, perfil],
];
let conteudo, menu, vez = 0, pintarMenu = () => {}, ativa = 'painel';
function marcarAtivo() {
  menu.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.dataset.r === ativa));
  abrirGrupoDe(menu, ativa);
}

// "Última alteração: quem, data e hora" no canto superior direito de cada tela (auditoria e LGPD)
const quandoBR = (t) => (t ? `${String(t).slice(0, 10).split('-').reverse().join('/')} ${String(t).slice(11, 16)}` : '');
async function marcarUltimaAlteracao(tela, el, minha) {
  try {
    const r = await api(`/ultima-alteracao/${tela}`, { passivo: true });
    if (!r || minha !== vez || !el?.isConnected) return;
    const selo = h('small', { class: 'ultima-alteracao text-muted text-nowrap', title: 'Última criação, alteração ou exclusão registrada nesta tela (auditoria)' }, icone('clock-history'), ` Última alteração: ${r.nome} · ${quandoBR(r.quando)}`);
    const h1 = el.querySelector?.('h1');
    if (h1?.parentElement?.classList.contains('d-flex')) { h1.classList.remove('me-auto'); h1.after(h('span', { class: 'ms-auto me-2' }, selo)); } else el.prepend(h('div', { class: 'text-end mb-1' }, selo));
  } catch { /* sem a informação, a tela segue normal */ }
}

async function rota() {
  if (!ctx.eu || !conteudo) return;
  const [nome = 'painel', param, extra, extra2] = window.location.hash.replace(/^#\/?/, '').split('/');
  const item = MENU.find((m) => m[0] === nome && (!m[3] || pode(m[3], m[5] || 1))) || MENU[0];
  ativa = item[0];
  marcarAtivo();
  window.bootstrap.Offcanvas.getInstance(menu.parentElement)?.hide();
  const minha = ++vez;
  limparTela();
  try {
    try { ctx.eu.entidades = await api('/entidades'); } catch { /* mantém as listas já carregadas */ }
    const tela = await item[4](param, extra, extra2);
    if (minha === vez) { conteudo.replaceChildren(tela); marcarUltimaAlteracao(item[0], tela, minha); }
  } catch (e) { aviso(e.message, 'danger'); }
}

async function iniciar() {
  try { ctx.eu = await api('/eu'); } catch { return telaLogin(); }
  const u = ctx.eu.usuario;
  iniciarSessao(ctx.eu.sessao, encerrarSessao);
  tema(ctx.eu.aparencia);
  const sairAcao = tentar(async () => { pararSessao(); await api('/sair', { method: 'POST' }); avisarSaida(); window.location.hash = ''; await telaLogin(); });
  const sairSimples = h('button', { class: 'btn btn-sm btn-outline-light', onclick: sairAcao }, icone('box-arrow-right'), ' Sair');
  const sair = h('button', { class: 'btn btn-sm btn-outline-light d-none d-md-inline-flex', onclick: sairAcao }, icone('box-arrow-right'), ' Sair');
  aplicarTema(temaDoUsuario());
  aplicarMenu(ctx.eu.preferencias?.menu_oculto);
  if (u.trocar_senha) {
    conteudo = null;
    app.replaceChildren(h('header', { class: 'topo p-2 d-flex justify-content-between' }, h('span', {}, 'Primeiro acesso'), sairSimples), h('main', { class: 'p-3' }, formSenha(true)));
    return;
  }
  if (!u.unidade_id) {
    conteudo = null;
    app.replaceChildren(h('header', { class: 'topo p-2 d-flex justify-content-between' }, h('span', {}, 'Primeiro acesso'), sairSimples),
      h('main', { class: 'p-3 mx-auto', style: 'max-width:60rem' }, primeiraUnidade()));
    return;
  }
  menu = h('nav', { class: 'nav flex-column p-2 w-100' });
  const ver = await api('/publico/versao').catch(() => null);
  pintarMenu = () => {
    const visiveis = MENU.filter((m) => !m[3] || pode(m[3], m[5] || 1));
    const info = new Map(MENU.map((m) => [m[0], [m[1], m[2]]]));
    const entradas = resolver(ctx.eu.preferencias?.menu_layout, visiveis.map((m) => m[0]));
    menu.replaceChildren(...itensDoMenu(entradas, info),
      h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary mx-2 mt-3 align-self-start', onclick: () => organizarMenu(entradas, info, () => { pintarMenu(); marcarAtivo(); }) }, icone('layout-text-sidebar-reverse'), ' Organizar menu'),
      ver ? h('div', { class: 'small text-muted px-2 pt-3 mt-auto' }, `Versão ${ver.versao}`, h('br'), `Atualizado em ${quandoAtualizou(ver)}`, h('br'), `Último login: ${ctx.eu.usuario.login_anterior ? quandoBR(ctx.eu.usuario.login_anterior) : 'primeiro acesso'}`) : null);
  };
  pintarMenu();
  conteudo = h('main', { class: 'flex-grow-1 p-3', style: 'min-width:0' });
  app.replaceChildren(
    h('header', { class: 'topo topo-fixo px-3 d-flex align-items-center gap-2', style: 'height:56px' },
      h('button', { class: 'btn btn-outline-light btn-sm d-lg-none', 'data-bs-toggle': 'offcanvas', 'data-bs-target': '#lateral', 'aria-label': 'Menu' }, icone('list')),
      botaoMenu(),
      ctx.eu.aparencia.logo ? h('img', { src: `/arquivos/publico/${ctx.eu.aparencia.logo}`, alt: '', style: 'height:36px' }) : null,
      h('strong', { class: 'text-truncate' }, `Cronograma · ${u.unidade_acronimo}`),
      relogioTopo(ver),
      h('span', { class: 'me-auto' }),
      sino(), ...atalhosTopo(), menuUsuario(sairAcao), sair),
    h('div', { class: 'd-flex' },
      h('aside', { class: 'offcanvas-lg offcanvas-start menu', id: 'lateral', tabindex: '-1' }, menu), conteudo));
  await rota();
}

// Versão + relógio dinâmico (Data Hora) ao lado do título: útil para monitorar em tela cheia (F11)
function relogioTopo(ver) {
  const rel = h('span', { class: 'topo-relogio', title: 'Data e hora do navegador', 'aria-live': 'off' });
  const pintar = () => {
    const d = new Date();
    rel.textContent = `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour12: false })}`;
  };
  pintar();
  const t = setInterval(() => { if (!rel.isConnected) { clearInterval(t); return; } pintar(); }, 1000);
  return h('span', { class: 'topo-info d-flex align-items-center gap-2 small' },
    ver ? h('span', { class: 'badge text-bg-light', title: `Versão ${ver.versao}` }, `v${ver.versao}`) : null, rel);
}

definirExpiracao(() => { if (ctx.eu) { pararSessao(); telaLogin().then(() => aviso('Sua sessão expirou. Entre novamente.', 'warning')); } });
// Fim da sessão detectado no navegador (inatividade ou saída em outra aba)
const encerrarSessao = async (msg, voluntario) => {
  ctx.eu = null; // evita novo aviso de expiração ao chamar /sair
  try { await api('/sair', { method: 'POST' }); } catch { /* já expirada */ }
  window.location.hash = '';
  await telaLogin();
  if (!voluntario || msg) aviso(msg, 'warning');
};
window.addEventListener('hashchange', rota);
iniciar();
