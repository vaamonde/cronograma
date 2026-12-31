// Rotinas em segundo plano (só no servidor, não nos testes): resumo de alertas por e-mail e limpeza dos logs vencidos.
const { q } = require('../db');
const P = require('./parametros');
const retencao = require('./retencao');
const { enviarResumo } = require('./email-alertas');

let ocupado = false;
async function ciclo() {
  if (ocupado) return;
  ocupado = true;
  try {
    for (const u of await q('SELECT id FROM unidades WHERE ativo=1')) {
      try { await enviarResumo(u.id); } catch (e) { console.error('Resumo de alertas por e-mail:', e.message); }
      try {
        const par = await P.todos(u.id);
        if (par.log_retencao_auto === 'Sim') {
          const r = await retencao.executar(u.id);
          if (r.removidos) console.log(`Retenção de logs (unidade ${u.id}): ${r.removidos} registro(s) removidos.`);
        }
      } catch (e) { console.error('Retenção de logs:', e.message); }
    }
  } finally { ocupado = false; }
}
function iniciar() {
  setTimeout(ciclo, 2 * 60 * 1000).unref();
  setInterval(ciclo, 30 * 60 * 1000).unref(); // a cada 30 minutos; cada rotina respeita o próprio intervalo
}
module.exports = { iniciar, ciclo };
