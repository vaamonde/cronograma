// Tela da TV: sem login, link secreto. Consulta o servidor a cada minuto e troca de tela sozinha.
const token = location.pathname.split('/').filter(Boolean).pop();
const raiz = document.getElementById('tv');
const el = (tag, attrs = {}, ...filhos) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v === null || v === undefined || v === false) continue; if (k === 'class') n.className = v; else n.setAttribute(k, v); }
  n.append(...filhos.flat().filter((f) => f !== null && f !== undefined && f !== false));
  return n;
};
let dados = null;
let pagina = 0;
let desvio = 0; // diferença entre o relógio do servidor e o da TV
let temporizador = null;

const periodoLocal = () => { const hh = new Date(Date.now() + desvio).getHours(); return hh < 12 ? 'Manhã' : hh < 18 ? 'Tarde' : 'Noite'; };
const classeObs = (o) => (/cancelad|encerrad/i.test(o) ? 'perigo' : /planejad|remanejad/i.test(o) ? 'alerta' : /ead/i.test(o) ? 'neutro' : '');

function linhasVisiveis() {
  const { painel, linhas } = dados;
  if (painel.modo === 'Todos') return linhas;
  const per = painel.modo === 'Manual' ? painel.periodo_fixo : periodoLocal();
  const l = linhas.filter((x) => x.periodo === per);
  return l;
}
function desenhar() {
  if (!dados) return;
  const todas = linhasVisiveis();
  const porTela = Math.max(3, dados.painel.linhas);
  const paginas = Math.max(1, Math.ceil(todas.length / porTela));
  if (pagina >= paginas) pagina = 0;
  const fatia = todas.slice(pagina * porTela, (pagina + 1) * porTela);
  const agora = new Date(Date.now() + desvio);
  const per = dados.painel.modo === 'Manual' ? dados.painel.periodo_fixo : dados.painel.modo === 'Todos' ? 'Todos os períodos' : periodoLocal();
  document.documentElement.style.setProperty('--cor', dados.unidade.cor);
  document.title = `${dados.painel.nome} - ${dados.unidade.acronimo}`;
  const comDocente = dados.painel.mostrar_docente;
  raiz.replaceChildren(
    el('header', { class: 'tv-cab' }, dados.unidade.logo ? el('img', { src: `/arquivos/publico/${dados.unidade.logo}`, alt: '' }) : null,
      el('h1', {}, 'Programação do Dia', el('small', {}, `${dados.unidade.nome} · ${per}`)),
      el('div', { class: 'tv-relogio' }, agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), el('small', {}, el('br'), agora.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })))),
    fatia.length ? el('table', { class: 'tv-tabela' },
      el('thead', {}, el('tr', {}, ['Horário', 'Curso', 'Turma', 'Andar', 'Sala', ...(comDocente ? ['Docente'] : []), 'Observação'].map((t) => el('th', {}, t)))),
      el('tbody', {}, fatia.map((l) => el('tr', { class: l.cancelada ? 'canc' : '' },
        el('td', { class: 'tv-per' }, l.horario.replace(' às ', ' - '), el('br'), l.periodo),
        el('td', {}, el('strong', {}, l.curso), l.uc ? el('div', { style: 'font-size:.75em;opacity:.8' }, l.uc) : null),
        el('td', {}, `${l.turma} ${l.grupo}`.trim()), el('td', {}, l.andar), el('td', { class: 'tv-sala' }, l.sala),
        ...(comDocente ? [el('td', {}, l.docente)] : []),
        el('td', {}, el('span', { class: `tv-obs ${classeObs(l.observacao)}` }, l.observacao)))))) : el('p', { class: 'tv-msg' }, 'Sem aulas programadas para este período.'),
    el('footer', { class: 'tv-rodape' }, el('span', {}, `${todas.length} aula(s)`), el('div', { class: 'tv-pontos' }, Array.from({ length: paginas }, (_, i) => (paginas > 1 ? el('span', { class: i === pagina ? 'ativo' : '' }) : null))),
      el('span', {}, `Atualizado às ${dados.hora}`)));
}
function girar() {
  clearInterval(temporizador);
  temporizador = setInterval(() => { pagina += 1; desenhar(); }, Math.max(5, dados.painel.rotacao_seg) * 1000);
}
async function carregar() {
  try {
    const r = await fetch(`/api/publico/tv/${token}`, { cache: 'no-store' });
    const j = await r.json();
    if (!r.ok) throw new Error(j.erro || 'Painel indisponível.');
    const antes = dados?.painel.rotacao_seg;
    dados = j;
    const [hh, mm] = j.hora.split(':').map(Number);
    const local = new Date(); const alvo = new Date(); alvo.setHours(hh, mm, 0, 0);
    desvio = Math.abs(alvo - local) < 36e5 * 2 ? alvo - local : 0;
    if (antes !== j.painel.rotacao_seg) girar();
    desenhar();
  } catch (e) {
    if (!dados) raiz.replaceChildren(el('p', { class: 'tv-msg' }, e.message));
  }
}
carregar();
setInterval(carregar, 60000);
setInterval(desenhar, 30000);
