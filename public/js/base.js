// Utilitários. Todo texto entra na página como texto (nunca como HTML).
// Evita "null"/"undefined" na tela: append, prepend e replaceChildren ignoram valores vazios e aceitam listas
for (const metodo of ['append', 'prepend', 'replaceChildren']) {
  const original = Element.prototype[metodo];
  Element.prototype[metodo] = function filtrado(...itens) { return original.apply(this, itens.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false)); };
}

export function h(tag, attrs = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (['value', 'checked', 'selected'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...filhos.flat(Infinity).filter((f) => f !== null && f !== undefined && f !== false));
  return el;
}
export const icone = (n) => h('i', { class: `bi bi-${n}`, 'aria-hidden': 'true' });
export const dataBR = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');

export function aviso(texto, tipo = 'success') {
  const t = h('div', { class: `toast text-bg-${tipo} border-0`, role: 'status' }, h('div', { class: 'toast-body' }, texto));
  document.getElementById('avisos').append(t);
  t.addEventListener('hidden.bs.toast', () => t.remove());
  new window.bootstrap.Toast(t, { delay: tipo === 'danger' ? 7000 : (tipo === 'warning' ? 10000 : 3500) }).show();
}

export let aoExpirar = () => {};
export const definirExpiracao = (fn) => { aoExpirar = fn; };

export async function api(url, { method = 'GET', body, arquivo, passivo } = {}) {
  const headers = { 'X-Requested-With': 'cronograma' };
  if (passivo && method === 'GET') headers['X-Atividade'] = 'passiva'; // consulta automática: não renova a sessão
  if (body) headers['Content-Type'] = 'application/json';
  if (arquivo) headers['Content-Type'] = arquivo.type;
  const r = await fetch(`/api${url}`, { method, headers, body: arquivo || (body && JSON.stringify(body)) });
  const dados = await r.json().catch(() => ({ erro: r.status === 413 ? 'Arquivo grande demais (máx. 3 MB).' : 'Falha de comunicação.' }));
  if (!r.ok) {
    if (r.status === 401 && !url.startsWith('/publico')) aoExpirar();
    throw new Error(dados.erro || 'Erro');
  }
  return dados;
}
// Executa uma ação mostrando o erro ao usuário
export const tentar = (fn) => async (ev) => {
  ev?.preventDefault();
  const b = ev?.submitter || ev?.currentTarget;
  if (b?.tagName === 'BUTTON') b.disabled = true;
  try { await fn(ev); } catch (e) { aviso(e.message, 'danger'); }
  finally { if (b?.tagName === 'BUTTON') b.disabled = false; }
};

export function exportarCSV(nome, colunas, linhas) {
  const cel = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // evita fórmula maliciosa no Excel
    return `"${s.replaceAll('"', '""')}"`;
  };
  const csv = [colunas.map((c) => cel(c.rotulo)), ...linhas.map((l) => colunas.map((c) => cel(c.texto(l))))].map((l) => l.join(';')).join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv' })), download: `${nome}.csv` });
  a.click();
  URL.revokeObjectURL(a.href);
}

export function modal(titulo, corpo, { largo } = {}) {
  const el = h('div', { class: 'modal fade', tabindex: '-1' },
    h('div', { class: `modal-dialog modal-dialog-scrollable modal-fullscreen-sm-down ${largo === 'xl' ? 'modal-xl' : largo ? 'modal-lg' : ''}` },
      h('div', { class: 'modal-content' },
        h('div', { class: 'modal-header' }, h('h2', { class: 'modal-title fs-5' }, titulo),
          h('button', { type: 'button', class: 'btn-close', 'data-bs-dismiss': 'modal', 'aria-label': 'Fechar' })),
        h('div', { class: 'modal-body' }, corpo))));
  document.body.append(el);
  const m = new window.bootstrap.Modal(el);
  el.addEventListener('hidden.bs.modal', () => { m.dispose(); el.remove(); });
  // janela aberta sobre outra: fica por cima (o Bootstrap não empilha sozinho)
  const aberta = document.querySelectorAll('.modal.show').length;
  if (aberta) {
    el.style.zIndex = String(1055 + aberta * 20);
    el.addEventListener('shown.bs.modal', () => { const f = [...document.querySelectorAll('.modal-backdrop')].pop(); if (f) f.style.zIndex = String(1050 + aberta * 20); });
  }
  m.show();
  return m;
}

// Ícone (?) ao lado de campos complexos: abre uma janelinha com a explicação
export function ajuda(texto, titulo = 'Ajuda') {
  const b = h('button', { type: 'button', class: 'btn btn-link btn-sm p-0 ms-1 align-baseline ajuda', 'aria-label': `Ajuda sobre ${titulo}`, title: 'Ajuda' }, icone('question-circle'));
  try { new window.bootstrap.Popover(b, { title: titulo, content: texto, trigger: 'focus', placement: 'auto', container: 'body' }); } catch { /* sem bootstrap: só o title */ }
  return b;
}

// Copia para a área de transferência. Em HTTP (fora de localhost) o navegador não oferece navigator.clipboard:
// tenta o método antigo e, se também falhar, mostra o texto numa janela para copiar com Ctrl+C.
export async function copiarTexto(texto, mensagem = 'Texto copiado.') {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(texto); aviso(mensagem); return true; }
  } catch { /* cai para o método antigo */ }
  const alvo = document.querySelector('.modal.show') || document.body;
  const ta = h('textarea', { 'aria-hidden': 'true', style: 'position:fixed;top:0;left:0;opacity:0;pointer-events:none' });
  ta.value = texto;
  alvo.append(ta); ta.focus(); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  if (ok) { aviso(mensagem); return true; }
  const caixa = h('textarea', { class: 'form-control font-monospace', rows: 10, readonly: true, 'aria-label': 'Texto para copiar' });
  caixa.value = texto;
  modal('Copie o texto', h('div', {}, h('p', { class: 'small text-muted' }, 'Seu navegador bloqueou a cópia automática (acesso por HTTP). Selecione tudo e copie com Ctrl+C.'), caixa));
  setTimeout(() => { caixa.focus(); caixa.select(); }, 300);
  return false;
}
