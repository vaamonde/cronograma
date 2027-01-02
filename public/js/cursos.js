// Cursos, saídas intermediárias, UCs, conteúdos/competências e indicadores
import { h, icone, api, tentar, aviso, modal, copiarTexto } from './base.js';
import { blocoPdf } from './curso-pdf.js';
import { campos, ler, texto } from './form.js';
import { lista } from './lista.js';
import { cartaoUc, barraRecolher } from './recolher.js';
import { ctx, pode } from './telas.js';

export const recarregar = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
const ent = (n) => ctx.eu.entidades[n];
const dec = (n) => Math.round(Number(n) * 10);
const fmt = (n) => (n === null || n === undefined ? '' : String(Number(n)).replace('.', ','));
const COR = { Completo: 'success', Incompleto: 'danger', Excedente: 'warning', 'Sem conteúdos': 'secondary' };
// Depois de excluir o registro que está aberto, volta para a lista (e a recarrega se já estiver nela)
export function voltarPara(hash) {
  if (window.location.hash === hash) recarregar(); else window.location.hash = hash;
}
const selo = (t, cor) => h('span', { class: `badge text-bg-${cor}` }, t);

// Janela de edição genérica: salvar, excluir e ajustes específicos
export function editor({ titulo, defs, valores = {}, url, existe, nivel, podeExcluir, depois, aposExcluir, extra, secoes }) {
  let m;
  // Campo que não está em nenhuma seção não existe no formulário: vai ao fim (evita erro ao salvar)
  if (secoes) { const nomes = new Set(secoes.flatMap((s) => s[1])); const sobra = defs.filter((c) => !nomes.has(c.nome)).map((c) => c.nome); if (sobra.length) secoes = [...secoes, ['Outros', sobra, false]]; }
  const fechar = () => { m.hide(); (depois || recarregar)(); };
  const corpo = secoes
    ? secoes.map(([t, nomes, aberta]) => (aberta === false
      ? h('details', { class: 'ed-secao' }, h('summary', {}, t), campos(defs.filter((c) => nomes.includes(c.nome)), valores))
      : h('section', { class: 'ed-secao' }, h('div', { class: 'ed-titulo' }, t), campos(defs.filter((c) => nomes.includes(c.nome)), valores))))
    : campos(defs, valores);
  const lugarExtra = h('div');
  const form = h('form', { onsubmit: tentar(async () => {
    await api(url, { method: existe ? 'PUT' : 'POST', body: ler(form, defs) });
    aviso('Salvo.');
    fechar();
  }) }, h('fieldset', { disabled: !pode(nivel, 2) }, corpo, lugarExtra,
    h('div', { class: 'ed-rodape d-flex gap-2 justify-content-end' },
      existe && podeExcluir && pode(nivel, 3) ? h('button', { type: 'button', class: 'btn btn-outline-danger me-auto', onclick: tentar(async () => {
        if (!window.confirm(podeExcluir)) return;
        await api(url, { method: 'DELETE' });
        aviso('Registro excluído.');
        if (aposExcluir) { m.hide(); aposExcluir(); } else fechar();
      }) }, icone('trash'), ' Excluir') : null,
      h('button', { class: 'btn btn-primary' }, 'Salvar'))));
  if (extra) lugarExtra.replaceWith(extra(form));
  m = modal(titulo, form, { largo: true });
  return form;
}

// ---------- Lista de cursos ----------
export async function cursos(id, aba) {
  return id ? curso(Number(id), aba || 'ucs') : listaCursos();
}

async function listaCursos() {
  const e = ent('cursos');
  const linhas = await api('/cursos');
  const cols = [
    { chave: 'acronimo', rotulo: 'Acrônimo', texto: (l) => `${l.acronimo} (v${l.versao})` },
    { chave: 'nome', rotulo: 'Curso', texto: (l) => l.nome },
    { chave: 'tipo', rotulo: 'Tipo', texto: (l) => l.tipo },
    { chave: 'situacao', rotulo: 'Situação', texto: (l) => l.situacao },
    { chave: 'ch_total', rotulo: 'CH total', texto: (l) => `${fmt(l.ch_total)}h` },
    { chave: 'ch_presencial', rotulo: 'Presencial / EAD', texto: (l) => `${fmt(l.ch_presencial)}h / ${fmt(l.ch_ead)}h` },
    { chave: 'ucs_cadastradas', rotulo: 'UCs', texto: (l) => `${l.ucs_cadastradas}${l.livre || l.qtd_ucs === null ? '' : ` de ${l.qtd_ucs}`}` },
    { chave: 'pi_cadastrados', rotulo: 'PIs', texto: (l) => `${l.pi_cadastrados}${l.qtd_pi === null ? '' : ` de ${l.qtd_pi}`}` },
    { chave: 'saidas_cadastradas', rotulo: 'Saídas', texto: (l) => `${l.saidas_cadastradas}${l.qtd_saidas === null ? '' : ` de ${l.qtd_saidas}`}` },
  ];
  const novo = () => formCurso(null, e);
  return lista({
    titulo: `Cursos - ${ctx.eu.usuario.unidade_acronimo}`, arquivo: 'cursos', colunas: cols, linhas,
    novo: pode('cursos', 2) ? novo : null, abrir: (l) => { window.location.hash = `#/cursos/${l.id}`; },
    extras: [pode('cursos', 2) ? h('button', { class: 'btn btn-outline-primary', onclick: importacao }, icone('upload'), ' Importar PO/PC (JSON)') : null],
  });
}

