const { docentePadrao } = require('../lib/principal');
// Conferência da carga horária da turma (UC e conteúdo) e correção automática da agenda pela regra do curso
const router = require('express').Router();
const { q, transacao } = require('../db');
const { exigir, auditar } = require('../auth');
const { Erro } = require('../lib/validacao');
const { turmaDe, contextoTurma, lancarAulas } = require('./aulas');
const { distribuicaoDaTurma } = require('../lib/plano-turma');
const { horasGravar } = require('../lib/distribuicao');

const dec = (n) => Math.round(Number(n) * 10);
const soma = (l) => l.reduce((s, a) => s + dec(a.horas), 0) / 10;
const dias = (l) => new Set(l.map((a) => a.data)).size;
// Turma dividida (A/B): vale "Todos" + o maior dos grupos, como no resto do sistema
function base(l) {
  const a = l.filter((x) => x.grupo === 'Todos' || x.grupo === 'A'), b = l.filter((x) => x.grupo === 'Todos' || x.grupo === 'B');
  return dias(a) >= dias(b) ? a : b;
}

async function conferirCarga(turma, run = q) {
  const ctx = await contextoTurma(turma, run);
  const aulas = await run(`SELECT a.id, a.data, a.grupo, a.horas, a.status, a.conteudo_id, COALESCE(k.uc_id, a.uc_id) uc_id FROM aulas a LEFT JOIN conteudos k ON k.id=a.conteudo_id
    WHERE a.turma_id=? AND a.status<>'Cancelada' AND a.conta_dia=1 AND (a.tipo='Aula' OR a.tipo='Atividade externa') AND COALESCE(k.uc_id, a.uc_id) IS NOT NULL AND a.modalidade='Presencial'`, [turma.id]);
  const planoRows = await run('SELECT conteudo_id, numero, horas FROM plano_aulas WHERE turma_id=? ORDER BY conteudo_id, numero', [turma.id]);
  const H = Number(turma.horas_dia);
  const ucs = ctx.ucs.map((u) => {
    const ks = ctx.conteudos.filter((k) => k.uc_id === u.id);
    const minhas = base(aulas.filter((a) => a.uc_id === u.id));
    const conts = ks.map((k) => {
      const m = base(aulas.filter((a) => a.conteudo_id === k.id));
      const h = soma(m), dif = (dec(h) - dec(k.ch)) / 10;
      const pr = planoRows.filter((r) => r.conteudo_id === k.id);
      const planoHoras = pr.reduce((z, r) => z + dec(r.horas ?? H), 0) / 10;
      const planoOk = !pr.length || (pr.length === k.fatias.length && k.fatias.every((f, i) => dec(pr[i].horas ?? H) === dec(f.horas)));
      return { plano_aulas: pr.length, plano_horas: planoHoras, plano_ok: planoOk, id: k.id, chave: k.chave, nome: k.nome, ch: Number(k.ch), previstas: k.previstas, lancadas: dias(m), horas_lancadas: h, diferenca: dif,
        executadas: m.filter((a) => a.status === 'Executada').length,
        situacao: !m.length ? 'Sem aulas' : dif === 0 && dias(m) === k.previstas ? 'Ok' : dif > 0 ? 'Excedente' : dif < 0 ? 'Faltam horas' : 'Aulas diferentes do previsto' };
    });
    const ch = ks.length ? ks.reduce((s, k) => s + dec(k.ch), 0) / 10 : Number(u.ch);
    const h = soma(minhas), dif = (dec(h) - dec(ch)) / 10;
    const lanc = dias(minhas);
    const executadas = minhas.filter((a) => a.status === 'Executada').length;
    let situacao = 'Sem aulas';
    if (minhas.length) situacao = dif === 0 && lanc === u.dias ? 'Ok' : dif > 0 || lanc > u.dias ? 'Excedente' : 'Incompleta';
    const naUc = minhas.filter((a) => !a.conteudo_id); // atividade externa lançada na UC ou no Projeto Integrador
    const planoDivergente = conts.some((c) => !c.plano_ok);
    if (situacao === 'Sem aulas' && planoDivergente) situacao = 'Plano diferente da regra';
    const divergente = (situacao !== 'Ok' && situacao !== 'Sem aulas') || (!naUc.length && conts.some((c) => c.situacao !== 'Ok' && c.situacao !== 'Sem aulas')) || planoDivergente;
    return { id: u.id, chave: u.chave, nome: u.nome, externas_uc_h: soma(naUc), ch, ch_uc: Number(u.ch), dias_previstos: u.dias, dias_lancados: lanc, horas_lancadas: h, diferenca: dif,
      executadas, situacao, divergente, plano_divergente: planoDivergente, plano_aulas: conts.reduce((z, c) => z + c.plano_aulas, 0), plano_horas: conts.reduce((z, c) => z + c.plano_horas, 0), corrigivel: divergente && executadas === 0, conteudos: conts };
  });
  const com = ucs.filter((u) => u.dias_lancados > 0 || u.plano_divergente);
  return { modo: ctx.modo, horas_dia: Number(turma.horas_dia), ucs, resumo: {
    ucs_ok: com.filter((u) => !u.divergente).length, ucs_divergentes: com.filter((u) => u.divergente).length, ucs_sem_aulas: ucs.filter((u) => !u.dias_lancados).length,
    dias_lancados: com.reduce((s, u) => s + u.dias_lancados, 0), dias_previstos: com.reduce((s, u) => s + u.dias_previstos, 0),
    horas_lancadas: com.reduce((s, u) => s + u.horas_lancadas, 0), horas_previstas: com.reduce((s, u) => s + u.ch, 0),
    ha_dividida: aulas.some((a) => a.grupo !== 'Todos') } };
}

