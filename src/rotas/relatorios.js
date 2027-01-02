// Relatórios (mensal, previsões, aulas por UC e por conteúdo, estatísticas) e dados do painel.
// Todos os relatórios são de consulta: quem lança ou altera aulas continua sendo a coordenação ou o docente (módulo Aulas).
const router = require('express').Router();
const escopo = require('../lib/escopo');
const { q, um } = require('../db');
const { exigir, pode } = require('../auth');
const { Erro, dataValida } = require('../lib/validacao');
const { calcularUc } = require('../lib/carga');
const L = require('../lib/aulas');
const { aplicaA } = require('../lib/dias-sem-aula');
const { diasUc, contar, preverUcs, SAIDAS } = require('../lib/previsao');
const { sequenciar } = require('../lib/sequencia');
const { carregarTurma, turmaDe, conflitos } = require('./aulas');

const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fk = (v) => (Number(v) > 0 ? Number(v) : null);
const ENCERRADAS = ['Encerrada', 'Encerrado', 'Cancelada', 'Cancelado'];
const seq = (grupo) => (g) => (grupo === 'Todos' ? g === 'Todos' : g === 'Todos' || g === grupo);
const arred = (n) => Math.round(n * 10) / 10;

async function cursoDe(id, unidadeId) {
  const c = (await q('SELECT * FROM cursos WHERE id=? AND unidade_id=?', [Number(id) || 0, unidadeId]))[0];
  if (!c) throw new Erro('Curso não encontrado.', 404);
  return c;
}
async function bloqueiosDe(unidadeId, de, ate, turmaId = null) {
  const r = await q('SELECT data, periodos, tipo, descricao, aplica_a FROM feriados WHERE data BETWEEN ? AND ? AND (unidade_id IS NULL OR unidade_id=?) AND (turma_id IS NULL OR turma_id=?) ORDER BY data',
    [de, ate, unidadeId, turmaId || 0]);
  const livre = turmaId ? (await um('SELECT c.livre FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.id=?', [turmaId]))?.livre : 0;
  return r.filter((f) => aplicaA(f, livre));
}

// Listas para os filtros (quem vê relatórios não precisa de acesso aos cadastros)
router.get('/relatorios/opcoes', async (req, res) => {
  exigir(req.u, 'relatorios');
  const un = req.u.unidade_id;
  const eT = escopo.turmas(req.u, 't', 'c'), eC = escopo.cursos(req.u, 'c'), eE = escopo.equipe(req.u, 'f');
  res.json({
    turmas: await q(`SELECT t.id, t.codigo, t.periodo, t.situacao, t.data_inicio, c.acronimo curso, c.nome curso_nome FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.unidade_id=?${eT.sql} ORDER BY (t.situacao='Encerrada'), t.codigo`, [un, ...eT.params]),
    cursos: await q(`SELECT c.id, c.acronimo, c.nome, c.versao, c.tipo FROM cursos c WHERE c.unidade_id=?${eC.sql} ORDER BY c.acronimo, c.versao`, [un, ...eC.params]),
    docentes: await q(`SELECT f.id, f.nome FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1 AND f.perfil IN ('Docente','Coordenador')${eE.sql} ORDER BY f.nome`, [un, ...eE.params]),
  });
});

