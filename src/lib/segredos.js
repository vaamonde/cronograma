// Guarda segredos (senha do SMTP) cifrados no banco. A chave NÃO fica no banco: vem de CHAVE_SEGREDOS (.env)
// ou de um arquivo local .chave-segredos (permissão 600), criado na primeira vez. Sem a chave, o segredo não abre.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ARQUIVO = path.resolve(__dirname, '..', '..', '.chave-segredos');
let chave = null;
function obterChave() {
  if (chave) return chave;
  const env = process.env.CHAVE_SEGREDOS;
  if (env && env.length >= 16) { chave = crypto.scryptSync(env, 'cronograma-segredos', 32); return chave; }
  let base;
  try { base = fs.readFileSync(ARQUIVO, 'utf8').trim(); } catch { base = null; }
  if (!base || base.length < 32) {
    base = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(ARQUIVO, `${base}\n`, { mode: 0o600 });
  }
  chave = crypto.scryptSync(base, 'cronograma-segredos', 32);
  return chave;
}

function cifrar(texto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', obterChave(), iv);
  const dados = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${dados.toString('base64')}`;
}
function decifrar(valor) {
  const [v, iv, tag, dados] = String(valor || '').split(':');
  if (v !== 'v1' || !dados) return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', obterChave(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(dados, 'base64')), d.final()]).toString('utf8');
  } catch { return null; } // chave diferente da usada para gravar
}
module.exports = { cifrar, decifrar };
