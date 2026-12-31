// Alunos da turma (carômetro e situação por UC). Alunos não acessam o sistema.
import { h, icone, api, tentar, aviso, modal, dataBR, exportarCSV } from './base.js';
import { campos } from './form.js';
import { ctx, pode } from './telas.js';
import { editor, recarregar } from './cursos.js';

const ent = (n) => ctx.eu.entidades[n];
const COR = { Ativo: 'success', 'Fila de espera': 'info', Desistente: 'danger', Cancelado: 'danger', Transferido: 'warning', Trancado: 'warning', 'Concluído': 'primary' };
const selo = (t, cor = 'secondary') => h('span', { class: `badge text-bg-${cor}` }, t);
const SAIDAS = ['Desistente', 'Cancelado', 'Transferido', 'Trancado'];
const apelido = (a) => a.nome_social || a.nome;
const iniciais = (a) => apelido(a).split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

export async function alunos(turmaId, alunoId) {
  return turmaId ? telaTurma(Number(turmaId), alunoId) : escolherTurma();
}

// ---------- escolha da turma + busca ----------
async function escolherTurma() {
  const turmas = await api('/turmas');
  const resultado = h('div', { class: 'list-group mb-3' });
  let espera;
  const busca = h('input', { type: 'search', class: 'form-control', placeholder: 'Buscar aluno por nome, ID-SS ou e-mail...', 'aria-label': 'Buscar aluno', oninput: (e) => {
    clearTimeout(espera);
    espera = setTimeout(tentar(async () => {
      const t = e.target.value.trim();
      if (t.length < 2) return resultado.replaceChildren();
      const r = await api(`/alunos/busca?q=${encodeURIComponent(t)}`);
      resultado.replaceChildren(...(r.length ? r.map((a) => h('a', { class: 'list-group-item list-group-item-action d-flex justify-content-between', href: `#/alunos/${a.turma_id}/${a.id}` },
        h('span', {}, apelido(a), a.id_ss ? h('small', { class: 'text-muted ms-2' }, `ID-SS ${a.id_ss}`) : null), h('span', {}, a.turma, ' ', selo(a.situacao, COR[a.situacao])))) : [h('div', { class: 'list-group-item text-muted' }, 'Nenhum aluno encontrado.')]));
    }), 300);
  } });
  return h('section', {},
    h('h1', { class: 'h4' }, `Alunos - ${ctx.eu.usuario.unidade_acronimo}`),
    h('p', { class: 'text-muted' }, 'Escolha a turma para ver o carômetro e a situação dos alunos em cada UC.'),
    busca, h('div', { class: 'mt-2' }, resultado),
    h('div', { class: 'row g-3' }, turmas.length ? turmas.map((t) => h('div', { class: 'col-12 col-md-6 col-xl-4' },
      h('a', { href: `#/alunos/${t.id}`, class: 'card card-body text-decoration-none h-100' },
        h('div', { class: 'd-flex justify-content-between' }, h('strong', {}, t.codigo), selo(t.situacao)),
        h('div', { class: 'text-muted small' }, `${t.curso_acronimo} - ${t.curso_nome} · ${t.periodo}`),
        h('div', { class: 'mt-2' }, icone('people'), ` ${t.alunos_ativos} ativo(s)${t.qtd_alunos_inicio ? ` de ${t.qtd_alunos_inicio} no início` : ''}`)))) : [h('p', { class: 'text-muted' }, 'Nenhuma turma cadastrada ainda.')]));
}

