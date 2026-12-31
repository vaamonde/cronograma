import { h, icone, api, tentar, aviso, modal, dataBR } from './base.js';
import { campos, ler, texto } from './form.js';
import { lista } from './lista.js';
import { ctx, pode } from './telas.js';
import { blocoFormacoes, blocoCarga } from './formacoes.js';
import { blocoEscala, blocoContratos } from './contratos.js';

const recarregar = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
const semFoto = () => h('i', { class: 'bi bi-person-circle fs-2 text-secondary', 'aria-hidden': 'true' });
const foto = (arq, classe) => (arq ? h('img', { src: `/arquivos/fotos/${arq}`, alt: 'Foto', class: classe }) : semFoto());

export async function equipe(filtro) {
  const e = ctx.eu.entidades.funcionarios;
  const minhas = filtro === 'minhas';
  const linhas = await api(`/funcionarios${minhas ? '?minhas=1' : ''}`);
  const cols = e.campos.filter((c) => c.lista).map((c) => ({ chave: c.nome, rotulo: c.rotulo, texto: (l) => texto(c, l[c.nome]) }));
  const i = cols.findIndex((c) => c.chave === 'ativo');
  cols.splice(i, 1, { chave: 'situacao', rotulo: 'Situação', texto: (l) => l.situacao,
    no: (l) => h('span', { class: `badge text-bg-${{ Ativo: 'success', Bloqueado: 'warning', Desativado: 'secondary' }[l.situacao]}` }, l.situacao) });
  cols.splice(2, 0, { chave: 'vinculo', rotulo: 'Vínculo', texto: (l) => l.vinculo, no: (l) => h('span', { class: `badge text-bg-${{ CLT: 'primary', PJ: 'info', PF: 'secondary' }[l.vinculo]}`, title: l.contrato_fim ? `Contrato até ${dataBR(l.contrato_fim)}` : '' }, l.vinculo) });
  cols.push({ chave: 'coordenador', rotulo: 'Coordenador', texto: (l) => l.coordenador || '' },
    { chave: 'apoios', rotulo: 'Apoios', texto: (l) => l.apoios || '' },
    { chave: 'cursos', rotulo: 'Cursos que leciona', texto: (l) => l.cursos || '' });
  cols[0].no = (l) => h('span', { class: 'd-inline-flex align-items-center gap-2' }, foto(l.foto, 'foto'), l.nome);
  return lista({ titulo: e.titulo, colunas: cols, linhas,
    novo: pode('funcionarios', 2) ? () => { window.location.hash = '#/funcionarios/novo'; } : null,
    extras: [h('a', { class: `btn ${minhas ? 'btn-primary' : 'btn-outline-primary'}`, href: minhas ? '#/funcionarios' : '#/funcionarios/minhas', title: 'Mostrar só a sua equipe: mesma área, quem tem você como coordenador direto ou apoio' }, icone('funnel'), ' Minha equipe')],
    abrir: (l) => { window.location.hash = `#/funcionarios/${l.id}`; } });
}

export function envioFoto(id, depois) {
  return h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'form-control form-control-sm', 'aria-label': 'Enviar foto',
    onchange: tentar(async (ev) => {
      const arquivo = ev.target.files[0];
      if (!arquivo) return;
      await api(`/funcionarios/${id}/foto`, { method: 'POST', arquivo });
      aviso('Foto atualizada.');
      depois();
    }) });
}

export function tabelaFerias(itens, { decidir, excluir }) {
  if (!itens.length) return h('p', { class: 'text-muted' }, 'Nenhum período cadastrado.');
  const cor = { Aprovada: 'success', Reprovada: 'danger', Solicitada: 'warning' };
  const acao = (rotulo, classe, fn) => h('button', { type: 'button', class: `btn btn-sm btn-outline-${classe} ms-1`, onclick: tentar(async () => { await fn(); recarregar(); }) }, rotulo);
  return h('table', { class: 'table table-sm cartoes' },
    h('thead', {}, h('tr', {}, ['Início', 'Fim', 'Situação', 'Observação', ''].map((t) => h('th', {}, t)))),
    h('tbody', {}, itens.map((f) => h('tr', {},
      h('td', { 'data-r': 'Início' }, dataBR(f.inicio)), h('td', { 'data-r': 'Fim' }, dataBR(f.fim)),
      h('td', { 'data-r': 'Situação' }, h('span', { class: `badge text-bg-${cor[f.situacao]}` }, f.situacao)),
      h('td', { 'data-r': 'Obs.' }, f.observacao || ''),
      h('td', { class: 'text-end' },
        decidir && f.situacao === 'Solicitada' ? [
          acao('Aprovar', 'success', () => api(`/ferias/${f.id}/decisao`, { method: 'PUT', body: { situacao: 'Aprovada' } })),
          acao('Reprovar', 'warning', () => api(`/ferias/${f.id}/decisao`, { method: 'PUT', body: { situacao: 'Reprovada' } }))] : null,
        excluir(f) ? acao('Excluir', 'danger', async () => { if (window.confirm('Excluir este período?')) await api(`/ferias/${f.id}`, { method: 'DELETE' }); }) : null)))));
}

