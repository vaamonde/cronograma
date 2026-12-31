// E-mail (SMTP/MTA) da unidade: configuração, envio e teste. A senha fica cifrada e nunca volta para a tela.
const nodemailer = require('nodemailer');
const { q, um } = require('../db');
const { Erro } = require('./validacao');
const { cifrar, decifrar } = require('./segredos');

const SEGURANCA = ['Nenhuma', 'STARTTLS', 'SSL/TLS'];
const REGEX_HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const REGEX_EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

const configDe = (unidadeId) => um('SELECT * FROM smtp_config WHERE unidade_id=?', [unidadeId]);

async function lerPublico(unidadeId) {
  const c = await configDe(unidadeId);
  if (!c) return { configurado: false, host: '', porta: 587, seguranca: 'STARTTLS', usuario: '', senha_definida: false, remetente_nome: '', remetente_email: '', ativo: false, ultimo_resumo_em: null };
  return { configurado: true, host: c.host, porta: c.porta, seguranca: c.seguranca, usuario: c.usuario || '', senha_definida: Boolean(c.senha_cifrada), remetente_nome: c.remetente_nome || '',
    remetente_email: c.remetente_email, ativo: Boolean(c.ativo), ultimo_resumo_em: c.ultimo_resumo_em };
}

async function salvar(unidadeId, b) {
  const host = String(b.host || '').trim().toLowerCase();
  if (!REGEX_HOST.test(host)) throw new Erro('Informe o servidor SMTP (nome ou endereço, sem http://).');
  const porta = Number(b.porta);
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) throw new Erro('Porta inválida (1 a 65535).');
  if (!SEGURANCA.includes(b.seguranca)) throw new Erro('Escolha a segurança da conexão.');
  const remetente = String(b.remetente_email || '').trim();
  if (!REGEX_EMAIL.test(remetente) || remetente.length > 160) throw new Erro('Informe um e-mail de remetente válido.');
  const nome = String(b.remetente_nome || '').replace(/[\r\n"<>]/g, ' ').trim().slice(0, 120) || null;
  const usuario = String(b.usuario || '').trim().slice(0, 160) || null;
  const atual = await configDe(unidadeId);
  const dados = { host, porta, seguranca: b.seguranca, usuario, remetente_nome: nome, remetente_email: remetente, ativo: b.ativo ? 1 : 0 };
  if (typeof b.senha === 'string' && b.senha !== '') dados.senha_cifrada = cifrar(b.senha.slice(0, 300));
  else if (b.limpar_senha) dados.senha_cifrada = null;
  if (dados.ativo && !host) throw new Erro('Configure o servidor antes de ativar.');
  if (atual) await q('UPDATE smtp_config SET ? WHERE unidade_id=?', [dados, unidadeId]);
  else await q('INSERT INTO smtp_config SET ?, unidade_id=?', [dados, unidadeId]);
}

function transporte(c) {
  const senha = c.senha_cifrada ? decifrar(c.senha_cifrada) : null;
  if (c.senha_cifrada && senha === null) throw new Erro('Não foi possível abrir a senha salva (a chave de segredos mudou). Digite a senha novamente.');
  return nodemailer.createTransport({
    host: c.host, port: c.porta, secure: c.seguranca === 'SSL/TLS', requireTLS: c.seguranca === 'STARTTLS', ignoreTLS: c.seguranca === 'Nenhuma',
    auth: c.usuario ? { user: c.usuario, pass: senha || '' } : undefined, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  });
}

const limpar = (e) => String(e?.message || e).replace(/\s+/g, ' ').slice(0, 240);

/** Envia uma mensagem pela configuração da unidade. Devolve { ok } ou lança Erro com o motivo. */
async function enviar(unidadeId, { para, assunto, texto, html }, { exigirAtivo = true } = {}) {
  const c = await configDe(unidadeId);
  if (!c) throw new Erro('O e-mail (SMTP) desta unidade ainda não foi configurado.', 409);
  if (exigirAtivo && !c.ativo) throw new Erro('O envio de e-mail está desativado nesta unidade.', 409);
  const destinos = [].concat(para).filter((x) => REGEX_EMAIL.test(String(x || '')));
  if (!destinos.length) throw new Erro('Destinatário inválido.');
  try {
    await transporte(c).sendMail({ from: { name: c.remetente_nome || 'Cronograma', address: c.remetente_email }, to: destinos, subject: String(assunto).slice(0, 200), text: texto, html });
  } catch (e) {
    if (e instanceof Erro) throw e;
    throw new Erro(`O servidor de e-mail recusou o envio: ${limpar(e)}`, 502);
  }
  return { ok: true };
}

module.exports = { lerPublico, salvar, enviar, configDe, SEGURANCA, REGEX_EMAIL };
