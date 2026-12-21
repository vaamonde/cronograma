// Logs de auditoria: somente leitura. Cada pessoa vê o seu; a coordenação vê docentes e apoio; o administrador vê tudo.
// Só quem tem nível 3 em Logs marca registros (observação/alerta) e encaminha por mensagem interna; o conteúdo nunca muda.
import { h, icone, api, tentar, aviso, modal, exportarCSV } from './base.js';
import { pode } from './telas.js';
import { selo, reler, dataHora } from './abas.js';

const ROTULO_ACAO = { criar: 'Criou', alterar: 'Alterou', excluir: 'Excluiu', outro: 'Executou', acesso: 'Acesso', negado: 'Negado', consulta: 'Consulta' };
const COR_ACAO = { criar: 'success', alterar: 'primary', excluir: 'danger', outro: 'info', acesso: 'secondary', negado: 'warning', consulta: 'dark' };
const f = { de: '', ate: '', usuario_id: '', funcao: '', acao: '', q: '', marcados: '', pagina: 1 };
const LIMITE = 100;

export async function logs() {
  const qs = Object.entries({ ...f, limite: LIMITE }).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const [dados, op] = await Promise.all([api(`/logs?${qs}`), api('/logs/filtros')]);
  const admin = pode('logs', 3);
  const mudar = (k) => (e) => { f[k] = e.target.value; f.pagina = 1; reler(); };
  const sel = (rot, k, itens) => h('select', { class: 'form-select', 'aria-label': rot, onchange: mudar(k) }, h('option', { value: '' }, rot), itens.map(([v, t]) => h('option', { value: v, selected: String(v) === String(f[k]) }, t)));
  const paginas = Math.max(1, Math.ceil(dados.total / LIMITE));
  const escopo = dados.nivel === 3 ? 'todos os registros da unidade' : dados.nivel === 2 ? 'o seu log e o de docentes e equipe de apoio' : 'somente o seu log';
  const colunas = [{ rotulo: 'Data/hora', texto: (x) => dataHora(x.quando) }, { rotulo: 'Usuário', texto: (x) => x.usuario_nome || '' }, { rotulo: 'Ação', texto: (x) => ROTULO_ACAO[x.acao] || x.acao },
    { rotulo: 'Função', texto: (x) => x.funcao }, { rotulo: 'Descrição', texto: (x) => x.descricao || '' }, { rotulo: 'IP', texto: (x) => x.ip || '' },
    { rotulo: 'Marcas', texto: (x) => x.marcas.map((m) => `${m.tipo} de ${m.criado_nome}: ${m.texto}`).join(' | ') }];

  const marcar = (x) => {
    const form = h('form', { onsubmit: tentar(async (ev) => { ev.preventDefault(); const el = form.elements;
      await api(`/logs/${x.id}/marcas`, { method: 'POST', body: { tipo: el.tipo.value, texto: el.texto.value } }); m.hide(); aviso('Marca registrada.'); reler(); }) },
    h('p', { class: 'small text-muted' }, 'A marca fica junto do registro e não pode ser editada nem removida. O registro original não muda.'),
    h('label', { class: 'd-block mb-2' }, 'Tipo', h('select', { class: 'form-select', name: 'tipo' }, h('option', {}, 'Observação'), h('option', {}, 'Alerta'))),
    h('label', { class: 'd-block mb-3' }, 'Texto *', h('textarea', { class: 'form-control', name: 'texto', rows: 3, required: true, maxlength: 500 })),
    h('div', { class: 'text-end' }, h('button', { class: 'btn btn-primary' }, 'Registrar marca')));
    const m = modal(`Marcar registro #${x.id}`, form);
  };
  const encaminhar = async (x) => {
    const c = await api('/mensagens/contatos');
    const form = h('form', { onsubmit: tentar(async (ev) => { ev.preventDefault(); const el = form.elements;
      const pegar = (nome) => [...form.querySelectorAll(`input[name="${nome}"]:checked`)].map((o) => Number(o.value));
      await api(`/logs/${x.id}/encaminhar`, { method: 'POST', body: { texto: el.texto.value, para_usuarios: pegar('u'), para_grupos: pegar('g') } }); m.hide(); aviso('Encaminhado por mensagem interna.'); }) },
    h('p', { class: 'small text-muted' }, 'Os dados do registro vão no corpo da mensagem. Escolha os responsáveis:'),
    h('div', { class: 'row g-2 mb-2' },
      h('div', { class: 'col-md-6' }, h('strong', { class: 'small' }, 'Grupos'), h('div', { class: 'border rounded p-2 overflow-auto', style: 'max-height:10rem' }, c.grupos.map((g) => h('label', { class: 'd-block' }, h('input', { type: 'checkbox', name: 'g', value: g.id, class: 'form-check-input me-1' }), `${g.nome} (${g.membros})`)))),
      h('div', { class: 'col-md-6' }, h('strong', { class: 'small' }, 'Pessoas'), h('div', { class: 'border rounded p-2 overflow-auto', style: 'max-height:10rem' }, c.usuarios.map((u) => h('label', { class: 'd-block' }, h('input', { type: 'checkbox', name: 'u', value: u.id, class: 'form-check-input me-1' }), u.nome))))),
    h('label', { class: 'd-block mb-3' }, 'Observação (opcional)', h('textarea', { class: 'form-control', name: 'texto', rows: 2, maxlength: 1000 })),
    h('div', { class: 'text-end' }, h('button', { class: 'btn btn-primary' }, 'Enviar')));
    const m = modal(`Encaminhar registro #${x.id}`, form, { largo: true });
  };

  const linha = (x) => h('tr', { class: x.marcas.length ? 'table-warning' : '' },
    h('td', { 'data-r': 'Data/hora', class: 'text-nowrap' }, dataHora(x.quando)), h('td', { 'data-r': 'Usuário' }, x.usuario_nome || '-'),
    h('td', { 'data-r': 'Ação' }, selo(ROTULO_ACAO[x.acao] || x.acao, COR_ACAO[x.acao] || 'secondary')), h('td', { 'data-r': 'Função' }, x.funcao),
    h('td', { 'data-r': 'Descrição' }, x.descricao || '', x.marcas.map((mk) => h('div', { class: 'small mt-1' }, selo(mk.tipo, mk.tipo === 'Alerta' ? 'danger' : 'info'), ` ${mk.texto} `, h('span', { class: 'text-muted' }, `(${mk.criado_nome}, ${dataHora(mk.criado_em)})`)))),
    h('td', { 'data-r': 'IP', class: 'small text-muted' }, x.ip || ''),
    admin ? h('td', { 'data-r': '', class: 'text-end nao-imprime text-nowrap' },
      h('button', { class: 'btn btn-sm btn-outline-secondary me-1', title: 'Marcar com observação ou alerta', 'aria-label': 'Marcar', onclick: () => marcar(x) }, icone('flag')),
      h('button', { class: 'btn btn-sm btn-outline-secondary', title: 'Encaminhar por mensagem interna', 'aria-label': 'Encaminhar', onclick: tentar(() => encaminhar(x)) }, icone('send'))) : null);

  return h('section', {},
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-2' }, h('h1', { class: 'h4 me-auto mb-0' }, 'Logs de auditoria'),
      h('div', { class: 'nao-imprime d-flex gap-2' },
        h('button', { class: 'btn btn-outline-secondary', onclick: () => exportarCSV('logs', colunas, dados.itens) }, icone('filetype-csv'), ' CSV (esta página)'),
        h('button', { class: 'btn btn-outline-secondary', onclick: () => window.print() }, icone('printer'), ' Imprimir'))),
    h('div', { class: 'alert alert-secondary small py-2' }, icone('shield-check'), ` Registro somente leitura. Você vê: ${escopo}. Guardamos quem fez, quando e em qual função; para proteger dados pessoais (LGPD) gravamos só os nomes dos campos alterados, nunca o conteúdo. Consultar este log também fica registrado.`),
    h('div', { class: 'row g-2 mb-3 nao-imprime' },
      h('div', { class: 'col-6 col-md-2' }, h('input', { type: 'date', class: 'form-control', 'aria-label': 'De', value: f.de, onchange: mudar('de') })),
      h('div', { class: 'col-6 col-md-2' }, h('input', { type: 'date', class: 'form-control', 'aria-label': 'Até', value: f.ate, onchange: mudar('ate') })),
      op.usuarios.length > 1 || dados.nivel > 1 ? h('div', { class: 'col-6 col-md-2' }, sel('Todos os usuários', 'usuario_id', op.usuarios.map((u) => [u.id, u.nome]))) : null,
      h('div', { class: 'col-6 col-md-2' }, sel('Todas as funções', 'funcao', op.funcoes.map((x) => [x, x]))),
      h('div', { class: 'col-6 col-md-2' }, sel('Todas as ações', 'acao', op.acoes.map((x) => [x, ROTULO_ACAO[x] || x]))),
      h('div', { class: 'col-6 col-md-2' }, h('input', { type: 'search', class: 'form-control', 'aria-label': 'Pesquisar', placeholder: 'Pesquisar...', value: f.q, onchange: mudar('q') })),
      h('div', { class: 'col-12' }, h('label', { class: 'form-check' }, h('input', { type: 'checkbox', class: 'form-check-input', checked: f.marcados === '1', onchange: (e) => { f.marcados = e.target.checked ? '1' : ''; f.pagina = 1; reler(); } }), ' Só registros marcados'))),
    h('small', { class: 'text-muted' }, `${dados.total} registro(s) · página ${dados.pagina} de ${paginas}`),
    h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm table-hover align-middle bg-white cartoes' },
      h('thead', {}, h('tr', {}, ['Data/hora', 'Usuário', 'Ação', 'Função', 'Descrição', 'IP'].map((x) => h('th', {}, x)), admin ? h('th') : null)),
      h('tbody', {}, dados.itens.length ? dados.itens.map(linha) : [h('tr', {}, h('td', { colspan: 7, class: 'text-muted' }, 'Nenhum registro.'))]))),
    h('div', { class: 'd-flex justify-content-between nao-imprime' },
      h('button', { class: 'btn btn-outline-secondary', disabled: f.pagina <= 1, onclick: () => { f.pagina -= 1; reler(); } }, icone('chevron-left'), ' Mais recentes'),
      h('button', { class: 'btn btn-outline-secondary', disabled: f.pagina >= paginas, onclick: () => { f.pagina += 1; reler(); } }, 'Mais antigos ', icone('chevron-right'))));
}
