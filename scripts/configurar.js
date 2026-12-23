// Grava o .env a partir das respostas do instalador (variáveis CFG_*)
const fs = require('node:fs');

function aspas(v) {
  if (/[\r\n]/.test(v)) throw new Error('Valor com quebra de linha não é aceito.');
  const q = ["'", '`', '"'].find((c) => !v.includes(c));
  if (!q || (q === '"' && v.includes('\\n'))) throw new Error('A senha mistura aspas simples, duplas e crase; use outra.');
  return `${q}${v}${q}`;
}
const e = process.env;
const [, host, porta] = /^([^:]+)(?::(\d+))?$/.exec(e.CFG_HOST) || [null, e.CFG_HOST];
const linhas = {
  PORTA: '20000', HOST: '0.0.0.0',
  DB_HOST: aspas(host), DB_PORT: porta || '3306', DB_NAME: aspas(e.CFG_BANCO),
  DB_USER: aspas(e.CFG_USUARIO), DB_PASSWORD: aspas(e.CFG_SENHA),
  COOKIE_SECURE: 'false', SESSAO_HORAS: '10', SESSAO_OCIOSA_MIN: '30', UPLOAD_DIR: e.CFG_UPLOADS || './uploads', CONSULTAS_EXTERNAS: 'true',
};
fs.writeFileSync(process.argv[2] || '.env', `${Object.entries(linhas).map(([k, v]) => `${k}=${v}`).join('\n')}\n`, { mode: 0o640 });
