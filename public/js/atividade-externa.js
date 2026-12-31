// Bloco "Atividade externa" do formulário de aula: parceiro, local, transporte, custo, acompanhantes e autorização de menores.
import { h, api, tentar, aviso } from './base.js';

const TIPO = 'Atividade externa';
// Toda atividade externa entra na carga horária do curso; o docente do conteúdo, da UC ou do PI acompanha
const COMPUTA = [['Conteúdo', 'Conta num conteúdo (escolha o conteúdo acima)'], ['UC', 'Conta numa UC (escolha a UC abaixo)'], ['Projeto Integrador', 'Conta no Projeto Integrador (escolha a UC do projeto abaixo)']];
const ANTIGAS = [['Curso', 'Carga do curso, sem UC (registro antigo)'], ['Complementar', 'Complementar (registro antigo)']];

export function blocoExterna({ aula, docentes, coordena, form, turmaId }) {
  const dados = { externa: null, menores: [], parceiros: [] };
  const raiz = h('fieldset', { class: 'border rounded p-3 mt-3', hidden: true, disabled: !coordena });
  const campo = (rot, el, cls = 'col-md-6') => h('div', { class: cls }, h('label', { class: 'form-label mb-1' }, rot, el));
  const parceiro = h('select', { class: 'form-select', name: 'ext_parceiro' }, h('option', { value: '' }, 'Sem parceiro'));
  const computa = h('select', { class: 'form-select', name: 'ext_computa' }, COMPUTA.map(([v, t]) => h('option', { value: v }, t)));
  const ucSel = h('select', { class: 'form-select', name: 'ext_uc' }, h('option', { value: '' }, 'Selecione a UC...'));
  const campoUc = campo('UC onde as horas contam', ucSel, 'col-12');
  const local = h('input', { class: 'form-control', name: 'ext_local', maxlength: 160 });
  const transporte = h('input', { class: 'form-control', name: 'ext_transporte', maxlength: 120, placeholder: 'Ônibus fretado, van, a pé...' });
  const custo = h('input', { class: 'form-control', name: 'ext_custo', type: 'number', min: 0, step: '0.01' });
  const obs = h('input', { class: 'form-control', name: 'ext_obs', maxlength: 500 });
  const acomp = h('select', { class: 'form-select', name: 'ext_acomp', multiple: true, size: 4 }, docentes.map((x) => h('option', { value: x.id }, x.nome)));
  const menores = h('div', { class: 'mt-3' });

  raiz.append(h('legend', { class: 'float-none w-auto fs-6 px-2' }, 'Atividade externa'),
    h('div', { class: 'row g-2' },
      campo('Parceiro (empresa ou instituição)', parceiro), campo('Local', local),
      campo('Transporte', transporte), campo('Custo (R$)', custo, 'col-md-3'), campo('Onde contam as horas', computa, 'col-md-9'), campoUc,
      campo('Docentes acompanhantes (Ctrl para vários). O docente da aula acompanha sempre; se ele ficar em branco, o sistema usa o do conteúdo, da UC ou do PI no Plano Coletivo.', acomp, 'col-12'), campo('Observações', obs, 'col-12')),
    menores);

  function pintarMenores() {
    if (!aula) { menores.replaceChildren(h('p', { class: 'small text-muted mb-0' }, 'Depois de salvar, aqui aparecem os alunos menores de idade para registrar a autorização.')); return; }
    if (!dados.menores.length) { menores.replaceChildren(h('p', { class: 'small text-muted mb-0' }, 'Nenhum aluno menor de idade na turma nesta data.')); return; }
    const linhas = dados.menores.map((x) => {
      const s = h('select', { class: 'form-select form-select-sm', 'aria-label': `Autorização de ${x.nome}` }, ['Pendente', 'Autorizado', 'Não autorizado'].map((v) => h('option', { value: v, selected: v === x.situacao }, v)));
      s.addEventListener('change', () => { x.situacao = s.value; });
      return h('tr', {}, h('td', {}, x.nome), h('td', {}, `${x.idade} anos`), h('td', {}, s));
    });
    menores.replaceChildren(h('h3', { class: 'h6' }, 'Autorização dos menores de idade'),
      h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle mb-2' }, h('tbody', {}, ...linhas))),
      h('button', { type: 'button', class: 'btn btn-sm btn-outline-primary', onclick: tentar(async () => {
        await api(`/aulas/${aula.id}/autorizacoes`, { method: 'PUT', body: { autorizacoes: dados.menores.map((x) => ({ aluno_id: x.aluno_id, situacao: x.situacao, observacao: x.observacao })) } });
        aviso('Autorizações salvas.');
      }) }, 'Salvar autorizações'));
  }

  const alternar = () => { raiz.hidden = form.elements.tipo?.value !== TIPO; campoUc.hidden = !['UC', 'Projeto Integrador'].includes(computa.value); };
  computa.addEventListener('change', alternar);
  form.addEventListener('change', (e) => { if (e.target.name === 'tipo') alternar(); });

  async function carregar() {
    try { dados.parceiros = await api('/parceiros'); } catch { dados.parceiros = []; }
    try { const tid = turmaId || aula?.turma_id; const ucs = tid ? await api(`/turmas/${tid}/ucs-externa`) : []; ucSel.append(...ucs.map((u) => h('option', { value: u.id }, `UC ${u.numero} - ${u.nome.length > 70 ? `${u.nome.slice(0, 69)}…` : u.nome}`))); } catch { /* sem UCs */ }
    parceiro.append(...dados.parceiros.filter((p) => p.ativo).map((p) => h('option', { value: p.id }, p.nome)));
    if (aula && aula.tipo === TIPO) {
      const r = await api(`/aulas/${aula.id}/externa`);
      dados.externa = r.externa; dados.menores = r.menores || [];
      const e = r.externa || {};
      if (e.computa && !COMPUTA.some(([v]) => v === e.computa)) { const o = ANTIGAS.find(([v]) => v === e.computa); if (o) computa.append(h('option', { value: o[0] }, o[1])); }
      ucSel.value = e.uc_id || '';
      parceiro.value = e.parceiro_id || ''; computa.value = e.computa || 'Conteúdo'; local.value = e.local || ''; transporte.value = e.transporte || '';
      custo.value = e.custo ?? ''; obs.value = e.observacoes || '';
      const ids = new Set((e.acompanhantes || []).map((x) => String(x.id)));
      [...acomp.options].forEach((o) => { o.selected = ids.has(o.value); });
    }
    pintarMenores(); alternar();
  }
  const valores = () => ({ parceiro_id: parceiro.value || null, computa: computa.value, uc_id: ucSel.value || null, local: local.value, transporte: transporte.value, custo: custo.value, observacoes: obs.value,
    acompanhantes: [...acomp.selectedOptions].map((o) => Number(o.value)) });
  return { el: raiz, carregar, valores, ativo: () => form.elements.tipo?.value === TIPO };
}