// ---------- a) Relatório mensal em calendário ----------
router.get('/relatorios/mensal', async (req, res) => {
  exigir(req.u, 'relatorios');
  const turma = await turmaDe(req.query.turma_id, req.u);
  const ano = Number(req.query.ano), mes = Number(req.query.mes);
  if (!(ano >= 2000 && ano <= 2100) || !(mes >= 1 && mes <= 12)) throw new Erro('Informe o mês e o ano.');
  const visao = req.query.visao === 'aluno' ? 'aluno' : 'professor';
  const d = await carregarTurma(turma, req.u);
  const curso = await cursoDe(turma.curso_id, req.u.unidade_id);
  const primeiro = `${ano}-${String(mes).padStart(2, '0')}-01`;
  const ultimo = new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10);
  const segunda0 = L.somar(primeiro, -((L.dow(primeiro) + 6) % 7));
  const ativas = d.aulas.filter((a) => a.status !== 'Cancelada');
  const temSabado = String(turma.dias_semana).split(',').includes('Sábado') || d.aulas.some((a) => a.data >= primeiro && a.data <= ultimo && L.dow(a.data) === 6);
  const colunas = temSabado ? 6 : 5;
  const bloq = L.indiceBloqueios(await bloqueiosDe(req.u.unidade_id, segunda0, L.somar(ultimo, 7), turma.id));
  const diasTurma = new Set(String([turma.dias_semana, turma.dia_ead].filter(Boolean).join(',')).split(',').map((n) => L.NOMES.indexOf(n)));
  const conts = new Map(d.ctx.ucs.map((u) => [u.id, d.ctx.conteudos.filter((k) => k.uc_id === u.id)]));
  const previstasUc = new Map(d.ctx.ucs.map((u) => [u.id, diasUc(u, conts.get(u.id), curso, Number(turma.horas_dia))]));
  // número da aula dentro da UC (visão do aluno): a n-ésima aula da UC, por grupo
  const numUc = (a) => {
    const pares = ativas.filter((x) => x.uc_id === a.uc_id && x.conteudo_id && seq(a.grupo)(x.grupo)).sort((x, y) => (x.data < y.data ? -1 : x.data > y.data ? 1 : x.id - y.id));
    return pares.findIndex((x) => x.id === a.id) + 1;
  };
  const item = (a) => {
    const comum = { id: a.id, tipo: a.tipo, status: a.status, cancelada: a.status === 'Cancelada', grupo: a.grupo, dividida: a.grupo !== 'Todos', modalidade: a.modalidade, horas: Number(a.horas),
      uc_chave: a.uc_chave, uc_nome: a.uc_nome, docente: a.docente_nome, sala: a.modalidade === 'EAD' ? null : a.sala_acronimo, marco: a.marco, titulo: a.conteudo_id ? null : (a.titulo || a.tipo) };
    if (visao === 'aluno') {
      return { ...comum, uc_ch: a.uc_ch, numero: a.conteudo_id && !comum.cancelada ? numUc(a) : null, previstas: a.uc_id ? previstasUc.get(a.uc_id) : null };
    }
    return { ...comum, uc_ch: a.uc_ch, conteudo_chave: a.conteudo_chave, conteudo_nome: a.conteudo_nome, conteudo_ch: a.conteudo_ch, numero: a.numero, previstas: a.previstas,
      numero_uc: a.conteudo_id && !comum.cancelada ? numUc(a) : null, previstas_uc: a.uc_id ? previstasUc.get(a.uc_id) : null,
      recursos: a.recursos, observacoes: a.observacoes, motivo: a.motivo, excecao: Boolean(a.excecao_calendario), conflito: a.conflitos.some((c) => c.nivel === 'danger') };
  };
  const semanas = [];
  for (let seg = segunda0, n = 1; seg <= ultimo; seg = L.somar(seg, 7), n++) {
    const dias = [];
    for (let i = 0; i < colunas; i++) {
      const data = L.somar(seg, i);
      const no_mes = data >= primeiro && data <= ultimo;
      const b = no_mes ? bloq(data, turma.periodo) : null;
      dias.push({ data, dia: Number(data.slice(8)), no_mes, dia_da_turma: diasTurma.has(L.dow(data)), bloqueio: b ? { tipo: b.tipo, descricao: b.descricao } : null,
        aulas: no_mes ? d.aulas.filter((a) => a.data === data).map(item) : [] });
    }
    semanas.push({ numero: n, semana_ano: L.semanaAno(seg), segunda: seg, dias });
  }
  const doMes = ativas.filter((a) => a.data >= primeiro && a.data <= ultimo);
  res.json({
    visao, turma: { id: turma.id, codigo: turma.codigo, periodo: turma.periodo, horas_dia: Number(turma.horas_dia), curso: `${turma.curso_acronimo} - ${turma.curso_nome}`, dias_semana: turma.dias_semana },
    ano, mes, colunas, semanas,
    resumo: { dias_aula: new Set(doMes.filter((a) => a.conta_dia).map((a) => a.data)).size, aulas: doMes.length, executadas: doMes.filter((a) => a.status === 'Executada').length,
      canceladas: d.aulas.filter((a) => a.status === 'Cancelada' && a.data >= primeiro && a.data <= ultimo).length,
      horas: arred(doMes.filter((a) => a.conta_dia).reduce((s, a) => s + Number(a.horas), 0)) },
  });
});