const SECOES_CURSO = [
  ['Identificação', ['nome', 'acronimo', 'versao', 'tipo', 'situacao', 'formato_oferta', 'area', 'livre'], true],
  ['Carga horária e estrutura', ['ch_total', 'ch_presencial', 'ch_ead', 'qtd_ucs', 'qtd_pi', 'qtd_saidas'], true],
  ['Regras de cálculo (dias, faltas e arredondamento)', ['horas_dia_diurno', 'horas_dia_noturno', 'frequencia_minima', 'arredondamento', 'tolerancia_excesso'], true],
  ['Dados do Plano de Curso', ['numero_plano', 'ficha_tecnica', 'cbo', 'area_negocio', 'subarea', 'eixo', 'resolucao', 'vigencia_inicio', 'escolaridade_minima', 'estagio', 'curso_experimental'], false],
  ['Textos do PC', ['requisitos_acesso', 'perfil_profissional', 'perfil_docente', 'instalacoes', 'observacoes'], false],
];
function formCurso(reg, e = ent('cursos')) {
  const form = editor({
    titulo: reg ? `Editar curso ${reg.acronimo}` : 'Novo curso', defs: e.campos, valores: reg || {}, url: reg ? `/cursos/${reg.id}` : '/cursos',
    existe: Boolean(reg), nivel: 'cursos', secoes: SECOES_CURSO,
    podeExcluir: 'Excluir o curso apaga também UCs, conteúdos, indicadores e saídas dele. Confirma?',
    depois: () => { if (reg && !window.location.hash.endsWith(String(reg.id))) window.location.hash = '#/cursos'; recarregar(); },
    aposExcluir: () => voltarPara('#/cursos'),
  });
  // presencial = total - EAD, enquanto o usuário não digitar outro valor
  const { ch_total: t, ch_ead: ea, ch_presencial: p, formato_oferta: fo } = form.elements;
  const calc = () => { if (t.value) p.value = fmt(dec(t.value) / 10 - dec(ea.value || 0) / 10).replace(',', '.'); };
  // Formato de oferta acompanha o EAD: com horas EAD vira Híbrido; sem horas, volta a Presencial (não mexe em curso 100% EAD)
  const formato = () => { if (fo.value === 'EAD') return; fo.value = Number(ea.value) > 0 ? 'Híbrido' : 'Presencial'; };
  t.addEventListener('input', calc); ea.addEventListener('input', () => { calc(); formato(); });
  return form;
}

// ---------- Importação de PO/PC ----------
function importacao() {
  const area = h('textarea', { class: 'form-control font-monospace', rows: 10, placeholder: 'Cole aqui o JSON do curso (formato cronograma-curso/1)', 'aria-label': 'JSON do curso' });
  const saida = h('div', { class: 'mt-3' });
  const arquivo = h('input', { type: 'file', class: 'form-control', accept: '.json,application/json', 'aria-label': 'Arquivo JSON', onchange: (ev) => {
    const f = ev.target.files[0];
    if (f) f.text().then((t) => { area.value = t; });
  } });
  const enviar = (simular) => tentar(async () => {
    let doc;
    try { doc = JSON.parse(area.value); } catch { throw new Error('O texto não é um JSON válido.'); }
    const r = await api(`/cursos/importar${simular ? '?simular=1' : ''}`, { method: 'POST', body: doc });
    const x = r.resumo;
    saida.replaceChildren(...[
      h('div', { class: `alert alert-${simular ? 'info' : 'success'}` },
        `${simular ? 'Prévia (nada foi gravado): ' : 'Importado: '}curso ${x.curso}, ${x.saidas} saída(s), ${x.ucs} UC(s), ${x.conteudos} conteúdo(s), ${x.indicadores} indicador(es).`),
      r.avisos.length ? h('ul', { class: 'small' }, r.avisos.map((a) => h('li', {}, a.texto))) : null,
    ].filter(Boolean));
    if (!simular) { aviso('Importação concluída.'); m.hide(); recarregar(); }
  });
  const copiarPrompt = tentar(async () => {
    const r = await fetch('/modelos/prompt-ia.txt');
    await copiarTexto(await r.text(), 'Prompt copiado. Cole na IA junto com o texto do PO/PC.');
  });
  const m = modal('Importar PO/PC (JSON)', h('div', {},
    h('p', { class: 'small text-muted' }, 'Use uma IA para converter o texto do PO/PC neste formato, confira a prévia e importe. Importar de novo o mesmo curso/versão atualiza os dados, sem apagar nada. Descrições e textos entram exatamente como estiverem no arquivo.'),
    h('div', { class: 'd-flex flex-wrap gap-2 mb-2' },
      h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary', onclick: copiarPrompt }, icone('clipboard'), ' Copiar prompt para a IA'),
      h('a', { class: 'btn btn-sm btn-outline-secondary', href: '/modelos/modelo-curso.json', download: 'modelo-curso.json' }, icone('download'), ' Modelo de JSON'),
      h('a', { class: 'btn btn-sm btn-outline-secondary', href: '/modelos/exemplo-316-seguranca-cibernetica.json', download: 'exemplo-316.json' }, icone('download'), ' Exemplo (PC 316)')),
    arquivo, h('div', { class: 'mt-2' }, area),
    h('div', { class: 'd-flex gap-2 justify-content-end mt-2' },
      h('button', { type: 'button', class: 'btn btn-outline-primary', onclick: enviar(true) }, 'Prévia (não grava)'),
      h('button', { type: 'button', class: 'btn btn-primary', onclick: enviar(false) }, 'Importar')),
    saida), { largo: true });
  return m;
}

