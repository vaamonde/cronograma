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
  if (r.origem) li(`Cópia de ${r.origem}: ${r.codigo}.`);
  li(`Plano Coletivo: ${r.plano.criadas} aula(s) planejada(s) criada(s).`);
  if (r.copia) {
    li(`Copiados da turma de origem: ${r.copia.docentes} docente(s) e ${r.copia.planejadas} aula(s) planejada(s). A aula executada nunca é copiada.`);
    if (r.copia.docentes_ignorados) li(`${r.copia.docentes_ignorados} docente(s) da turma antiga estão inativos ou fora da unidade e ficaram "a definir".`, 'text-warning-emphasis');
  }
  if (r.aulas) {
    li(r.aulas.criadas ? `Agenda: ${r.aulas.criadas} aula(s), de ${dataBR(r.aulas.primeira)} (${diaDe(r.aulas.primeira)}) até ${dataBR(r.aulas.ultima)} (${diaDe(r.aulas.ultima)}).` : 'Agenda: nenhuma aula nova (já estava completa).');
    if (r.aulas.inicio_ajustado) li(`O início pedido (${dataBR(r.aulas.inicio_pedido)}, ${diaDe(r.aulas.inicio_pedido)}) não é dia de aula; a primeira aula ficou em ${dataBR(r.aulas.primeira)}.`, 'text-warning-emphasis');
    const av = Object.entries(r.aulas.avisos || {});
    if (av.length) av.forEach(([t, n]) => li(`${n} aula(s) com ${TIPOS[t] || t}. Veja e ajuste na Agenda da turma.`, 'text-warning-emphasis'));
    else if (r.aulas.criadas) li('Sem conflitos de docente, sala, calendário ou escala.', 'text-success');
  }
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
    { nome: 'dias_semana', rotulo: 'Dias de aula', tipo: 'set', obrig: true, col: 12, inicial: 'Segunda,Terça,Quarta,Quinta,Sexta', opcoes: DIAS },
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
    form.elements.curso_id.addEventListener('change', sugerir);
    form.elements.periodo.addEventListener('change', sugerir);
    sugerir();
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
    { nome: 'dias_semana', rotulo: 'Dias de aula', tipo: 'set', obrig: true, col: 12, opcoes: DIAS },
    SIM_NAO('copiar_docentes', 'Copiar os docentes de cada conteúdo (só os que ainda estão ativos na unidade)'),
    SIM_NAO('copiar_planejamento', 'Copiar "aula planejada" e "recursos" (a aula executada nunca é copiada)'),
    SIM_NAO('lancar_aulas', 'Lançar as aulas na agenda com as datas do novo ano (calendário e feriados)'),
  ];
  await janela({ titulo: `Copiar turma ${turma.codigo}`, defs, valores: { periodo: turma.periodo, dias_semana: turma.dias_semana, id_ss: '' }, rota: `/turmas/${turma.id}/copiar`,
    rotuloBotao: 'Criar cópia', depois: (r) => { window.location.hash = `#/turmas/${r.id}`; },
    extra: (f) => ({ sala_id: f.elements.sala_id.value || undefined }),
    corpoExtra: h('p', { class: 'text-muted small' }, `Cria uma turma nova do mesmo curso, mantendo a sequência de conteúdos usada em ${turma.codigo}, e recalcula as datas com o calendário do novo ano.`) });
}
