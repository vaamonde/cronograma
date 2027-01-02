// Assistente "Turma nova", "Montar plano e aulas" e "Copiar turma"
import { h, icone, api, aviso, modal, dataBR } from './base.js';
import { campos, ler } from './form.js';

const DIAS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const TIPOS = { turma: 'conflito com outra aula da turma', docente: 'conflito de docente', sala: 'conflito de sala', calendario: 'dia sem aula no calendário',
  escala: 'fora da escala do docente', contrato: 'fora do contrato do docente', capacidade: 'sala menor que a turma' };
const NOMES_DIA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const diaDe = (d) => NOMES_DIA[new Date(`${d}T12:00:00`).getDay()];

// Resumo legível do que foi (ou será) feito
function resumo(r) {
  const itens = [];
  const li = (txt, cls = '') => itens.push(h('li', { class: cls }, txt));
  if (r.somente_plano) li(`Plano copiado de ${r.origem} para ${r.codigo}. A agenda não foi alterada.`);
  else if (r.origem) li(`Cópia de ${r.origem}: ${r.codigo}.`);
  const nPlano = r.plano.aulas ?? r.plano.criadas;
  li(`Plano Coletivo: ${nPlano} aula(s) planejada(s) criada(s)${r.plano.aulas != null && r.plano.criadas !== r.plano.aulas ? ' (uma por conteúdo)' : ''}.`);
  if (r.copia) {
    li(`Copiados da turma de origem: ${r.copia.docentes} docente(s) e ${r.copia.planejadas} aula(s) planejada(s). A aula executada nunca é copiada.`);
    if (r.copia.mantidos) li(`${r.copia.mantidos} item(ns) que já estavam preenchidos nesta turma foram mantidos.`, 'text-muted');
    if (r.copia.docentes_ignorados) li(`${r.copia.docentes_ignorados} docente(s) da turma antiga estão inativos ou fora da unidade e ficaram "a definir".`, 'text-warning-emphasis');
  }
  if (r.aulas) {
    const dividido = r.aulas.criadas && r.aulas.dias && r.aulas.dias !== r.aulas.criadas;
    li(r.aulas.criadas ? `Agenda: ${dividido ? `${r.aulas.dias} dia(s) de aula` : `${r.aulas.criadas} aula(s)`}, de ${dataBR(r.aulas.primeira)} (${diaDe(r.aulas.primeira)}) até ${dataBR(r.aulas.ultima)} (${diaDe(r.aulas.ultima)}).` : 'Agenda: nenhuma aula nova (já estava completa).');
    if (r.aulas.sequencia?.length) li(`Sequência do PO aplicada: ${r.aulas.sequencia.map((s) => `${s.chave} (${dataBR(s.inicio)} a ${dataBR(s.fim)})`).join(' · ')}.`, 'text-muted');
    if (dividido || (r.aulas.dias && r.plano.aulas != null && r.aulas.dias > r.plano.aulas)) li(`Aula menor que a do plano (ex.: noite de 3,5 h): as ${nPlano} aulas do Plano ocupam ${r.aulas.dias} dias de aula. O conteúdo que não cabe em um dia continua no dia seguinte, e o dia é dividido entre dois conteúdos. Na Agenda aparece um cartão por dia, e o Plano mostra as datas de cada aula.`, 'text-info-emphasis');
    if (r.aulas.inicio_ajustado) li(`O início pedido (${dataBR(r.aulas.inicio_pedido)}, ${diaDe(r.aulas.inicio_pedido)}) não é dia de aula; a primeira aula ficou em ${dataBR(r.aulas.primeira)}.`, 'text-warning-emphasis');
    const av = Object.entries(r.aulas.avisos || {});
    if (av.length) av.forEach(([t, n]) => li(`${n} aula(s) com ${TIPOS[t] || t}. Veja e ajuste na Agenda da turma.`, 'text-warning-emphasis'));
    else if (r.aulas.criadas) li('Sem conflitos de docente, sala, calendário ou escala.', 'text-success');
  }
  (r.conferencias || []).forEach((c) => li(c.texto, c.nivel === 'warning' ? 'text-warning-emphasis' : 'text-muted'));
  if (r.ucs_sem_conteudo?.length) li(`UCs sem conteúdos (não entram no plano): ${r.ucs_sem_conteudo.join('; ')}.`, 'text-muted');
  return h('ul', { class: 'mb-0' }, ...itens);
}