// ---------- b) Previsões das UCs (início e término sequenciais) ----------
router.get('/relatorios/previsoes', async (req, res) => {
  exigir(req.u, 'relatorios');
  const un = req.u.unidade_id;
  let turma = null, curso, periodo, inicio, diasSemana, porDia;
  if (fk(req.query.turma_id)) {
    turma = await turmaDe(req.query.turma_id, req.u);
    curso = await cursoDe(turma.curso_id, un);
    ({ periodo, data_inicio: inicio, dias_semana: diasSemana } = turma);
    porDia = Number(turma.horas_dia);
    if (!inicio) throw new Erro('A turma não tem data de início.');
  } else {
    curso = await cursoDe(req.query.curso_id, un);
    await escopo.exigirCurso(req.u, curso, Erro);
    periodo = ['Manhã', 'Tarde', 'Noite'].includes(req.query.periodo) ? req.query.periodo : null;
    if (!periodo) throw new Erro('Escolha o período.');
    if (!dataValida(req.query.data_inicio)) throw new Erro('Informe a data de início do curso.');
    inicio = req.query.data_inicio;
    const dias = String(req.query.dias_semana || 'Segunda,Terça,Quarta,Quinta,Sexta').split(',').filter((x) => L.NOMES.includes(x));
    if (!dias.length) throw new Erro('Informe os dias da semana.');
    diasSemana = dias.join(',');
    porDia = Number(periodo === 'Noite' ? curso.horas_dia_noturno : curso.horas_dia_diurno);
  }
  const ucs = await q('SELECT id, numero, nome, tipo, ch, ch_ead, controla_frequencia, apos_ucs, concomitante_ucs FROM ucs WHERE curso_id=? ORDER BY numero', [curso.id]);
  const conteudos = await q('SELECT k.id, k.uc_id, k.numero, k.nome, k.ch FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=? ORDER BY u.numero, k.numero', [curso.id]);
  ucs.forEach((u) => { u.chave = `${curso.acronimo}-${u.numero}`; u.conts = conteudos.filter((k) => k.uc_id === u.id); u.dias = diasUc(u, u.conts, curso, porDia); });
  const fim = L.somar(inicio, 2600);
  const bloq = L.indiceBloqueios(await bloqueiosDe(un, inicio, fim, turma?.id));
  const fake = { dias_semana: diasSemana, periodo };
  const lancadas = new Map();
  if (turma) {
    const aulas = await q(`SELECT a.data, a.status, a.conteudo_id, COALESCE(k.uc_id, a.uc_id) uc_id FROM aulas a LEFT JOIN conteudos k ON k.id=a.conteudo_id WHERE a.turma_id=? AND a.status<>'Cancelada' AND a.conta_dia=1 AND COALESCE(k.uc_id, a.uc_id) IS NOT NULL`, [turma.id]);
    for (const a of aulas) {
      const e = lancadas.get(a.uc_id) || { datas: [], exec: new Set() };
      e.datas.push(a.data); if (a.status === 'Executada') e.exec.add(a.data);
      lancadas.set(a.uc_id, e);
    }
    for (const e of lancadas.values()) { e.executadas = e.exec.size; }
  }
  const sequencia = sequenciar(ucs, new Map(ucs.map((u) => [u.id, u.dias])));
  const { ucs: prev, incompleto } = preverUcs({ ucs, turma: fake, bloqueado: bloq, inicio, lancadas, cursorMinimo: turma ? hoje() : null, sequencia });
  const linhas = prev.map((p) => {
    const u = ucs.find((x) => x.id === p.id);
    return { ...p, chave: u.chave, nome: u.nome, tipo: u.tipo, ch: Number(u.ch) };
  });
  const comDatas = linhas.filter((l) => l.inicio);
  const terminoPrev = comDatas.length ? comDatas.map((l) => l.fim).sort().at(-1) : null;
  const todos = linhas.flatMap((l) => l.datas.map((x) => x.data)).sort();
  const dd = String(diasSemana).split(',').map((n) => L.NOMES.indexOf(n));
  let bloqueados = 0;
  if (todos.length) for (let x = todos[0]; x <= todos[todos.length - 1]; x = L.somar(x, 1)) if (dd.includes(L.dow(x)) && bloq(x, periodo)) bloqueados++;
  const somaCh = linhas.reduce((s, l) => s + l.ch, 0);
  const calc = ucs.map((u) => calcularUc(u, u.conts, curso));
  const validacoes = [];
  if (Math.abs(somaCh - Number(curso.ch_total)) > 0.01) validacoes.push({ nivel: 'warning', texto: `A soma das UCs (${somaCh} h) difere da carga horária do curso (${Number(curso.ch_total)} h).` });
  else validacoes.push({ nivel: 'success', texto: `A soma das UCs fecha com a carga horária do curso (${somaCh} h).` });
  ucs.forEach((u, i) => { if (calc[i].situacao !== 'Completo') validacoes.push({ nivel: 'warning', texto: `${u.chave}: conteúdos ${calc[i].situacao.toLowerCase()} (${calc[i].soma_conteudos} h de ${Number(u.ch)} h).` }); });
  linhas.filter((l) => l.fora_de_ordem).forEach((l) => validacoes.push({ nivel: 'info', texto: `${l.chave}: lançada antes de UCs anteriores terminarem (ordem do curso não seguida). A previsão das demais continua em sequência.` }));
  linhas.filter((l) => l.excedente).forEach((l) => validacoes.push({ nivel: 'warning', texto: `${l.chave}: ${l.excedente} dia(s) lançado(s) além do previsto.` }));
  if (incompleto) validacoes.push({ nivel: 'danger', texto: 'Não foi possível prever todas as UCs (limite de datas). Confira os dias da semana e o calendário.' });
  const totalDias = linhas.reduce((s, l) => s + l.dias, 0);
  res.json({
    modo: turma ? 'turma' : 'planejamento',
    parametros: { turma: turma ? { id: turma.id, codigo: turma.codigo } : null, curso: { id: curso.id, acronimo: curso.acronimo, nome: curso.nome, versao: curso.versao }, periodo, horas_dia: porDia, inicio, dias_semana: diasSemana },
    ucs: linhas,
    totais: {
      ch_ucs: somaCh, ch_curso: Number(curso.ch_total), dias_total: totalDias, termino_previsto: terminoPrev, dias_bloqueados: bloqueados,
      dias_manha_tarde: ucs.reduce((s, u) => s + diasUc(u, u.conts, curso, Number(curso.horas_dia_diurno)), 0),
      dias_noite: ucs.reduce((s, u) => s + diasUc(u, u.conts, curso, Number(curso.horas_dia_noturno)), 0),
      dias_lancados: linhas.reduce((s, l) => s + l.lancadas, 0), dias_executados: linhas.reduce((s, l) => s + l.executadas, 0),
    },
    validacoes,
  });
});