// ---------- turma ----------
async function telaTurma(id, abrirAluno) {
  const d = await api(`/turmas/${id}/alunos`);
  const edita = pode('alunos', 2);
  let visao = 'carometro', filtro = '';
  const area = h('div');
  const r = d.resumo;
  const sitFiltro = h('select', { class: 'form-select w-auto', 'aria-label': 'Filtrar por situação', onchange: (e) => { filtro = e.target.value; desenhar(); } },
    h('option', { value: '' }, 'Todos'), h('option', { value: 'ativos' }, 'Ativos'), d.situacoes.filter((s) => s !== 'Ativo').map((s) => h('option', { value: s }, s)));
  const visiveis = () => d.alunos.filter((a) => (filtro === 'ativos' ? a.situacao === 'Ativo' : !filtro || a.situacao === filtro));

  const carometro = () => h('div', { class: 'row g-3' }, visiveis().map((a) => h('div', { class: 'col-6 col-md-4 col-xl-3 col-xxl-2' },
    h('div', { class: `card card-body text-center h-100 cartao-aluno ${a.situacao !== 'Ativo' ? 'saiu' : ''}`, role: 'button', tabindex: 0, 'aria-label': `Abrir ${apelido(a)}`,
      onclick: () => formAluno(d, a), onkeydown: (e) => { if (e.key === 'Enter') formAluno(d, a); } },
    h('div', { class: 'd-flex justify-content-center mb-2' }, a.foto ? h('img', { src: `/arquivos/alunos/${a.foto}`, alt: '', class: 'retrato' }) : h('div', { class: 'retrato' }, iniciais(a))),
    h('div', { class: 'fw-semibold' }, apelido(a)),
    a.nome_social ? h('div', { class: 'small text-muted' }, a.nome) : null,
    h('div', { class: 'small text-muted' }, [a.numero ? `Nº ${a.numero}` : '', a.idade !== null ? `${a.idade} anos` : '', a.id_ss ? `ID-SS ${a.id_ss}` : ''].filter(Boolean).join(' · ')),
    h('div', { class: 'd-flex flex-wrap gap-1 justify-content-center mt-2' },
      a.situacao !== 'Ativo' ? selo(a.situacao, COR[a.situacao] || 'secondary') : null,
      a.representante ? selo('Representante', 'primary') : null, a.aprendiz ? selo('Aprendiz', 'info') : null, ...String(a.condicoes || '').split(',').filter(Boolean).slice(0, 3).map((x) => selo(x, 'light border text-dark')),
      a.deficit || a.laudo ? selo(a.laudo ? 'Laudo' : 'Déficit', 'warning') : null, a.bolsa ? selo('Bolsista', 'success') : null, a.qp ? selo('QP', 'dark') : null,
      a.idade !== null && a.idade < 18 ? selo('Menor', 'secondary') : null)))));

  const alterarUc = (a, uc) => tentar(async (ev) => {
    await api(`/alunos/${a.id}/uc`, { method: 'PUT', body: { uc_id: uc.id, status: ev.target.value } });
    if (ev.target.value) a.ucs[uc.id] = ev.target.value; else delete a.ucs[uc.id];
    ev.target.className = `form-select form-select-sm border-${COR[ev.target.value] || 'secondary'}`;
    contar();
  });
  const rodape = h('tr', { class: 'fw-bold' });
  const contar = () => {
    rodape.replaceChildren(h('td', { colspan: 3 }, 'Ativos na UC'), ...d.ucs.map((uc) => h('td', {}, String(d.alunos.filter((a) => a.ucs[uc.id] === 'Ativo').length))));
  };
  const matriz = () => {
    const linhas = visiveis();
    contar();
    return h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm table-bordered align-middle bg-white matriz-ucs' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Aluno'), h('th', {}, 'Idade'), h('th', {}, 'Situação'), d.ucs.map((uc) => h('th', { title: `${uc.tipo} · ${uc.ch}h` }, uc.chave)))),
      h('tbody', {}, linhas.map((a) => h('tr', {},
        h('td', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); formAluno(d, a); } }, apelido(a))),
        h('td', {}, a.idade ?? ''), h('td', {}, selo(a.situacao, COR[a.situacao] || 'secondary')),
        d.ucs.map((uc) => h('td', {}, edita
          ? h('select', { class: `form-select form-select-sm border-${COR[a.ucs[uc.id]] || 'secondary'}`, 'aria-label': `${apelido(a)} em ${uc.chave}`, onchange: alterarUc(a, uc) },
            h('option', { value: '' }, '-'), d.situacoes.map((s) => h('option', { value: s, selected: a.ucs[uc.id] === s }, s)))
          : (a.ucs[uc.id] ? selo(a.ucs[uc.id], COR[a.ucs[uc.id]] || 'secondary') : '-')))))),
      h('tfoot', {}, rodape)));
  };
  const faltasVisao = async () => {
    const f = await api(`/turmas/${id}/frequencia`);
    const ucs = f.ucs.filter((u) => u.controla);
    const mapa = new Map(f.alunos.map((x) => [x.id, x]));
    const nome1 = (x) => x.nome_social || x.nome;
    const cel = (x, u) => {
      const c = x.ucs[u.id];
      if (!c || c.status === 'Fora da UC') return h('td', { class: 'cel-freq Fora' }, '-');
      return h('td', { class: `cel-freq ${c.status === 'Excedeu o limite' ? 'Excedeu' : c.status === 'Atenção' ? 'Atencao' : ''}`, title: `${c.status}: ${c.faltas_h} h de falta (limite ${c.limite_h} h), ${c.abonadas_h} h abonadas, frequência ${c.frequencia_pct == null ? 'sem aulas ainda' : `${String(c.frequencia_pct).replace('.', ',')}%`}` }, `${c.faltas_h}/${c.limite_h}`);
    };
    const limiteSeg = f.limite_seguidas || 3;
    const seguidasCel = (x) => h('td', { class: `text-center ${x.seguidas && x.seguidas.n >= limiteSeg ? 'cel-freq Excedeu' : x.seguidas ? 'cel-freq Atencao' : ''}`, title: x.seguidas ? `Faltou ${x.seguidas.n} dia(s) seguido(s), desde ${dataBR(x.seguidas.desde)}` : 'Sem faltas seguidas' }, x.seguidas ? String(x.seguidas.n) : '-');
    const COR_RES = { Concluiu: 'success', 'Não concluiu': 'danger', 'Em andamento': 'secondary' };
    const resultadoCel = (x) => (x.geral ? h('td', { title: `${x.geral.faltas_h} h de falta (limite ${x.geral.limite_h} h), frequência ${x.geral.frequencia_pct == null ? 'sem aulas ainda' : `${String(x.geral.frequencia_pct).replace('.', ',')}%`}` }, selo(x.geral.resultado, COR_RES[x.geral.resultado])) : h('td', {}, '-'));
    return h('div', {}, h('p', { class: 'small text-muted' }, f.turma.livre ? 'Curso livre: o resultado é Concluiu ou Não concluiu pela frequência do curso todo (mínimo de ' + f.turma.frequencia_minima + '%). Horas de falta / limite da UC; amarelo: atenção; vermelho: excedeu.' : 'Horas de falta / limite da UC (25%). Amarelo: atenção; vermelho: excedeu o limite. Faltas abonadas não contam. A chamada é lançada na aula executada (Aulas e Agenda).'),
      ucs.length ? h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm table-bordered align-middle bg-white matriz-ucs' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Aluno'), ucs.map((u) => h('th', { class: 'text-center', title: u.nome }, `UC ${u.numero}`)), h('th', { class: 'text-center', title: 'Dias de aula seguidos com falta' }, 'Seguidas'), f.turma.livre ? h('th', { title: 'Curso livre: só frequência' }, 'Resultado') : null)),
        h('tbody', {}, visiveis().map((a) => mapa.get(a.id)).filter(Boolean).map((x) => h('tr', {}, h('td', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); formAluno(d, d.alunos.find((y) => y.id === x.id)); } }, nome1(x))), ucs.map((u) => cel(x, u)), seguidasCel(x), f.turma.livre ? resultadoCel(x) : null))))) : h('p', { class: 'text-muted' }, 'Nenhuma UC desta turma controla frequência.'));
  };
  const desenhar = async () => {
    if (visao === 'faltas') { area.replaceChildren(h('p', { class: 'text-muted' }, 'Carregando...')); try { area.replaceChildren(await faltasVisao()); } catch (e) { area.replaceChildren(h('div', { class: 'alert alert-danger' }, e.message)); } return; }
    area.replaceChildren(visao === 'carometro' ? carometro() : matriz());
  };
  const aba = (v, rotulo, ic) => h('button', { class: `btn btn-sm ${visao === v ? 'btn-primary' : 'btn-outline-primary'}`, onclick: () => { visao = v; abas.replaceChildren(...botoes()); desenhar(); } }, icone(ic), ` ${rotulo}`);
  const botoes = () => [aba('carometro', 'Carômetro', 'person-badge'), aba('matriz', 'Situação por UC', 'grid-3x3'), aba('faltas', 'Faltas por UC', 'person-x')];
  const abas = h('div', { class: 'd-flex gap-2' }, ...botoes());
  const alertas = r.avisos.filter((a) => a.nivel !== 'info'), infos = r.avisos.filter((a) => a.nivel === 'info');
  const csv = () => exportarCSV(`alunos-${d.turma.codigo}`, [
    ['numero', 'Nº'], ['id_ss', 'ID-SS'], ['nome', 'Nome'], ['nome_social', 'Nome social'], ['idade', 'Idade'], ['genero', 'Sexo/gênero'], ['email', 'E-mail'], ['email_senac', 'E-mail @senacsp.edu.br'], ['situacao', 'Situação'],
    ...d.ucs.map((u) => [`uc${u.id}`, u.chave])].map(([chave, rotulo]) => ({ chave, rotulo, texto: (a) => String(chave.startsWith('uc') ? a.ucs[chave.slice(2)] || '' : a[chave] ?? '') })), d.alunos);

  desenhar();
  if (abrirAluno) { const a = d.alunos.find((x) => x.id === Number(abrirAluno)); if (a) setTimeout(() => formAluno(d, a), 0); }
  return h('section', {},
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-2' },
      h('a', { href: '#/alunos', class: 'btn btn-sm btn-outline-secondary' }, icone('arrow-left'), ' Turmas'),
      h('h1', { class: 'h4 mb-0 me-auto' }, `${d.turma.codigo} - Alunos`),
      h('div', { class: 'd-flex flex-wrap gap-2 nao-imprime' },
        h('button', { class: 'btn btn-outline-secondary', onclick: csv }, icone('filetype-csv'), ' CSV'),
        h('button', { class: 'btn btn-outline-secondary', onclick: () => window.print() }, icone('printer'), ' Imprimir'),
        edita ? h('button', { class: 'btn btn-outline-primary', onclick: () => formImportar(d) }, icone('clipboard-plus'), ' Colar chamada do SS') : null,
        edita ? h('button', { class: 'btn btn-primary', onclick: () => formAluno(d, null) }, icone('plus-lg'), ' Novo aluno') : null)),
    h('p', { class: 'text-muted' }, `${d.turma.curso_acronimo} - ${d.turma.curso_nome} · ${d.turma.periodo}${d.turma.id_ss ? ` · ID-SS ${d.turma.id_ss}` : ''}`),
    h('div', { class: 'd-flex flex-wrap gap-2 mb-3' },
      selo(`${r.ativos} ativo(s)`, 'success'), r.base ? selo(`Início: ${r.base}`, 'secondary') : null,
      r.saidas ? selo(`${r.saidas} saída(s) · evasão ${String(r.evasao).replace('.', ',')}%`, r.evasao >= 20 ? 'danger' : 'warning') : selo('Sem saídas', 'light'),
      ...Object.entries(r.por_situacao).filter(([s]) => s !== 'Ativo').map(([s, n]) => selo(`${s}: ${n}`, COR[s] || 'secondary'))),
    r.avisos.length ? h('details', { class: 'card card-body mb-3', open: alertas.length > 0 },
      h('summary', { class: 'fw-semibold' }, icone('bell'), ` Conferências (${alertas.length} alerta(s), ${infos.length} informação(ões))`),
      h('ul', { class: 'mb-0 mt-2' }, r.avisos.map((a) => h('li', { class: a.nivel === 'warning' ? 'text-warning-emphasis' : '' }, a.texto)))) : null,
    h('div', { class: 'd-flex flex-wrap gap-2 mb-3 nao-imprime' }, abas, sitFiltro),
    area);
}
export { telaTurma };

