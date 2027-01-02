// Turmas e Plano Coletivo de Trabalho Docente (PCTD)
const router = require('express').Router();
const { q, um, transacao } = require('../db');
const { exigir, auditar } = require('../auth');
const { Erro, validar, dataValida } = require('../lib/validacao');
const { diasPara } = require('../lib/carga');
const { aplicaA } = require('../lib/dias-sem-aula');
const { distribuicaoDaTurma } = require('../lib/plano-turma');
const { horasGravar, distribuirUc } = require('../lib/distribuicao');
const { previsaoTermino } = require('../lib/calendario');
const E = require('../entidades');
const { resolver } = require('../lib/listas');
const { lancarAulas, lancarEad, conflitos, historico } = require('./aulas');
const { docentePadrao } = require('../lib/principal');
const { textoSequencia } = require('../lib/sequencia');
const { aplicarEad } = require('../lib/ead');
const { horariosDaUnidade } = require('./horarios');
const CSV = require('../lib/csv');

const nivelDe = (u, modulo) => u.permissoes?.[modulo] || 0;
const escopo = require('./../lib/escopo');
const fk = (v) => (Number(v) > 0 ? Number(v) : null);

async function turmaDe(id, u, run = q) {
  const t = (await run('SELECT * FROM turmas WHERE id=? AND unidade_id=?', [Number(id) || 0, u.unidade_id]))[0];
  if (!t) throw new Erro('Turma não encontrada.', 404);
  return escopo.exigirTurma(u, t, Erro);
}
async function docenteDaUnidade(id, unidadeId, run = q) {
  const d = (await run(`SELECT f.id, f.nome FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=?
    WHERE f.id=? AND f.ativo=1 AND f.perfil IN ('Docente','Coordenador')`, [unidadeId, id]))[0];
  if (!d) throw new Erro('Docente inválido para esta unidade.');
  return d;
}

// ---------- turmas ----------
async function prepararTurma(corpo, u) {
  const d = validar(await resolver(E.turmas.campos, u.unidade_id), corpo);
  const curso = (await q('SELECT * FROM cursos WHERE id=? AND unidade_id=?', [d.curso_id, u.unidade_id]))[0];
  if (!curso) throw new Erro('Curso não encontrado nesta unidade.');
  await escopo.exigirCurso(u, curso, Erro);
  d.horas_dia ??= Number(d.periodo === 'Noite' ? curso.horas_dia_noturno : curso.horas_dia_diurno);
  d.docente_principal_id = fk(d.docente_principal_id);
  if (d.docente_principal_id) await docenteDaUnidade(d.docente_principal_id, u.unidade_id);
  d.sala_id = fk(d.sala_id);
  if (d.sala_id && !(await um('SELECT 1 x FROM salas WHERE id=? AND unidade_id=?', [d.sala_id, u.unidade_id]))) throw new Erro('Sala não encontrada nesta unidade.');
  return d;
}
// Dias de aula que o curso pede para a turma (mesma regra do Plano Coletivo: respeita Por UC / Por conteúdo)
async function diasPrevistos(turmas) {
  const cursos = [...new Set(turmas.map((t) => t.curso_id))];
  if (!cursos.length) return new Map();
  const modos = new Map((await q('SELECT id, arredondamento FROM cursos WHERE id IN (?)', [cursos])).map((c) => [c.id, ['Por conteúdo', 'Automático'].includes(c.arredondamento) ? c.arredondamento : 'Por UC']));
  const ucs = await q('SELECT id, curso_id, numero, ch, ch_ead FROM ucs WHERE curso_id IN (?)', [cursos]);
  const conts = await q('SELECT id, uc_id, numero, ch FROM conteudos WHERE uc_id IN (SELECT id FROM ucs WHERE curso_id IN (?))', [cursos]);
  return new Map(turmas.map((t) => {
    const h = Number(t.horas_dia);
    const meus = ucs.filter((u) => u.curso_id === t.curso_id).map((u) => ({ ...u }));
    const mc = conts.filter((k) => meus.some((u) => u.id === k.uc_id)).map((k) => ({ ...k }));
    aplicarEad(meus, mc);
    let total = 0;
    for (const u of meus) {
      const ks = mc.filter((k) => k.uc_id === u.id);
      total += ks.length ? distribuirUc(ks.sort((x, y) => x.numero - y.numero), h, modos.get(t.curso_id)).dias : diasPara(Math.max(0, Number(u.ch)), h);
    }
    if (!total && t.ch_presencial) total = diasPara(Number(t.ch_presencial), h);
    return [t.id, total];
  }));
}
const SELECT_TURMA = `SELECT t.*, c.livre, c.acronimo curso_acronimo, c.nome curso_nome, c.ch_total, c.ch_presencial,
    (SELECT COUNT(DISTINCT conteudo_id, COALESCE(aula_n, numero)) FROM plano_aulas WHERE turma_id=t.id) aulas_cadastradas,
    (SELECT COUNT(*) FROM alunos WHERE turma_id=t.id AND situacao='Ativo') alunos_ativos,
    (SELECT COUNT(*) FROM alunos WHERE turma_id=t.id AND situacao<>'Fila de espera') alunos_cadastrados
    FROM turmas t JOIN cursos c ON c.id=t.curso_id`;
