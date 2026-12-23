// Segurança da sessão no navegador: encerra por inatividade (com aviso e contagem), avisa as outras abas
// ao sair e revalida a sessão ao voltar para uma aba esquecida. O servidor aplica as mesmas regras.
import { h, api, modal } from './base.js';

const CH_ATIV = 'cron_atividade';
const CH_SAIDA = 'cron_saida';
let cfg = null; let timer = null; let ultimaLocal = 0; let ultimoPing = 0; let ouvintes = [];
let avisoEl = null; let avisoRef = null; let contagem = null; let encerrarFn = null;

const ler = () => { try { return Number(localStorage.getItem(CH_ATIV)) || 0; } catch { return 0; } };
const ultima = () => Math.max(ultimaLocal, ler());

function marcar() {
  if (avisoEl) return; // com o aviso aberto, só os botões prolongam a sessão
  const agora = Date.now();
  if (agora - ultimaLocal < 1000) return;
  ultimaLocal = agora;
  try { localStorage.setItem(CH_ATIV, String(agora)); } catch { /* armazenamento bloqueado: vale só esta aba */ }
}
async function ping() {
  ultimoPing = Date.now();
  try { await api('/sessao/ativa', { method: 'POST' }); } catch { /* 401 já leva ao login */ }
}
function fecharAviso() { avisoRef?.hide(); avisoEl = null; avisoRef = null; contagem = null; }
function continuar() { fecharAviso(); ultimaLocal = 0; marcar(); ping(); }

function mostrarAviso() {
  if (avisoEl) return;
  contagem = h('strong', {}, '');
  avisoEl = h('div', {}, h('p', {}, 'Por segurança, sua sessão será encerrada por inatividade em ', contagem, ' segundos.'),
    h('div', { class: 'd-flex gap-2 justify-content-end' },
      h('button', { class: 'btn btn-outline-secondary', onclick: () => { fecharAviso(); encerrar('Você saiu do sistema.', true); } }, 'Sair agora'),
      h('button', { class: 'btn btn-primary', onclick: continuar }, 'Continuar conectado')));
  avisoRef = modal('Sessão prestes a expirar', avisoEl);
}
function encerrar(msg, voluntario = false) {
  const fn = encerrarFn;
  pararSessao();
  try { localStorage.setItem(CH_SAIDA, String(Date.now())); } catch { /* ignora */ }
  fn?.(msg, voluntario);
}
function tick() {
  if (!cfg) return;
  const ocioso = Date.now() - ultima();
  if (ocioso >= cfg.ms) { encerrar('Sessão encerrada por inatividade. Entre novamente.'); return; }
  if (ocioso >= cfg.ms - 60000) {
    mostrarAviso();
    if (contagem) contagem.textContent = String(Math.max(0, Math.ceil((cfg.ms - ocioso) / 1000)));
    if (avisoEl && !document.body.contains(avisoEl)) continuar(); // fechou o aviso: considera que voltou
    return;
  }
  if (avisoEl) fecharAviso(); // houve atividade em outra aba
  if (Date.now() - ultimoPing >= 60000 && ultima() > ultimoPing) ping();
}
async function revalidar() {
  if (!cfg || document.hidden) return;
  tick();
  try { await api('/sessao', { passivo: true }); } catch { /* 401 leva ao login */ }
}

// aoEncerrar(mensagem, voluntario): leva à tela de login
export function iniciarSessao(sessao, aoEncerrar) {
  pararSessao();
  encerrarFn = aoEncerrar;
  cfg = { ms: Math.max(5, Number(sessao?.ociosa_min) || 30) * 60000 };
  ultimaLocal = 0; ultimoPing = Date.now(); marcar();
  const ev = (alvo, nome, fn, op) => { alvo.addEventListener(nome, fn, op); ouvintes.push([alvo, nome, fn, op]); };
  for (const n of ['pointerdown', 'keydown', 'touchstart', 'wheel']) ev(document, n, marcar, { passive: true });
  ev(document, 'mousemove', marcar, { passive: true });
  ev(window, 'scroll', marcar, { passive: true, capture: true });
  ev(document, 'visibilitychange', revalidar);
  ev(window, 'pageshow', (e) => { if (e.persisted) revalidar(); });
  ev(window, 'storage', (e) => { if (e.key === CH_SAIDA && cfg) { const fn = encerrarFn; pararSessao(); fn?.('Sessão encerrada em outra aba.', true); } });
  timer = setInterval(tick, 1000);
}
export function pararSessao() {
  clearInterval(timer); timer = null; cfg = null;
  for (const [a, n, f, o] of ouvintes) a.removeEventListener(n, f, o);
  ouvintes = [];
  if (avisoEl) fecharAviso();
}
// Chamado ao sair pelo botão: avisa as outras abas abertas
export function avisarSaida() { try { localStorage.setItem(CH_SAIDA, String(Date.now())); } catch { /* ignora */ } }