// ---------- cadastro / edição do aluno ----------
function formAluno(d, reg) {
  const e = ent('alunos');
  const podeRestrito = pode('alunos_restrito', 1);
  const defs = e.campos.filter((c) => c.nome !== 'informacoes_restritas' || podeRestrito).map((c) => (c.nome === 'informacoes_restritas' && !pode('alunos_restrito', 2) ? { ...c, rotulo: `${c.rotulo} (somente leitura)` } : c));
  if (reg) {
    defs.push({ nome: 'data_situacao', rotulo: 'Data da mudança de situação', tipo: 'data', col: 4, dica: 'Em branco: hoje.' },
      { nome: 'a_partir_uc_id', rotulo: 'Aplicar às UCs a partir de', tipo: 'enum', col: 8, opcoes: [{ valor: '', texto: 'Não alterar as UCs' }, ...d.ucs.map((u) => ({ valor: u.id, texto: u.chave }))],
        dica: 'Ao mudar a situação (ex.: desistente), marca esta UC e as seguintes. Ajuste UC a UC em "Situação por UC".' });
  }
  const secoes = [
    ['Identificação e situação', ['numero', 'id_ss', 'nome', 'nome_social', 'data_nascimento', 'genero', 'situacao', 'motivo_saida', 'data_situacao', 'a_partir_uc_id'], true],
    ['Contatos e redes', ['email', 'email_senac', 'linkedin', 'github'], false],
    ['Condições do aluno', ['aprendiz', 'deficit', 'bolsa', 'qp', 'representante', 'condicoes'], false],
    ['Observações pedagógicas', ['avaliacao_diagnostica', 'laudo', 'informacoes_restritas'], Boolean(reg && (reg.deficit || reg.laudo))],
  ];
  // sem permissão de edição das informações restritas, o campo não é enviado
  const extra = () => {
    const bloco = h('div', { class: 'mt-3' });
    if (reg) {
      api(`/alunos/${reg.id}`).then((a) => {
        bloco.replaceChildren(
          h('div', { class: 'd-flex align-items-center gap-3 mb-3' },
            a.foto ? h('img', { src: `/arquivos/alunos/${a.foto}`, alt: '', class: 'foto-g' }) : h('div', { class: 'retrato foto-g d-flex align-items-center justify-content-center fs-2' }, iniciais(a)),
            pode('alunos', 2) ? h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'form-control form-control-sm', 'aria-label': 'Enviar foto do aluno', onchange: tentar(async (ev) => {
              await api(`/alunos/${reg.id}/foto`, { method: 'POST', arquivo: ev.target.files[0] }); aviso('Foto atualizada.'); recarregar();
            }) }) : null),
          h('details', { class: 'mb-2', ontoggle: tentar(async (ev) => {
            if (!ev.target.open || ev.target.dataset.ok) return;
            ev.target.dataset.ok = '1';
            const f = await api(`/alunos/${reg.id}/frequencia`);
            ev.target.append(...[f.ucs.length ? h('table', { class: 'table table-sm mt-2' }, h('thead', {}, h('tr', {}, ['UC', 'Faltas', 'Limite', 'Frequência', 'Situação'].map((c) => h('th', {}, c)))),
              h('tbody', {}, f.ucs.map((u) => h('tr', {}, h('td', {}, `UC ${u.numero}`), h('td', {}, u.faltas_h ?? 0), h('td', {}, u.limite_h ?? '-'), h('td', {}, u.frequencia_pct == null ? '-' : `${String(u.frequencia_pct).replace('.', ',')}%`), h('td', {}, u.status ? selo(u.status, u.status === 'Regular' ? 'success' : u.status === 'Atenção' ? 'warning' : u.status === 'Excedeu o limite' ? 'danger' : 'secondary') : '')))))
              : h('p', { class: 'small text-muted mt-2' }, 'Sem UCs com controle de frequência.'),
              f.faltas.length ? h('ul', { class: 'small' }, f.faltas.map((x) => h('li', {}, `${dataBR(x.data)} · ${x.uc_numero ? `UC ${x.uc_numero}` : 'Evento'} · ${x.situacao} · ${x.horas} h${x.obs ? ` · ${x.obs}` : ''}`))) : null].filter(Boolean));
          }) }, h('summary', { class: 'fw-semibold' }, 'Frequência e faltas')),
          blocoOcorrencias(reg),
          h('details', {}, h('summary', { class: 'fw-semibold' }, `Histórico de situação (${a.historico.length})`),
            h('table', { class: 'table table-sm mt-2' }, h('tbody', {}, a.historico.map((x) => {
              const uc = d.ucs.find((u) => u.id === x.uc_id);
              return h('tr', {}, h('td', {}, dataBR(x.data)), h('td', {}, uc ? uc.chave : 'Geral'), h('td', {}, x.de_status ? `${x.de_status} → ${x.para_status}` : x.para_status), h('td', {}, x.motivo || ''), h('td', { class: 'text-muted' }, x.usuario || ''));
            })))));
      }).catch(() => {});
    } else bloco.append(h('p', { class: 'small text-muted' }, 'Salve o aluno para enviar a foto. Alunos não são excluídos: use a situação (Desistente, Cancelado, Transferido...) para manter o volume da turma.'));
    return bloco;
  };
  const valores = reg ? { ...reg, data_situacao: '', a_partir_uc_id: '' } : { situacao: 'Ativo' };
  return editor({ titulo: reg ? `Aluno - ${apelido(reg)}` : `Novo aluno - ${d.turma.codigo}`, defs, valores, url: reg ? `/alunos/${reg.id}` : `/turmas/${d.turma.id}/alunos`,
    existe: Boolean(reg), nivel: 'alunos', secoes, extra,
    podeExcluir: 'Excluir o aluno apaga o histórico dele e muda o volume da turma. O recomendado é mudar a situação. Excluir mesmo assim?' });
}

