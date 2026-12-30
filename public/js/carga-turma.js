// Conferência da carga horária da turma: UC a UC e conteúdo a conteúdo, com correção automática da agenda
import { h, icone, api, tentar, aviso, modal, dataBR } from './base.js';

const f = (n) => String(Number(n)).replace('.', ',');
const COR = { Ok: 'success', Excedente: 'warning', Incompleta: 'danger', 'Faltam horas': 'danger', 'Sem aulas': 'secondary', 'Aulas diferentes do previsto': 'warning', 'Plano diferente da regra': 'warning' };
const selo = (s) => h('span', { class: `badge text-bg-${COR[s] || 'secondary'}` }, s);
const dif = (n) => (n === 0 ? '0' : `${n > 0 ? '+' : ''}${f(n)}`);

export async function conferirCarga(turma, depois, { edita = false } = {}) {
  const corpo = h('div');
  const m = modal(`Carga horária - ${turma.codigo}`, corpo, { largo: true });
  let ultimo = null; // resultado da última correção, mantido depois de atualizar a conferência
  async function desenhar() {
    const d = await api(`/turmas/${turma.id}/carga`);
    const r = d.resumo;
    const marcas = new Map();
    const saida = h('div', { class: 'mt-3' });
    const linhas = d.ucs.map((u) => {
      const caixa = u.corrigivel && edita ? h('input', { type: 'checkbox', class: 'form-check-input', checked: u.situacao !== 'Incompleta', 'aria-label': `Corrigir ${u.chave}` }) : null;
      if (caixa) marcas.set(u.id, caixa);
      const det = (u.dias_lancados || u.plano_divergente) && u.conteudos.length ? h('details', {}, h('summary', { class: 'small text-muted' }, `${u.conteudos.length} conteúdo(s)`),
        h('table', { class: 'table table-sm mb-0 small' }, h('thead', {}, h('tr', {}, ['Conteúdo', 'CH', 'Aulas prev.', 'Aulas', 'Horas', 'Dif.', ''].map((t) => h('th', {}, t)))),
          h('tbody', {}, u.conteudos.map((k) => h('tr', {}, h('td', {}, `${k.chave} ${k.nome}`), h('td', {}, f(k.ch)), h('td', {}, String(k.previstas)), h('td', {}, k.lancadas ? String(k.lancadas) : (k.plano_aulas ? `plano: ${k.plano_aulas}` : '0')), h('td', {}, k.lancadas ? f(k.horas_lancadas) : (k.plano_aulas ? `plano: ${f(k.plano_horas)}` : '0')), h('td', {}, dif(k.diferenca)), h('td', {}, selo(k.situacao))))))) : null;
      return h('tr', {}, h('td', { 'data-r': 'Corrigir' }, caixa), h('td', { 'data-r': 'UC' }, h('strong', {}, u.chave), ` ${u.nome}`, det),
        h('td', { 'data-r': 'CH' }, f(u.ch)), h('td', { 'data-r': 'Dias prev.' }, String(u.dias_previstos)), h('td', { 'data-r': 'Dias lanç.' }, String(u.dias_lancados)),
        h('td', { 'data-r': 'Horas lanç.' }, u.dias_lancados ? f(u.horas_lancadas) : (u.plano_aulas ? `plano: ${f(u.plano_horas)}` : '0')), h('td', { 'data-r': 'Diferença (h)' }, u.dias_lancados ? dif(u.diferenca) : (u.plano_divergente ? dif((Math.round(u.plano_horas * 10) - Math.round(u.ch * 10)) / 10) : '')), h('td', { 'data-r': 'Situação' }, selo(u.situacao)));
    });
    const escolhidas = () => [...marcas.entries()].filter(([, c]) => c.checked).map(([id]) => id);
    const mostrar = (x) => {
      const d2 = x.depois, a2 = x.antes;
      saida.replaceChildren(h('div', { class: `alert alert-${x.simulado ? 'info' : 'success'} mb-0` },
        h('strong', {}, x.simulado ? 'Prévia (nada foi gravado). ' : 'Corrigido. '),
        `${x.ucs_corrigidas.length} UC(s): ${x.aulas_removidas} aula(s) planejada(s) refeita(s) em ${x.aulas_criadas}. `,
        `Dias lançados: ${a2.dias_lancados} → ${d2.dias_lancados} (previstos ${d2.dias_previstos}). Horas: ${f(a2.horas_lancadas)} → ${f(d2.horas_lancadas)} (previstas ${f(d2.horas_previstas)}). `,
        x.lancamento?.ultima ? `Novo fim das aulas refeitas: ${dataBR(x.lancamento.ultima)}. ` : '',
        x.plano.criadas || x.plano.ajustadas || x.plano.removidas ? `Plano Coletivo: ${x.plano.criadas} criada(s), ${x.plano.ajustadas} ajustada(s), ${x.plano.removidas} removida(s)${x.plano.mantidas_com_texto ? `, ${x.plano.mantidas_com_texto} mantida(s) por terem texto` : ''}. ` : '',
        Object.keys(x.lancamento?.avisos || {}).length ? `Avisos: ${Object.entries(x.lancamento?.avisos || {}).map(([k, n]) => `${n} de ${k}`).join(', ')}.` : ''));
    };
    const acao = (simular) => tentar(async () => {
      const ids = escolhidas();
      if (!ids.length) return aviso('Marque ao menos uma UC.', 'warning');
      if (!simular && !window.confirm('Refazer as aulas planejadas das UCs marcadas pela regra do curso? As aulas executadas não são tocadas. Docente e sala são mantidos por conteúdo; observações lançadas direto nas aulas planejadas podem se perder.')) return;
      const x = await api(`/turmas/${turma.id}/carga/corrigir${simular ? '?simular=1' : ''}`, { method: 'POST', body: { uc_ids: ids } });
      ultimo = x; mostrar(x);
      if (!simular) { aviso('Aulas corrigidas.'); depois?.(); await desenhar(); }
    });
    corpo.replaceChildren(...[
      h('p', { class: 'small text-muted' }, `Regra do curso: ${d.modo}. `, d.modo === 'Por UC'
        ? `As horas correm de um conteúdo para o outro: aulas de ${f(d.horas_dia)} h, o fim de um conteúdo e o começo do próximo dividem o dia e só o último dia da UC fica parcial.`
        : `Cada conteúdo fecha em dias inteiros de ${f(d.horas_dia)} h (pode sobrar carga).`),
      h('div', { class: 'd-flex flex-wrap gap-2 mb-2' },
        h('span', { class: 'badge text-bg-success' }, `${r.ucs_ok} UC(s) OK`),
        r.ucs_divergentes ? h('span', { class: 'badge text-bg-warning' }, `${r.ucs_divergentes} divergente(s)`) : null,
        h('span', { class: 'badge text-bg-secondary' }, `${r.ucs_sem_aulas} sem aulas`),
        h('span', { class: 'badge text-bg-light text-dark border' }, `Dias: ${r.dias_lancados} lançados / ${r.dias_previstos} previstos`),
        h('span', { class: 'badge text-bg-light text-dark border' }, `Horas: ${f(r.horas_lancadas)} lançadas / ${f(r.horas_previstas)} previstas`)),
      r.ha_dividida ? h('div', { class: 'alert alert-info py-2 small' }, 'Esta turma tem aulas divididas em Grupo A/B: a correção automática fica desligada; ajuste essas aulas manualmente.') : null,
      h('div', { class: 'table-responsive' }, h('table', { class: 'table table-sm align-middle cartoes' },
        h('thead', {}, h('tr', {}, ['', 'UC', 'CH', 'Dias prev.', 'Dias lanç.', 'Horas lanç.', 'Diferença (h)', 'Situação'].map((t) => h('th', {}, t)))),
        h('tbody', {}, linhas))),
      r.ucs_divergentes && edita && !r.ha_dividida ? h('div', { class: 'd-flex flex-wrap gap-2' },
        h('button', { class: 'btn btn-outline-primary', onclick: acao(true) }, icone('eye'), ' Ver o que será feito'),
        h('button', { class: 'btn btn-primary', onclick: acao(false) }, icone('magic'), ' Corrigir UCs marcadas')) : null,
      saida].filter(Boolean));
    if (ultimo) mostrar(ultimo);
  }
  await tentar(desenhar)();
  return m;
}