// ---------- Tela de um curso ----------
async function curso(id, aba) {
  const d = await api(`/cursos/${id}/estrutura`);
  const c = d.curso;
  const abas = [['ucs', 'UCs', 'ucs'], ['saidas', 'Saídas intermediárias', 'cursos'], ['conteudos', 'Conteúdos / competências', 'conteudos'], ['indicadores', 'Indicadores', 'indicadores'], ['projetos', 'Projeto Integrador', 'projetos'], ['ead', 'Aulas EAD', 'projetos']].filter((a) => !(c.livre && ['saidas', 'indicadores', 'projetos'].includes(a[0]))).filter((a) => a[0] !== 'ead' || Number(c.ch_ead) > 0 || d.ucs.some((u) => Number(u.ch_ead) > 0)).filter((a) => pode(a[2]));
  const corpo = { ucs: () => abaUcs(d), saidas: () => abaSaidas(d), conteudos: () => abaConteudos(d), indicadores: () => abaIndicadores(d), projetos: () => abaProjetos(d), ead: () => abaEad(d) }[aba] || (() => abaUcs(d));
  const unidades = ctx.eu.usuario.todas_unidades ? await api('/publico/unidades') : [];
  const copiar = () => {
    const sel = h('select', { class: 'form-select', 'aria-label': 'Unidade de destino' }, unidades.filter((u) => u.id !== c.unidade_id).map((u) => h('option', { value: u.id }, `${u.acronimo} - ${u.nome}`)));
    const m = modal('Copiar curso para outra unidade', h('div', {}, h('p', { class: 'small' }, 'Copia o curso com saídas, UCs, conteúdos e indicadores. Os docentes habilitados não são copiados.'), sel,
      h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-primary', onclick: tentar(async () => {
        await api(`/cursos/${c.id}/copiar`, { method: 'POST', body: { unidade_id: Number(sel.value) } });
        aviso('Curso copiado. Troque de unidade para vê-lo.'); m.hide();
      }) }, 'Copiar'))));
  };
  const exportar = tentar(async () => {
    const r = await fetch(`/api/cursos/${c.id}/exportar`, { headers: { 'X-Requested-With': 'cronograma' } });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || 'Não foi possível exportar.');
    const a = h('a', { href: URL.createObjectURL(await r.blob()), download: `curso-${c.acronimo}-v${c.versao}.json` });
    document.body.append(a); a.click(); a.remove();
    aviso('Curso exportado. Para restaurar, use Importar PO/PC (JSON).');
  });
  const alertas = d.avisos.filter((a) => a.nivel !== 'info');
  const infos = d.avisos.filter((a) => a.nivel === 'info');
  return h('section', {},
    h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-2' },
      h('a', { href: '#/cursos', class: 'btn btn-sm btn-outline-secondary' }, icone('arrow-left'), ' Cursos'),
      h('h1', { class: 'h4 mb-0 me-auto' }, `${c.acronimo} - ${c.nome}`),
      pode('cursos', 2) ? h('button', { class: 'btn btn-outline-secondary', onclick: () => formCurso(c) }, icone('pencil-square'), ' Dados do curso') : null,
      pode('cursos', 2) && unidades.length > 1 ? h('button', { class: 'btn btn-outline-secondary', onclick: copiar }, icone('copy'), ' Copiar para Outra Unidade') : null,
      pode('cursos', 1) ? h('button', { class: 'btn btn-outline-secondary', onclick: exportar }, icone('download'), ' Exportar JSON') : null),
    h('p', { class: 'text-muted mb-2' }, [c.tipo, `versão ${c.versao}`, c.situacao, c.formato_oferta].filter(Boolean).join(' · ')),
    h('div', { class: 'resumo-curso' }, [
      ['Carga total', `${fmt(c.ch_total)} h`], ['Presencial', `${fmt(c.ch_presencial)} h`], ['EAD', `${fmt(c.ch_ead)} h`],
      ['Horas por dia', `${fmt(c.horas_dia_diurno)} h manhã/tarde · ${fmt(c.horas_dia_noturno)} h noite`], ['Frequência mínima', `${c.frequencia_minima}%`], ['Arredonda', c.arredondamento.toLowerCase()],
    ].map(([t, v]) => h('div', { class: 'resumo-item' }, h('div', { class: 'resumo-rotulo' }, t), h('div', { class: 'resumo-valor' }, v)))),
    await blocoPdf(c, pode('cursos', 2)),
    alertas.length || infos.length ? h('details', { class: 'card card-body mb-3', open: alertas.length > 0 },
      h('summary', { class: 'fw-semibold' }, icone('bell'), ` Conferências do PC (${alertas.length} alerta(s), ${infos.length} informação(ões))`),
      h('ul', { class: 'mb-0 mt-2 small' }, [...alertas, ...infos].map((a) => h('li', { class: a.nivel === 'danger' ? 'text-danger' : a.nivel === 'warning' ? 'text-warning-emphasis' : 'text-muted' }, a.texto)))) : null,
    h('ul', { class: 'nav nav-pills mb-3 flex-wrap' }, abas.map(([r, t]) => h('li', { class: 'nav-item' }, h('a', { class: `nav-link ${r === aba ? 'active' : ''}`, href: `#/cursos/${c.id}/${r}` }, t)))),
    await corpo());
}

const tabela = (cabecalhos, linhas, vazio) => h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm table-hover align-middle bg-white cartoes' },
  h('thead', {}, h('tr', {}, cabecalhos.map((t) => h('th', {}, t)))),
  h('tbody', {}, linhas.length ? linhas : h('tr', {}, h('td', { colspan: cabecalhos.length, class: 'text-muted' }, vazio)))));
const linha = (cabecalhos, celulas, abrir) => h('tr', { role: abrir ? 'button' : null, onclick: abrir }, celulas.map((v, i) => h('td', { 'data-r': cabecalhos[i] }, v)));

// ---------- Saídas intermediárias ----------
function abaSaidas(d) {
  const cab = ['Ordem', 'Certificado', 'CH no PC', 'UCs', 'CH das UCs', 'Conferência'];
  const abrir = (s) => editor({ titulo: s ? `Saída ${s.ordem}` : 'Nova saída intermediária', defs: ent('saidas').campos,
    secoes: [['Identificação', ['ordem', 'nome', 'ch_prevista'], true], ['Detalhamento', ['perfil', 'observacoes'], true]], valores: s || { ordem: d.saidas.length + 1 }, url: s ? `/saidas/${s.id}` : `/cursos/${d.curso.id}/saidas`, existe: Boolean(s), nivel: 'cursos',
    podeExcluir: 'Excluir esta saída? As UCs ficam sem saída associada.' });
  return h('div', {},
    pode('cursos', 2) ? h('button', { class: 'btn btn-primary mb-3', onclick: () => abrir(null) }, icone('plus-lg'), ' Nova saída') : null,
    h('p', { class: 'small text-muted' }, 'Cada saída é um certificado de qualificação entregue ao concluir suas UCs (incluindo o Projeto Integrador). Associe as UCs na edição de cada UC.'),
    tabela(cab, d.saidas.map((s) => linha(cab, [s.ordem, s.nome, s.ch_prevista === null ? '' : `${fmt(s.ch_prevista)}h`, s.ucs.join(', ') || '-', `${fmt(s.ch_ucs)}h`,
      !s.ucs.length ? selo('Sem UCs', 'secondary') : s.ch_prevista !== null && s.ch_ucs !== Number(s.ch_prevista) ? selo('Diverge do PC', 'warning') : selo('OK', 'success')], () => abrir(s))),
    'Nenhuma saída intermediária cadastrada.'));
}

