// Credenciais para o mysqldump, lidas do .env (usado pelo backup.sh)
const { db } = require('../src/config');
const v = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
process.stdout.write(`[client]\nhost=${v(db.host)}\nport=${db.port}\nuser=${v(db.user)}\npassword=${v(db.password)}\n`);
