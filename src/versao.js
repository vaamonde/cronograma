// Versão e data da última atualização (exibidas no login e no rodapé do menu).
// Atualize aqui a cada nova versão: package.json e README acompanham.
// A hora exata vem de .atualizado-em, gravado pelo instalar.sh / atualizar.sh / recuperar.sh quando rodam.
const fs = require('node:fs');
const path = require('node:path');

const versao = '2.10.17';
const data = '2026-12-31';

function horaDaAtualizacao() {
  try {
    const t = fs.readFileSync(path.join(__dirname, '..', '.atualizado-em'), 'utf8').trim();
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(t);
    return m ? { data: m[1], hora: m[2] } : null;
  } catch { return null; }
}
// Lido a cada consulta: o arquivo é regravado na atualização, que também reinicia o serviço
module.exports = { versao, data, get atualizado() { return horaDaAtualizacao(); } };