router.get('/turmas/:id/carga', async (req, res) => {
  exigir(req.u, 'aulas');
  res.json(await conferirCarga(await turmaDe(req.params.id, req.u)));
});

class Simulacao extends Error { constructor(r) { super('simulacao'); this.resultado = r; } }

// Ajusta o Plano Coletivo à distribuição do curso: cria o que falta, acerta horas/dia e remove sobras sem texto
async function sincronizarPlano(tx, turma, ucIds = null) {
  const dist = await distribuicaoDaTurma(turma, tx);
  const r = { criadas: 0, ajustadas: 0, removidas: 0, mantidas_com_texto: 0 };
  const linhas = await tx('SELECT id, conteudo_id, numero, horas, dia_uc, aula_n, planejada, executada FROM plano_aulas WHERE turma_id=?', [turma.id]);
  for (const k of dist.conteudos.filter((x) => !ucIds || ucIds.has(x.uc_id))) {
    const fs = dist.fatias.get(k.id) || [];
    const meus = linhas.filter((l) => l.conteudo_id === k.id);
    if (!meus.length) continue; // conteúdo que a turma ainda não planejou: não cria plano novo
    for (const f of fs) {
      const l = meus.find((x) => x.numero === f.numero);
      const h = horasGravar(f, turma.horas_dia);
      if (!l) { await tx('INSERT INTO plano_aulas (turma_id, conteudo_id, numero, horas, dia_uc, aula_n, docente_id) VALUES (?,?,?,?,?,?,?)', [turma.id, k.id, f.numero, h, f.dia, f.aula_n, meus.find((x) => x.docente_id)?.docente_id ?? await docentePadrao(tx, turma.id, k.uc_id)]); r.criadas++; }
      else if ((l.horas === null ? null : Number(l.horas)) !== h || l.dia_uc !== f.dia || l.aula_n !== f.aula_n) { await tx('UPDATE plano_aulas SET horas=?, dia_uc=?, aula_n=? WHERE id=?', [h, f.dia, f.aula_n, l.id]); r.ajustadas++; }
    }
    for (const l of meus.filter((x) => x.numero > fs.length)) {
      if (l.planejada || l.executada) { r.mantidas_com_texto++; continue; }
      await tx('DELETE FROM plano_aulas WHERE id=?', [l.id]); r.removidas++;
    }
  }
  return r;
}