// ---------- importação da chamada do Sistema SS ----------
function formImportar(d) {
  const texto = h('textarea', { class: 'form-control font-monospace', rows: 8, 'aria-label': 'Chamada do Sistema SS',
    placeholder: 'ID-SS ; Nome completo ; Data de nascimento (DD/MM/AAAA) ; E-mail @senacsp.edu.br (opcional)\nCopie as colunas da tela de chamada do SS (separadas por tabulação) ou use ponto e vírgula.' });
  const saida = h('div', { class: 'mt-3' });
  let m;
  const data = (s) => { const x = String(s || '').trim(); const br = x.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return br ? `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}` : x; };
  const ler = () => texto.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const c = l.split(l.includes('\t') ? '\t' : ';').map((x) => x.trim());
    return { id_ss: c[0], nome: c[1], data_nascimento: data(c[2]), email_senac: c[3] || '' };
  }).filter((l, i) => !(i === 0 && /^id/i.test(l.id_ss || '') && !/\d/.test(l.data_nascimento || '')));
  const enviar = (simular) => tentar(async () => {
    const linhas = ler();
    const r = await api(`/turmas/${d.turma.id}/alunos/importar${simular ? '?simular=1' : ''}`, { method: 'POST', body: { linhas } });
    saida.replaceChildren(r.erros.length
      ? h('div', { class: 'alert alert-danger' }, h('strong', {}, `${r.erros.length} linha(s) com problema (nada foi gravado):`), h('ul', { class: 'mb-0' }, r.erros.map((x) => h('li', {}, `Linha ${x.linha}: ${x.erro}`))))
      : h('div', { class: 'alert alert-success mb-0' }, simular ? `${r.validos} aluno(s) válido(s). Clique em Importar para gravar.` : `${r.validos} aluno(s) importado(s).`));
    if (!simular && !r.erros.length) { aviso(`${r.validos} aluno(s) importado(s).`); m.hide(); recarregar(); }
  });
  m = modal('Colar chamada do Sistema SS', h('div', {}, h('p', { class: 'small text-muted' }, 'Todos entram como Ativos e já ficam marcados nas UCs do curso. Quem não tiver ID-SS na lista é cadastrado sem ele. Use "QP" depois, aluno a aluno, quando for o caso.'), texto, saida,
    h('div', { class: 'd-flex gap-2 justify-content-end mt-3' }, h('button', { type: 'button', class: 'btn btn-outline-secondary', onclick: enviar(true) }, 'Prévia'), h('button', { type: 'button', class: 'btn btn-primary', onclick: enviar(false) }, 'Importar'))), { largo: true });
}

