// Retenção dos logs de auditoria. Regra: o ano letivo corrente e os N anos anteriores ficam inteiros;
// só se removem registros de anos anteriores a (ano corrente - N). N nunca é menor que 5 (LGPD / boas práticas de auditoria).
const { q, um, transacao } = require('../db');
const P = require('./parametros');
const { hojeLocal } = require('./data');

const MINIMO_ANOS = 5;

async function plano(unidadeId) {
  const par = await P.todos(unidadeId);
  const anos = Math.max(MINIMO_ANOS, Math.trunc(Number(par.log_retencao_anos) || MINIMO_ANOS));
  const anoAtual = Number(hojeLocal().slice(0, 4));
  const corte = `${anoAtual - anos}-01-01`; // registros anteriores a esta data podem sair
  return { anos, ano_atual: anoAtual, corte, automatica: par.log_retencao_auto === 'Sim' };
}

const ONDE = '(unidade_id=? OR unidade_id IS NULL) AND quando < ?';

async function situacao(unidadeId) {
  const p = await plano(unidadeId);
  const r = await um(`SELECT COUNT(*) n, MIN(quando) mais_antigo FROM logs WHERE ${ONDE}`, [unidadeId, `${p.corte} 00:00:00`]);
  const total = await um('SELECT COUNT(*) n, MIN(quando) mais_antigo FROM logs WHERE unidade_id=? OR unidade_id IS NULL', [unidadeId]);
  const ultima = await um("SELECT quando, descricao FROM logs WHERE funcao='Logs' AND entidade='retencao' ORDER BY id DESC LIMIT 1");
  return { ...p, elegiveis: Number(r.n), total: Number(total.n), mais_antigo: total.mais_antigo, ultima_execucao: ultima || null };
}

/** Remove os registros elegíveis (e as marcas do administrador sobre eles) e registra a própria operação no log. */
async function executar(unidadeId, quem = null) {
  const automatica = !quem;
  quem ||= { id: null, nome: 'Rotina automática' };
  const p = await plano(unidadeId);
  const limite = `${p.corte} 00:00:00`;
  let removidos = 0;
  while (true) { // em lotes, para não travar a tabela
    const n = await transacao(async (tq) => {
      const ids = (await tq(`SELECT id FROM logs WHERE ${ONDE} ORDER BY id LIMIT 5000`, [unidadeId, limite])).map((x) => x.id);
      if (!ids.length) return 0;
      await tq('DELETE FROM log_marcas WHERE log_id IN (?)', [ids]);
      await tq('DELETE FROM logs WHERE id IN (?)', [ids]);
      return ids.length;
    });
    removidos += n;
    if (n < 5000) break;
  }
  if (automatica && !removidos) return { removidos, corte: p.corte, anos: p.anos };
  await q("INSERT INTO logs (funcionario_id, usuario_nome, unidade_id, acao, funcao, entidade, descricao) VALUES (?,?,?,'outro','Logs','retencao',?)",
    [quem.id, quem.nome, unidadeId, `Retenção: ${removidos} registro(s) anteriores a ${p.corte.split('-').reverse().join('/')} removidos (guarda de ${p.anos} anos)`]);
  return { removidos, corte: p.corte, anos: p.anos };
}

module.exports = { plano, situacao, executar, MINIMO_ANOS };