// ---------- c) e d) Aulas dadas por UC e por conteúdo ----------
function linhasProgresso(d, turma, curso) {
  const ativas = d.aulas.filter((a) => a.status !== 'Cancelada');
  const porDia = Number(turma.horas_dia);
  const base = (lista) => { // turma dividida: usa o grupo com mais aulas
    const a = lista.filter((x) => x.grupo === 'Todos' || x.grupo === 'A'), b = lista.filter((x) => x.grupo === 'Todos' || x.grupo === 'B');
    return a.length >= b.length ? a : b;
  };
  const resumirAulas = (lista, previstas) => {
    const exec = lista.filter((a) => a.status === 'Executada');
    const executadas = contar(exec), lancadas = contar(lista);
    const faltam = Math.max(0, previstas - executadas);
    const datas = lista.map((a) => a.data).sort();
    const situacao = previstas > 0 && executadas >= previstas ? 'Concluída' : executadas > 0 ? 'Em andamento' : lancadas > 0 ? 'Planejada' : 'Não iniciada';
    return { previstas, lancadas, executadas, canceladas: 0, pct: previstas ? Math.min(100, Math.round((executadas / previstas) * 100)) : 0, faltam_dias: faltam, faltam_horas: arred(faltam * porDia),
      horas_executadas: arred(base(exec).reduce((s, a) => s + Number(a.horas), 0)), excedente: Math.max(0, lancadas - previstas), situacao, inicio: datas[0] || null, fim: datas[datas.length - 1] || null };
  };
  const ucs = d.ctx.ucs.map((u) => {
    const conts = d.ctx.conteudos.filter((k) => k.uc_id === u.id);
    const meus = ativas.filter((a) => a.uc_id === u.id);
    const r = resumirAulas(meus, diasUc(u, conts, curso, porDia));
    r.canceladas = d.aulas.filter((a) => a.uc_id === u.id && a.status === 'Cancelada').length;
    return { id: u.id, numero: u.numero, chave: u.chave, nome: u.nome, tipo: u.tipo, ch: Number(u.ch), previstas_4h: diasUc(u, conts, curso, Number(curso.horas_dia_diurno)), previstas_35h: diasUc(u, conts, curso, Number(curso.horas_dia_noturno)), ...r };
  });
  const conteudos = d.ctx.conteudos.map((k) => {
    const u = d.ctx.ucs.find((x) => x.id === k.uc_id);
    const meus = ativas.filter((a) => a.conteudo_id === k.id);
    const r = resumirAulas(meus, k.previstas);
    r.canceladas = d.aulas.filter((a) => a.conteudo_id === k.id && a.status === 'Cancelada').length;
    const docs = new Map();
    for (const a of meus) {
      const nome = a.docente_nome || '(sem docente)';
      const e = docs.get(nome) || { nome, lancadas: 0, executadas: 0 };
      e.lancadas++; if (a.status === 'Executada') e.executadas++;
      docs.set(nome, e);
    }
    return { id: k.id, chave: k.chave, nome: k.nome, uc_chave: u.chave, uc_nome: u.nome, ch: Number(k.ch), previstas_4h: Math.ceil(Number(k.ch) * 10 / (Number(curso.horas_dia_diurno) * 10)),
      previstas_35h: Math.ceil(Number(k.ch) * 10 / (Number(curso.horas_dia_noturno) * 10)), ...r, docentes: [...docs.values()] };
  });
  const outros = ativas.filter((a) => !a.conteudo_id);
  const totais = {
    previstas: ucs.reduce((s, u) => s + u.previstas, 0), executadas: ucs.reduce((s, u) => s + u.executadas, 0), lancadas: ucs.reduce((s, u) => s + u.lancadas, 0),
    faltam_dias: ucs.reduce((s, u) => s + u.faltam_dias, 0), faltam_horas: arred(ucs.reduce((s, u) => s + u.faltam_horas, 0)),
    concluidas: ucs.filter((u) => u.situacao === 'Concluída').length, ucs: ucs.length, outros_dias: outros.length,
  };
  totais.pct = totais.previstas ? Math.min(100, Math.round((totais.executadas / totais.previstas) * 100)) : 0;
  return { ucs, conteudos, totais };
}
async function progressoDaTurma(req) {
  exigir(req.u, 'relatorios');
  const turma = await turmaDe(req.query.turma_id, req.u);
  const curso = await cursoDe(turma.curso_id, req.u.unidade_id);
  const d = await carregarTurma(turma, req.u);
  return { turma, curso, d, ...linhasProgresso(d, turma, curso) };
}
const cabTurma = (t) => ({ id: t.id, codigo: t.codigo, periodo: t.periodo, horas_dia: Number(t.horas_dia), curso: `${t.curso_acronimo} - ${t.curso_nome}`, data_inicio: t.data_inicio });
router.get('/relatorios/aulas-uc', async (req, res) => {
  const r = await progressoDaTurma(req);
  res.json({ turma: cabTurma(r.turma), ucs: r.ucs, totais: r.totais });
});
router.get('/relatorios/aulas-conteudo', async (req, res) => {
  const r = await progressoDaTurma(req);
  res.json({ turma: cabTurma(r.turma), conteudos: r.conteudos, totais: r.totais });
});

