// Chamada (faltas) de uma aula executada. Só as faltas são gravadas; quem não é marcado está presente.
import { h, icone, api, tentar, aviso, modal } from './base.js';

const n1 = (v) => (v === null || v === undefined ? '' : String(Math.round(Number(v) * 10) / 10).replace('.', ','));

export async function abrirChamada(aulaId, depois = () => {}) {
  const r = await api(`/aulas/${aulaId}/chamada`);
  const estado = new Map(r.alunos.map((a) => [a.id, { situacao: a.situacao, obs: a.obs }]));
  let m;
  const resumo = h('span', { class: 'badge text-bg-secondary' });
  const atualizarResumo = () => { const f = [...estado.values()].filter((x) => x.situacao === 'Falta').length; const ab = [...estado.values()].filter((x) => x.situacao === 'Abonada').length; resumo.textContent = `${f} falta(s), ${ab} abonada(s)`; };
  const linhas = r.alunos.map((a) => {
    const obs = h('input', { class: 'form-control form-control-sm', maxlength: 160, placeholder: 'Observação (ex.: atestado)', value: a.obs, 'aria-label': `Observação de ${a.nome}`, hidden: a.situacao === 'Presente', oninput: (e) => { estado.get(a.id).obs = e.target.value; } });
    const botoes = h('div', { class: 'btn-group btn-group-sm', role: 'group', 'aria-label': `Situação de ${a.nome}` }, [['Presente', 'success'], ['Falta', 'danger'], ['Abonada', 'warning']].map(([s, cor]) => {
      const id = `ch_${a.id}_${s}`;
      return [h('input', { type: 'radio', class: 'btn-check', name: `ch_${a.id}`, id, checked: a.situacao === s, onchange: () => { estado.get(a.id).situacao = s; obs.hidden = s === 'Presente'; atualizarResumo(); } }), h('label', { class: `btn btn-outline-${cor}`, for: id }, s)];
    }).flat());
    const alerta = a.status_uc && a.status_uc !== 'Regular' ? h('span', { class: `badge ms-1 text-bg-${a.status_uc === 'Atenção' ? 'warning' : 'danger'}`, title: `${n1(a.faltas_h)} h de falta, limite ${n1(a.limite_h)} h` }, a.status_uc) : null;
    return h('div', { class: 'd-flex flex-wrap align-items-center gap-2 py-1 border-bottom' }, h('div', { class: 'flex-grow-1', style: 'min-width:10rem' }, h('span', { class: 'text-muted small me-1' }, a.numero ?? ''), a.nome, alerta), botoes, h('div', { class: 'w-100' }, obs));
  });
  atualizarResumo();
  const marcarTodos = h('button', { type: 'button', class: 'btn btn-outline-secondary btn-sm', onclick: () => { for (const [id, x] of estado) { x.situacao = 'Presente'; x.obs = ''; document.getElementById(`ch_${id}_Presente`).checked = true; } document.querySelectorAll('.chamada-lista input[type=text]').forEach((i) => { i.hidden = true; }); atualizarResumo(); } }, 'Todos presentes');
  const corpo = h('div', {},
    h('p', { class: 'small text-muted mb-2' }, `${r.aula.turma} · ${r.aula.uc} · ${r.aula.horas} h${r.aula.grupo !== 'Todos' ? ` · Grupo ${r.aula.grupo}` : ''}${r.aula.chamada_em ? ' · chamada já registrada' : ''}`),
    r.aula.controla_frequencia ? null : h('div', { class: 'alert alert-info py-2 small' }, 'Esta UC não controla frequência (ou é um evento): as faltas ficam registradas, mas não entram no limite de 25%.'),
    h('div', { class: 'd-flex gap-2 align-items-center mb-2' }, marcarTodos, resumo),
    h('div', { class: 'chamada-lista' }, r.alunos.length ? linhas : h('p', { class: 'text-muted' }, 'Nenhum aluno ativo para esta aula.')),
    h('div', { class: 'text-end mt-3' }, h('button', { class: 'btn btn-primary', onclick: tentar(async () => {
      const faltas = [...estado].filter(([, x]) => x.situacao !== 'Presente').map(([aluno_id, x]) => ({ aluno_id, situacao: x.situacao, obs: x.obs }));
      const res = await api(`/aulas/${aulaId}/chamada`, { method: 'PUT', body: { faltas } });
      const av = res.avisos.map((x) => `${x.aluno}: ${x.status} (${n1(x.faltas_h)}/${n1(x.limite_h)} h)`);
      aviso(av.length ? `Chamada salva. Atenção: ${av.join('; ')}` : 'Chamada salva.', av.length ? 'warning' : 'success');
      m.hide(); depois();
    }) }, icone('check2-square'), ' Salvar chamada')));
  m = modal(`Chamada - ${r.aula.data.split('-').reverse().join('/')}`, corpo, { largo: true });
}