export function formFerias(funcionarioId) {
  const form = h('form', { class: 'row g-2 align-items-end', onsubmit: tentar(async () => {
    const el = form.elements;
    await api('/ferias', { method: 'POST', body: { funcionario_id: funcionarioId, inicio: el.inicio.value, fim: el.fim.value, observacao: el.observacao.value } });
    aviso('Período registrado.'); recarregar();
  }) },
  h('label', { class: 'col-6 col-md-3' }, 'Início', h('input', { type: 'date', name: 'inicio', class: 'form-control', required: true })),
  h('label', { class: 'col-6 col-md-3' }, 'Fim', h('input', { type: 'date', name: 'fim', class: 'form-control', required: true })),
  h('label', { class: 'col-12 col-md-4' }, 'Observação', h('input', { name: 'observacao', class: 'form-control', maxlength: 255 })),
  h('div', { class: 'col-12 col-md-2' }, h('button', { class: 'btn btn-outline-primary w-100' }, 'Solicitar')));
  return form;
}

export async function funcionario(id) {
  const novo = id === 'novo';
  const e = ctx.eu.entidades.funcionarios;
  const f = novo ? { unidades: [ctx.eu.usuario.unidade_id], jornada: {}, grupos: [], ferias: [], ativo: 1 } : await api(`/funcionarios/${id}`);
  const unidades = await api('/publico/unidades');
  const verAcesso = pode('acessos', 2);
  const grupos = verAcesso ? await api('/grupos') : [];
  const cartao = (titulo, ...c) => h('div', { class: 'card card-body mb-3' }, h('h2', { class: 'h6 text-uppercase text-muted' }, titulo), c);
  const marcas = (nome, itens, marcados) => itens.map((i) => h('div', { class: 'form-check form-check-inline' },
    h('input', { type: 'checkbox', class: 'form-check-input', id: `${nome}${i.id}`, 'data-grupo': nome, value: i.id, checked: marcados.includes(i.id) }),
    h('label', { class: 'form-check-label', for: `${nome}${i.id}` }, i.nome)));
  const horarios = await api(`/unidades/${ctx.eu.usuario.unidade_id}/horarios`).then((r) => r.horarios).catch(() => null);
  const escala = blocoEscala(f, pode('funcionarios', 2), horarios);
  const pessoas = await api('/funcionarios').catch(() => []);
  const coordenadores = pessoas.filter((p) => p.perfil === 'Coordenador' && p.situacao === 'Ativo' && p.id !== f.id);
  const apoiosOpc = pessoas.filter((p) => p.perfil === 'Apoio' && p.situacao === 'Ativo' && p.id !== f.id);
  const apoiosMarcados = (f.apoios || []).map((a) => a.id);

  const form = h('form', { onsubmit: tentar(async () => {
    const el = form.elements;
    const marcados = (n) => [...form.querySelectorAll(`[data-grupo="${n}"]:checked`)].map((i) => Number(i.value));
    const body = { ...ler(form, e.campos), unidades: marcados('u') };
    if (el.coordenador_id) { body.coordenador_id = el.coordenador_id.value ? Number(el.coordenador_id.value) : null; body.apoios = marcados('ap'); }
    const esc = escala.ler();
    if (esc !== undefined) body.escala = esc;
    if (verAcesso) {
      body.login = el.login.value; body.grupos = marcados('g');
      if (el.senha.value) body.senha = el.senha.value;
      body.bloqueado = el.bloqueado.checked;
      if (el.todas_unidades) body.todas_unidades = el.todas_unidades.checked;
    }
    const r = await api(novo ? '/funcionarios' : `/funcionarios/${id}`, { method: novo ? 'POST' : 'PUT', body });
    aviso('Salvo.');
    if (novo) window.location.hash = `#/funcionarios/${r.id}`; else recarregar();
  }) },
  h('fieldset', { disabled: !pode('funcionarios', 2) },
    cartao('Dados cadastrais', campos(e.campos, f)),
    cartao('Coordenação e apoio',
      h('div', { class: 'row g-3' },
        h('label', { class: 'col-md-6' }, 'Coordenador direto',
          h('select', { name: 'coordenador_id', class: 'form-select' }, h('option', { value: '' }, '— não definido —'),
            coordenadores.map((c) => h('option', { value: c.id, selected: c.id === f.coordenador_id }, c.nome)))),
        h('div', { class: 'col-md-6' }, h('div', { class: 'mb-1' }, 'Apoios (um ou mais)'),
          apoiosOpc.length ? marcas('ap', apoiosOpc, apoiosMarcados) : h('small', { class: 'text-muted' }, 'Nenhum funcionário com perfil Apoio cadastrado.'))),
      h('p', { class: 'small text-muted mt-2 mb-0' }, 'O coordenador direto e os apoios enxergam este docente, as aulas e as turmas dele. Se nada for marcado, vale a regra por área.')),
    cartao('Escala semanal (5x2)', escala.no),
    cartao('Unidades em que atua', marcas('u', unidades, f.unidades)),
    verAcesso ? cartao('Acesso ao sistema', h('div', { class: 'row g-3' },
      h('label', { class: 'col-md-6' }, 'Login', h('input', { name: 'login', class: 'form-control', value: f.login || '', autocomplete: 'off', readonly: Boolean(f.sistema) })),
      h('label', { class: 'col-md-6' }, novo ? 'Senha provisória' : 'Nova senha provisória (opcional)', h('input', { name: 'senha', type: 'password', class: 'form-control', autocomplete: 'new-password', minlength: 10 }))),
      h('div', { class: 'mt-2' }, h('div', {}, 'Grupos de permissão:'), marcas('g', grupos, f.grupos || [])),
      h('div', { class: 'form-check form-switch mt-2' }, h('input', { type: 'checkbox', class: 'form-check-input', name: 'bloqueado', id: 'bq', checked: Boolean(f.bloqueado), disabled: f.id === ctx.eu.usuario.id }),
        h('label', { class: 'form-check-label', for: 'bq' }, 'Bloquear o acesso ao sistema (o cadastro continua na equipe)')),
      h('p', { class: 'small text-muted mb-0' }, 'Para quem saiu da instituição, desligue "Ativo" em Dados cadastrais.'),
      ctx.eu.usuario.todas_unidades && !f.sistema ? h('div', { class: 'form-check form-switch mt-2' }, h('input', { type: 'checkbox', class: 'form-check-input', name: 'todas_unidades', id: 'tu', checked: Boolean(f.todas_unidades) }), h('label', { class: 'form-check-label', for: 'tu' }, 'Administrador geral (todas as unidades)')) : null) : null,
    h('div', { class: 'd-flex justify-content-end gap-2 mb-3' },
      !novo && !f.sistema && pode('funcionarios', 3) ? h('button', { type: 'button', class: 'btn btn-outline-danger me-auto', onclick: tentar(async () => {
        if (!window.confirm('Excluir este funcionário e suas férias? Prefira desativar para manter o histórico.')) return;
        await api(`/funcionarios/${id}`, { method: 'DELETE' }); aviso('Excluído.'); window.location.hash = '#/funcionarios';
      }) }, icone('trash'), ' Excluir') : null,
      h('button', { class: 'btn btn-primary' }, 'Salvar'))));
  return h('section', {},
    h('a', { href: '#/funcionarios', class: 'nao-imprime' }, icone('arrow-left'), ' Voltar'),
    h('div', { class: 'd-flex align-items-center gap-3 my-3' }, foto(f.foto, 'foto-g'),
      h('div', {}, h('h1', { class: 'h4' }, novo ? 'Novo funcionário' : f.nome), !novo && pode('funcionarios', 2) ? envioFoto(f.id, recarregar) : h('small', { class: 'text-muted' }, novo ? 'Salve para enviar a foto.' : ''))),
    form,
    novo || !f.cursos?.length ? null : cartao('Cursos que leciona', h('ul', { class: 'mb-0' }, f.cursos.map((c) => h('li', {}, h('strong', {}, c.acronimo || c.nome), c.turmas ? ` — ${c.turmas}` : '')))),
    novo || !f.equipe?.length ? null : cartao('Minha equipe', h('table', { class: 'table table-sm cartoes mb-0' },
      h('thead', {}, h('tr', {}, ['Nome', 'Perfil', 'Papel', 'Cursos'].map((t) => h('th', {}, t)))),
      h('tbody', {}, f.equipe.map((m) => h('tr', {}, h('td', { 'data-r': 'Nome' }, h('a', { href: `#/funcionarios/${m.id}` }, m.nome)), h('td', { 'data-r': 'Perfil' }, m.perfil), h('td', { 'data-r': 'Papel' }, m.papel), h('td', { 'data-r': 'Cursos' }, m.cursos || '—')))))),
    novo ? null : await blocoFormacoes(f.id, { edita: pode('funcionarios', 2) || f.id === ctx.eu.usuario.id }),
    novo ? null : await blocoCarga(f.id).catch(() => null),
    novo ? null : blocoContratos(f, pode('funcionarios', 2), pode('funcionarios', 3)),
    novo ? null : cartao('Férias', tabelaFerias(f.ferias, { decidir: pode('funcionarios', 2), excluir: () => pode('funcionarios', 2) }), pode('funcionarios', 2) ? formFerias(f.id) : null));
}