// ---------- e) Estatísticas ----------
router.get('/relatorios/estatisticas', async (req, res) => {
  exigir(req.u, 'relatorios');
  const un = req.u.unidade_id;
  const turmaId = fk(req.query.turma_id);
  const turma = turmaId ? await turmaDe(turmaId, req.u) : null;
  const de = dataValida(req.query.de) ? req.query.de : null, ate = dataValida(req.query.ate) ? req.query.ate : null;
  const docenteId = fk(req.query.docente_id);
  const w = ['a.unidade_id=?'], p = [un];
  if (turma) { w.push('a.turma_id=?'); p.push(turma.id); }
  const eA = escopo.porTurma(req.u, 'a.turma_id');
  if (eA.sql) { w.push(eA.sql.replace(/^ AND /, '')); p.push(...eA.params); }
  if (de) { w.push('a.data>=?'); p.push(de); }
  if (ate) { w.push('a.data<=?'); p.push(ate); }
  if (docenteId) { w.push('(a.docente_id=? OR a.docente2_id=?)'); p.push(docenteId, docenteId); }
  const onde = w.join(' AND ');
  const n = (v) => Number(v || 0);
  const tot = await um(`SELECT COUNT(*) aulas, SUM(a.status='Planejada') planejadas, SUM(a.status='Executada') executadas, SUM(a.status='Cancelada') canceladas,
      COUNT(DISTINCT CASE WHEN a.status<>'Cancelada' AND a.conta_dia=1 THEN CONCAT(a.turma_id,a.data) END) dias,
      COALESCE(SUM(CASE WHEN a.status='Executada' AND a.modalidade='Presencial' THEN a.horas END),0) h_exec_presencial,
      COALESCE(SUM(CASE WHEN a.status='Executada' AND a.modalidade='EAD' THEN a.horas END),0) h_exec_ead,
      COALESCE(SUM(CASE WHEN a.status<>'Cancelada' AND a.modalidade='EAD' THEN 1 END),0) aulas_ead FROM aulas a WHERE ${onde}`, p);
  const docentes = (await q(`SELECT f.id, f.nome, COUNT(*) aulas, SUM(a.status='Executada') executadas, COUNT(DISTINCT a.turma_id) turmas,
      COALESCE(SUM(a.horas),0) horas, COALESCE(SUM(CASE WHEN a.status='Executada' THEN a.horas END),0) horas_executadas,
      COALESCE(SUM(CASE WHEN a.modalidade='Presencial' AND EXISTS (SELECT 1 FROM funcionario_jornada j WHERE j.funcionario_id=f.id)
        AND NOT EXISTS (SELECT 1 FROM funcionario_jornada j WHERE j.funcionario_id=f.id AND j.dia=WEEKDAY(a.data)+1) THEN a.horas END),0) horas_fora_escala
    FROM aulas_docente a JOIN funcionarios f ON f.id=a.doc_id WHERE ${onde} AND a.status<>'Cancelada' GROUP BY f.id, f.nome ORDER BY horas DESC, f.nome`, p)).filter((x) => !docenteId || x.id === docenteId);
  const salas = await q(`SELECT s.id, s.acronimo, s.nome, COUNT(*) aulas, COUNT(DISTINCT a.turma_id) turmas, COUNT(DISTINCT a.data) dias, COALESCE(SUM(a.horas),0) horas
    FROM aulas a JOIN salas s ON s.id=a.sala_id WHERE ${onde} AND a.status<>'Cancelada' AND a.modalidade='Presencial' GROUP BY s.id, s.acronimo, s.nome ORDER BY horas DESC`, p);
  const meses = await q(`SELECT DATE_FORMAT(a.data,'%Y-%m') mes, SUM(a.status='Planejada') planejadas, SUM(a.status='Executada') executadas, SUM(a.status='Cancelada') canceladas
    FROM aulas a WHERE ${onde} GROUP BY mes ORDER BY mes`, p);
  const motivos = await q(`SELECT COALESCE(NULLIF(a.motivo,''),'(sem motivo)') motivo, COUNT(*) total FROM aulas a WHERE ${onde} AND a.status='Cancelada' GROUP BY motivo ORDER BY total DESC LIMIT 12`, p);
  const aw = ['al.unidade_id=?'], ap = [un];
  if (turma) { aw.push('al.turma_id=?'); ap.push(turma.id); }
  const eAl = escopo.porTurma(req.u, 'al.turma_id');
  if (eAl.sql) { aw.push(eAl.sql.replace(/^ AND /, '')); ap.push(...eAl.params); }
  const alunos = await q(`SELECT al.situacao, COUNT(*) total FROM alunos al WHERE ${aw.join(' AND ')} GROUP BY al.situacao ORDER BY total DESC`, ap);
  const base = await um(`SELECT COALESCE(SUM(CASE WHEN t.qtd_alunos_inicio>0 THEN t.qtd_alunos_inicio ELSE (SELECT COUNT(*) FROM alunos x WHERE x.turma_id=t.id AND x.situacao<>'Fila de espera') END),0) base
    FROM turmas t WHERE t.unidade_id=?${escopo.porTurma(req.u, 't.id').sql} ${turma ? 'AND t.id=?' : `AND t.situacao NOT IN (${ENCERRADAS.map(() => '?').join(',')})`}`, turma ? [un, ...escopo.porTurma(req.u, 't.id').params, turma.id] : [un, ...escopo.porTurma(req.u, 't.id').params, ...ENCERRADAS]);
  const saidas = alunos.filter((x) => SAIDAS.includes(x.situacao)).reduce((s, x) => s + n(x.total), 0);
  const evasaoUc = await q(`SELECT u.numero, c.acronimo, u.nome, COUNT(*) saidas FROM aluno_historico hs JOIN alunos al ON al.id=hs.aluno_id JOIN ucs u ON u.id=hs.uc_id JOIN cursos c ON c.id=u.curso_id
    WHERE ${aw.join(' AND ')} AND hs.para_status IN (${SAIDAS.map(() => '?').join(',')}) GROUP BY u.id, u.numero, c.acronimo, u.nome ORDER BY saidas DESC LIMIT 10`, [...ap, ...SAIDAS]);
  const resp = {
    filtros: { turma: turma ? cabTurma(turma) : null, de, ate, docente_id: docenteId },
    totais: { aulas: n(tot.aulas), planejadas: n(tot.planejadas), executadas: n(tot.executadas), canceladas: n(tot.canceladas), dias_efetivos: n(tot.dias), aulas_ead: n(tot.aulas_ead),
      horas_executadas_presencial: arred(n(tot.h_exec_presencial)), horas_executadas_ead: arred(n(tot.h_exec_ead)) },
    docentes: docentes.map((x) => ({ ...x, aulas: n(x.aulas), executadas: n(x.executadas), turmas: n(x.turmas), horas: arred(n(x.horas)), horas_executadas: arred(n(x.horas_executadas)), horas_fora_escala: arred(n(x.horas_fora_escala)) })),
    salas: salas.map((x) => ({ ...x, aulas: n(x.aulas), turmas: n(x.turmas), dias: n(x.dias), horas: arred(n(x.horas)) })),
    meses: meses.map((x) => ({ mes: x.mes, planejadas: n(x.planejadas), executadas: n(x.executadas), canceladas: n(x.canceladas) })),
    motivos: motivos.map((x) => ({ motivo: x.motivo, total: n(x.total) })),
    alunos: { situacoes: alunos.map((x) => ({ situacao: x.situacao, total: n(x.total) })), saidas, base: n(base.base), evasao_pct: n(base.base) ? Math.round((saidas / n(base.base)) * 1000) / 10 : 0 },
    evasao_por_uc: evasaoUc.map((x) => ({ chave: `${x.acronimo}-${x.numero}`, nome: x.nome, saidas: n(x.saidas) })),
  };
  if (turma) {
    const curso = await cursoDe(turma.curso_id, un);
    const d = await carregarTurma(turma, req.u);
    const pr = linhasProgresso(d, turma, curso);
    resp.ucs = pr.ucs.map(({ chave, nome, previstas, lancadas, executadas, pct, situacao, ch }) => ({ chave, nome, ch, previstas, lancadas, executadas, pct, situacao }));
    resp.conteudos = pr.conteudos.map(({ chave, nome, previstas, lancadas, executadas, pct, docentes: dc }) => ({ chave, nome, previstas, lancadas, executadas, pct, docentes: dc.map((x) => x.nome).join(', ') }));
    resp.progresso = pr.totais;
  } else {
    resp.turmas = await q(`SELECT t.id, t.codigo, t.periodo, c.acronimo curso,
        (SELECT COALESCE(SUM(CEIL(k.ch/t.horas_dia)),0) FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=t.curso_id) previstas,
        (SELECT COUNT(DISTINCT x.data) FROM aulas x WHERE x.turma_id=t.id AND x.status='Executada' AND x.conta_dia=1) executadas,
        (SELECT COUNT(*) FROM alunos x WHERE x.turma_id=t.id AND x.situacao='Ativo') ativos
      FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.unidade_id=? AND t.situacao NOT IN (${ENCERRADAS.map(() => '?').join(',')}) ORDER BY t.codigo LIMIT 60`, [un, ...ENCERRADAS]);
    resp.turmas = resp.turmas.map((t) => ({ ...t, previstas: n(t.previstas), executadas: n(t.executadas), ativos: n(t.ativos), pct: n(t.previstas) ? Math.min(100, Math.round((n(t.executadas) / n(t.previstas)) * 100)) : 0 }));
  }
  const dl = await q(`SELECT f.id, f.nome FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1 AND f.perfil IN ('Docente','Coordenador') ORDER BY f.nome`, [un]);
  resp.docentes_lista = dl;
  res.json(resp);
});