async function enriquecer(turmas, unidadeId) {
  const dias = await diasPrevistos(turmas);
  const inicios = turmas.map((t) => t.data_inicio).filter(Boolean).sort();
  const feriados = inicios.length ? await q('SELECT data, periodos, turma_id, aplica_a FROM feriados WHERE data>=? AND (unidade_id IS NULL OR unidade_id=?)', [inicios[0], unidadeId]) : [];
  for (const t of turmas) {
    t.dias_previstos = dias.get(t.id) || 0;
    const p = previsaoTermino({ inicio: t.data_inicio, diasSemana: t.dias_semana, periodo: t.periodo, totalDias: t.dias_previstos,
      feriados: feriados.filter((f) => (f.turma_id === null || f.turma_id === t.id) && aplicaA(f, t.livre)) });
    t.termino_previsto = p?.termino || null;
    t.dias_bloqueados = p?.dias_bloqueados ?? null;
  }
  return turmas;
}
router.get('/turmas', async (req, res) => {
  exigir(req.u, 'turmas');
  const esc = escopo.turmas(req.u, 't', 'c');
  res.json(await enriquecer(await q(`${SELECT_TURMA} WHERE t.unidade_id=?${esc.sql} ORDER BY t.codigo`, [req.u.unidade_id, ...esc.params]), req.u.unidade_id));
});
router.get('/turmas/:id', async (req, res) => {
  exigir(req.u, 'turmas');
  const esc = escopo.turmas(req.u, 't', 'c');
  const t = await q(`${SELECT_TURMA} WHERE t.id=? AND t.unidade_id=?${esc.sql}`, [Number(req.params.id) || 0, req.u.unidade_id, ...esc.params]);
  if (!t.length) throw new Erro('Turma não encontrada.', 404);
  res.json((await enriquecer(t, req.u.unidade_id))[0]);
});
router.post('/turmas', async (req, res) => {
  exigir(req.u, 'turmas', 2);
  const r = await q('INSERT INTO turmas SET ?', [{ ...await prepararTurma(req.body, req.u), unidade_id: req.u.unidade_id }]);
  await auditar(req, 'incluir', 'turmas', r.insertId);
  res.status(201).json({ id: r.insertId });
});
router.put('/turmas/:id', async (req, res) => {
  exigir(req.u, 'turmas', 2);
  const t = await turmaDe(req.params.id, req.u);
  const d = await prepararTurma(req.body, req.u);
  if (d.curso_id !== t.curso_id && (await um('SELECT 1 x FROM plano_aulas WHERE turma_id=? LIMIT 1', [t.id]))) {
    throw new Erro('Esta turma já tem Plano Coletivo; não dá para trocar o curso.');
  }
  await q('UPDATE turmas SET ? WHERE id=?', [d, t.id]);
  // Docente principal da turma mudou: o plano (docente vazio ou igual ao principal antigo) acompanha, exceto nas UCs com principal próprio
  let plano_atualizado = 0;
  if ((d.docente_principal_id || null) !== (t.docente_principal_id || null)) {
    plano_atualizado = (await q(`UPDATE plano_aulas p JOIN conteudos k ON k.id=p.conteudo_id SET p.docente_id=?, p.docente2_id=IF(p.docente2_id=?, NULL, p.docente2_id)
      WHERE p.turma_id=? AND (p.docente_id IS NULL OR p.docente_id <=> ?) AND NOT EXISTS (SELECT 1 FROM turma_uc_docentes x WHERE x.turma_id=p.turma_id AND x.uc_id=k.uc_id AND x.docente_id IS NOT NULL)`,
      [d.docente_principal_id || null, d.docente_principal_id || 0, t.id, t.docente_principal_id || null])).affectedRows;
  }
  await auditar(req, 'alterar', 'turmas', t.id);
  res.json({ id: t.id, plano_atualizado, mudou_docente: (d.docente_principal_id || null) !== (t.docente_principal_id || null), mudou_sala: (d.sala_id || null) !== (t.sala_id || null) });
});
router.delete('/turmas/:id', async (req, res) => {
  exigir(req.u, 'turmas', 3);
  const t = await turmaDe(req.params.id, req.u);
  const al = (await um('SELECT COUNT(*) n FROM alunos WHERE turma_id=?', [t.id])).n;
  if (al) throw new Erro(`Não é possível excluir a turma ${t.codigo}: ela tem ${al} aluno(s) cadastrado(s). Exclua os alunos em Alunos (ou mude a situação da turma para Encerrada) e tente de novo.`, 409);
  await q('DELETE FROM turmas WHERE id=?', [t.id]); // apaga junto o Plano Coletivo e as aulas da turma
  await auditar(req, 'excluir', 'turmas', t.id);
  res.json({ ok: true });
});

// ---------- Plano Coletivo ----------
/**
 * Junta os trechos de uma mesma aula do conteúdo (ex.: 3,5 h na segunda + 0,5 h na terça) em uma linha só.
 * O texto (planejada, executada, recursos, observações) e o docente valem para a aula inteira.
 */
function aulasDoConteudo(trechos, h, datasDe) {
  const grupos = new Map();
  for (const t of trechos) { const n = t.aula_n ?? t.numero; if (!grupos.has(n)) grupos.set(n, []); grupos.get(n).push(t); }
  return [...grupos.entries()].map(([n, ts]) => {
    const base = { ...ts[0] };
    for (const c of ['planejada', 'executada', 'recursos', 'observacoes']) base[c] = ts.find((x) => x[c])?.[c] ?? base[c];
    base.docente_id = ts.find((x) => x.docente_id)?.docente_id ?? null;
    base.docente2_id = ts.find((x) => x.docente2_id)?.docente2_id ?? null;
    base.tema_dupla = ts.find((x) => x.tema_dupla)?.tema_dupla ?? null;
    base.sala_id = ts.find((x) => x.sala_id)?.sala_id ?? null;
    const total = ts.reduce((z, x) => z + Math.round(Number(x.horas ?? h) * 10), 0) / 10;
    base.numero = n;
    base.horas = total === h ? null : total;
    base.partes = ts.map((x) => ({ id: x.id, horas: Number(x.horas ?? h), dia_uc: x.dia_uc, data: datasDe.get(x.id) || null }));
    base.dividida = ts.length > 1;
    return base;
  });
}
async function plano(turma, run = q) {
  const curso = (await run('SELECT * FROM cursos WHERE id=?', [turma.curso_id]))[0];
  const ucs = await run('SELECT id, numero, nome, tipo, ch, apos_ucs, concomitante_ucs FROM ucs WHERE curso_id=? ORDER BY numero', [curso.id]);
  const conteudos = await run('SELECT k.* FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=? ORDER BY u.numero, k.numero', [curso.id]);
  const aulas = await run('SELECT * FROM plano_aulas WHERE turma_id=? ORDER BY conteudo_id, numero', [turma.id]);
  const datasDe = new Map();
  for (const x of await run("SELECT plano_aula_id, data FROM aulas WHERE turma_id=? AND plano_aula_id IS NOT NULL AND status<>'Cancelada'", [turma.id])) datasDe.set(x.plano_aula_id, x.data);
  const docentes = await run(`SELECT f.id, f.nome FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=?
    WHERE f.ativo=1 AND f.perfil IN ('Docente','Coordenador') ORDER BY f.nome`, [turma.unidade_id]);
  const afin = new Map((await run(`SELECT a.funcionario_id, a.conteudo_id, a.nivel FROM afinidades a JOIN conteudos k ON k.id=a.conteudo_id
    JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=?`, [curso.id])).map((a) => [`${a.funcionario_id}-${a.conteudo_id}`, a.nivel]));
  const nomeDoc = new Map(docentes.map((d) => [d.id, d.nome]));
  const principais = new Map((await run('SELECT uc_id, docente_id FROM turma_uc_docentes WHERE turma_id=?', [turma.id])).map((x) => [x.uc_id, x.docente_id]));
  const h = Number(turma.horas_dia);
  const dist = await distribuicaoDaTurma(turma, run);
  const avisos = [];
  dist.sequencia.avisos.forEach((t) => avisos.push({ nivel: 'warning', texto: t }));
  for (const u of ucs) u.sequencia_texto = textoSequencia(u);
  const vazias = [];
  for (const uc of ucs) {
    uc.chave = `${curso.acronimo}-${uc.numero}`;
    uc.principal_id = principais.get(uc.id) ?? null; // Docente principal da UC nesta turma (no Projeto Integrador: o docente responsável)
    uc.conteudos = conteudos.filter((k) => k.uc_id === uc.id);
    let total = 0;
    for (const k of uc.conteudos) {
      k.chave = `${uc.chave}-${k.numero}`;
      k.fatias = dist.fatias.get(k.id) || [];
      k.previstas = new Set(k.fatias.map((f) => f.aula_n ?? f.numero)).size; // aulas do conteúdo (iguais em qualquer turno)
      k.trechos = aulas.filter((a) => a.conteudo_id === k.id);
      k.aulas = aulasDoConteudo(k.trechos, h, datasDe);
      total += k.aulas.length;
      k.docentes = [...new Set(k.aulas.flatMap((a) => [a.docente_id, a.docente2_id]).filter(Boolean))];
      k.dupla = k.aulas.some((a) => a.docente2_id);
      k.sala_id = k.aulas.find((a) => a.sala_id)?.sala_id ?? null;
      k.aptos = docentes.map((d) => ({ docente_id: d.id, nivel: afin.get(`${d.id}-${k.id}`) || 0 })).filter((x) => x.nivel > 0); // afinidades para ordenar a lista de docentes
      k.sem_docente = k.aulas.filter((a) => !a.docente_id).length;
      k.planejadas = k.aulas.filter((a) => a.planejada).length;
      k.executadas = k.aulas.filter((a) => a.executada).length;
      k.afinidades = k.docentes.map((d) => ({ docente_id: d, nome: nomeDoc.get(d) || '?', nivel: afin.get(`${d}-${k.id}`) || 0 }));
      for (const f of k.afinidades.filter((x) => x.nivel === 0)) avisos.push({ nivel: 'warning', texto: `${k.chave}: ${f.nome} não tem afinidade registrada com este conteúdo.` });
      if (k.aulas.length && k.aulas.length !== k.previstas) avisos.push({ nivel: 'danger', texto: `${k.chave}: ${k.aulas.length} aula(s) lançada(s); a carga de ${k.ch}h pede ${k.previstas} aula(s) (${dist.modo === 'Por UC' ? 'horas corridas na UC, aulas de ' : 'aulas de '}${h}h). Use \"Conferir carga horária\" para corrigir.` });
      if (k.sem_docente) avisos.push({ nivel: 'info', texto: `${k.chave}: ${k.sem_docente} aula(s) sem docente.` });
    }
    uc.aulas_total = total;
    uc.dias_total = new Set(uc.conteudos.flatMap((k) => k.trechos.map((a) => a.dia_uc)).filter((x) => x != null)).size;
    uc.horas_total = uc.conteudos.reduce((z, k) => z + k.trechos.reduce((y, a) => y + Number(a.horas ?? h), 0), 0);
    if (total && uc.horas_total < uc.ch) avisos.push({ nivel: 'danger', texto: `${uc.chave}: as aulas somam ${uc.horas_total}h, abaixo das ${uc.ch}h da UC.` });
    if (!uc.conteudos.length && uc.tipo === 'Competência') vazias.push(uc.chave);
  }
  if (vazias.length) avisos.push({ nivel: 'info', texto: `Sem conteúdos cadastrados (nada a planejar): ${vazias.join(', ')}.` });
  const salas = await run('SELECT id, acronimo, nome FROM salas WHERE unidade_id=? AND ativo=1 ORDER BY acronimo', [turma.unidade_id]);
  return { turma, curso, ucs, docentes, salas, avisos, modo: dist.modo };
}
router.get('/turmas/:id/plano', async (req, res) => {
  exigir(req.u, 'planos');
  res.json(await plano(await turmaDe(req.params.id, req.u)));
});

