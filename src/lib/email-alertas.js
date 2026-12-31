// Resumo dos alertas por e-mail: cada pessoa que marcou "receber por e-mail" recebe só o que ela própria veria
// na tela de Alertas, e cada alerta é enviado uma única vez para cada pessoa.
const { q, um } = require('../db');
const { permissoesDe, pode } = require('../auth');
const P = require('./parametros');
const alertas = require('./alertas');
const { configDe, enviar } = require('./email');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ROTULO = { danger: 'URGENTE', warning: 'Atenção', info: 'Informação' };

async function destinatarios(unidadeId) {
  return q(`SELECT DISTINCT f.id, f.nome, f.perfil, f.email FROM funcionarios f JOIN preferencias p ON p.funcionario_id=f.id AND p.alerta_email=1
    WHERE f.ativo=1 AND f.bloqueado=0 AND f.email IS NOT NULL AND f.email<>''
      AND (f.todas_unidades=1 OR EXISTS (SELECT 1 FROM funcionario_unidade x WHERE x.funcionario_id=f.id AND x.unidade_id=?))`, [unidadeId]);
}

async function enviarResumo(unidadeId, { forcar = false } = {}) {
  const c = await configDe(unidadeId);
  if (!c?.ativo) return { enviados: 0, falhas: [], motivo: 'E-mail desativado' };
  const par = await P.todos(unidadeId);
  if (!forcar) {
    if (par.email_alertas_auto !== 'Sim') return { enviados: 0, falhas: [], motivo: 'Resumo automático desligado' };
    if (c.ultimo_resumo_em && Date.now() - new Date(String(c.ultimo_resumo_em).replace(' ', 'T')).getTime() < par.email_alertas_intervalo_h * 3600000) return { enviados: 0, falhas: [], motivo: 'Dentro do intervalo' };
  }
  const { conflitos } = require('../rotas/aulas');
  const { listarAlertas } = require('../rotas/comunicacao');
  await alertas.garantir(unidadeId, conflitos, forcar);
  const niveis = par.email_alertas_nivel === 'Só urgentes' ? ['danger'] : ['danger', 'warning'];
  let enviados = 0; const falhas = [];
  for (const d of await destinatarios(unidadeId)) {
    const u = { id: d.id, nome: d.nome, perfil: d.perfil, unidade_id: unidadeId, permissoes: await permissoesDe(d.id) };
    if (!pode(u, 'alertas')) continue;
    const ja = new Set((await q('SELECT alerta_id FROM alerta_email_envio WHERE usuario_id=?', [d.id])).map((x) => x.alerta_id));
    const lista = (await listarAlertas(u, 'nao_lidos', 100)).filter((a) => niveis.includes(a.nivel) && !ja.has(a.id));
    if (!lista.length) continue;
    const texto = `Olá, ${d.nome}.\n\nHá ${lista.length} alerta(s) novo(s) no Cronograma:\n\n${lista.map((a) => `[${ROTULO[a.nivel] || a.nivel}] ${a.titulo}\n${a.texto}`).join('\n\n')}\n\nAbra o sistema para ver os detalhes. Para parar de receber, desmarque a opção em Meu perfil.`;
    const html = `<p>Olá, ${esc(d.nome)}.</p><p>Há <strong>${lista.length}</strong> alerta(s) novo(s) no Cronograma:</p><ul>${lista.map((a) => `<li><strong>[${esc(ROTULO[a.nivel] || a.nivel)}] ${esc(a.titulo)}</strong><br>${esc(a.texto)}</li>`).join('')}</ul><p style="color:#666;font-size:12px">Para parar de receber, desmarque a opção em Meu perfil.</p>`;
    try {
      await enviar(unidadeId, { para: d.email, assunto: `Cronograma: ${lista.length} alerta(s) novo(s)`, texto, html });
      await q('INSERT IGNORE INTO alerta_email_envio (alerta_id, usuario_id) VALUES ?', [lista.map((a) => [a.id, d.id])]);
      enviados++;
    } catch (e) { falhas.push(`${d.nome}: ${e.message}`); }
  }
  await q('UPDATE smtp_config SET ultimo_resumo_em=NOW() WHERE unidade_id=?', [unidadeId]);
  return { enviados, falhas };
}
module.exports = { enviarResumo, destinatarios };