// Modal com formulário, botão "Conferir" (simula, não grava) e botão principal (grava)
async function janela({ titulo, defs, valores, rota, rotuloBotao, extra, aoDigitar, depois, corpoExtra }) {
  const salas = await api('/salas').catch(() => []);
  const todas = defs.map((x) => (x.nome === 'sala_id' ? { ...x, opcoes: [...salas.filter((s) => s.ativo !== 0).map((s) => ({ valor: s.id, texto: `${s.acronimo} - ${s.nome}${s.capacidade_alunos ? ` (${s.capacidade_alunos})` : ''}` }))] } : x));
  const form = h('form', { novalidate: false }, campos(todas, valores, 'as'));
  const vazio = defs.find((x) => x.nome === 'sala_id');
  if (vazio) form.elements.sala_id.options[0].textContent = vazio.vazio;
  const saida = h('div', { class: 'mt-3' });
  const erro = h('div', { class: 'alert alert-danger d-none mt-3', role: 'alert' });
  const corpo = () => { const o = ler(form, todas); if (extra) Object.assign(o, extra(form)); return o; };
  const executar = async (simular) => {
    erro.classList.add('d-none');
    if (!form.reportValidity()) return;
    const bs = form.querySelectorAll('button');
    bs.forEach((b) => { b.disabled = true; });
    try {
      const r = await api(`${rota}${simular ? '?simular=1' : ''}`, { method: 'POST', body: corpo() });
      saida.replaceChildren(h('div', { class: `alert ${simular ? 'alert-info' : 'alert-success'} mb-0` },
        h('strong', {}, simular ? 'Prévia (nada foi gravado):' : 'Pronto!'), resumo(r)));
      if (!simular) { aviso('Turma montada.'); m.hide(); depois(r); }
    } catch (e) { saida.replaceChildren(); erro.textContent = e.message; erro.classList.remove('d-none'); }
    finally { bs.forEach((b) => { b.disabled = false; }); }
  };
  const barra = h('div', { class: 'd-flex flex-wrap gap-2 mt-3' },
    h('button', { type: 'button', class: 'btn btn-outline-primary', onclick: () => executar(true) }, icone('eye'), ' Conferir antes (não grava)'),
    h('button', { type: 'button', class: 'btn btn-primary', onclick: () => executar(false) }, icone('magic'), ` ${rotuloBotao}`));
  const m = modal(titulo, h('div', {}, corpoExtra || null, form, barra, erro, saida), { largo: true });
  aoDigitar?.(form);
  return m;
}

const SIM_NAO = (nome, rotulo, ajuda) => ({ nome, rotulo, tipo: 'bool', col: 12, inicial: 1, ajuda });

