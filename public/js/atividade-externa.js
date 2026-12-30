// Bloco "Atividade externa" do formulário de aula: parceiro, local, transporte, custo, acompanhantes e autorização de menores.
import { h, api, tentar, aviso } from './base.js';

const TIPO = 'Atividade externa';
const COMPUTA = [['Conteúdo', 'Conta como aula de um conteúdo (escolha o conteúdo acima)'], ['Curso', 'Conta como carga própria do curso (sem conteúdo)'], ['Complementar', 'Complementar: não conta dia nem horas']];

export function blocoExterna({ aula, docentes, coordena, form }) {
  const dados = { externa: null, menores: [], parceiros: [] };
  const raiz = h('fieldset', { class: 'border rounded p-3 mt-3', hidden: true, disabled: !coordena });
  const campo = (rot, el, cls = 'col-md-6') => h('div', { class: cls }, h('label', { class: 'form-label mb-1' }, rot, el));
  const parceiro = h('select', { class: 'form-select', name: 'ext_parceiro' }, h('option', { value: '' }, 'Sem parceiro'));
  const computa = h('select', { class: 'form-select', name: 'ext_computa' }, COMPUTA.map(([v, t]) => h('option', { value: v }, t)));
  const local = h('input', { class: 'form-control', name: 'ext_local', maxlength: 160 });
  const transporte = h('input', { class: 'form-control', name: 'ext_transporte', maxlength: 120, placeholder: 'Ônibus fretado, van, a pé...' });
  const custo = h('input', { class: 'form-control', name: 'ext_custo', type: 'number', min: 0, step: '0.01' });
  const obs = h('input', { class: 'form-control', name: 'ext_obs', maxlength: 500 });
  const acomp = h('select', { class: 'form-select', name: 'ext_acomp', multiple: true, size: 4 }, docentes.map((x) => h('option', { value: x.id }, x.nome)));
  const menores = h('div', { class: 'mt-3' });

  raiz.append(h('legend', { class: 'float-none w-auto fs-6 px-2' }, 'Atividade externa'),
    h('div', { class: 'row g-2' },
      campo('Parceiro (empresa ou instituição)', parceiro), campo('Local', local),
      campo('Transporte', transporte), campo('Custo (R$)', custo, 'col-md-3'), campo('Como contam as horas', computa, 'col-md-9'),
      campo('Docentes acompanhantes (Ctrl para vários)', acomp, 'col-12'), campo('Observações', obs, 'col-12')),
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

  const alternar = () => { raiz.hidden = form.elements.tipo?.value !== TIPO; };
  form.addEventListener('change', (e) => { if (e.target.name === 'tipo') alternar(); });

  async function carregar() {
    try { dados.parceiros = await api('/parceiros'); } catch { dados.parceiros = []; }
    parceiro.append(...dados.parceiros.filter((p) => p.ativo).map((p) => h('option', { value: p.id }, p.nome)));
    if (aula && aula.tipo === TIPO) {
      const r = await api(`/aulas/${aula.id}/externa`);
      dados.externa = r.externa; dados.menores = r.menores || [];
      const e = r.externa || {};
      parceiro.value = e.parceiro_id || ''; computa.value = e.computa || 'Conteúdo'; local.value = e.local || ''; transporte.value = e.transporte || '';
      custo.value = e.custo ?? ''; obs.value = e.observacoes || '';
      const ids = new Set((e.acompanhantes || []).map((x) => String(x.id)));
      [...acomp.options].forEach((o) => { o.selected = ids.has(o.value); });
    }
    pintarMenores(); alternar();
  }
  const valores = () => ({ parceiro_id: parceiro.value || null, computa: computa.value, local: local.value, transporte: transporte.value, custo: custo.value, observacoes: obs.value,
    acompanhantes: [...acomp.selectedOptions].map((o) => Number(o.value)) });
  return { el: raiz, carregar, valores, ativo: () => form.elements.tipo?.value === TIPO };
}