// ---------- UCs ----------
function calculoAoVivo(form, c) {
  const alvo = h('div', { class: 'alert alert-light border small mt-3 mb-0' });
  const atualizar = () => {
    const ch = Number(String(form.elements.ch.value).replace(',', '.'));
    if (!ch) { alvo.textContent = 'Informe a carga horária para ver o cálculo.'; return; }
    const dias = (p) => Math.ceil(dec(ch) / dec(p));
    const lim = Math.floor(dec(ch) * (100 - c.frequencia_minima) / 100) / 10;
    const f = (p) => Math.floor(dec(lim) / dec(p));
    const ead = Number(String(form.elements.ch_ead?.value || 0).replace(',', '.'));
    const split = ead > 0 ? `Presencial ${fmt((dec(ch) - dec(ead)) / 10)}h + EAD ${fmt(ead)}h${ead > ch ? ' (EAD maior que a carga da UC!)' : ''}. ` : '';
    alvo.textContent = `${split}${dias(c.horas_dia_diurno)} dias de ${fmt(c.horas_dia_diurno)}h (manhã/tarde) · ${dias(c.horas_dia_noturno)} dias de ${fmt(c.horas_dia_noturno)}h (noite). `
      + `Pode faltar até ${fmt(lim)}h (${f(c.horas_dia_diurno)} dias diurnos ou ${f(c.horas_dia_noturno)} noturnos); acima disso reprova por falta.`;
  };
  form.elements.ch.addEventListener('input', atualizar);
  form.elements.ch_ead?.addEventListener('input', atualizar);
  atualizar();
  return alvo;
}
const SECOES_UC = [
  ['Identificação', ['numero', 'tipo', 'ch', 'ch_ead', 'nome'], true],
  ['Posição no curso', ['saida_id', 'correquisito', 'qtd_indicadores', 'controla_frequencia'], true],
  ['Sequência das UCs (PO)', ['apos_ucs', 'concomitante_ucs'], true],
  ['Plano da UC', ['perfil_docente', 'apresentacao', 'habilidades', 'atitudes', 'bibliografia_basica', 'bibliografia_complementar', 'observacoes'], false],
];
function formUc(d, uc) {
  const c = d.curso;
  const defs = ent('ucs').campos.filter((x) => !(c.livre && ['saida_id', 'correquisito', 'qtd_indicadores', 'habilidades', 'atitudes', 'apos_ucs', 'concomitante_ucs'].includes(x.nome))).map((x) => (x.nome === 'saida_id'
    ? { ...x, tipo: 'enum', opcoes: [{ valor: '', texto: 'Nenhuma' }, ...d.saidas.map((s) => ({ valor: s.id, texto: `${s.ordem} - ${s.nome}` }))] } : x));
  const proximo = (d.ucs.at(-1)?.numero ?? 0) + 1;
  const form = editor({ titulo: uc ? `Editar UC ${uc.numero}` : 'Nova unidade curricular', defs, valores: uc || { numero: proximo },
    url: uc ? `/ucs/${uc.id}` : `/cursos/${c.id}/ucs`, existe: Boolean(uc), nivel: 'ucs',
    secoes: SECOES_UC, podeExcluir: 'Excluir a UC apaga seus conteúdos e indicadores. Confirma?', extra: (f) => calculoAoVivo(f, c) });
  const t = form.elements.tipo;
  t.addEventListener('change', () => { form.elements.controla_frequencia.checked = t.value !== 'Projeto Integrador' && t.value !== 'Palestra/Evento'; });
  return form;
}
function reaproveitarUc(d) {
  const corpo = h('div', { class: 'text-muted' }, 'Carregando cursos...');
  const m = modal('Reaproveitar UC de outro curso', corpo, { largo: true });
  tentar(async () => {
    const cursos = (await api('/cursos')).filter((x) => x.id !== d.curso.id);
    if (!cursos.length) { corpo.textContent = 'Não há outros cursos cadastrados nesta unidade.'; return; }
    const selCurso = h('select', { class: 'form-select', 'aria-label': 'Curso de origem' }, h('option', { value: '' }, 'Escolha o curso de origem'), cursos.map((x) => h('option', { value: x.id }, `${x.acronimo} - ${x.nome}`)));
    const area = h('div', { class: 'mt-3' });
    const erro = h('div', { class: 'alert alert-danger d-none', role: 'alert' });
    selCurso.addEventListener('change', tentar(async () => {
      area.replaceChildren();
      if (!selCurso.value) return;
      const o = await api(`/cursos/${selCurso.value}/estrutura`);
      if (!o.ucs.length) { area.textContent = 'Este curso ainda não tem UCs.'; return; }
      const selUc = h('select', { class: 'form-select', 'aria-label': 'UC de origem' }, h('option', { value: '' }, 'Escolha a UC'), o.ucs.map((u) => h('option', { value: u.id }, `${u.calculo.chave} - ${u.nome.slice(0, 90)} (${fmt(u.ch)}h)`)));
      const lista = h('div', { class: 'mt-2' });
      const numero = h('input', { type: 'number', class: 'form-control', min: 0, max: 999, value: (d.ucs.at(-1)?.numero ?? 0) + 1, 'aria-label': 'Nº da UC neste curso' });
      const nome = h('input', { class: 'form-control', maxlength: 400, placeholder: 'Mesmo nome da UC de origem', 'aria-label': 'Nome neste curso' });
      selUc.addEventListener('change', () => {
        lista.replaceChildren();
        const u = o.ucs.find((x) => x.id === Number(selUc.value));
        if (!u) return;
        const ks = o.conteudos.filter((k) => k.uc_id === u.id);
        lista.append(h('div', { class: 'small text-muted mb-1' }, 'Marque os conteúdos que o curso vai usar (a carga horária da UC nova é a soma deles):'),
          ...(ks.length ? ks.map((k) => h('div', { class: 'form-check' }, h('input', { type: 'checkbox', class: 'form-check-input', id: `ru${k.id}`, value: k.id, checked: true, 'data-k': '1' }), h('label', { class: 'form-check-label', for: `ru${k.id}` }, `${k.numero}. ${k.nome} (${fmt(k.ch)}h)`)))
            : [h('div', { class: 'text-muted' }, 'A UC não tem conteúdos: será copiada só com a carga horária.')]));
      });
      area.append(h('div', { class: 'row g-2' }, h('div', { class: 'col-md-8' }, selUc), h('div', { class: 'col-md-4' }, h('label', { class: 'small' }, 'Nº da UC neste curso', numero)),
        h('div', { class: 'col-12' }, h('label', { class: 'small w-100' }, 'Nome neste curso (opcional)', nome))), lista, erro,
      h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-primary', onclick: async () => {
        erro.classList.add('d-none');
        try {
          if (!selUc.value) throw new Error('Escolha a UC de origem.');
          const ids = [...lista.querySelectorAll('input[data-k]:checked')].map((i) => Number(i.value));
          if (lista.querySelector('input[data-k]') && !ids.length) throw new Error('Marque ao menos um conteúdo.');
          const r = await api(`/cursos/${d.curso.id}/ucs/reaproveitar`, { method: 'POST', body: { uc_id: Number(selUc.value), conteudo_ids: ids, numero: Number(numero.value), nome: nome.value } });
          aviso(`UC copiada de ${r.origem}: ${r.conteudos} conteúdo(s) e ${r.afinidades} afinidade(s) de docentes.`); m.hide(); recarregar();
        } catch (e) { erro.textContent = e.message; erro.classList.remove('d-none'); }
      } }, icone('copy'), ' Copiar UC para este curso')));
    }));
    corpo.replaceChildren(h('p', { class: 'small text-muted' }, 'Copia a UC e os conteúdos escolhidos (com as afinidades dos docentes) para este curso. O curso de origem não muda. Ajuste o nº, o nome e a carga horária depois, se precisar.'), selCurso, area);
  })();
}
function abaUcs(d) {
  const livre = Boolean(d.curso.livre);
  const cab = livre ? ['Chave', livre ? 'Módulo / UC' : 'UC', 'CH', 'Dias (manhã-tarde / noite)', 'Pode faltar', 'Conteúdos'] : ['Chave', 'UC', 'CH', 'Dias (manhã-tarde / noite)', 'Pode faltar', 'Correquisito', 'Após as UCs', 'Junto com as UCs', 'Saída', 'Indic.', 'Conteúdos'];
  const lista = (t) => (t ? String(t).split(',').join(', ') : '—');
  const saida = (id) => d.saidas.find((s) => s.id === id)?.ordem ?? '';
  return h('div', {},
    h('div', { class: 'd-flex flex-wrap gap-2 mb-3' },
      pode('ucs', 2) ? h('button', { class: 'btn btn-primary', onclick: () => formUc(d, null) }, icone('plus-lg'), livre ? ' Novo módulo / UC' : ' Nova UC') : null,
      pode('ucs', 2) ? h('button', { class: 'btn btn-outline-primary', onclick: () => reaproveitarUc(d) }, icone('copy'), ' Reaproveitar UC de outro curso') : null),
    h('p', { class: 'small text-muted' }, d.curso.arredondamento === 'Automático'
      ? `Dias (automático): por conteúdo no turno em que os conteúdos fecham em dias inteiros; onde não fecham (ex.: 4 h na noite de 3,5 h) as horas correm dentro da UC e só o último dia fica parcial. "Pode faltar" usa ${100 - d.curso.frequencia_minima}% da carga (MEC).`
      : d.curso.arredondamento === 'Por conteúdo'
      ? `Dias = cada conteúdo ÷ horas por dia, arredondado para cima. "Pode faltar" usa ${100 - d.curso.frequencia_minima}% da carga (MEC): acima disso o aluno reprova por falta na UC.`
      : `Dias = carga horária da UC ÷ horas por dia, arredondado para cima; as horas correm de um conteúdo para o outro e só o último dia fica parcial. "Pode faltar" usa ${100 - d.curso.frequencia_minima}% da carga (MEC): acima disso o aluno reprova por falta na UC.`),
    tabela(cab, d.ucs.map((u) => {
      const comuns = [u.calculo.chave,
        h('div', {}, u.nome, u.tipo !== 'Competência' ? h('div', { class: 'small text-muted' }, u.tipo) : null, u.origem_chave ? h('div', { class: 'small text-muted' }, `Reaproveitada de ${u.origem_chave}`) : null),
        `${fmt(u.ch)}h${u.ch_ead ? ` (${fmt(u.ch_ead)}h EAD)` : ''}`,
        `${u.calculo.dias_diurno} / ${u.calculo.dias_noturno}`,
        u.calculo.limite_falta_h === null ? 'Só menção' : `${fmt(u.calculo.limite_falta_h)}h (${u.calculo.limite_falta_dias_diurno} / ${u.calculo.limite_falta_dias_noturno} dias)`];
      const fim = selo(u.calculo.situacao, COR[u.calculo.situacao]);
      return linha(cab, livre ? [...comuns, fim] : [...comuns, u.correquisito_texto, lista(u.apos_ucs), lista(u.concomitante_ucs), saida(u.saida_id), `${u.indicadores_cadastrados}${u.qtd_indicadores === null ? '' : `/${u.qtd_indicadores}`}`, fim], () => formUc(d, u));
    }), 'Nenhuma UC cadastrada.'));
}