// ---------- Painel: números e gráficos ----------
router.get('/dashboard', async (req, res) => {
  exigir(req.u, 'relatorios');
  const un = req.u.unidade_id, h0 = hoje();
  const n = (v) => Number(v || 0);
  const seg = L.somar(h0, -((L.dow(h0) + 6) % 7));
  const ano = Number(h0.slice(0, 4));
  const ativasSql = `t.situacao NOT IN (${ENCERRADAS.map(() => '?').join(',')})`;
  const eT = escopo.turmas(req.u, 't', 'c'), eA = escopo.porTurma(req.u, 'turma_id'), eAt = escopo.porTurma(req.u, 'a.turma_id');
  const k = await um(`SELECT
      (SELECT COUNT(*) FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.unidade_id=? AND ${ativasSql}${eT.sql}) turmas,
      (SELECT COUNT(*) FROM aulas WHERE unidade_id=? AND data=? AND status<>'Cancelada'${eA.sql}) hoje,
      (SELECT COUNT(*) FROM aulas WHERE unidade_id=? AND data BETWEEN ? AND ? AND status<>'Cancelada'${eA.sql}) semana,
      (SELECT COUNT(*) FROM aulas WHERE unidade_id=? AND data<? AND status='Planejada'${eA.sql}) atrasadas,
      (SELECT COUNT(*) FROM aulas WHERE unidade_id=? AND data BETWEEN ? AND ? AND status='Planejada' AND tipo='Aula' AND docente_id IS NULL${eA.sql}) sem_docente,
      (SELECT COUNT(*) FROM aulas WHERE unidade_id=? AND data BETWEEN ? AND ? AND status='Planejada' AND tipo='Aula' AND modalidade='Presencial' AND sala_id IS NULL${eA.sql}) sem_sala,
      (SELECT COUNT(*) FROM alunos WHERE unidade_id=? AND situacao='Ativo'${eA.sql}) alunos`,
  [un, ...ENCERRADAS, ...eT.params, un, h0, ...eA.params, un, seg, L.somar(seg, 6), ...eA.params, un, h0, ...eA.params, un, h0, L.somar(h0, 14), ...eA.params, un, h0, L.somar(h0, 14), ...eA.params, un, ...eA.params]);
  const prox = await q(`SELECT a.*, t.codigo turma FROM aulas a JOIN turmas t ON t.id=a.turma_id WHERE a.unidade_id=? AND a.data BETWEEN ? AND ? AND a.status<>'Cancelada'${eAt.sql}`, [un, h0, L.somar(h0, 30), ...eAt.params]);
  const conf = await conflitos(un, prox);
  const porTipo = {};
  let abertos = 0;
  for (const a of prox) {
    const dg = (conf.get(a.id) || []).filter((c) => c.nivel === 'danger');
    if (dg.length) abertos++;
    new Set(dg.map((c) => c.tipo)).forEach((t) => { porTipo[t] = (porTipo[t] || 0) + 1; });
  }
  const meses = await q(`SELECT MONTH(data) mes, SUM(status='Planejada') planejadas, SUM(status='Executada') executadas, SUM(status='Cancelada') canceladas FROM aulas WHERE unidade_id=? AND YEAR(data)=?${eA.sql} GROUP BY mes ORDER BY mes`, [un, ano, ...eA.params]);
  const carga = await q(`SELECT f.nome, COALESCE(SUM(a.horas),0) horas FROM aulas_docente a JOIN funcionarios f ON f.id=a.doc_id WHERE a.unidade_id=? AND a.data BETWEEN ? AND ? AND a.status<>'Cancelada'${eAt.sql} GROUP BY f.id, f.nome ORDER BY horas DESC LIMIT 10`, [un, h0, L.somar(h0, 27), ...eAt.params]);
  const salas = await q(`SELECT s.acronimo, COUNT(DISTINCT a.data) dias, COALESCE(SUM(a.horas),0) horas FROM aulas a JOIN salas s ON s.id=a.sala_id WHERE a.unidade_id=? AND a.data BETWEEN ? AND ? AND a.status<>'Cancelada' AND a.modalidade='Presencial'${eAt.sql} GROUP BY s.id, s.acronimo ORDER BY horas DESC LIMIT 10`, [un, h0, L.somar(h0, 27), ...eAt.params]);
  const turmas = await q(`SELECT t.id, t.codigo, c.acronimo curso,
      (SELECT COALESCE(SUM(CEIL(k.ch/t.horas_dia)),0) FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=t.curso_id) previstas,
      (SELECT COUNT(DISTINCT x.data) FROM aulas x WHERE x.turma_id=t.id AND x.status='Executada' AND x.conta_dia=1) executadas,
      (SELECT COUNT(*) FROM aulas x WHERE x.turma_id=t.id AND x.data<CURDATE() AND x.status='Planejada') atrasadas
    FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.unidade_id=? AND ${ativasSql}${eT.sql} ORDER BY t.codigo LIMIT 40`, [un, ...ENCERRADAS, ...eT.params]);
  const meus = await q(`SELECT a.id, a.data, a.periodo, a.status, a.tipo, a.titulo, t.codigo turma, s.acronimo sala, kk.nome conteudo FROM aulas a JOIN turmas t ON t.id=a.turma_id
    LEFT JOIN salas s ON s.id=a.sala_id LEFT JOIN conteudos kk ON kk.id=a.conteudo_id WHERE a.unidade_id=? AND (a.docente_id=? OR a.docente2_id=?) AND a.data BETWEEN ? AND ? AND a.status<>'Cancelada' ORDER BY a.data, a.periodo LIMIT 8`, [un, req.u.id, req.u.id, h0, L.somar(h0, 14)]);
  const saidas = await um(`SELECT COUNT(*) n FROM alunos WHERE unidade_id=? AND situacao IN (${SAIDAS.map(() => '?').join(',')})${eA.sql}`, [un, ...SAIDAS, ...eA.params]);
  res.json({
    kpis: { turmas: n(k.turmas), aulas_hoje: n(k.hoje), aulas_semana: n(k.semana), atrasadas: n(k.atrasadas), sem_docente: n(k.sem_docente), sem_sala: n(k.sem_sala), conflitos: abertos, alunos_ativos: n(k.alunos), alunos_saidas: n(saidas.n) },
    conflitos_por_tipo: porTipo,
    meses: meses.map((x) => ({ mes: n(x.mes), planejadas: n(x.planejadas), executadas: n(x.executadas), canceladas: n(x.canceladas) })),
    carga_docentes: carga.map((x) => ({ nome: x.nome, horas: arred(n(x.horas)) })),
    ocupacao_salas: salas.map((x) => ({ sala: x.acronimo, dias: n(x.dias), horas: arred(n(x.horas)) })),
    turmas: turmas.map((t) => ({ ...t, previstas: n(t.previstas), executadas: n(t.executadas), atrasadas: n(t.atrasadas), pct: n(t.previstas) ? Math.min(100, Math.round((n(t.executadas) / n(t.previstas)) * 100)) : 0 })),
    meus: meus.map((a) => ({ ...a, dia_semana: L.NOMES[L.dow(a.data)] })),
    hoje: h0, ano, pode_aulas: pode(req.u, 'aulas', 1),
  });
});

module.exports = { router, ENCERRADAS };