// Cria as aulas do Plano Coletivo que faltam. `tx` = transação aberta por quem chamou (assistente/cópia).
async function gerarPlano(t, lista, tx = null) {
  let criadas = 0;
  const cachePadrao = new Map(); // docente principal (da UC ou da turma) como padrão das aulas novas
  const padraoUc = async (tq, k) => { if (!cachePadrao.has(k.uc_id)) cachePadrao.set(k.uc_id, await docentePadrao(tq, t.id, k.uc_id)); return cachePadrao.get(k.uc_id); };
  const vistas = new Set(); // aulas do conteúdo (um trecho de 3,5 h + outro de 0,5 h contam como 1 aula de 4 h)
  const trabalho = async (tq) => {
    const dist = await distribuicaoDaTurma(t, tq); // respeita a regra do curso (Por UC / Por conteúdo) e as horas da turma
    for (const k of lista) {
      const ja = new Set((await tq('SELECT numero FROM plano_aulas WHERE turma_id=? AND conteudo_id=?', [t.id, k.id])).map((x) => x.numero));
      for (const f of dist.fatias.get(k.id) || []) {
        if (ja.has(f.numero)) continue;
        await tq('INSERT INTO plano_aulas (turma_id, conteudo_id, numero, horas, dia_uc, aula_n, docente_id) VALUES (?,?,?,?,?,?,?)', [t.id, k.id, f.numero, horasGravar(f, t.horas_dia), f.dia, f.aula_n, await padraoUc(tq, k)]);
        criadas++; vistas.add(`${k.id}:${f.aula_n ?? f.numero}`);
      }
    }
  };
  if (tx) await trabalho(tx); else await transacao(trabalho);
  return { criadas, aulas: vistas.size };
}
// Cria as aulas que faltam (n = carga do conteúdo ÷ horas por dia da turma, para cima)
router.post('/turmas/:id/plano/gerar', async (req, res) => {
  exigir(req.u, 'planos', 3);
  const t = await turmaDe(req.params.id, req.u);
  const so = fk(req.body?.conteudo_id);
  const lista = await q(`SELECT k.* FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=? ${so ? 'AND k.id=?' : ''} ORDER BY u.numero, k.numero`, so ? [t.curso_id, so] : [t.curso_id]);
  if (so && !lista.length) throw new Erro('Conteúdo não encontrado neste curso.', 404);
  const g = await gerarPlano(t, lista);
  await auditar(req, 'gerar', 'plano_aulas', t.id);
  res.json(g);
});
router.post('/turmas/:id/plano/aula', async (req, res) => {
  exigir(req.u, 'planos', 3);
  const t = await turmaDe(req.params.id, req.u);
  const k = (await q('SELECT k.id FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE k.id=? AND u.curso_id=?', [fk(req.body?.conteudo_id), t.curso_id]))[0];
  if (!k) throw new Erro('Conteúdo não encontrado neste curso.', 404);
  const { n: prox, an } = (await q('SELECT COALESCE(MAX(numero),0)+1 n, COALESCE(MAX(COALESCE(aula_n, numero)),0)+1 an FROM plano_aulas WHERE turma_id=? AND conteudo_id=?', [t.id, k.id]))[0];
  const ult = (await q('SELECT docente_id FROM plano_aulas WHERE turma_id=? AND conteudo_id=? ORDER BY numero DESC LIMIT 1', [t.id, k.id]))[0];
  const r = await q('INSERT INTO plano_aulas (turma_id, conteudo_id, numero, aula_n, docente_id) VALUES (?,?,?,?,?)', [t.id, k.id, prox, an, ult?.docente_id ?? null]);
  res.status(201).json({ id: r.insertId });
});
// Docente principal da UC nesta turma (curso técnico). No Projeto Integrador é o docente responsável pelo fechamento.
router.put('/turmas/:id/uc/:ucId/docente', async (req, res) => {
  exigir(req.u, 'planos', 3);
  const t = await turmaDe(req.params.id, req.u);
  const uc = (await q('SELECT id, numero, nome FROM ucs WHERE id=? AND curso_id=?', [fk(req.params.ucId), t.curso_id]))[0];
  if (!uc) throw new Erro('UC não encontrada neste curso.', 404);
  const did = fk(req.body?.docente_id);
  if (did) await docenteDaUnidade(did, t.unidade_id);
  const antigo = (await q('SELECT docente_id FROM turma_uc_docentes WHERE turma_id=? AND uc_id=?', [t.id, uc.id]))[0]?.docente_id ?? t.docente_principal_id ?? null;
  await q('INSERT INTO turma_uc_docentes (turma_id, uc_id, docente_id) VALUES (?,?,?) ON DUPLICATE KEY UPDATE docente_id=VALUES(docente_id)', [t.id, uc.id, did]);
  // o plano da UC acompanha: só aulas sem docente ou com o principal anterior (o que foi escolhido à mão continua)
  const r = await q(`UPDATE plano_aulas p JOIN conteudos k ON k.id=p.conteudo_id SET p.docente_id=?, p.docente2_id=IF(p.docente2_id=?, NULL, p.docente2_id)
    WHERE p.turma_id=? AND k.uc_id=? AND (p.docente_id IS NULL OR p.docente_id <=> ?)`, [did, did || 0, t.id, uc.id, antigo]);
  await auditar(req, 'alterar', 'turma_uc_docentes', t.id);
  res.json({ ok: true, plano_atualizado: r.affectedRows });
});
// Sala de um conteúdo na turma (vazio = sala padrão da turma)
router.put('/turmas/:id/plano/sala', async (req, res) => {
  exigir(req.u, 'planos', 3);
  const t = await turmaDe(req.params.id, req.u);
  const k = (await q('SELECT k.id FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE k.id=? AND u.curso_id=?', [fk(req.body?.conteudo_id), t.curso_id]))[0];
  if (!k) throw new Erro('Conteúdo não encontrado neste curso.', 404);
  const sid = fk(req.body?.sala_id);
  if (sid && !(await um('SELECT 1 x FROM salas WHERE id=? AND unidade_id=?', [sid, t.unidade_id]))) throw new Erro('Sala não encontrada nesta unidade.');
  await q('UPDATE plano_aulas SET sala_id=? WHERE turma_id=? AND conteudo_id=?', [sid, t.id, k.id]);
  await auditar(req, 'alterar', 'plano_aulas', t.id);
  res.json({ ok: true });
});