// Refaz as aulas ainda não executadas pela regra do curso (mesmas datas de início, calendário e feriados respeitados)
router.post('/turmas/:id/carga/corrigir', async (req, res) => {
  exigir(req.u, 'aulas', 3);
  const turma = await turmaDe(req.params.id, req.u);
  const simular = req.query.simular === '1';
  const alvo = Array.isArray(req.body?.uc_ids) ? req.body.uc_ids.map(Number).filter(Boolean) : null; // null = todas as divergentes
  try {
    const r = await transacao(async (tx) => {
      const antes = await conferirCarga(turma, tx);
      if (antes.resumo.ha_dividida) throw new Erro('Esta turma tem aulas divididas em Grupo A/B: ajuste essas aulas manualmente.');
      const escolhidas = antes.ucs.filter((u) => u.corrigivel && (!alvo || alvo.includes(u.id)));
      if (!escolhidas.length) throw new Erro('Nenhuma UC com divergência que possa ser corrigida (UCs com aulas executadas não são alteradas automaticamente).');
      const ids = new Set(escolhidas.map((u) => u.id));
      const plano = await sincronizarPlano(tx, turma, ids);
      const cand = await tx(`SELECT a.id, a.data, a.conteudo_id, a.sala_id, a.docente_id, k.uc_id FROM aulas a JOIN conteudos k ON k.id=a.conteudo_id
        WHERE a.turma_id=? AND a.status NOT IN ('Executada','Cancelada') AND a.tipo='Aula' AND a.grupo='Todos' AND k.uc_id IN (?) ORDER BY a.data, a.id`, [turma.id, [...ids]]);
      let lan = null, inicio = null, salaTurma = null, salaPorConteudo = new Map();
      const salaDe = (lista) => { const c = new Map(); lista.forEach((a) => a.sala_id && c.set(a.sala_id, (c.get(a.sala_id) || 0) + 1)); return [...c.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || null; };
      if (cand.length) {
        salaTurma = salaDe(cand);
        const ordem = [...new Set(cand.map((a) => a.conteudo_id))];
        salaPorConteudo = new Map(ordem.map((c) => [c, salaDe(cand.filter((a) => a.conteudo_id === c))]));
        inicio = cand[0].data;
        for (const a of cand) { await tx(`INSERT INTO aula_historico SET ?`, [{ turma_id: turma.id, aula_id: null, acao: 'excluir', de_data: a.data, para_data: null, detalhe: 'Refeita pela regra de carga horária do curso', usuario_id: req.u.id }]); }
        await tx('DELETE FROM aulas WHERE id IN (?)', [cand.map((a) => a.id)]);
        lan = await lancarAulas(req, turma, { data_inicio: inicio, conteudo_ids: ordem, dias_semana: String(turma.dias_semana).split(','), sala_id: salaTurma }, { tx, max: 400 });
        for (const [cid, sala] of salaPorConteudo) if (sala && sala !== salaTurma) await tx(`UPDATE aulas SET sala_id=? WHERE turma_id=? AND conteudo_id=? AND status='Planejada' AND data>=?`, [sala, turma.id, cid, inicio]);
      }
      const depois = await conferirCarga(turma, tx);
      const out = { ucs_corrigidas: escolhidas.map((u) => u.chave), aulas_removidas: cand.length, aulas_criadas: lan ? lan.criadas : 0, plano, lancamento: lan ? { primeira: lan.primeira, ultima: lan.ultima, dias: lan.dias, horas: lan.horas, avisos: lan.avisos } : { primeira: null, ultima: null, dias: 0, horas: 0, avisos: {} },
        antes: antes.resumo, depois: depois.resumo, ucs: depois.ucs.filter((u) => ids.has(u.id)) };
      if (simular) throw new Simulacao(out);
      return out;
    });
    await auditar(req, 'corrigir-carga', 'turmas', turma.id);
    res.json({ ...r, simulado: false });
  } catch (e) {
    if (e instanceof Simulacao) return res.json({ ...e.resultado, simulado: true });
    throw e;
  }
});

module.exports = { router, conferirCarga };