// ---------- Conteúdos / competências ----------
function formConteudo(d, uc, k) {
  const defs = ent('conteudos').campos.map((x) => (x.nome === 'docente_id'
    ? { ...x, tipo: 'enum', opcoes: [{ valor: '', texto: 'A definir' }, ...(d.docentes || []).map((p) => ({ valor: p.id, texto: p.nome }))] } : x));
  const outros = d.conteudos.filter((x) => x.uc_id === uc.id && x.id !== k?.id);
  const somaOutros = outros.reduce((s, x) => s + dec(x.ch), 0);
  const saldo = Math.max(0, (dec(uc.ch) - somaOutros) / 10);
  const form = editor({ titulo: k ? `Editar conteúdo ${uc.calculo.chave}-${k.numero}` : `Novo conteúdo - ${uc.calculo.chave}`, defs,
    secoes: [['Identificação', ['numero', 'nome', 'ch', 'docente_id'], true], ['Detalhamento', ['descricao', 'observacoes'], true]],
    valores: k || { ch: saldo || '' }, url: k ? `/conteudos/${k.id}` : `/ucs/${uc.id}/conteudos`, existe: Boolean(k), nivel: 'conteudos',
    podeExcluir: 'Excluir este conteúdo? Os indicadores ligados a ele ficam sem conteúdo.',
    extra: (f) => {
      const alvo = h('div', { class: 'alert alert-light border small mt-3 mb-0' });
      const atualizar = () => {
        const total = (somaOutros + dec(f.elements.ch.value || 0)) / 10;
        const dif = (dec(total) - dec(uc.ch)) / 10;
        alvo.textContent = `UC de ${fmt(uc.ch)}h; com este conteúdo os conteúdos somam ${fmt(total)}h. `
          + (dif < 0 ? `Faltam ${fmt(-dif)}h: a soma nunca pode ficar abaixo da carga do PC.` : dif > 0 ? `Excede em ${fmt(dif)}h.` : 'Fecha exatamente a carga da UC.');
      };
      f.elements.ch.addEventListener('input', atualizar);
      atualizar();
      return alvo;
    } });
  return form;
}
function abaConteudos(d) {
  const c = d.curso;
  const comp = d.ucs.filter((u) => u.tipo !== 'Palestra/Evento');
  const nomeDoc = (id) => d.docentes?.find((p) => p.id === id)?.nome || '';
  const sel = h('select', { class: 'form-select w-auto mb-3', 'aria-label': 'Filtrar UC', onchange: () => desenhar() },
    h('option', { value: '' }, 'Todas as UCs'), comp.map((u) => h('option', { value: u.id }, `${u.calculo.chave} - ${u.nome.slice(0, 70)}`)));
  const area = h('div');
  const desenhar = () => area.replaceChildren(...comp.filter((u) => !sel.value || String(u.id) === sel.value).map((u) => {
    const k = u.calculo, lst = d.conteudos.filter((x) => x.uc_id === u.id);
    const cab = ['Chave', 'Conteúdo / competência', 'CH', 'Dias manhã/tarde', 'Dias noite', 'Docente'];
    return cartaoUc({ escopo: `cur-cont:${c.id}`, id: u.id, padrao: comp.length <= 4, forcar: Boolean(sel.value),
      titulo: h('span', {}, h('strong', {}, k.chave), ` ${u.nome}`),
      extras: [selo(k.situacao, COR[k.situacao]), h('span', { class: 'small' }, `${fmt(k.soma_conteudos)}h de ${fmt(u.ch)}h · ${lst.length} conteúdo(s)`),
        pode('conteudos', 2) ? h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => formConteudo(d, u, null) }, icone('plus-lg'), ' Conteúdo') : null],
      corpo: [h('p', { class: 'small text-muted mb-2' },
        `Dias necessários (${c.arredondamento.toLowerCase()}): ${k.dias_diurno} manhã/tarde (${k.modo_diurno.toLowerCase()}), ${k.dias_noturno} noite (${k.modo_noturno.toLowerCase()}). `
        + `Arredondando por conteúdo: ${k.por_conteudo.diurno}/${k.por_conteudo.noturno}; por UC: ${k.por_uc.diurno}/${k.por_uc.noturno}. `
        + `Sobra no turno da noite: ${fmt(k.excesso_noturno)}h.`),
      tabela(cab, lst.map((x) => {
        const kk = calcularConteudo(x, c);
        return linha(cab, [`${k.chave}-${x.numero}`, x.nome, `${fmt(x.ch)}h`, kk.d, kk.n, nomeDoc(x.docente_id)], () => formConteudo(d, u, x));
      }), 'Sem conteúdos.')] });
  }));
  desenhar();
  return h('div', {}, h('div', { class: 'd-flex flex-wrap align-items-start' }, sel, barraRecolher(area)), area);
}
function calcularConteudo(x, c) {
  return { d: Math.ceil(dec(x.ch) / dec(c.horas_dia_diurno)), n: Math.ceil(dec(x.ch) / dec(c.horas_dia_noturno)) };
}

