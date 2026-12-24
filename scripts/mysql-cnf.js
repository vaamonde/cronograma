// Credenciais para mysqldump/mysql, lidas do .env (usado pelos scripts de deploy/)
const { db } = require('../src/config');
const v = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
// protocol=TCP: sem isso o cliente usa o socket quando o host é "localhost" e ignora a porta configurada
const linhas = ['[client]', `host=${v(db.host)}`, `port=${db.port}`, 'protocol=TCP', `user=${v(db.user)}`, `password=${v(db.password)}`];
// Servidor remoto: a mesma exigência de TLS que o sistema aplica
if (db.ssl?.rejectUnauthorized) linhas.push('ssl-mode=VERIFY_IDENTITY', 'ssl-ca=/etc/ssl/certs/ca-certificates.crt');
else if (db.ssl) linhas.push('ssl-mode=REQUIRED');
process.stdout.write(`${linhas.join('\n')}\n`);
