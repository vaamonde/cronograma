// Regra 70/30: do que o docente tem de carga semanal, ~70% em sala (aulas) e ~30% em planejamento.
// Mede semana a semana (segunda a sexta), descontando feriados, recesso e férias aprovadas.
const { q } = require('../db');
const { hojeLocal, segundaDaSemana } = require('./data');
const { somar } = require('./aulas');
const { valor } = require('./parametros');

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
  const eadConta = Number(await valor(unidadeId, 'ead_conta_aula')) !== 0;
  // Reunião Pedagógica não é hora de aula (é parte do planejamento dos 30%); EAD conta conforme o parâmetro
  const aulas = await q(`SELECT doc_id docente_id, YEARWEEK(data, 1) sem, SUM(horas) h FROM aulas_docente WHERE unidade_id=? AND doc_id IN (?) AND data BETWEEN ? AND ? AND status<>'Cancelada' AND tipo<>'Reunião Pedagógica'${eadConta ? '' : " AND modalidade<>'EAD'"} GROUP BY doc_id, YEARWEEK(data, 1)`, [unidadeId, ids, inicio, fim]);
  // Projetos (PI e Lab Maker): horas registradas valem na semana em que ocorreram; as horas alocadas ainda não
  // registradas são distribuídas nas semanas que faltam até o fim do projeto (entram no 70/30 e no aviso de sobrecarga)
  const projLog = await q(`SELECT h.funcionario_id, YEARWEEK(h.data, 1) sem, SUM(h.horas) h FROM projeto_horas h JOIN projetos p ON p.id=h.projeto_id
    WHERE p.unidade_id=? AND h.funcionario_id IN (?) AND h.data BETWEEN ? AND ? AND p.status<>'Cancelado' GROUP BY h.funcionario_id, YEARWEEK(h.data, 1)`, [unidadeId, ids, inicio, fim]);
  const projPlan = await q(`SELECT m.funcionario_id, m.horas_alocadas, p.data_inicio, p.data_fim,
      COALESCE((SELECT SUM(h.horas) FROM projeto_horas h WHERE h.projeto_id=p.id AND h.funcionario_id=m.funcionario_id),0) feitas
    FROM projeto_membros m JOIN projetos p ON p.id=m.projeto_id
    WHERE p.unidade_id=? AND m.funcionario_id IN (?) AND m.horas_alocadas>0 AND p.status IN ('Aprovado','Em andamento') AND p.data_fim IS NOT NULL AND p.data_fim>=?`, [unidadeId, ids, hojeLocal()]);
  const semanaAtual = segundaDaSemana(hojeLocal());
  const bloqueios = await q(`SELECT DISTINCT data FROM feriados WHERE data BETWEEN ? AND ? AND (unidade_id IS NULL OR unidade_id=?) AND turma_id IS NULL AND tipo IN ('Feriado','Emenda','Recesso','Dia Abonado','Dispensa da unidade')`, [inicio, fim, unidadeId]);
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
      let ph = Number(projLog.find((a) => a.funcionario_id === d.id && Number(a.sem) === Number(chaves[i]))?.h || 0);
      if (seg >= semanaAtual) {
        for (const pl of projPlan.filter((x) => x.funcionario_id === d.id)) {
          const ini = segundaDaSemana(pl.data_inicio && pl.data_inicio > semanaAtual ? pl.data_inicio : semanaAtual);
          const fimP = segundaDaSemana(pl.data_fim);
          if (seg < ini || seg > fimP) continue;
          const n = Math.round((new Date(`${fimP}T12:00:00Z`) - new Date(`${ini}T12:00:00Z`)) / (7 * 86400000)) + 1;
          ph += Math.max(0, Number(pl.horas_alocadas) - Number(pl.feitas)) / n;
        }
      }
      ph = Math.round(ph * 10) / 10;
      const h = Number(aulas.find((a) => a.docente_id === d.id && Number(a.sem) === Number(chaves[i]))?.h || 0) + ph;
      const esperada = ch === null ? null : Math.round(ch * uteis / 5 * 10) / 10;
      const pct = esperada ? Math.round(h / esperada * 1000) / 10 : null;
      return { inicio: seg, aulas_h: h, proj_h: ph, esperada_h: esperada, dias_uteis: uteis, pct, plan_h: esperada === null ? null : Math.round((esperada - h) * 10) / 10, situacao: uteis === 0 ? 'Sem dias úteis' : situacao(pct, meta) };
    });
    const validas = sem.filter((s) => s.pct !== null && s.dias_uteis > 0);
    const media = validas.length ? Math.round(validas.reduce((s, x) => s + x.pct, 0) / validas.length * 10) / 10 : null;
    return { id: d.id, nome: d.nome, perfil: d.perfil, ch_semanal: ch, meta, semanas: sem, media_pct: media, situacao: ch === null ? 'Sem carga horária' : situacao(media, meta) };
  });
}

module.exports = { carga, situacao, MARGEM };
