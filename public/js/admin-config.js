// Configurações do administrador: e-mail (SMTP/MTA) e retenção dos logs.
import { h, icone, api, tentar, aviso, dataBR } from './base.js';
import { pode } from './telas.js';
import { dataHora } from './abas.js';

const rotulo = (txt, el, cls = 'col-md-6') => h('div', { class: cls }, h('label', { class: 'form-label mb-1' }, txt, el));
const n = (v) => Number(v || 0).toLocaleString('pt-BR');

async function cartaoEmail() {
  const c = await api('/admin/email');
  const edita = pode('acessos', 3);
  const erro = h('div', { class: 'alert alert-danger py-1 d-none' });
  const host = h('input', { class: 'form-control', name: 'host', value: c.host, maxlength: 253, placeholder: 'smtp.suaempresa.com.br' });
  const porta = h('input', { class: 'form-control', name: 'porta', type: 'number', min: 1, max: 65535, value: c.porta });
  const seg = h('select', { class: 'form-select', name: 'seguranca' }, c.segurancas.map((s) => h('option', { value: s, selected: s === c.seguranca }, s === 'Nenhuma' ? 'Nenhuma (não recomendado)' : s)));
  seg.addEventListener('change', () => { if (porta.value === '587' || porta.value === '465' || porta.value === '25') porta.value = { STARTTLS: 587, 'SSL/TLS': 465, Nenhuma: 25 }[seg.value]; });
  const usuario = h('input', { class: 'form-control', name: 'usuario', value: c.usuario, maxlength: 160, autocomplete: 'off', placeholder: 'em branco se o servidor não exige login' });
  const senha = h('input', { class: 'form-control', name: 'senha', type: 'password', autocomplete: 'new-password', maxlength: 300, placeholder: c.senha_definida ? 'Senha salva (deixe em branco para manter)' : '' });
  const nome = h('input', { class: 'form-control', name: 'remetente_nome', value: c.remetente_nome, maxlength: 120, placeholder: 'Cronograma SENAC Lapa Tito' });
  const de = h('input', { class: 'form-control', name: 'remetente_email', type: 'email', value: c.remetente_email, maxlength: 160, placeholder: 'cronograma@suaempresa.com.br' });
  const ativo = h('input', { class: 'form-check-input', type: 'checkbox', name: 'ativo', id: 'smtp_ativo', checked: c.ativo });
  const limpar = h('input', { class: 'form-check-input', type: 'checkbox', id: 'smtp_limpar' });
  const para = h('input', { class: 'form-control', type: 'email', placeholder: 'e-mail para o teste', 'aria-label': 'E-mail para o teste', maxlength: 160 });
  const form = h('form', { class: 'card card-body mb-3', onsubmit: tentar(async (ev) => {
    ev.preventDefault(); erro.classList.add('d-none');
    try {
      await api('/admin/email', { method: 'PUT', body: { host: host.value, porta: porta.value, seguranca: seg.value, usuario: usuario.value, senha: senha.value, limpar_senha: limpar.checked, remetente_nome: nome.value, remetente_email: de.value, ativo: ativo.checked } });
      aviso('E-mail salvo.'); window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (e) { erro.textContent = e.message; erro.classList.remove('d-none'); }
  }) },
  h('h2', { class: 'h6 text-uppercase text-muted' }, icone('envelope-at'), ' E-mail (SMTP / MTA)'),
  h('p', { class: 'small text-muted' }, 'Servidor de saída usado para os alertas por e-mail. Pode ser o Postfix do próprio servidor (porta 25, sem login), o Microsoft 365, o Gmail Workspace ou outro. A senha é guardada cifrada e nunca é exibida de novo.'),
  erro,
  h('fieldset', { disabled: !edita }, h('div', { class: 'row g-2' },
    rotulo('Servidor *', host, 'col-md-6'), rotulo('Porta *', porta, 'col-6 col-md-3'), rotulo('Segurança da conexão', seg, 'col-6 col-md-3'),
    rotulo('Usuário', usuario), rotulo('Senha', senha),
    c.senha_definida ? h('div', { class: 'col-12 form-check ms-2' }, limpar, h('label', { class: 'form-check-label small', for: 'smtp_limpar' }, ' Apagar a senha salva')) : null,
    rotulo('Nome do remetente', nome), rotulo('E-mail do remetente *', de),
    h('div', { class: 'col-12 form-check form-switch ms-2' }, ativo, h('label', { class: 'form-check-label', for: 'smtp_ativo' }, ' Envio de e-mail ativo nesta unidade')),
    h('div', { class: 'col-12 d-flex flex-wrap gap-2 align-items-end' },
      h('button', { class: 'btn btn-primary' }, 'Salvar e-mail'),
      h('div', { class: 'input-group', style: 'max-width:26rem' }, para, h('button', { type: 'button', class: 'btn btn-outline-secondary', disabled: !c.configurado, onclick: tentar(async () => {
        await api('/admin/email/testar', { method: 'POST', body: { para: para.value } }); aviso('E-mail de teste enviado. Confira a caixa de entrada (e o spam).');
      }) }, 'Enviar teste')),
      h('button', { type: 'button', class: 'btn btn-outline-secondary', disabled: !c.ativo, title: 'Envia agora, a quem marcou a opção em Meu perfil, os alertas ainda não enviados', onclick: tentar(async () => {
        const r = await api('/admin/email/resumo', { method: 'POST' });
        aviso(`Resumo enviado para ${r.enviados} pessoa(s).${r.falhas?.length ? ` Falhas: ${r.falhas.join('; ')}` : ''}`, r.falhas?.length ? 'warning' : 'success');
      }) }, icone('send'), ' Enviar resumo agora')),
    h('div', { class: 'col-12 small text-muted' }, `${c.destinatarios} pessoa(s) marcaram "receber alertas por e-mail" em Meu perfil. O resumo automático é ligado em Alertas por e-mail, acima.${c.ultimo_resumo_em ? ` Último resumo: ${dataHora(c.ultimo_resumo_em)}.` : ''}`))));
  return form;
}

async function cartaoRetencao() {
  const r = await api('/admin/retencao');
  const edita = pode('acessos', 3);
  return h('div', { class: 'card card-body mb-3' },
    h('h2', { class: 'h6 text-uppercase text-muted' }, icone('archive'), ' Retenção dos logs'),
    h('p', { class: 'small text-muted mb-2' }, `Regra: ficam inteiros o ano letivo atual (${r.ano_atual}) e os ${r.anos} anos anteriores. Só se removem registros anteriores a ${dataBR(r.corte)}. O mínimo é 5 anos (LGPD) e não pode ser reduzido. A guarda e a limpeza automática são ajustadas em Retenção dos logs, acima.`),
    h('ul', { class: 'small mb-3' },
      h('li', {}, `Registros no log: ${n(r.total)}${r.mais_antigo ? ` (o mais antigo é de ${dataHora(r.mais_antigo)})` : ''}.`),
      h('li', {}, r.elegiveis ? `${n(r.elegiveis)} registro(s) já passaram do prazo e podem ser removidos.` : 'Nenhum registro passou do prazo ainda.'),
      h('li', {}, `Limpeza automática: ${r.automatica ? 'ligada' : 'desligada'}.`),
      r.ultima_execucao ? h('li', {}, `Última limpeza: ${dataHora(r.ultima_execucao.quando)} - ${r.ultima_execucao.descricao}.`) : null),
    h('div', { class: 'd-flex flex-wrap gap-2' },
      h('a', { class: `btn btn-outline-secondary ${edita && r.elegiveis ? '' : 'disabled'}`, href: '/api/admin/retencao/exportar', download: true }, icone('download'), ' Baixar cópia (CSV) do que será removido'),
      h('button', { class: 'btn btn-outline-danger', disabled: !edita || !r.elegiveis, onclick: tentar(async () => {
        if (!window.confirm(`Remover definitivamente ${n(r.elegiveis)} registro(s) de log anteriores a ${dataBR(r.corte)}?\n\nBaixe a cópia (CSV) e confira o backup antes. Esta ação não pode ser desfeita.`)) return;
        const x = await api('/admin/retencao/executar', { method: 'POST', body: { confirmar: true } });
        aviso(`${n(x.removidos)} registro(s) removidos.`); window.dispatchEvent(new HashChangeEvent('hashchange'));
      }) }, icone('trash'), ' Executar a limpeza agora')));
}

export async function blocosAdmin() {
  if (!pode('acessos', 2)) return null;
  const alvo = h('div');
  for (const f of [cartaoEmail, cartaoRetencao]) {
    try { alvo.append(await f()); } catch (e) { alvo.append(h('div', { class: 'alert alert-warning' }, e.message)); }
  }
  return alvo;
}