// ---------- Indicadores ----------
function formIndicador(d, uc, i) {
  const defs = ent('indicadores').campos.map((x) => (x.nome === 'conteudo_id'
    ? { ...x, tipo: 'enum', opcoes: [{ valor: '', texto: 'Toda a UC' }, ...d.conteudos.filter((k) => k.uc_id === uc.id).map((k) => ({ valor: k.id, texto: `${k.numero} - ${k.nome}` }))] } : x));
  return editor({ titulo: i ? `Indicador ${i.numero} - ${uc.calculo.chave}` : `Novo indicador - ${uc.calculo.chave}`, defs, valores: i || {},
    secoes: [['Identificação', ['numero', 'conteudo_id', 'descricao'], true], ['Detalhamento', ['conhecimentos', 'correlacao', 'observacoes'], true]],
    url: i ? `/indicadores/${i.id}` : `/ucs/${uc.id}/indicadores`, existe: Boolean(i), nivel: 'indicadores', podeExcluir: 'Excluir este indicador?' });
}
function abaIndicadores(d) {
  const comp = d.ucs.filter((u) => u.tipo !== 'Palestra/Evento');
  const sel = h('select', { class: 'form-select w-auto mb-3', 'aria-label': 'Filtrar UC', onchange: () => desenhar() },
    h('option', { value: '' }, 'Todas as UCs'), comp.map((u) => h('option', { value: u.id }, `${u.calculo.chave} - ${u.nome.slice(0, 70)}`)));
  const area = h('div');
  const desenhar = () => area.replaceChildren(...comp.filter((u) => !sel.value || String(u.id) === sel.value).map((u) => {
    const lst = d.indicadores.filter((x) => x.uc_id === u.id);
    return cartaoUc({ escopo: `cur-ind:${d.curso.id}`, id: u.id, padrao: comp.length <= 4, forcar: Boolean(sel.value),
      titulo: h('span', {}, h('strong', {}, u.calculo.chave), ` ${u.nome}`),
      extras: [selo(`${lst.length}${u.qtd_indicadores === null ? '' : ` de ${u.qtd_indicadores}`} indicador(es)`, u.qtd_indicadores !== null && lst.length !== u.qtd_indicadores ? 'warning' : 'success'),
        pode('indicadores', 2) ? h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => formIndicador(d, u, null) }, icone('plus-lg'), ' Indicador') : null],
      corpo: lst.length ? lst.map((i) => h('details', { class: 'border-top py-2' },
        h('summary', {}, h('strong', {}, `${i.numero}. `), i.descricao, i.correlacao ? h('small', { class: 'text-muted' }, ` (correlação: ${i.correlacao})`) : null),
        i.conteudo_id ? h('p', { class: 'small text-muted mb-1 mt-2' }, `Conteúdo: ${d.conteudos.find((k) => k.id === i.conteudo_id)?.nome || ''}`) : null,
        h('p', { class: 'pre mt-2 mb-2' }, i.conhecimentos || 'Sem conhecimentos informados.'),
        pode('indicadores', 2) ? h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: () => formIndicador(d, u, i) }, 'Editar') : null))
        : h('p', { class: 'text-muted mb-0' }, 'Nenhum indicador.') });
  }));
  desenhar();
  return h('div', {}, h('div', { class: 'd-flex flex-wrap align-items-start' }, sel, barraRecolher(area)), area);
}

