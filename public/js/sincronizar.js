// Atualizar a agenda a partir do Plano Coletivo (docente e sala) - v2.10.17
import { h, icone, api, tentar, aviso, modal } from './base.js';
import { pode } from './telas.js';

/**
 * Mostra o que mudaria nas aulas já lançadas (prévia) e aplica se a pessoa confirmar.
 * filtro: { conteudo_id, uc_id } limita a um conteúdo ou UC; a data "a partir de" é escolhida na janela.
 * Só abre se a pessoa pode alterar aulas; em silêncio se a agenda já está de acordo.
 */
export async function sincronizarAgenda(turmaId, filtro = {}, { sempre = false, depois } = {}) {
  if (!pode('aulas', 2) || !pode('planos', 3)) return;
  const previa = await api(`/turmas/${turmaId}/plano/sincronizar`, { method: 'POST', body: { ...filtro, aplicar: false } });
  const mant = previa.mantidas.executadas + previa.mantidas.canceladas + previa.mantidas.coberturas;
  if (!previa.atualizar && !sempre) return;
  const corpo = h('div');
  const m = modal('Atualizar a agenda pelo Plano Coletivo', corpo, { largo: true });
  const desenhar = (r, aPartir) => {
    const dt = h('input', { type: 'date', class: 'form-control form-control-sm w-auto', value: aPartir || '', 'aria-label': 'Atualizar a partir de' });
    dt.addEventListener('change', tentar(async () => {
      const n = await api(`/turmas/${turmaId}/plano/sincronizar`, { method: 'POST', body: { ...filtro, a_partir: dt.value || null, aplicar: false } });
      desenhar(n, dt.value);
    }));
    const manter = r.mantidas.executadas + r.mantidas.canceladas + r.mantidas.coberturas;
    corpo.replaceChildren(
      r.atualizar
        ? h('p', {}, h('strong', {}, `${r.atualizar} aula(s) já lançada(s) `), `estão diferentes do plano (${r.docentes} de docente, ${r.salas} de sala).`)
        : h('p', { class: 'text-success' }, icone('check-circle'), ' A agenda já está de acordo com o plano.'),
      r.exemplos.length ? h('ul', { class: 'small' }, r.exemplos.map((x) => h('li', {}, `${x.data.split('-').reverse().join('/')} · ${x.conteudo}: ${x.texto}`)), r.atualizar > r.exemplos.length ? h('li', { class: 'text-muted' }, `e mais ${r.atualizar - r.exemplos.length}...`) : null) : null,
      manter ? h('p', { class: 'small text-muted' }, `Ficam como estão: ${r.mantidas.executadas} executada(s), ${r.mantidas.canceladas} cancelada(s) e ${r.mantidas.coberturas} com cobertura (outro docente assumiu o dia).`) : null,
      r.conflitos.danger || r.conflitos.warning ? h('div', { class: `alert alert-${r.conflitos.danger ? 'danger' : 'warning'} py-2 small` }, h('strong', {}, `${r.conflitos.danger + r.conflitos.warning} aviso(s) de conflito depois da troca`), ' (não impedem; você corrige depois):',
        h('ul', { class: 'mb-0' }, r.conflitos.exemplos.map((x) => h('li', {}, x)))) : null,
      h('div', { class: 'd-flex flex-wrap align-items-center gap-2 mb-3' }, h('label', { class: 'small' }, 'Atualizar só a partir de:'), dt, h('span', { class: 'small text-muted' }, 'Em branco: todas as aulas ainda não executadas.')),
      h('div', { class: 'd-flex gap-2 justify-content-end' },
        h('button', { class: 'btn btn-outline-secondary', onclick: () => { m.hide(); depois?.(); } }, r.atualizar ? 'Agora não' : 'Fechar'),
        r.atualizar ? h('button', { class: 'btn btn-primary', onclick: tentar(async () => {
          const f = await api(`/turmas/${turmaId}/plano/sincronizar`, { method: 'POST', body: { ...filtro, a_partir: dt.value || null, aplicar: true } });
          aviso(`${f.atualizar} aula(s) atualizada(s) na agenda.`);
          m.hide(); depois?.();
        }) }, icone('arrow-repeat'), ` Atualizar ${r.atualizar} aula(s)`) : null));
  };
  desenhar(previa, '');
  if (!mant && !previa.atualizar) return;
}