// ---------- Atualizar a agenda a partir do Plano Coletivo (docente e sala) ----------
// Compara cada aula lançada com o plano: docente (e dupla) e sala (do conteúdo ou padrão da turma). Nunca mexe em aula executada,
// cancelada ou com cobertura (outro docente assumiu o dia). `aplicar: false` só mostra o que mudaria.
async function agendaContraPlano(tx, turma, f) {
  const onde = ['a.turma_id=?'], p = [turma.id];
  if (f.conteudo_id) { onde.push('a.conteudo_id=?'); p.push(f.conteudo_id); }
  if (f.uc_id) { onde.push('k.uc_id=?'); p.push(f.uc_id); }
  if (f.a_partir) { onde.push('a.data>=?'); p.push(f.a_partir); }
  const linhas = await tx(`SELECT a.*, p.docente_id pd, p.docente2_id pd2, p.tema_dupla pt, COALESCE(p.sala_id, ?) ps, k.nome conteudo_nome
    FROM aulas a JOIN plano_aulas p ON p.id=a.plano_aula_id JOIN conteudos k ON k.id=a.conteudo_id WHERE ${onde.join(' AND ')} ORDER BY a.data, a.id`, [turma.sala_id ?? null, ...p]);
  const nomes = new Map((await tx('SELECT id, nome FROM funcionarios WHERE id IN (SELECT docente_id FROM aulas WHERE turma_id=? UNION SELECT docente_id FROM plano_aulas WHERE turma_id=?)', [turma.id, turma.id])).map((x) => [x.id, x.nome]));
  const salas = new Map((await tx('SELECT id, acronimo FROM salas WHERE unidade_id=?', [turma.unidade_id])).map((x) => [x.id, x.acronimo]));
  const r = { mudancas: [], mantidas: { executadas: 0, canceladas: 0, coberturas: 0 }, iguais: 0, sem_plano: 0 };
  for (const a of linhas) {
    if (a.status === 'Cancelada') { r.mantidas.canceladas++; continue; }
    if (a.status === 'Executada') { r.mantidas.executadas++; continue; }
    const cob = a.docente_previsto_id && a.docente_id !== a.docente_previsto_id;
    const set = {}; const txt = [];
    if (a.pd) {
      if (cob) { if (a.pd !== a.docente_previsto_id) { set.docente_previsto_id = a.pd; r.mantidas.coberturas++; } else r.mantidas.coberturas++; }
      else if (a.pd !== a.docente_id || (a.pd2 || null) !== (a.docente2_id || null) || (a.pd2 && (a.pt || null) !== (a.tema_dupla || null))) {
        set.docente_id = a.pd; set.docente2_id = a.pd2 || null; set.tema_dupla = a.pd2 ? a.pt || null : null; set.docente_previsto_id = null;
        txt.push(`docente: ${nomes.get(a.docente_id) || 'sem docente'} → ${nomes.get(a.pd)}`);
      }
    }
    if (a.modalidade !== 'EAD' && a.ps && a.ps !== a.sala_id) { set.sala_id = a.ps; txt.push(`sala: ${salas.get(a.sala_id) || 'sem sala'} → ${salas.get(a.ps) || '?'}`); }
    if (!Object.keys(set).length) { r.iguais++; continue; }
    r.mudancas.push({ id: a.id, data: a.data, conteudo: a.conteudo_nome, set, texto: txt.join('; ') || 'docente previsto', linha: a });
  }
  return r;
}
router.post('/turmas/:id/plano/sincronizar', async (req, res) => {
  exigir(req.u, 'planos', 3);
  const t = await turmaDe(req.params.id, req.u);
  const filtro = { conteudo_id: fk(req.body?.conteudo_id), uc_id: fk(req.body?.uc_id), a_partir: /^\d{4}-\d{2}-\d{2}$/.test(req.body?.a_partir || '') ? req.body.a_partir : null };
  if (req.body?.aplicar) exigir(req.u, 'aulas', 2);
  const corpo = async (tx) => {
    const r = await agendaContraPlano(tx, t, filtro);
    const real = r.mudancas.filter((m) => m.set.docente_id !== undefined || m.set.sala_id !== undefined);
    const avisos = real.length ? [...(await conflitos(t.unidade_id, real.map((m) => ({ ...m.linha, ...m.set })), tx)).values()].flat().filter((x) => x.nivel === 'danger' || x.nivel === 'warning') : [];
    if (req.body?.aplicar) {
      for (const m of r.mudancas) {
        await tx('UPDATE aulas SET ? WHERE id=?', [m.set, m.id]);
        await historico(tx, t.id, m.id, 'troca', null, null, `Atualizado pelo Plano Coletivo: ${m.texto}`, req.u.id);
      }
      await auditar(req, 'sincronizar', 'aulas', t.id);
    }
    return { aplicado: Boolean(req.body?.aplicar), atualizar: real.length, docentes: r.mudancas.filter((m) => m.set.docente_id !== undefined).length, salas: r.mudancas.filter((m) => m.set.sala_id !== undefined).length,
      mantidas: r.mantidas, iguais: r.iguais, conflitos: { danger: avisos.filter((x) => x.nivel === 'danger').length, warning: avisos.filter((x) => x.nivel === 'warning').length, exemplos: avisos.slice(0, 5).map((x) => x.texto) },
      exemplos: r.mudancas.slice(0, 6).map((m) => ({ data: m.data, conteudo: m.conteudo, texto: m.texto })) };
  };
  res.json(req.body?.aplicar ? await transacao(corpo) : await corpo(q));
});