export async function assistenteNova(cursos) {
  const ativos = cursos.filter((c) => c.situacao !== 'Encerrado');
  if (!ativos.length) { aviso('Cadastre um curso antes de criar a turma.', 'warning'); return; }
  const defs = [
    { nome: 'curso_id', rotulo: 'Curso', tipo: 'enum', obrig: true, col: 8, opcoes: ativos.map((c) => ({ valor: c.id, texto: `${c.acronimo} - ${c.nome} (v${c.versao})` })) },
    { nome: 'periodo', rotulo: 'Período', tipo: 'enum', obrig: true, col: 4, opcoes: ['Manhã', 'Tarde', 'Noite'] },
    { nome: 'data_inicio', rotulo: 'Início do curso', tipo: 'data', obrig: true, col: 4 },
    { nome: 'codigo', rotulo: 'Turma (código)', tipo: 'texto', obrig: true, col: 4, max: 40, dica: 'Sugerido automaticamente.' },
    { nome: 'id_ss', rotulo: 'ID no Sistema SS', tipo: 'texto', col: 4, max: 30 },
    { nome: 'qtd_alunos_inicio', rotulo: 'Alunos no início', tipo: 'int', col: 4, min: 0, maxv: 500 },
    { nome: 'sala_id', rotulo: 'Sala padrão das aulas', tipo: 'enum', col: 8, vazio: 'Definir depois', opcoes: [] },
    { nome: 'dias_semana', rotulo: 'Dias de aula presenciais', tipo: 'set', obrig: true, col: 12, inicial: 'Segunda,Terça,Quarta,Quinta,Sexta', opcoes: DIAS },
    { nome: 'dia_ead', rotulo: 'Dia das aulas EAD', tipo: 'enum', col: 4, opcoes: DIAS, dica: 'Só para curso com EAD (ex.: Sexta). As aulas EAD são lançadas junto.' },
    SIM_NAO('lancar_aulas', 'Lançar as aulas na agenda (usa o calendário e os feriados)'),
  ];
  const aoDigitar = (form) => {
    let automatico = true;
    form.elements.codigo.addEventListener('input', () => { automatico = false; });
    const sugerir = async () => {
      if (!form.elements.curso_id.value) return;
      try {
        const s = await api(`/turmas/assistente/sugestao?curso_id=${form.elements.curso_id.value}&periodo=${encodeURIComponent(form.elements.periodo.value)}`);
        if (automatico || !form.elements.codigo.value) { form.elements.codigo.value = s.codigo; automatico = true; }
      } catch { /* a sugestão é só uma ajuda */ }
    };
    // Curso com EAD: sugere a sexta como dia do EAD e tira a sexta dos dias presenciais (o usuário pode trocar)
    const ead = () => {
      const c = ativos.find((x) => x.id === Number(form.elements.curso_id.value));
      if (Number(c?.ch_ead) > 0) {
        if (!form.elements.dia_ead.value) form.elements.dia_ead.value = 'Sexta';
        const sx = form.querySelector('input[data-set][name="dias_semana"][value="Sexta"]');
        if (sx && form.elements.dia_ead.value === 'Sexta') sx.checked = false;
      } else form.elements.dia_ead.value = '';
    };
    form.elements.curso_id.addEventListener('change', () => { sugerir(); ead(); });
    form.elements.periodo.addEventListener('change', sugerir);
    sugerir(); ead();
  };
  await janela({ titulo: 'Turma nova (assistente)', defs, valores: { curso_id: ativos[0].id, periodo: 'Manhã' }, rota: '/turmas/assistente',
    rotuloBotao: 'Criar turma, plano e aulas', aoDigitar, depois: (r) => { window.location.hash = `#/turmas/${r.id}`; },
    corpoExtra: h('p', { class: 'text-muted small' }, 'Escolha o curso, a data e os dias: o sistema cria a turma, gera o Plano Coletivo e lança as aulas na ordem das UCs, pulando feriados, recessos e emendas. Use "Conferir antes" para ver o resultado sem gravar.') });
}

// Turma que já existe mas está sem plano/aulas (ou incompleta)
export async function montar(turma, depois) {
  const defs = [
    { nome: 'data_inicio', rotulo: 'Início das aulas', tipo: 'data', obrig: true, col: 6 },
    { nome: 'sala_id', rotulo: 'Sala padrão das aulas', tipo: 'enum', col: 6, vazio: 'Definir depois', opcoes: [] },
    SIM_NAO('lancar_aulas', 'Lançar as aulas na agenda (usa o calendário e os feriados)'),
  ];
  await janela({ titulo: `Gerar plano e aulas - ${turma.codigo}`, defs, valores: { data_inicio: turma.data_inicio || '' }, rota: `/turmas/${turma.id}/montar`,
    rotuloBotao: 'Gerar o que falta', depois, corpoExtra: h('p', { class: 'text-muted small' }, 'Completa só o que falta: o que já existe no Plano Coletivo e na agenda não é duplicado.') });
}

export async function copiar(turma) {
  const defs = [
    { nome: 'codigo', rotulo: 'Código da nova turma', tipo: 'texto', obrig: true, col: 4, max: 40 },
    { nome: 'data_inicio', rotulo: 'Início da nova turma', tipo: 'data', obrig: true, col: 4 },
    { nome: 'id_ss', rotulo: 'ID no Sistema SS', tipo: 'texto', col: 4, max: 30 },
    { nome: 'periodo', rotulo: 'Período', tipo: 'enum', col: 4, opcoes: ['Manhã', 'Tarde', 'Noite'] },
    { nome: 'sala_id', rotulo: 'Sala padrão das aulas', tipo: 'enum', col: 8, vazio: 'Igual à turma de origem', opcoes: [] },
    { nome: 'dias_semana', rotulo: 'Dias de aula presenciais', tipo: 'set', obrig: true, col: 12, opcoes: DIAS },
    ...(turma.dia_ead ? [{ nome: 'dia_ead', rotulo: 'Dia das aulas EAD', tipo: 'enum', col: 4, opcoes: DIAS }] : []),
    SIM_NAO('copiar_docentes', 'Copiar os docentes de cada conteúdo (só os que ainda estão ativos na unidade)'),
    SIM_NAO('copiar_planejamento', 'Copiar "aula planejada" e "recursos" (a aula executada nunca é copiada)'),
    SIM_NAO('lancar_aulas', 'Lançar as aulas na agenda com as datas do novo ano (calendário e feriados)'),
  ];
  await janela({ titulo: `Copiar turma ${turma.codigo}`, defs, valores: { periodo: turma.periodo, dias_semana: turma.dias_semana, dia_ead: turma.dia_ead || '', id_ss: '' }, rota: `/turmas/${turma.id}/copiar`,
    rotuloBotao: 'Criar cópia', depois: (r) => { window.location.hash = `#/turmas/${r.id}`; },
    extra: (f) => ({ sala_id: f.elements.sala_id.value || undefined }),
    corpoExtra: h('p', { class: 'text-muted small' }, `Cria uma turma nova do mesmo curso, mantendo a sequência de conteúdos usada em ${turma.codigo}, e recalcula as datas com o calendário do novo ano.`) });
}