export function grupoForm(g) {
  const modulos = ctx.eu.modulos;
  let m;
  const form = h('form', { onsubmit: tentar(async () => {
    const el = form.elements;
    const permissoes = Object.fromEntries(Object.keys(modulos).map((k) => [k, Number(el[`p_${k}`].value)]));
    await api(`/grupos${g ? `/${g.id}` : ''}`, { method: g ? 'PUT' : 'POST', body: { nome: el.nome.value, descricao: el.descricao.value, permissoes } });
    aviso('Grupo salvo.'); m.hide(); recarregar();
  }) },
  h('label', { class: 'd-block mb-2' }, 'Nome', h('input', { name: 'nome', class: 'form-control', required: true, value: g?.nome || '' })),
  h('label', { class: 'd-block mb-3' }, 'Descrição', h('input', { name: 'descricao', class: 'form-control', value: g?.descricao || '' })),
  g ? h('div', { class: 'mb-3' }, h('div', { class: 'fw-semibold mb-1' }, `Quem faz parte deste grupo (${g.usuarios ?? 0})`),
    g.membros?.length ? h('ul', { class: 'list-group list-group-flush border rounded', style: 'max-height:180px;overflow:auto' }, g.membros.map((u) => h('li', { class: 'list-group-item d-flex justify-content-between align-items-center gap-2 py-1' },
      h('a', { href: `#/funcionarios/${u.id}`, onclick: () => m.hide() }, u.nome), h('span', { class: 'small text-muted' }, [u.perfil, u.login, u.situacao !== 'Ativo' ? u.situacao : null].filter(Boolean).join(' · ')))))
      : h('div', { class: 'text-muted small' }, 'Nenhum usuário neste grupo.')) : null,
  Object.entries(modulos).map(([k, rotulo]) => h('label', { class: 'd-flex justify-content-between align-items-center gap-3 mb-2' }, rotulo,
    h('select', { name: `p_${k}`, class: 'form-select w-auto' }, ['Sem acesso', 'Consultar', 'Incluir e alterar', 'Controle total'].map((t, i) => h('option', { value: i, selected: (g?.permissoes[k] || 0) === i }, t))))),
  h('div', { class: 'd-flex justify-content-end gap-2 mt-3' },
    g && pode('acessos', 3) ? h('button', { type: 'button', class: 'btn btn-outline-danger me-auto', onclick: tentar(async () => {
      if (!window.confirm('Excluir o grupo?')) return;
      await api(`/grupos/${g.id}`, { method: 'DELETE' }); m.hide(); recarregar();
    }) }, 'Excluir') : null,
    h('button', { class: 'btn btn-primary' }, 'Salvar')));
  m = modal(g ? 'Editar grupo' : 'Novo grupo', form);
}

export async function grupos() {
  const dados = await api('/grupos');
  const admin = pode('acessos', 2) && ctx.eu.usuario.todas_unidades;
  return lista({ titulo: 'Grupos e Permissões', linhas: dados,
    colunas: [
      { chave: 'nome', rotulo: 'Grupo', texto: (l) => l.nome },
      { chave: 'descricao', rotulo: 'Descrição', texto: (l) => l.descricao || '' },
      { chave: 'usuarios', rotulo: 'Usuários', texto: (l) => String(l.usuarios ?? 0) },
      { chave: 'nome', rotulo: 'Módulos liberados', texto: (l) => String(Object.keys(l.permissoes).length) },
    ],
    novo: admin ? () => grupoForm() : null, abrir: admin ? grupoForm : null });
}