// Docente de um conteúdo na turma (vale para todas as aulas dele). Falta de afinidade só avisa.
router.put('/turmas/:id/plano/docente', async (req, res) => {
  exigir(req.u, 'planos', 3);
  const t = await turmaDe(req.params.id, req.u);
  const kid = fk(req.body?.conteudo_id);
  const k = (await q('SELECT k.id, k.numero, u.numero uc FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE k.id=? AND u.curso_id=?', [kid, t.curso_id]))[0];
  if (!k) throw new Erro('Conteúdo não encontrado neste curso.', 404);
  const did = fk(req.body?.docente_id);
  const avisos = [];
  if (did) {
    const d = await docenteDaUnidade(did, t.unidade_id);
    const a = (await q('SELECT nivel FROM afinidades WHERE funcionario_id=? AND conteudo_id=?', [did, k.id]))[0];
    if (!a) avisos.push(`${d.nome} não registrou afinidade com este conteúdo. A coordenação e o docente foram avisados na tela; a escolha continua valendo.`);
    else if (a.nivel === 1) avisos.push(`${d.nome} marcou afinidade básica com este conteúdo.`);
  }
  // dupla docência (opcional): mesmo conteúdo com dois docentes; só se o campo vier no corpo
  let d2 = null, dupla = req.body?.docente2_id !== undefined;
  if (dupla) {
    d2 = fk(req.body.docente2_id);
    if (d2) {
      if (!did) throw new Erro('Dupla docência: defina primeiro o docente principal.');
      if (d2 === did) throw new Erro('Dupla docência: o segundo docente precisa ser diferente do principal.');
      await docenteDaUnidade(d2, t.unidade_id);
    }
  }
  await q(`UPDATE plano_aulas SET docente_id=?${dupla ? ', docente2_id=?, tema_dupla=?' : ', docente2_id=IF(docente2_id=?, NULL, docente2_id)'} WHERE turma_id=? AND conteudo_id=?`,
    dupla ? [did, d2, d2 ? String(req.body.tema_dupla || '').trim().slice(0, 120) || null : null, t.id, k.id] : [did, did, t.id, k.id]);
  await auditar(req, 'docente', 'plano_aulas', t.id);
  res.json({ avisos });
});

async function aulaDe(id, u) {
  const a = await um(`SELECT a.*, t.unidade_id FROM plano_aulas a JOIN turmas t ON t.id=a.turma_id WHERE a.id=? AND t.unidade_id=?`, [Number(id) || 0, u.unidade_id]);
  if (!a) throw new Erro('Aula não encontrada.', 404);
  await escopo.exigirTurma(u, { id: a.turma_id }, Erro);
  return a;
}
// Nível 3 (coordenação) altera qualquer aula; nível 2 (docente) só as suas
function podeEditarAula(u, a) {
  const n = nivelDe(u, 'planos');
  if (n >= 3) return true;
  return n >= 2 && (a.docente_id === u.id || a.docente2_id === u.id);
}
router.put('/plano/:id', async (req, res) => {
  const a = await aulaDe(req.params.id, req.u);
  exigir(req.u, 'planos', 2);
  if (!podeEditarAula(req.u, a)) throw new Erro('Você só edita as aulas em que é o docente.', 403);
  const d = validar(E.aulas.campos, req.body);
  if (req.body?.docente_id !== undefined && nivelDe(req.u, 'planos') >= 3) {
    d.docente_id = fk(req.body.docente_id);
    if (d.docente_id) await docenteDaUnidade(d.docente_id, a.unidade_id);
  }
  if (req.body?.docente2_id !== undefined && nivelDe(req.u, 'planos') >= 3) {
    d.docente2_id = fk(req.body.docente2_id);
    const principal = d.docente_id !== undefined ? d.docente_id : a.docente_id;
    if (d.docente2_id) {
      if (!principal) throw new Erro('Dupla docência: defina primeiro o docente principal.');
      if (d.docente2_id === principal) throw new Erro('Dupla docência: o segundo docente precisa ser diferente do principal.');
      await docenteDaUnidade(d.docente2_id, a.unidade_id);
    } else d.tema_dupla = null;
  }
  await q('UPDATE plano_aulas SET ? WHERE turma_id=? AND conteudo_id=? AND COALESCE(aula_n, numero)=?', [d, a.turma_id, a.conteudo_id, a.aula_n ?? a.numero]); // todos os trechos da mesma aula
  res.json({ id: a.id });
});
router.post('/plano/:id/copiar', async (req, res) => {
  const a = await aulaDe(req.params.id, req.u);
  exigir(req.u, 'planos', 2);
  if (!podeEditarAula(req.u, a)) throw new Erro('Você só edita as aulas em que é o docente.', 403);
  await q('UPDATE plano_aulas SET executada=planejada WHERE turma_id=? AND conteudo_id=? AND COALESCE(aula_n, numero)=?', [a.turma_id, a.conteudo_id, a.aula_n ?? a.numero]);
  res.json({ ok: true });
});
// "Foi como planejado": copia planejada para executada nas aulas ainda sem executada
router.post('/turmas/:id/plano/copiar', async (req, res) => {
  exigir(req.u, 'planos', 2);
  const t = await turmaDe(req.params.id, req.u);
  const so = fk(req.body?.conteudo_id);
  const todas = nivelDe(req.u, 'planos') >= 3;
  const r = await q(`UPDATE plano_aulas SET executada=planejada WHERE turma_id=? AND planejada IS NOT NULL AND planejada<>'' AND (executada IS NULL OR executada='')
    ${so ? 'AND conteudo_id=?' : ''} ${todas ? '' : 'AND docente_id=?'}`, [t.id, ...(so ? [so] : []), ...(todas ? [] : [req.u.id])]);
  res.json({ copiadas: r.affectedRows });
});
router.delete('/plano/:id', async (req, res) => {
  exigir(req.u, 'planos', 3);
  const a = await aulaDe(req.params.id, req.u);
  await q('DELETE FROM plano_aulas WHERE turma_id=? AND conteudo_id=? AND COALESCE(aula_n, numero)=?', [a.turma_id, a.conteudo_id, a.aula_n ?? a.numero]);
  await auditar(req, 'excluir', 'plano_aulas', a.id);
  res.json({ ok: true });
});