// ---------- Projeto Integrador ----------
async function abaProjetos(d) {
  const r = await api(`/cursos/${d.curso.id}/projetos`);
  const formProjeto = (uc, p) => {
    const turma = { nome: 'turma_id', rotulo: 'Turma (em branco = padrão do curso, vale para todas)', tipo: 'enum', col: 12,
      opcoes: [{ valor: '', texto: 'Padrão do curso' }, ...r.turmas.map((t) => ({ valor: t.id, texto: t.codigo }))] };
    return editor({ titulo: p ? `Projeto - ${uc.chave}` : `Novo projeto - ${uc.chave}`, defs: [turma, ...ent('projetos').campos],
      secoes: [['Identificação', ['turma_id', 'titulo', 'situacao'], true], ['Etapas do projeto', ['problematizacao', 'desenvolvimento', 'sintese', 'observacoes'], true]],
      valores: p || {}, url: p ? `/projetos/${p.id}` : `/ucs/${uc.id}/projetos`, existe: Boolean(p), nivel: 'projetos',
      podeExcluir: 'Excluir este projeto?' });
  };
  const bloco = (t, v) => (v ? h('div', { class: 'mb-2' }, h('div', { class: 'fw-semibold small text-uppercase text-muted' }, t), h('p', { class: 'pre mb-0' }, v)) : null);
  if (!r.ucs.length) return h('p', { class: 'text-muted' }, 'Este curso não tem UC do tipo Projeto Integrador. Cadastre a UC (tipo "Projeto Integrador") na aba UCs.');
  return h('div', {}, h('p', { class: 'small text-muted' }, 'O projeto fica ligado à UC de projeto e vale para todas as turmas. Cada docente pode ajustá-lo quando quiser; se preferir, crie uma versão só para uma turma. Etapas conforme o PO/PC: problematização, desenvolvimento e síntese.'),
    r.ucs.map((uc) => h('div', { class: 'card mb-3' }, h('div', { class: 'card-body' },
      h('div', { class: 'd-flex flex-wrap gap-2 align-items-center mb-2' },
        h('div', { class: 'me-auto' }, h('strong', {}, uc.chave), ` ${uc.nome} · ${fmt(uc.ch)}h`,
          h('div', { class: 'small text-muted' }, uc.abrange.length ? `Reúne as competências e conteúdos das UCs ${uc.abrange.join(', ')}` : 'Informe o correquisito da UC para ver quais UCs o projeto reúne')),
        pode('projetos', 2) ? h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => formProjeto(uc, null) }, icone('plus-lg'), ' Projeto') : null),
      r.projetos.filter((p) => p.uc_id === uc.id).map((p) => h('details', { class: 'border-top py-2' },
        h('summary', {}, h('strong', {}, p.titulo), ' ', selo(p.turma_codigo ? `Turma ${p.turma_codigo}` : 'Padrão do curso', p.turma_codigo ? 'info' : 'primary'), ' ', p.situacao === 'Arquivado' ? selo('Arquivado', 'secondary') : null,
          h('small', { class: 'text-muted ms-2' }, p.atualizado_por_nome ? `atualizado por ${p.atualizado_por_nome}` : '')),
        h('div', { class: 'mt-2' }, bloco('Problematização', p.problematizacao), bloco('Desenvolvimento', p.desenvolvimento), bloco('Síntese', p.sintese), bloco('Observações', p.observacoes),
          pode('projetos', 2) ? h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: () => formProjeto(uc, p) }, 'Editar') : null))),
      r.projetos.some((p) => p.uc_id === uc.id) ? null : h('p', { class: 'text-muted mb-0' }, 'Nenhum projeto cadastrado.')))));
}