// ---------- ocorrências do aluno ----------
function blocoOcorrencias(aluno) {
  const lista = h('div', { class: 'mt-2' });
  const raiz = h('details', { class: 'mb-2', ontoggle: (ev) => { if (ev.target.open && !raiz.dataset.ok) { raiz.dataset.ok = '1'; carregar(); } } }, h('summary', { class: 'fw-semibold' }, 'Ocorrências'), lista);
  const podeEditar = pode('alunos', 2);
  async function carregar() {
    const { itens, tipos } = await api(`/alunos/${aluno.id}/ocorrencias`);
    lista.replaceChildren(
      itens.length ? h('ul', { class: 'list-group mb-2' }, itens.map((o) => h('li', { class: 'list-group-item small' },
        h('div', { class: 'd-flex flex-wrap gap-2 align-items-center' }, h('strong', {}, dataBR(o.data)), selo(o.tipo, 'secondary'), o.restrita ? selo('Restrita', 'danger') : null,
          h('span', { class: 'text-muted ms-auto' }, o.registrado_por_nome || ''),
          podeEditar && (o.minha || pode('alunos', 3)) ? h('button', { type: 'button', class: 'btn btn-sm btn-outline-danger', 'aria-label': 'Excluir ocorrência', onclick: tentar(async () => {
            if (!window.confirm('Excluir esta ocorrência?')) return;
            await api(`/ocorrencias/${o.id}`, { method: 'DELETE' }); aviso('Ocorrência excluída.'); await carregar();
          }) }, icone('trash')) : null),
        h('div', { class: 'mt-1', style: 'white-space:pre-wrap' }, o.descricao)))) : h('p', { class: 'small text-muted' }, 'Nenhuma ocorrência registrada.'),
      podeEditar ? formulario(tipos) : null);
  }
  function formulario(tipos) {
    const erro = h('div', { class: 'alert alert-danger py-1 d-none' });
    const f = h('form', { class: 'row g-2', onsubmit: async (ev) => {
      ev.preventDefault(); erro.classList.add('d-none');
      try {
        await api(`/alunos/${aluno.id}/ocorrencias`, { method: 'POST', body: { data: f.elements.data.value, tipo: f.elements.tipo.value, descricao: f.elements.descricao.value, restrita: f.elements.restrita?.checked || false } });
        aviso('Ocorrência registrada.'); await carregar();
      } catch (e) { erro.textContent = e.message; erro.classList.remove('d-none'); }
    } },
      h('div', { class: 'col-6 col-md-3' }, h('input', { type: 'date', name: 'data', class: 'form-control form-control-sm', required: true, 'aria-label': 'Data', value: new Date().toISOString().slice(0, 10) })),
      h('div', { class: 'col-6 col-md-4' }, h('select', { name: 'tipo', class: 'form-select form-select-sm', required: true, 'aria-label': 'Tipo' }, tipos.map((t) => h('option', { value: t }, t)))),
      pode('alunos_restrito', 2) ? h('div', { class: 'col-12 col-md-5' }, h('label', { class: 'form-check small' }, h('input', { type: 'checkbox', name: 'restrita', class: 'form-check-input' }), ' Restrita (só coordenação pedagógica)')) : null,
      h('div', { class: 'col-12' }, h('textarea', { name: 'descricao', class: 'form-control form-control-sm', rows: 2, maxlength: 3000, required: true, placeholder: 'O que aconteceu, quem foi contatado, combinados...', 'aria-label': 'Descrição' })),
      h('div', { class: 'col-12' }, erro), h('div', { class: 'col-12 text-end' }, h('button', { class: 'btn btn-sm btn-outline-primary' }, 'Registrar ocorrência')));
    return f;
  }
  return raiz;
}