// Copiar o Plano Coletivo de outra turma do mesmo curso para uma turma que já existe
export async function copiarPlanoDe(turma, depois) {
  const outras = (await api('/turmas')).filter((x) => x.curso_id === turma.curso_id && x.id !== turma.id);
  if (!outras.length) { aviso('Não há outra turma deste curso para copiar.', 'info'); return; }
  const defs = [
    { nome: 'origem_id', rotulo: 'Copiar de qual turma?', tipo: 'enum', obrig: true, col: 12, opcoes: outras.map((x) => ({ valor: x.id, texto: `${x.codigo} - ${x.periodo}${x.data_inicio ? ` (início ${dataBR(x.data_inicio)})` : ''}` })) },
    SIM_NAO('copiar_docentes', 'Copiar o docente de cada conteúdo (só ativos na unidade)'),
    SIM_NAO('copiar_planejamento', 'Copiar "aula planejada" e "recursos"'),
  ];
  await janela({ titulo: `Copiar plano para ${turma.codigo}`, defs, valores: {}, rota: `/turmas/${turma.id}/plano/copiar-de`, rotuloBotao: 'Copiar plano', depois,
    corpoExtra: h('p', { class: 'text-muted small' }, 'Copia só o Plano Coletivo; a agenda não muda. O que já está preenchido nesta turma não é sobrescrito, e a aula executada nunca é copiada.') });
}