// Copia docentes, aula planejada e recursos entre Planos Coletivos (mesmo curso). Nunca copia "executada" nem observações,
// e nunca sobrescreve o que o destino já tem (docente diferente do padrão do conteúdo, planejada ou recursos preenchidos).
async function copiarPlano(tx, origemId, destino, o, unidadeId) {
  const r = { docentes: 0, docentes_ignorados: 0, planejadas: 0, mantidos: 0 };
  const validos = new Set((await tx(`SELECT f.id FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1 AND f.perfil IN ('Docente','Coordenador')`, [unidadeId])).map((x) => x.id));
  const atuais = new Map((await tx(`SELECT p.conteudo_id, COALESCE(p.aula_n, p.numero) an, p.docente_id, p.planejada, p.recursos, k.uc_id FROM plano_aulas p JOIN conteudos k ON k.id=p.conteudo_id WHERE p.turma_id=? ORDER BY p.numero`, [destino.id])).reverse().map((x) => [`${x.conteudo_id}-${x.an}`, x]));
  for (const d of atuais.values()) d.padrao = await docentePadrao(tx, destino.id, d.uc_id); // padrão = principal da UC/turma de destino
  const vistas = new Set();
  for (const p of await tx('SELECT conteudo_id, COALESCE(aula_n, numero) an, docente_id, planejada, recursos FROM plano_aulas WHERE turma_id=? ORDER BY numero', [origemId])) {
    if (vistas.has(`${p.conteudo_id}-${p.an}`)) continue; // aula com vários trechos: conta uma vez
    vistas.add(`${p.conteudo_id}-${p.an}`);
    const d = atuais.get(`${p.conteudo_id}-${p.an}`);
    if (!d) continue;
    const set = {};
    if (o.copiar_docentes !== false && p.docente_id && p.docente_id !== d.docente_id) {
      if (!validos.has(p.docente_id)) r.docentes_ignorados++;
      else if (!d.docente_id || d.docente_id === d.padrao) { set.docente_id = p.docente_id; r.docentes++; } else r.mantidos++;
    }
    if (o.copiar_planejamento !== false) {
      if (p.planejada && !d.planejada) { set.planejada = p.planejada; r.planejadas++; } else if (p.planejada) r.mantidos++;
      if (p.recursos && !d.recursos) set.recursos = p.recursos;
    }
    if (Object.keys(set).length) await tx('UPDATE plano_aulas SET ? WHERE turma_id=? AND conteudo_id=? AND COALESCE(aula_n, numero)=?', [set, destino.id, p.conteudo_id, p.an]);
  }
  return r;
}
// Conferências na hora de montar: docente sem afinidade, conteúdo sem docente e sala menor que a turma (só avisam)
async function conferirTurma(tx, turma, salaId) {
  const av = [];
  if (salaId) {
    const s = (await tx('SELECT acronimo, capacidade_alunos, ativo FROM salas WHERE id=?', [salaId]))[0];
    if (s && !s.ativo) av.push({ nivel: 'warning', texto: `A sala ${s.acronimo} está inativa.` });
    if (s && s.capacidade_alunos && turma.qtd_alunos_inicio > s.capacidade_alunos) av.push({ nivel: 'warning', texto: `A sala ${s.acronimo} comporta ${s.capacidade_alunos} aluno(s) e a turma começa com ${turma.qtd_alunos_inicio}. Escolha outra sala ou divida em grupos A e B.` });
  }
  const sem = await tx(`SELECT f.nome, COUNT(DISTINCT p.conteudo_id) n, MIN(k.nome) exemplo FROM plano_aulas p JOIN conteudos k ON k.id=p.conteudo_id JOIN funcionarios f ON f.id=p.docente_id
    LEFT JOIN afinidades a ON a.funcionario_id=p.docente_id AND a.conteudo_id=p.conteudo_id WHERE p.turma_id=? AND (a.nivel IS NULL OR a.nivel=0) GROUP BY f.id, f.nome ORDER BY f.nome`, [turma.id]);
  for (const x of sem) av.push({ nivel: 'warning', texto: `${x.nome} não tem afinidade registrada em ${x.n} conteúdo(s) (ex.: ${x.exemplo}).` });
  const nd = (await tx(`SELECT COUNT(*) n FROM (SELECT conteudo_id FROM plano_aulas WHERE turma_id=? GROUP BY conteudo_id HAVING SUM(docente_id IS NOT NULL)=0) z`, [turma.id]))[0]?.n || 0;
  if (nd) av.push({ nivel: 'info', texto: `${nd} conteúdo(s) ainda sem docente definido.` });
  return av;
}

// ---------- Assistente "turma nova", montagem e cópia de turma ----------
class Simulacao extends Error { constructor(r) { super('simulacao'); this.resultado = r; } }
const TODOS_CONTEUDOS = `SELECT k.id, k.ch, k.uc_id FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=? ORDER BY u.numero, k.numero`;

