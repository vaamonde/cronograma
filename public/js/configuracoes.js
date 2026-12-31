// Configurações: parâmetros e regras de negócio da unidade, com padrão do sistema e botão para restaurar
import { h, icone, api, tentar, aviso } from './base.js';
import { pode } from './telas.js';
import { blocosAdmin } from './admin-config.js';

const recarregar = () => window.dispatchEvent(new HashChangeEvent('hashchange'));

export async function configuracoes() {
  const itens = await api('/parametros');
  const edita = pode('listas', 2);
  const grupos = [...new Set(itens.map((p) => p.grupo))];
  const campo = (p) => {
    const ctl = p.tipo === 'enum'
      ? h('select', { name: p.chave, class: 'form-select', id: `p_${p.chave}` }, p.opcoes.map((o) => h('option', { value: o, selected: o === p.valor }, o)))
      : h('input', { name: p.chave, id: `p_${p.chave}`, type: 'number', class: 'form-control', min: p.min, max: p.max, step: p.passo, value: p.valor, inputmode: 'decimal' });
    return h('div', { class: 'col-12 col-md-6 col-xl-4' },
      h('label', { class: 'form-label mb-1', for: `p_${p.chave}` }, p.rotulo, p.personalizado ? h('span', { class: 'badge text-bg-primary ms-2', title: `Padrão do sistema: ${String(p.padrao).replace('.', ',')}` }, 'alterado') : null),
      ctl, p.ajuda ? h('div', { class: 'form-text' }, p.ajuda) : h('div', { class: 'form-text' }, `Padrão: ${String(p.padrao).replace('.', ',')}`));
  };
  const erro = h('div', { class: 'alert alert-danger d-none', role: 'alert' });
  const form = h('form', { onsubmit: tentar(async (ev) => {
    ev.preventDefault();
    const body = {};
    for (const p of itens) body[p.chave] = form.elements[p.chave].value;
    await api('/parametros', { method: 'PUT', body });
    aviso('Configurações salvas.'); recarregar();
  }) },
  erro,
  h('fieldset', { disabled: !edita },
    grupos.map((g) => h('div', { class: 'card card-body mb-3' }, h('h2', { class: 'h6 text-uppercase text-muted' }, g),
      h('div', { class: 'row g-3' }, itens.filter((p) => p.grupo === g).map(campo)))),
    h('div', { class: 'd-flex justify-content-end gap-2' },
      h('button', { type: 'button', class: 'btn btn-outline-secondary me-auto', onclick: tentar(async () => {
        if (!window.confirm('Voltar todos os parâmetros ao padrão do sistema?')) return;
        await api('/parametros', { method: 'PUT', body: Object.fromEntries(itens.map((p) => [p.chave, null])) });
        aviso('Padrões restaurados.'); recarregar();
      }) }, icone('arrow-counterclockwise'), ' Restaurar padrões'),
      h('button', { class: 'btn btn-primary' }, 'Salvar'))));
  return h('section', {}, h('h1', { class: 'h4' }, 'Configurações'),
    h('p', { class: 'text-muted' }, 'Regras e parâmetros desta unidade. Cada item tem um padrão do sistema; altere só o que for diferente na sua realidade. Mudanças valem para os próximos cálculos, alertas e cadastros — o que já foi salvo em cursos e turmas não é alterado.'),
    form, await blocosAdmin());
}