// Importação de turmas por CSV
export function importarCsv(depois) {
  const arquivo = h('input', { type: 'file', class: 'form-control', accept: '.csv,text/csv,text/plain', 'aria-label': 'Arquivo CSV' });
  const montarTudo = h('input', { type: 'checkbox', class: 'form-check-input', id: 'imp-montar', checked: true });
  const saida = h('div', { class: 'mt-3' });
  const erro = h('div', { class: 'alert alert-danger d-none mt-3', role: 'alert' });
  const modelo = async () => {
    const r = await api('/turmas/importar/modelo');
    const a = h('a', { href: URL.createObjectURL(new Blob(['\uFEFF', r.csv], { type: 'text/csv;charset=utf-8' })), download: 'modelo-turmas.csv' });
    document.body.append(a); a.click(); a.remove();
  };
  const executar = async (simular) => {
    erro.classList.add('d-none');
    if (!arquivo.files[0]) { erro.textContent = 'Escolha o arquivo CSV.'; erro.classList.remove('d-none'); return; }
    const bs = corpo.querySelectorAll('button'); bs.forEach((b) => { b.disabled = true; });
    try {
      const csv = await arquivo.files[0].text();
      const r = await api(`/turmas/importar${simular ? '?simular=1' : ''}`, { method: 'POST', body: { csv, montar: montarTudo.checked } });
      const lin = (t) => h('tr', {}, h('td', {}, t.linha), h('td', {}, t.codigo), h('td', {}, montarTudo.checked ? `${t.plano} / ${t.aulas}` : '-'),
        h('td', {}, t.primeira ? `${dataBR(t.primeira)} a ${dataBR(t.ultima)}` : ''), h('td', {}, t.avisos ? `${t.avisos} aviso(s)` : ''));
      saida.replaceChildren(r.erros?.length
        ? h('div', { class: 'alert alert-danger mb-0' }, h('strong', {}, `${r.erros.length} linha(s) com problema (${r.validas} ok):`), h('ul', { class: 'mb-0' }, r.erros.map((x) => h('li', {}, `Linha ${x.linha}: ${x.erro}`))))
        : h('div', { class: `alert ${simular ? 'alert-info' : 'alert-success'} mb-0` }, h('strong', {}, simular ? `Prévia (nada foi gravado): ${r.total} turma(s) prontas.` : `${r.total} turma(s) importada(s).`),
          h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm mb-0' }, h('thead', {}, h('tr', {}, ['Linha', 'Turma', 'Plano / aulas', 'Período das aulas', ''].map((x) => h('th', {}, x)))), h('tbody', {}, r.turmas.map(lin))))));
      if (!simular) { aviso('Turmas importadas.'); m.hide(); depois(); }
    } catch (e) { saida.replaceChildren(); erro.textContent = e.message; erro.classList.remove('d-none'); }
    finally { bs.forEach((b) => { b.disabled = false; }); }
  };
  const corpo = h('div', {},
    h('p', { class: 'text-muted small' }, 'Colunas: codigo, curso (sigla), periodo, data_inicio (dd/mm/aaaa), dias (ex.: Seg-Sex) e, opcionais, id_ss, qtd_alunos, sala, codigo_oferta, hora_entrada, hora_saida. Separador ; ou , (Excel). Tudo ou nada: se uma linha tiver erro, nenhuma turma é criada.'),
    h('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary mb-3', onclick: modelo }, icone('download'), ' Baixar modelo CSV'),
    arquivo,
    h('div', { class: 'form-check mt-3' }, montarTudo, h('label', { class: 'form-check-label', for: 'imp-montar' }, 'Gerar o Plano Coletivo e lançar as aulas de cada turma')),
    h('div', { class: 'd-flex flex-wrap gap-2 mt-3' },
      h('button', { type: 'button', class: 'btn btn-outline-primary', onclick: () => executar(true) }, icone('eye'), ' Conferir antes (não grava)'),
      h('button', { type: 'button', class: 'btn btn-primary', onclick: () => executar(false) }, icone('upload'), ' Importar turmas')),
    erro, saida);
  const m = modal('Importar turmas (CSV)', corpo, { largo: true });
}

// Ajuste do calendário de todas as turmas (depois de um feriado, recesso ou emenda novo)
export async function ajusteLote(depois) {
  const saida = h('div');
  const m = modal('Ajustar calendário de todas as turmas', saida, { largo: true });
  const carregar = async () => {
    saida.replaceChildren(h('p', { class: 'text-muted' }, 'Conferindo as turmas...'));
    const r = await api('/aulas/ajustar-calendario-lote?simular=1', { method: 'POST', body: {} });
    const afetadas = r.turmas.filter((x) => x.alteradas || x.erro);
    if (!afetadas.length) { saida.replaceChildren(h('div', { class: 'alert alert-success mb-0' }, 'Nenhuma aula está em dia sem aula. O calendário de todas as turmas está em dia.')); return; }
    const marcas = new Map();
    const linhas = afetadas.map((x) => {
      const cb = h('input', { type: 'checkbox', class: 'form-check-input', checked: !x.erro, disabled: Boolean(x.erro), 'aria-label': `Ajustar ${x.codigo}` });
      marcas.set(x.id, cb);
      return h('tr', {}, h('td', {}, cb), h('td', {}, h('strong', {}, x.codigo), ` ${x.curso}`),
        h('td', {}, x.erro ? h('span', { class: 'text-danger' }, x.erro) : `${x.alteradas} aula(s), a partir de ${dataBR(x.de)} (→ ${dataBR(x.para)}), até ${dataBR(x.ultima)}`));
    });
    const erro = h('div', { class: 'alert alert-danger d-none mt-3' });
    saida.replaceChildren(
      h('p', { class: 'text-muted small' }, 'Aulas que caíram em dia sem aula (feriado, recesso, emenda) voltam para os próximos dias válidos, empurrando as seguintes. Aulas já executadas, canceladas e as marcadas como exceção não mudam.'),
      h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle' }, h('tbody', {}, linhas))),
      h('button', { type: 'button', class: 'btn btn-primary', onclick: async (ev) => {
        const ids = [...marcas].filter(([, cb]) => cb.checked).map(([id]) => id);
        if (!ids.length) return;
        ev.currentTarget.disabled = true;
        try {
          const f = await api('/aulas/ajustar-calendario-lote', { method: 'POST', body: { turma_ids: ids } });
          aviso(`${f.total_aulas} aula(s) ajustada(s) em ${f.turmas.filter((x) => x.alteradas).length} turma(s).`); m.hide(); depois?.();
        } catch (e) { erro.textContent = e.message; erro.classList.remove('d-none'); ev.currentTarget.disabled = false; }
      } }, icone('calendar-check'), ' Ajustar as turmas marcadas'), erro);
  };
  try { await carregar(); } catch (e) { saida.replaceChildren(h('div', { class: 'alert alert-danger' }, e.message)); }
}