// Plano Coletivo + aulas da agenda, tudo dentro da transação `tx`. `ordem` = conteúdos na sequência a lecionar.
async function montarDentro(req, turma, o, tx) {
  const lista = await tx(TODOS_CONTEUDOS, [turma.curso_id]);
  if (!lista.length) throw new Erro('O curso desta turma ainda não tem conteúdos cadastrados: não há o que planejar.');
  const plano = await gerarPlano(turma, lista, tx);
  let aulas = null;
  if (o.lancar_aulas !== false) {
    if (!dataValida(o.data_inicio || turma.data_inicio)) throw new Erro('Informe a data de início das aulas.');
    const inicio = o.data_inicio || turma.data_inicio;
    const ids = (o.ordem || []).filter((id) => lista.some((k) => k.id === id));
    lista.forEach((k) => { if (!ids.includes(k.id)) ids.push(k.id); });
    aulas = await lancarAulas(req, turma, { data_inicio: inicio, conteudo_ids: ids, dias_semana: String(turma.dias_semana).split(','),
      sala_id: o.sala_id, docente_id: o.docente_id }, { tx, max: 400 });
    aulas.inicio_pedido = inicio;
    aulas.inicio_ajustado = Boolean(aulas.primeira && aulas.primeira !== inicio);
    aulas.ead = await lancarEad(req, turma, { data_inicio: inicio, docente_id: o.docente_id }, { tx, auto: true });
  }
  const semConteudo = (await tx(`SELECT u.numero, u.nome FROM ucs u WHERE u.curso_id=? AND u.tipo='Competência' AND NOT EXISTS (SELECT 1 FROM conteudos k WHERE k.uc_id=u.id) ORDER BY u.numero`, [turma.curso_id]));
  return { plano, aulas, ucs_sem_conteudo: semConteudo.map((x) => `${x.numero} - ${x.nome}`), conferencias: await conferirTurma(tx, turma, fk(o.sala_id)) };
}
// Executa `fn(tx)` numa transação; em simulação desfaz tudo e devolve o que teria acontecido.
async function emTransacao(simular, fn) {
  try {
    const r = await transacao(async (tx) => {
      const x = await fn(tx);
      if (simular) throw new Simulacao(x);
      return x;
    });
    return { ...r, simulado: false };
  } catch (e) {
    if (e instanceof Simulacao) return { ...e.resultado, simulado: true };
    throw e;
  }
}
async function exigirMontagem(req, o) {
  exigir(req.u, 'planos', 3);
  if (o.lancar_aulas !== false) exigir(req.u, 'aulas', 3);
}
// Código sugerido: sigla do curso + próximo número livre, no mesmo formato da última turma do curso (TSC03 -> TSC04)
async function proximoCodigo(curso, unidadeId) {
  const cod = await q('SELECT codigo FROM turmas WHERE unidade_id=?', [unidadeId]);
  const ac = curso.acronimo.replace(/[^A-Za-z0-9]/g, '');
  let max = 0, larg = 2, sep = '';
  const re = new RegExp(`^${ac}([-_ ]?)(\\d+)$`, 'i');
  for (const { codigo } of cod) { const m = re.exec(codigo); if (m && Number(m[2]) >= max) { max = Number(m[2]); larg = m[2].length; sep = m[1]; } }
  return `${curso.acronimo}${sep}${String(max + 1).padStart(larg, '0')}`;
}
async function padroesDoCurso(curso, periodo, unidadeId) {
  const hs = (await horariosDaUnidade(unidadeId)).find((x) => x.grupo === 'Semana' && x.periodo === periodo && x.ativo);
  return { horas_dia: Number(periodo === 'Noite' ? curso.horas_dia_noturno : curso.horas_dia_diurno), hora_entrada: hs?.inicio || null, hora_saida: hs?.fim || null };
}
router.get('/turmas/assistente/sugestao', async (req, res) => {
  exigir(req.u, 'turmas', 2);
  const curso = (await q('SELECT * FROM cursos WHERE id=? AND unidade_id=?', [Number(req.query.curso_id) || 0, req.u.unidade_id]))[0];
  if (!curso) throw new Erro('Curso não encontrado nesta unidade.', 404);
  await escopo.exigirCurso(req.u, curso, Erro);
  const periodo = ['Manhã', 'Tarde', 'Noite'].includes(req.query.periodo) ? req.query.periodo : 'Manhã';
  const cont = (await um('SELECT COUNT(*) n FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=?', [curso.id])).n;
  res.json({ codigo: await proximoCodigo(curso, req.u.unidade_id), ...await padroesDoCurso(curso, periodo, req.u.unidade_id), conteudos: Number(cont) });
});
router.post('/turmas/assistente', async (req, res) => {
  exigir(req.u, 'turmas', 2);
  let o = req.body || {};
  await exigirMontagem(req, o);
  const simular = req.query.simular === '1';
  const curso = (await q('SELECT * FROM cursos WHERE id=? AND unidade_id=?', [Number(o.curso_id) || 0, req.u.unidade_id]))[0];
  if (curso) await escopo.exigirCurso(req.u, curso, Erro);
  if (!curso) throw new Erro('Escolha o curso.');
  if (!o.codigo) o = { ...o, codigo: await proximoCodigo(curso, req.u.unidade_id) };
  if (!dataValida(o.data_inicio)) throw new Erro('Informe a data de início.');
  const corpo = { ...o, situacao: o.situacao || 'Planejada' };
  const padrao = await padroesDoCurso(curso, corpo.periodo, req.u.unidade_id);
  for (const k of ['hora_entrada', 'hora_saida']) if (!corpo[k]) corpo[k] = padrao[k];
  if (!corpo.horas_dia) corpo.horas_dia = padrao.horas_dia;
  const d = await prepararTurma(corpo, req.u);
  const r = await emTransacao(simular, async (tx) => {
    const ins = await tx('INSERT INTO turmas SET ?', [{ ...d, unidade_id: req.u.unidade_id }]);
    const turma = await turmaDe(ins.insertId, req.u, tx);
    return { id: turma.id, codigo: turma.codigo, ...await montarDentro(req, turma, o, tx) };
  });
  if (!simular) { await auditar(req, 'assistente', 'turmas', r.id); }
  res.status(simular ? 200 : 201).json(r);
});
// Turma que já existe e está sem Plano/aulas (ou incompleta): completa o que falta
router.post('/turmas/:id/montar', async (req, res) => {
  const o = req.body || {};
  await exigirMontagem(req, o);
  const simular = req.query.simular === '1';
  const turma = await turmaDe(req.params.id, req.u);
  const r = await emTransacao(simular, async (tx) => ({ id: turma.id, codigo: turma.codigo, ...await montarDentro(req, turma, o, tx) }));
  if (!simular) await auditar(req, 'montar', 'turmas', turma.id);
  res.json(r);
});
// Cópia de turma: nova turma com o mesmo curso, o mesmo planejamento (docentes, aula planejada, recursos) e a mesma sequência
router.post('/turmas/:id/copiar', async (req, res) => {
  exigir(req.u, 'turmas', 2);
  const o = req.body || {};
  await exigirMontagem(req, o);
  const simular = req.query.simular === '1';
  const origem = await turmaDe(req.params.id, req.u);
  if (!o.codigo) throw new Erro('Informe o código da nova turma.');
  if (!dataValida(o.data_inicio)) throw new Erro('Informe a data de início da nova turma.');
  const corpo = {
    codigo: o.codigo, codigo_oferta: o.codigo_oferta || null, id_ss: o.id_ss || null, qtd_alunos_inicio: o.qtd_alunos_inicio ?? null,
    curso_id: origem.curso_id, periodo: o.periodo || origem.periodo, horas_dia: o.periodo && o.periodo !== origem.periodo ? null : origem.horas_dia,
    data_inicio: o.data_inicio, situacao: 'Planejada', hora_entrada: origem.hora_entrada, hora_intervalo: origem.hora_intervalo, hora_saida: origem.hora_saida,
    dias_semana: o.dias_semana || origem.dias_semana, dia_ead: o.dia_ead !== undefined ? (o.dia_ead || null) : origem.dia_ead, observacoes: null,
  };
  if (o.periodo && o.periodo !== origem.periodo) {
    const curso = (await q('SELECT * FROM cursos WHERE id=?', [origem.curso_id]))[0];
    Object.assign(corpo, await padroesDoCurso(curso, o.periodo, req.u.unidade_id));
  }
  const d = await prepararTurma(corpo, req.u);
  const r = await emTransacao(simular, async (tx) => {
    const ins = await tx('INSERT INTO turmas SET ?', [{ ...d, unidade_id: req.u.unidade_id }]);
    const turma = await turmaDe(ins.insertId, req.u, tx);
    // sequência em que a turma de origem lecionou os conteúdos
    const ordemOrigem = (await tx(`SELECT conteudo_id FROM aulas WHERE turma_id=? AND conteudo_id IS NOT NULL AND status<>'Cancelada' GROUP BY conteudo_id ORDER BY MIN(data), MIN(id)`, [origem.id])).map((x) => x.conteudo_id);
    let sala = fk(o.sala_id);
    if (!sala && o.sala_id !== null) sala = (await tx(`SELECT sala_id FROM aulas WHERE turma_id=? AND sala_id IS NOT NULL AND status<>'Cancelada' GROUP BY sala_id ORDER BY COUNT(*) DESC LIMIT 1`, [origem.id]))[0]?.sala_id || null;
    // 1º o Plano Coletivo, depois os dados copiados, depois as aulas (que herdam docente e recursos do Plano)
    const lista = await tx(TODOS_CONTEUDOS, [turma.curso_id]);
    if (!lista.length) throw new Erro('O curso desta turma não tem conteúdos cadastrados.');
    const plano = await gerarPlano(turma, lista, tx);
    const copia = await copiarPlano(tx, origem.id, turma, o, req.u.unidade_id);
    let aulas = null;
    if (o.lancar_aulas !== false) {
      const ids = ordemOrigem.filter((id) => lista.some((k) => k.id === id));
      lista.forEach((k) => { if (!ids.includes(k.id)) ids.push(k.id); });
      aulas = await lancarAulas(req, turma, { data_inicio: o.data_inicio, conteudo_ids: ids, dias_semana: String(turma.dias_semana).split(','), sala_id: sala }, { tx, max: 400 });
      aulas.inicio_pedido = o.data_inicio;
      aulas.inicio_ajustado = Boolean(aulas.primeira && aulas.primeira !== o.data_inicio);
      aulas.ead = await lancarEad(req, turma, { data_inicio: o.data_inicio }, { tx, auto: true });
    }
    return { id: turma.id, codigo: turma.codigo, origem: origem.codigo, plano, copia, aulas, sala_id: sala, conferencias: await conferirTurma(tx, turma, sala) };
  });
  if (!simular) await auditar(req, 'copiar', 'turmas', r.id);
  res.status(simular ? 200 : 201).json(r);
});

// Copia o Plano Coletivo (docentes, planejada, recursos) de outra turma do mesmo curso para uma turma que já existe
router.post('/turmas/:id/plano/copiar-de', async (req, res) => {
  exigir(req.u, 'planos', 3);
  const o = req.body || {};
  const simular = req.query.simular === '1';
  const destino = await turmaDe(req.params.id, req.u);
  const origem = await turmaDe(o.origem_id, req.u);
  if (origem.id === destino.id) throw new Erro('Escolha outra turma como origem.');
  if (origem.curso_id !== destino.curso_id) throw new Erro('A turma de origem precisa ser do mesmo curso.');
  const r = await emTransacao(simular, async (tx) => {
    const lista = await tx(TODOS_CONTEUDOS, [destino.curso_id]);
    const plano = await gerarPlano(destino, lista, tx);
    const copia = await copiarPlano(tx, origem.id, destino, o, req.u.unidade_id);
    return { id: destino.id, codigo: destino.codigo, origem: origem.codigo, somente_plano: true, plano, copia, conferencias: await conferirTurma(tx, destino, null) };
  });
  if (!simular) await auditar(req, 'copiar-plano', 'turmas', destino.id);
  res.json(r);
});

