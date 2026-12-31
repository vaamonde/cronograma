const app = require('./app');
const config = require('./config');
const { pool } = require('./db');
const { versao, data } = require('./versao');

const srv = app.listen(config.porta, config.host, (err) => {
  if (err) throw err;
  console.log(`Cronograma v${versao} (${data}) em http://${config.host}:${config.porta}`);
});
require('./lib/agendador').iniciar();
for (const sinal of ['SIGTERM', 'SIGINT']) {
  process.on(sinal, () => { srv.close(() => pool.end().then(() => process.exit(0))); setTimeout(() => process.exit(0), 5000).unref(); });
}
