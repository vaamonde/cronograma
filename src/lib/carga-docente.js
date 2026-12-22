// Regra 70/30: do que o docente tem de carga semanal, ~70% em sala (aulas) e ~30% em planejamento.
// Mede semana a semana (segunda a sexta), descontando feriados, recesso e férias aprovadas.
const { q } = require('../db');
const { hojeLocal, segundaDaSemana } = require('./data');
const { somar } = require('./aulas');

const MARGEM = 5; // pontos percentuais em volta da meta que ainda contam como equilibrado

function situacao(pct, meta) {
  if (pct === null) return 'Sem dados';
  if (pct > 100.0001) return 'Sobrecarga';
  if (pct > meta + MARGEM) return 'Acima da meta';
  if (pct < meta - MARGEM) return 'Abaixo da meta';
  return 'Equilibrada';
}

async function carga(unidadeId, { semanas = 4, docenteId = null, desde = null } = {}) {
  const inicio = segundaDaSemana(desde || hojeLocal());
  const fim = somar(inicio, semanas * 7 - 1);
  const docs = await q(`SELECT f.id, f.nome, f.perfil, f.ch_semanal, f.perc_sala FROM funcionarios f JOIN funcionario_unidade u ON u.funcionario_id=f.id AND u.unidade_id=?
    WHERE f.ativo=1 AND f.perfil IN ('Docente','Coordenador') ${docenteId ? 'AND f.id=?' : ''} ORDER BY f.nome`, docenteId ? [unidadeId, docenteId] : [unidadeId]);
  if (!docs.length) return [];
  const ids = docs.map((d) => d.id);
  const aulas = await q(`SELECT docente_id, YEARWEEK(data, 1) sem, SUM(horas) h FROM aulas WHERE unidade_id=? AND docente_id IN (?) AND data BETWEEN ? AND ? AND status<>'Cancelada' GROUP BY docente_id, YEARWEEK(data, 1)`, [unidadeId, ids, inicio, fim]);
  const bloqueios = await q(`SELECT DISTINCT data FROM feriados WHERE data BETWEEN ? AND ? AND (unidade_id IS NULL OR unidade_id=?) AND turma_id IS NULL AND tipo IN ('Feriado','Emenda','Recesso')`, [inicio, fim, unidadeId]);
  const dia = new Set(bloqueios.map((b) => b.data));
  const ferias = await q(`SELECT funcionario_id, inicio, fim FROM ferias WHERE funcionario_id IN (?) AND situacao='Aprovada' AND fim>=? AND inicio<=?`, [ids, inicio, fim]);
  const semanasLista = Array.from({ length: semanas }, (_, i) => somar(inicio, i * 7));
  const ymw = async (d) => (await q('SELECT YEARWEEK(?, 1) s', [d]))[0].s;
  const chaves = await Promise.all(semanasLista.map(ymw));
  return docs.map((d) => {
    const meta = Number(d.perc_sala) || 70;
    const ch = d.ch_semanal === null ? null : Number(d.ch_semanal);
    const sem = semanasLista.map((seg, i) => {
      let uteis = 0;
      for (let k = 0; k < 5; k++) {
        const x = somar(seg, k);
        if (dia.has(x) || ferias.some((f) => f.funcionario_id === d.id && f.inicio <= x && f.fim >= x)) continue;
        uteis++;
      }
      const h = Number(aulas.find((a) => a.docente_id === d.id && Number(a.sem) === Number(chaves[i]))?.h || 0);
      const esperada = ch === null ? null : Math.round(ch * uteis / 5 * 10) / 10;
      const pct = esperada ? Math.round(h / esperada * 1000) / 10 : null;
      return { inicio: seg, aulas_h: h, esperada_h: esperada, dias_uteis: uteis, pct, plan_h: esperada === null ? null : Math.round((esperada - h) * 10) / 10, situacao: uteis === 0 ? 'Sem dias úteis' : situacao(pct, meta) };
    });
    const validas = sem.filter((s) => s.pct !== null && s.dias_uteis > 0);
    const media = validas.length ? Math.round(validas.reduce((s, x) => s + x.pct, 0) / validas.length * 10) / 10 : null;
    return { id: d.id, nome: d.nome, perfil: d.perfil, ch_semanal: ch, meta, semanas: sem, media_pct: media, situacao: ch === null ? 'Sem carga horária' : situacao(media, meta) };
  });
}

module.exports = { carga, situacao, MARGEM };