// Importação de turmas por CSV (modelo: GET /turmas/importar/modelo). Tudo ou nada; `?simular=1` só confere.
const MODELO = 'codigo;curso;periodo;data_inicio;dias;id_ss;qtd_alunos;sala;codigo_oferta;hora_entrada;hora_saida\nTSC04;TSC;Manhã;01/03/2027;Seg-Sex;12345;20;LAB01;;08:00;12:00\n';
router.get('/turmas/importar/modelo', async (req, res) => {
  exigir(req.u, 'turmas', 2);
  res.json({ csv: MODELO });
});
const ALIAS = { codigo: ['codigo', 'turma'], curso: ['curso', 'sigla', 'acronimo', 'curso_acronimo'], periodo: ['periodo', 'turno'], data_inicio: ['data_inicio', 'inicio', 'data'],
  dias: ['dias', 'dias_semana', 'dias_de_aula'], id_ss: ['id_ss', 'idss'], qtd_alunos_inicio: ['qtd_alunos', 'alunos', 'qtd_alunos_inicio'], sala: ['sala'], codigo_oferta: ['codigo_oferta', 'oferta'],
  hora_entrada: ['hora_entrada', 'entrada'], hora_saida: ['hora_saida', 'saida'], horas_dia: ['horas_dia', 'horas'] };
router.post('/turmas/importar', async (req, res) => {
  exigir(req.u, 'turmas', 2);
  const o = req.body || {};
  const montarTudo = o.montar !== false;
  if (montarTudo) await exigirMontagem(req, { lancar_aulas: o.lancar_aulas });
  const simular = req.query.simular === '1';
  const tab = CSV.ler(o.csv);
  if (tab.length < 2) throw new Erro('O arquivo precisa ter o cabeçalho e ao menos uma turma.');
  if (tab.length > 201) throw new Erro('Máximo de 200 turmas por arquivo.');
  const cab = tab[0].map(CSV.norm);
  const col = {};
  for (const [campo, nomes] of Object.entries(ALIAS)) { const i = cab.findIndex((x) => nomes.includes(x)); if (i >= 0) col[campo] = i; }
  const faltam = ['codigo', 'curso', 'periodo', 'data_inicio', 'dias'].filter((c) => col[c] === undefined);
  if (faltam.length) throw new Erro(`Faltam colunas no cabeçalho: ${faltam.join(', ')}. Baixe o modelo.`);
  const escC = escopo.cursos(req.u, 'c');
  const cursos = new Map((await q(`SELECT c.id, c.acronimo FROM cursos c WHERE c.unidade_id=?${escC.sql}`, [req.u.unidade_id, ...escC.params])).map((c) => [CSV.norm(c.acronimo), c.id]));
  const salas = new Map((await q('SELECT id, acronimo FROM salas WHERE unidade_id=?', [req.u.unidade_id])).map((c) => [CSV.norm(c.acronimo), c.id]));
  const existentes = new Set((await q('SELECT codigo FROM turmas WHERE unidade_id=?', [req.u.unidade_id])).map((x) => x.codigo.toLowerCase()));
  const vistos = new Set();
  const erros = [], itens = [];
  const PER = { manha: 'Manhã', tarde: 'Tarde', noite: 'Noite' };
  for (let n = 1; n < tab.length; n++) {
    const v = (c) => String(tab[n][col[c]] ?? '').trim();
    const ln = n + 1;
    try {
      const codigo = v('codigo');
      if (!codigo) throw new Erro('Informe o código da turma.');
      if (existentes.has(codigo.toLowerCase())) throw new Erro(`A turma ${codigo} já existe.`);
      if (vistos.has(codigo.toLowerCase())) throw new Erro(`${codigo} aparece duas vezes no arquivo.`);
      vistos.add(codigo.toLowerCase());
      const cursoId = cursos.get(CSV.norm(v('curso')));
      if (!cursoId) throw new Erro(`Curso "${v('curso')}" não encontrado (use a sigla do curso).`);
      const periodo = PER[CSV.norm(v('periodo'))];
      if (!periodo) throw new Erro('Período deve ser Manhã, Tarde ou Noite.');
      const inicio = CSV.data(v('data_inicio'));
      if (!inicio || !dataValida(inicio)) throw new Erro(`Data de início inválida ("${v('data_inicio')}"). Use dd/mm/aaaa.`);
      const dias = CSV.dias(v('dias'));
      if (!dias) throw new Erro(`Dias de aula inválidos ("${v('dias')}"). Ex.: Seg-Sex ou Seg, Qua, Sex.`);
      let sala = null;
      if (col.sala !== undefined && v('sala')) { sala = salas.get(CSV.norm(v('sala'))); if (!sala) throw new Erro(`Sala "${v('sala')}" não encontrada.`); }
      const corpo = { codigo, curso_id: cursoId, periodo, data_inicio: inicio, dias_semana: dias, situacao: 'Planejada' };
      for (const c of ['id_ss', 'qtd_alunos_inicio', 'codigo_oferta', 'hora_entrada', 'hora_saida', 'horas_dia']) if (col[c] !== undefined && v(c)) corpo[c] = v(c).replace(/^(\d+),(\d+)$/, '$1.$2');
      const curso = (await q('SELECT * FROM cursos WHERE id=?', [cursoId]))[0];
      const pad = await padroesDoCurso(curso, periodo, req.u.unidade_id);
      for (const c of ['hora_entrada', 'hora_saida']) if (!corpo[c]) corpo[c] = pad[c];
      itens.push({ linha: ln, d: await prepararTurma(corpo, req.u), sala, inicio });
    } catch (e) {
      if (!(e instanceof Erro)) throw e;
      erros.push({ linha: ln, erro: e.message });
    }
  }
  if (erros.length && !simular) throw new Erro(`Nada foi importado. Corrija ${erros.length} linha(s): ${erros.slice(0, 5).map((x) => `linha ${x.linha}: ${x.erro}`).join(' | ')}`);
  if (erros.length) return res.json({ simulado: true, total: tab.length - 1, validas: itens.length, erros, turmas: [] });
  const r = await emTransacao(simular, async (tx) => {
    const turmas = [];
    for (const it of itens) {
      const ins = await tx('INSERT INTO turmas SET ?', [{ ...it.d, unidade_id: req.u.unidade_id }]);
      const t = { linha: it.linha, id: ins.insertId, codigo: it.d.codigo };
      if (montarTudo) {
        try {
          const turma = await turmaDe(ins.insertId, req.u, tx);
          const m = await montarDentro(req, turma, { data_inicio: it.inicio, sala_id: it.sala, lancar_aulas: o.lancar_aulas }, tx);
          Object.assign(t, { plano: m.plano.criadas, aulas: m.aulas?.criadas ?? 0, primeira: m.aulas?.primeira || null, ultima: m.aulas?.ultima || null,
            avisos: Object.values(m.aulas?.avisos || {}).reduce((a, b) => a + b, 0) + m.conferencias.filter((x) => x.nivel === 'warning').length });
        } catch (e) { if (e instanceof Erro) throw new Erro(`Linha ${it.linha} (${it.d.codigo}): ${e.message}`, e.status); throw e; }
      }
      turmas.push(t);
    }
    return { total: itens.length, validas: itens.length, erros: [], turmas };
  });
  if (!simular) await auditar(req, 'importar', 'turmas', null);
  res.status(simular ? 200 : 201).json(r);
});

module.exports = { router };