// ---------- Aulas EAD (só aparece quando o curso tem EAD) ----------
async function abaEad(d) {
  const r = await api(`/cursos/${d.curso.id}/ead`);
  const TIPO_COR = { Pesquisa: 'info', Trabalho: 'primary', Projeto: 'success', Avaliação: 'danger' };
  const formAtividade = (uc, a) => {
    const defs = [{ nome: 'turma_id', rotulo: 'Turma (em branco = padrão do curso, vale para todas)', tipo: 'enum', col: 12,
      opcoes: [{ valor: '', texto: 'Padrão do curso' }, ...r.turmas.map((t) => ({ valor: t.id, texto: t.codigo }))] },
    ...ent('atividades_ead').campos.map((x) => (x.nome === 'conteudo_id'
      ? { ...x, tipo: 'enum', opcoes: [{ valor: '', texto: 'Toda a UC' }, ...r.conteudos.filter((k) => k.uc_id === uc.id).map((k) => ({ valor: k.id, texto: `${k.numero} - ${k.nome}` }))] } : x))];
    const doUc = r.atividades.filter((x) => x.uc_id === uc.id && x.id !== a?.id && !x.turma_id && x.situacao !== 'Arquivada');
    const planejadas = doUc.reduce((t, x) => t + dec(x.ch), 0);
    return editor({ titulo: a ? `Atividade EAD ${a.numero} - ${uc.chave}` : `Nova atividade EAD - ${uc.chave}`, defs,
      secoes: [['Identificação', ['turma_id', 'numero', 'titulo', 'tipo', 'ch', 'situacao', 'conteudo_id'], true], ['Plataforma e entrega', ['plataforma', 'entrega'], true],
        ['Orientações', ['objetivo', 'orientacoes', 'criterios', 'observacoes'], true]],
      valores: a || { numero: doUc.length + 1, ch: Math.max(0, (dec(uc.ch_ead) - planejadas) / 10) || '' },
      url: a ? `/ead/${a.id}` : `/ucs/${uc.id}/ead`, existe: Boolean(a), nivel: 'projetos', podeExcluir: 'Excluir esta atividade EAD?',
      extra: (f) => {
        const alvo = h('div', { class: 'ed-resumo' });
        const atualizar = () => {
          if (f.elements.turma_id.value) { alvo.textContent = 'Atividade só desta turma: vale no lugar das atividades padrão do curso ao lançar as aulas EAD.'; return; }
          const total = (planejadas + dec(f.elements.ch.value || 0)) / 10, dif = (dec(total) - dec(uc.ch_ead)) / 10;
          alvo.textContent = `A UC tem ${fmt(uc.ch_ead)}h de EAD; com esta atividade ficam ${fmt(total)}h planejadas. ` + (dif < 0 ? `Faltam ${fmt(-dif)}h.` : dif > 0 ? `Excede em ${fmt(dif)}h.` : 'Fecha exatamente a carga EAD da UC.');
        };
        f.elements.ch.addEventListener('input', atualizar); f.elements.turma_id.addEventListener('change', atualizar);
        atualizar();
        return alvo;
      } });
  };
  const bloco = (t, v) => (v ? h('div', { class: 'mb-2' }, h('div', { class: 'fw-semibold small text-uppercase text-muted' }, t), h('p', { class: 'pre mb-0' }, v)) : null);
  if (!r.ucs.length) return h('p', { class: 'text-muted' }, 'Nenhuma UC deste curso tem horas EAD. Informe "Dessas, EAD (h)" na UC para planejar as aulas EAD.');
  return h('div', {}, h('p', { class: 'small text-muted' }, 'As atividades (pesquisa, trabalho, projeto...) planejam o que os alunos fazem nas horas EAD de cada UC. Ao lançar as aulas EAD da turma, cada aula recebe o título da atividade de mesmo número. Atividades de uma turma valem no lugar das padrão do curso.'),
    r.ucs.map((uc) => {
      const lst = r.atividades.filter((x) => x.uc_id === uc.id);
      const padrao = lst.filter((x) => !x.turma_id && x.situacao !== 'Arquivada');
      const plan = padrao.reduce((t, x) => t + dec(x.ch), 0) / 10;
      const ok = dec(plan) === dec(uc.ch_ead);
      return cartaoUc({ escopo: `cur-ead:${d.curso.id}`, id: uc.id, padrao: r.ucs.length <= 4,
        titulo: h('span', {}, h('strong', {}, uc.chave), ` ${uc.nome}`),
        extras: [selo(`${fmt(plan)}h de ${fmt(uc.ch_ead)}h EAD planejadas`, !padrao.length ? 'secondary' : ok ? 'success' : 'warning'),
          pode('projetos', 2) ? h('button', { class: 'btn btn-sm btn-outline-primary', onclick: () => formAtividade(uc, null) }, icone('plus-lg'), ' Atividade') : null],
        corpo: lst.length ? lst.map((a) => h('details', { class: 'border-top py-2' },
          h('summary', {}, h('strong', {}, `${a.numero}. ${a.titulo}`), ' ', selo(a.tipo, TIPO_COR[a.tipo] || 'secondary'), ' ', selo(`${fmt(a.ch)}h`, 'light'), ' ',
            selo(a.turma_codigo ? `Turma ${a.turma_codigo}` : 'Padrão do curso', a.turma_codigo ? 'info' : 'primary'), ' ', a.situacao !== 'Planejada' ? selo(a.situacao, a.situacao === 'Concluída' ? 'success' : 'secondary') : null),
          h('div', { class: 'mt-2' },
            a.conteudo_nome ? h('p', { class: 'small text-muted mb-1' }, `Conteúdo: ${a.conteudo_nome}`) : null,
            a.plataforma ? h('p', { class: 'small text-muted mb-1' }, `Plataforma: ${a.plataforma}`) : null,
            a.entrega ? h('p', { class: 'small text-muted mb-2' }, `Entrega: ${a.entrega}`) : null,
            bloco('Objetivo', a.objetivo), bloco('Orientações ao aluno', a.orientacoes), bloco('Critérios de avaliação', a.criterios), bloco('Observações', a.observacoes),
            h('div', { class: 'small text-muted mb-2' }, a.atualizado_por_nome ? `atualizado por ${a.atualizado_por_nome}` : ''),
            pode('projetos', 2) ? h('button', { class: 'btn btn-sm btn-outline-secondary', onclick: () => formAtividade(uc, a) }, 'Editar') : null)))
          : h('p', { class: 'text-muted mb-0' }, 'Nenhuma atividade planejada para o EAD desta UC.') });
    }));
}
