// Aulas: um registro por dia de aula da turma, com conflitos, remanejamento e EAD
const router = require('express').Router();
const { q, um, transacao } = require('../db');
const { exigir, auditar, pode } = require('../auth');
const { Erro, validar, dataValida } = require('../lib/validacao');
const { resolver, itens } = require('../lib/listas');
const { diasPara } = require('../lib/carga');
const { distribuicaoDaTurma } = require('../lib/plano-turma');
const { aplicarEad } = require('../lib/ead');
const { horasGravar } = require('../lib/distribuicao');
const L = require('../lib/aulas');
const { aplicaA } = require('../lib/dias-sem-aula');
const escopo = require('../lib/escopo');
const EXT = require('./atividade-externa');
const E = require('../entidades');
const ESC = require('../lib/escala');
const { horariosDaUnidade } = require('./horarios');

const MAX_POR_TURMA = 1500;
const nivel = (u) => u.permissoes?.aulas || 0;
const fk = (v) => (Number(v) > 0 ? Number(v) : null);
const hoje = () => new Date().toISOString().slice(0, 10);

async function turmaDe(id, u, run = q) {
  const t = (await run('SELECT t.*, c.acronimo curso_acronimo, c.nome curso_nome, c.livre curso_livre FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.id=? AND t.unidade_id=?', [Number(id) || 0, u.unidade_id]))[0];
  if (!t) throw new Erro('Turma não encontrada.', 404);
  return escopo.exigirTurma(u, t, Erro);
}
async function aulaDe(id, u, run = q) {
  const a = (await run('SELECT * FROM aulas WHERE id=? AND unidade_id=?', [Number(id) || 0, u.unidade_id]))[0];
  if (!a) throw new Erro('Aula não encontrada.', 404);
  await escopo.exigirTurma(u, { id: a.turma_id }, Erro);
  return a;
}
async function bloqueios(turma, de, ate, run = q) {
  const r = await run('SELECT data, periodos, tipo, descricao, aplica_a FROM feriados WHERE data BETWEEN ? AND ? AND (unidade_id IS NULL OR unidade_id=?) AND (turma_id IS NULL OR turma_id=?)', [de, ate, turma.unidade_id, turma.id]);
  const livre = turma.curso_livre ?? (await run('SELECT livre FROM cursos WHERE id=?', [turma.curso_id]))[0]?.livre;
  return L.indiceBloqueios(r.filter((f) => aplicaA(f, livre)));
}
async function validarVinculos(d, turma, u, run = q) {
  if (d.conteudo_id) {
    const k = (await run('SELECT k.id FROM conteudos k JOIN ucs x ON x.id=k.uc_id WHERE k.id=? AND x.curso_id=?', [d.conteudo_id, turma.curso_id]))[0];
    if (!k) throw new Erro('O conteúdo não pertence ao curso desta turma.');
  }
  if (d.docente_id && !(await run(`SELECT f.id FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.id=? AND f.ativo=1 AND f.perfil IN ('Docente','Coordenador')`, [u.unidade_id, d.docente_id]))[0]) {
    throw new Erro('Docente inválido para esta unidade.');
  }
  if (d.docente2_id && !(await run(`SELECT f.id FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.id=? AND f.ativo=1 AND f.perfil IN ('Docente','Coordenador')`, [u.unidade_id, d.docente2_id]))[0]) {
    throw new Erro('Segundo docente inválido para esta unidade.');
  }
  if (d.sala_id && !(await run('SELECT id FROM salas WHERE id=? AND unidade_id=?', [d.sala_id, u.unidade_id]))[0]) throw new Erro('Sala inválida para esta unidade.');
}

/** Docente da aula: o principal ou o da dupla docência. */
const ehDocenteDe = (a, u) => a.docente_id === u.id || a.docente2_id === u.id;

// ---------- conflitos (nunca impedem: avisam) ----------
async function conflitos(unidadeId, alvos, run = q) {
  const ativos = alvos.filter((a) => a.status !== 'Cancelada');
  const resultado = new Map(alvos.map((a) => [a.id ?? a._tmp, []]));
  if (!ativos.length) return resultado;
  const datas = ativos.map((a) => a.data).sort();
  const outras = await run(`SELECT a.id, a.data, a.periodo, a.grupo, a.horas, a.docente_id, a.docente2_id, a.sala_id, a.modalidade, a.turma_id, t.codigo turma, c.acronimo curso, x.numero uc_numero, k.nome conteudo,
      f.nome docente, s.acronimo sala FROM aulas a JOIN turmas t ON t.id=a.turma_id JOIN cursos c ON c.id=t.curso_id LEFT JOIN conteudos k ON k.id=a.conteudo_id LEFT JOIN ucs x ON x.id=k.uc_id
      LEFT JOIN funcionarios f ON f.id=a.docente_id LEFT JOIN salas s ON s.id=a.sala_id WHERE a.unidade_id=? AND a.data BETWEEN ? AND ? AND a.status<>'Cancelada'`, [unidadeId, datas[0], datas[datas.length - 1]]);
  const porData = new Map();
  outras.forEach((o) => { const e = porData.get(o.data) || []; e.push(o); porData.set(o.data, e); });
  const docentesDe = (x) => [x.docente_id, x.docente2_id].filter(Boolean); // dupla docência: os dois ficam ocupados
  const docIds = [...new Set(ativos.flatMap(docentesDe))];
  const salaIds = [...new Set(ativos.map((a) => a.sala_id).filter(Boolean))];
  const turmaIds = [...new Set(ativos.map((a) => a.turma_id))];
  const jornada = docIds.length ? await run('SELECT funcionario_id, dia, horas FROM funcionario_jornada WHERE funcionario_id IN (?)', [docIds]) : [];
  const docs = docIds.length ? await run('SELECT id, nome, turnos FROM funcionarios WHERE id IN (?)', [docIds]) : [];
  const escalas = docIds.length ? await run('SELECT funcionario_id, dia, TIME_FORMAT(entrada, "%H:%i") entrada, TIME_FORMAT(saida, "%H:%i") saida FROM funcionario_escala WHERE funcionario_id IN (?)', [docIds]) : [];
  const contratos = docIds.length ? await run('SELECT funcionario_id, vinculo, inicio, fim FROM contratos WHERE funcionario_id IN (?)', [docIds]) : [];
  const horarios = await horariosDaUnidade(unidadeId, run);
  const ferias = docIds.length ? await run(`SELECT funcionario_id, inicio, fim FROM ferias WHERE funcionario_id IN (?) AND situacao='Aprovada' AND fim>=? AND inicio<=?`, [docIds, datas[0], datas[datas.length - 1]]) : [];
  const salas = salaIds.length ? await run('SELECT id, acronimo, capacidade_alunos, ativo, tipo FROM salas WHERE id IN (?)', [salaIds]) : [];
  const ehExterna = (id) => /extern/i.test(salas.find((x) => x.id === id)?.tipo || '');
  // docentes que acompanham atividades externas contam como ocupados no dia e período
  const aulaIds = [...new Set([...ativos.map((a) => a.id).filter(Boolean), ...outras.map((o) => o.id)])];
  const acomp = aulaIds.length ? await run('SELECT x.aula_id, x.funcionario_id, f.nome FROM aula_acompanhantes x JOIN funcionarios f ON f.id=x.funcionario_id WHERE x.aula_id IN (?)', [aulaIds]) : [];
  const turmas = await run('SELECT id, codigo, dias_semana, dia_ead, data_inicio, periodo, unidade_id, horas_dia, (SELECT livre FROM cursos WHERE id=turmas.curso_id) livre FROM turmas WHERE id IN (?)', [turmaIds]);
  const ativosPorTurma = new Map((await run(`SELECT turma_id, COUNT(*) n FROM alunos WHERE turma_id IN (?) AND situacao='Ativo' GROUP BY turma_id`, [turmaIds])).map((x) => [x.turma_id, Number(x.n)]));
  const feriados = await run('SELECT data, periodos, tipo, descricao, turma_id, aplica_a FROM feriados WHERE data BETWEEN ? AND ? AND (unidade_id IS NULL OR unidade_id=?)', [datas[0], datas[datas.length - 1], unidadeId]);
  const nomeUc = (o) => `${o.curso}-${o.uc_numero ?? '?'}${o.conteudo ? ` ${o.conteudo}` : ''}`;
  for (const a of ativos) {
    const lista = resultado.get(a.id ?? a._tmp);
    const add = (nv, tipo, texto) => lista.push({ nivel: nv, tipo, texto });
    const t = turmas.find((x) => x.id === a.turma_id);
    const presencial = a.modalidade !== 'EAD';
    for (const o of porData.get(a.data) || []) {
      if (o.id === a.id) continue;
      const mesmoPeriodo = o.periodo === a.periodo;
      const mesmaTurma = o.turma_id === a.turma_id;
      // Dois conteúdos no mesmo dia são normais (dia compartilhado) enquanto as horas somam o dia da turma
      if (mesmaTurma && (o.grupo === a.grupo || o.grupo === 'Todos' || a.grupo === 'Todos')) {
        const soma = Number(a.horas) + (outras.filter((x) => x.data === a.data && x.turma_id === a.turma_id && x.id !== a.id && (x.grupo === a.grupo || x.grupo === 'Todos' || a.grupo === 'Todos')).reduce((z, x) => z + Number(x.horas), 0));
        if (soma > Number(t?.horas_dia || 0) + 0.05) { if (!lista.some((c) => c.tipo === 'turma')) add('danger', 'turma', `A turma ${t?.codigo || ''} já tem outra aula neste dia (${nomeUc(o)}); juntas somam ${String(soma).replace('.', ',')}h para ${String(t?.horas_dia).replace('.', ',')}h por dia.`); }
      }
      if (!presencial || o.modalidade === 'EAD' || !mesmoPeriodo) continue;
      const mesmoGrupo = mesmaTurma && (o.grupo === a.grupo || o.grupo === 'Todos' || a.grupo === 'Todos');
      if (o.turma_id !== a.turma_id) for (const did of docentesDe(a)) if (docentesDe(o).includes(did)) add('danger', 'docente', `${docs.find((x) => x.id === did)?.nome || o.docente} já está na turma ${o.turma} (${nomeUc(o)}) neste dia e período.`);
      if (a.sala_id && o.sala_id === a.sala_id && !mesmoGrupo && !ehExterna(a.sala_id)) add('danger', 'sala', `Sala ${o.sala} ocupada pela turma ${o.turma} - ${nomeUc(o)}${o.docente ? ` - ${o.docente}` : ''}.`);
    }
    // acompanhantes da atividade externa (desta aula e de outras) × aulas do mesmo dia e período
    const meusAcomp = acomp.filter((x) => x.aula_id === a.id);
    for (const o of porData.get(a.data) || []) {
      if (o.id === a.id || !presencial || o.modalidade === 'EAD' || o.periodo !== a.periodo) continue;
      for (const x of meusAcomp) if (docentesDe(o).includes(x.funcionario_id)) add('warning', 'docente', `${x.nome} acompanha esta atividade externa e tem aula na turma ${o.turma} (${nomeUc(o)}) no mesmo dia e período.`);
      for (const did of docentesDe(a)) for (const x of acomp.filter((z) => z.aula_id === o.id && z.funcionario_id === did)) add('warning', 'docente', `${x.nome} acompanha a atividade externa da turma ${o.turma} neste dia e período.`);
    }
    const dia = L.dow(a.data);
    if (t) {
      const bl = feriados.filter((f) => (f.turma_id === null || f.turma_id === t.id) && aplicaA(f, t.livre) && f.data === a.data && String(f.periodos).split(',').includes(dia === 6 ? 'Sábado' : a.periodo));
      if (bl.length) add(a.excecao_calendario ? 'info' : 'warning', 'calendario', `${a.excecao_calendario ? 'Mantida em dia sem aula' : 'Dia sem aula'}: ${bl[0].descricao} (${bl[0].tipo}).`);
      const diasDaAula = a.modalidade === 'EAD' && t.dia_ead ? [t.dia_ead, ...t.dias_semana.split(',')] : t.dias_semana.split(',');
      if (a.tipo === 'Aula' && !diasDaAula.includes(L.NOMES[dia])) add('warning', 'calendario', `${L.NOMES[dia]} não é dia de ${a.modalidade === 'EAD' ? 'EAD' : 'aula'} da turma.`);
      if (a.tipo === 'Aula' && t.data_inicio && a.data < t.data_inicio) add('info', 'calendario', 'Data anterior ao início do curso.');
    }
    for (const did of docentesDe(a)) {
      const dc = docs.find((x) => x.id === did);
      const jor = jornada.filter((j) => j.funcionario_id === did);
      if (jor.length && dia >= 1 && !jor.some((j) => j.dia === dia)) add('warning', 'escala', `Fora da escala: ${dc?.nome} não trabalha ${L.NOMES[dia].toLowerCase()} (banco de horas).`);
      else if (jor.length && dia === 0) add('warning', 'escala', `Fora da escala: ${dc?.nome} em domingo.`);
      // Escala flexível: o período da aula (horário da unidade) precisa caber na entrada e saída do docente naquele dia
      const esc = escalas.find((x) => x.funcionario_id === did && x.dia === dia);
      const jan = presencial ? ESC.janelaPeriodo(horarios, dia, a.periodo) : null;
      if (esc && jan) {
        const ent = ESC.minutos(esc.entrada), sai = ESC.minutos(esc.saida);
        if (jan.inicio < ent || jan.fim > sai) add('warning', 'escala', `Fora da escala: ${dc?.nome} trabalha ${L.NOMES[dia].toLowerCase()} das ${esc.entrada} às ${esc.saida} e a aula é ${a.periodo === 'Sábado' ? 'de sábado' : `da ${a.periodo.toLowerCase()}`} (${ESC.hhmm(jan.inicio)} às ${ESC.hhmm(jan.fim)}).`);
      }
      // Contratos: PJ/PF só lecionam dentro do período contratado
      const meus = contratos.filter((x) => x.funcionario_id === did);
      if (meus.length && !meus.some((x) => x.inicio <= a.data && (!x.fim || x.fim >= a.data))) {
        const ult = meus.filter((x) => x.fim && x.fim < a.data).sort((p, q2) => (p.fim < q2.fim ? 1 : -1))[0];
        add('warning', 'contrato', ult ? `${dc?.nome}: o contrato ${ult.vinculo} terminou em ${ult.fim.split('-').reverse().join('/')} e a aula é depois disso.` : `${dc?.nome}: a aula é antes do início do contrato.`);
      }
      const turnos = String(dc?.turnos || '').split(',').filter(Boolean);
      if (turnos.length && !turnos.includes(dia === 6 ? 'Sábado' : a.periodo)) add('warning', 'escala', `Fora da escala: ${dc?.nome} não atua no turno ${dia === 6 ? 'Sábado' : a.periodo}.`);
      const fe = ferias.find((f) => f.funcionario_id === did && f.inicio <= a.data && f.fim >= a.data);
      if (fe) add('danger', 'escala', `${dc?.nome} está de férias aprovadas neste dia.`);
    }
    if (a.sala_id) {
      const s = salas.find((x) => x.id === a.sala_id);
      if (s && !s.ativo) add('warning', 'sala', `A sala ${s.acronimo} está inativa.`);
      const alunos = ativosPorTurma.get(a.turma_id) || 0;
      if (s && presencial && a.grupo === 'Todos' && s.capacidade_alunos && alunos > s.capacidade_alunos) add('warning', 'capacidade', `A turma tem ${alunos} aluno(s) ativo(s) e a sala ${s.acronimo} comporta ${s.capacidade_alunos}: considere dividir em grupos A e B.`);
    }
  }
  return resultado;
}

// ---------- montagem da turma ----------
async function contextoTurma(turma, run = q) {
  const ucs = await run('SELECT id, numero, tipo, nome, ch, ch_ead, apos_ucs, concomitante_ucs FROM ucs WHERE curso_id=? ORDER BY numero', [turma.curso_id]);
  const conteudos = await run('SELECT k.id, k.uc_id, k.numero, k.nome, k.ch FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=? ORDER BY u.numero, k.numero', [turma.curso_id]);
  aplicarEad(ucs, conteudos); // conteúdos e UCs mostram só as horas presenciais; o EAD é lançado à parte
  const dist = await distribuicaoDaTurma(turma, run);
  ucs.forEach((u) => { u.chave = `${turma.curso_acronimo}-${u.numero}`; u.dias = dist.diasUc.get(u.id) || 0; });
  conteudos.forEach((k) => { const u = ucs.find((x) => x.id === k.uc_id); k.uc_numero = u.numero; k.chave = `${u.chave}-${k.numero}`; k.fatias = dist.fatias.get(k.id) || []; k.previstas = k.fatias.length; k.aulas_previstas = new Set(k.fatias.map((f) => f.aula_n ?? f.numero)).size; });
  const plano = new Map((await run('SELECT id, conteudo_id, COALESCE(aula_n, numero) n FROM plano_aulas WHERE turma_id=?', [turma.id])).map((x) => [x.id, x]));
  return { plano, ucs, conteudos, modo: dist.modo, sequencia: dist.sequencia };
}
const seq = (grupo) => (g) => (grupo === 'Todos' ? g === 'Todos' : g === 'Todos' || g === grupo);

function enriquecer(aulas, turma, ctx, docentes, salas, avisos) {
  const ativas = aulas.filter((a) => a.status !== 'Cancelada');
  const kPor = new Map(ctx.conteudos.map((k) => [k.id, k]));
  const ordem = (a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id - b.id);
  const datasEfetivas = [...new Set(ativas.filter((a) => a.conta_dia).map((a) => a.data))].sort();
  const marcos = new Map();
  for (const grupo of ['Todos', 'A', 'B']) {
    for (const uc of ctx.ucs) {
      const doGrupo = ativas.filter((a) => a.conteudo_id && kPor.get(a.conteudo_id)?.uc_id === uc.id && seq(grupo)(a.grupo)).sort(ordem);
      if (doGrupo.length && doGrupo.some((a) => a.grupo === grupo || grupo === 'Todos')) {
        marcos.set(`${doGrupo[0].id}`, [...(marcos.get(`${doGrupo[0].id}`) || []), 'Início']);
        marcos.set(`${doGrupo[doGrupo.length - 1].id}`, [...(marcos.get(`${doGrupo[doGrupo.length - 1].id}`) || []), 'Fim']);
      }
    }
  }
  return aulas.map((a) => {
    const k = kPor.get(a.conteudo_id);
    const uc = k ? ctx.ucs.find((x) => x.id === k.uc_id) : (a.uc_id ? ctx.ucs.find((x) => x.id === a.uc_id) : null);
    let numero = null;
    if (k && a.status !== 'Cancelada') {
      const pares = ativas.filter((x) => x.conteudo_id === a.conteudo_id && seq(a.grupo)(x.grupo)).sort(ordem);
      numero = pares.findIndex((x) => x.id === a.id) + 1;
    }
    // nº da aula do conteúdo (igual em qualquer turno) e parte do dia: 3,5 h + 0,5 h são a mesma aula de 4 h
    const pl = a.plano_aula_id ? ctx.plano?.get(a.plano_aula_id) : null;
    const partesDaAula = pl ? aulas.filter((x) => x.status !== 'Cancelada' && ctx.plano.get(x.plano_aula_id)?.n === pl.n && x.conteudo_id === a.conteudo_id && seq(a.grupo)(x.grupo)).sort(ordem) : [];
    if (pl && k && numero !== null) numero = pl.n;
    return {
      ...a,
      parte: partesDaAula.length > 1 ? partesDaAula.findIndex((x) => x.id === a.id) + 1 : null, partes_total: partesDaAula.length > 1 ? partesDaAula.length : null,
      dia_semana: L.NOMES[L.dow(a.data)], semana_ano: L.semanaAno(a.data), semana_mes: L.semanaMes(a.data),
      uc_id: uc?.id || null, uc_chave: uc?.chave || null, uc_nome: uc?.nome || null, uc_ch: uc?.ch ?? null,
      conteudo_chave: k?.chave || null, conteudo_nome: k?.nome || null, conteudo_ch: k?.ch ?? null, previstas: (pl ? k?.aulas_previstas : k?.previstas) ?? null,
      numero: a.numero_manual || numero || null, dia_efetivo: a.conta_dia && a.status !== 'Cancelada' ? datasEfetivas.indexOf(a.data) + 1 : null,
      marco: [...new Set(marcos.get(`${a.id}`) || [])].join('/') || null,
      cobertura: Boolean(a.docente_previsto_id && a.docente_previsto_id !== a.docente_id), docente_previsto_nome: docentes.get(a.docente_previsto_id) || null,
      docente_nome: docentes.get(a.docente_id) || null, docente2_nome: docentes.get(a.docente2_id) || null,
    docentes_nomes: [docentes.get(a.docente_id), docentes.get(a.docente2_id)].filter(Boolean).join(' + ') || null, dupla: Boolean(a.docente2_id), sala_acronimo: salas.get(a.sala_id) || null,
      conflitos: avisos.get(a.id) || [],
    };
  });
}

function resumo(aulas, ctx, turma) {
  const ativas = aulas.filter((a) => a.status !== 'Cancelada');
  const contar = (lista, filtro) => { // turma dividida: aulas de "Todos" + o maior dos grupos
    const f = lista.filter(filtro);
    const dias = (g) => new Set(f.filter((a) => a.grupo === g).map((a) => a.data)).size; // dia compartilhado por dois conteúdos conta uma vez em cada conteúdo
    return dias('Todos') + Math.max(dias('A'), dias('B'));
  };
  // "Aula" = aula do conteúdo (a mesma em qualquer turno); os trechos de 3,5 h + 0,5 h de uma aula de 4 h contam uma vez só
  const chaveAula = (a) => (a.conteudo_id && a.plano_aula_id && ctx.plano?.get(a.plano_aula_id) ? `${a.conteudo_id}:${ctx.plano.get(a.plano_aula_id).n}:${a.grupo}` : `id:${a.id}`);
  const nAulas = (lista) => { const g = (x) => new Set(lista.filter((a) => a.grupo === x).map(chaveAula)).size; return g('Todos') + Math.max(g('A'), g('B')); };
  const nAulasExec = (lista) => nAulas(lista.filter((a) => lista.filter((b) => chaveAula(b) === chaveAula(a)).every((b) => b.status === 'Executada')));
  const horasEm = (k, data) => ativas.filter((a) => a.conteudo_id === k.id && a.data === data).reduce((s, a) => s + Number(a.horas), 0);
  const porConteudo = ctx.conteudos.map((k) => ({
    id: k.id, chave: k.chave, nome: k.nome, uc_id: k.uc_id, ch: k.ch, previstas: k.previstas, aulas_previstas: k.aulas_previstas ?? k.previstas,
    aulas_lancadas: nAulas(ativas.filter((a) => a.conteudo_id === k.id)), dias_previstos: k.previstas,
    agendadas: contar(ativas, (a) => a.conteudo_id === k.id), executadas: contar(ativas, (a) => a.conteudo_id === k.id && a.status === 'Executada'),
    canceladas: aulas.filter((a) => a.conteudo_id === k.id && a.status === 'Cancelada').length,
    sem_docente: ativas.filter((a) => a.conteudo_id === k.id && !a.docente_id).length,
    inicio: ativas.filter((a) => a.conteudo_id === k.id).map((a) => a.data).sort()[0] || null,
    fim: ativas.filter((a) => a.conteudo_id === k.id).map((a) => a.data).sort().pop() || null,
  })).map((k) => ({ ...k, inicio_horas: k.inicio ? horasEm(k, k.inicio) : null, fim_horas: k.fim ? horasEm(k, k.fim) : null }));
  const porUc = ctx.ucs.map((u) => {
    const meus = ativas.filter((a) => (a.conteudo_id && ctx.conteudos.find((k) => k.id === a.conteudo_id)?.uc_id === u.id) || (!a.conteudo_id && a.uc_id === u.id && a.modalidade === 'EAD'));
    const grupo = (g) => meus.filter((a) => a.grupo === 'Todos' || a.grupo === g);
    const horas = (lista, mod) => lista.filter((a) => a.modalidade === mod).reduce((s, a) => s + Number(a.horas), 0);
    const base = Math.max(grupo('A').length, grupo('B').length) === 0 ? meus : (grupo('A').length >= grupo('B').length ? grupo('A') : grupo('B'));
    return { id: u.id, chave: u.chave, nome: u.nome, tipo: u.tipo, ch: Number(u.ch), ch_ead: Number(u.ch_ead || 0), horas_presencial: horas(base, 'Presencial'), horas_ead: horas(base, 'EAD'), aulas: nAulas(base), dias: new Set(base.map((a) => a.data)).size, trechos: base.length };
  });
  const dias = [...new Set(ativas.filter((a) => a.conta_dia).map((a) => a.data))];
  const av = [];
  const conf = aulas.filter((a) => a.conflitos?.some((c) => c.nivel === 'danger')).length;
  if (conf) av.push({ nivel: 'danger', texto: `${conf} aula(s) com conflito de docente, sala, turma ou férias.` });
  const cal = aulas.filter((a) => a.conflitos?.some((c) => c.tipo === 'calendario' && c.nivel === 'warning')).length;
  if (cal) av.push({ nivel: 'warning', texto: `${cal} aula(s) em dia sem aula do calendário. Use "Ajustar ao calendário" ou marque como exceção.` });
  const esc = aulas.filter((a) => a.conflitos?.some((c) => c.tipo === 'escala')).length;
  if (esc) av.push({ nivel: 'warning', texto: `${esc} aula(s) fora da escala do docente (banco de horas).` });
  for (const k of porConteudo.filter((x) => x.agendadas > 0 && x.agendadas !== x.previstas)) {
    av.push({ nivel: k.agendadas > k.previstas ? 'warning' : 'info', texto: `${k.chave}: ${k.agendadas} dia(s) de aula lançado(s) para ${k.previstas} previsto(s).` });
  }
  for (const u of porUc.filter((x) => x.ch_ead > 0)) {
    if (u.horas_ead !== u.ch_ead) av.push({ nivel: u.horas_ead > u.ch_ead ? 'warning' : 'info', texto: `${u.chave}: ${u.horas_ead}h de EAD lançadas para ${u.ch_ead}h previstas${turma.dia_ead ? '' : ' (defina o Dia das aulas EAD na turma)'}.` });
  }
  const sem = porConteudo.filter((k) => k.agendadas === 0).length;
  if (sem) av.push({ nivel: 'info', texto: `${sem} conteúdo(s) ainda sem aulas lançadas.` });
  const semSala = new Set(ativas.filter((a) => a.modalidade === 'Presencial' && a.conteudo_id && !a.sala_id).map((a) => a.data)).size;
  if (semSala) av.push({ nivel: 'info', texto: `${semSala} dia(s) de aula presencial sem sala.` });
  if (dias.length > 500) av.push({ nivel: 'warning', texto: `${dias.length} dias efetivos lançados: acima do usual (500).` });
  const canc = aulas.filter((a) => a.status === 'Cancelada');
  return { dias_efetivos: dias.length, total: aulas.length, aulas_lancadas: nAulas(ativas), lancamentos: aulas.length, canceladas: nAulas(canc), executadas: nAulasExec(ativas), por_conteudo: porConteudo, por_uc: porUc, avisos: av };
}

async function carregarTurma(turma, u, run = q) {
  const ctx = await contextoTurma(turma, run);
  const aulas = await run('SELECT * FROM aulas WHERE turma_id=? ORDER BY data, id', [turma.id]);
  const avisos = await conflitos(u.unidade_id, aulas, run);
  const docentes = await run(`SELECT f.id, f.nome FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1 AND f.perfil IN ('Docente','Coordenador') ORDER BY f.nome`, [u.unidade_id]);
  const salas = await run('SELECT id, acronimo, nome, capacidade_alunos, tipo FROM salas WHERE unidade_id=? AND ativo=1 ORDER BY acronimo', [u.unidade_id]);
  const lista = enriquecer(aulas, turma, ctx, new Map(docentes.map((d) => [d.id, d.nome])), new Map(salas.map((s) => [s.id, s.acronimo])), avisos);
  return { ctx, docentes, salas, aulas: lista, resumo: resumo(lista, ctx, turma) };
}

router.get('/turmas/:id/aulas', async (req, res) => {
  exigir(req.u, 'aulas');
  const turma = await turmaDe(req.params.id, req.u);
  const d = await carregarTurma(turma, req.u);
  const datas = d.aulas.map((a) => a.data).sort();
  const de = datas[0] || turma.data_inicio || hoje(), ate = datas.pop() || de;
  const fer = (await q('SELECT data, periodos, tipo, descricao, turma_id, aplica_a FROM feriados WHERE data BETWEEN ? AND ? AND (unidade_id IS NULL OR unidade_id=?) AND (turma_id IS NULL OR turma_id=?) ORDER BY data',
    [L.somar(de, -31), L.somar(ate, 400), req.u.unidade_id, turma.id])).filter((f) => aplicaA(f, turma.curso_livre));
  res.json({ turma, ucs: d.ctx.ucs, conteudos: d.ctx.conteudos, docentes: d.docentes, salas: d.salas, aulas: d.aulas, resumo: d.resumo, bloqueios: fer,
    listas: { tipo: await itens('tipo_aula', req.u.unidade_id), status: await itens('status_aula', req.u.unidade_id), motivo: await itens('motivo_aula', req.u.unidade_id) } });
});

// Agenda da unidade por período, filtrando por turma, docente ou sala
router.get('/aulas/agenda', async (req, res) => {
  exigir(req.u, 'aulas');
  const de = dataValida(req.query.de) ? req.query.de : hoje();
  const ate = dataValida(req.query.ate) ? req.query.ate : L.somar(de, 30);
  if (ate < de || (Date.parse(ate) - Date.parse(de)) / 86400000 > 93) throw new Erro('Informe um período de até 93 dias.');
  const filtros = [], p = [req.u.unidade_id, de, ate];
  for (const [chave, col] of [['turma_id', 'a.turma_id'], ['docente_id', 'a.docente_id'], ['sala_id', 'a.sala_id']]) {
    if (fk(req.query[chave]) && chave === 'docente_id') { filtros.push('AND (a.docente_id=? OR a.docente2_id=?)'); p.push(fk(req.query[chave]), fk(req.query[chave])); } // dupla docência aparece para os dois
    else if (fk(req.query[chave])) { filtros.push(`AND ${col}=?`); p.push(fk(req.query[chave])); }
  }
  const esc = escopo.turmas(req.u, 't', 'c');
  const aulas = await q(`SELECT a.*, t.codigo turma_codigo, c.acronimo curso_acronimo, x.numero uc_numero, k.nome conteudo_nome, f.nome docente_nome, f2.nome docente2_nome, (SELECT nome FROM funcionarios WHERE id=a.docente_previsto_id) docente_previsto_nome, (a.docente_previsto_id IS NOT NULL AND a.docente_previsto_id<>a.docente_id) cobertura, s.acronimo sala_acronimo
    FROM aulas a JOIN turmas t ON t.id=a.turma_id JOIN cursos c ON c.id=t.curso_id LEFT JOIN conteudos k ON k.id=a.conteudo_id LEFT JOIN ucs x ON x.id=k.uc_id
    LEFT JOIN funcionarios f ON f.id=a.docente_id LEFT JOIN funcionarios f2 ON f2.id=a.docente2_id LEFT JOIN salas s ON s.id=a.sala_id WHERE a.unidade_id=? AND a.data BETWEEN ? AND ? ${filtros.join(' ')}${esc.sql} ORDER BY a.data, a.periodo, a.id`, [...p, ...esc.params]);
  const avisos = await conflitos(req.u.unidade_id, aulas);
  const fer = await q('SELECT data, periodos, tipo, descricao FROM feriados WHERE data BETWEEN ? AND ? AND (unidade_id IS NULL OR unidade_id=?) AND turma_id IS NULL ORDER BY data', [de, ate, req.u.unidade_id]);
  const escE = escopo.equipe(req.u, 'f');
  const docentes = await q(`SELECT f.id, f.nome FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1 AND f.perfil IN ('Docente','Coordenador')${escE.sql} ORDER BY f.nome`, [req.u.unidade_id, ...escE.params]);
  const salas = await q('SELECT id, acronimo, nome FROM salas WHERE unidade_id=? AND ativo=1 ORDER BY acronimo', [req.u.unidade_id]);
  const turmas = await q(`SELECT t.id, t.codigo FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.unidade_id=? AND t.situacao<>'Encerrada'${esc.sql} ORDER BY t.codigo`, [req.u.unidade_id, ...esc.params]);
  res.json({ de, ate, docentes, salas, turmas, aulas: aulas.map((a) => ({ ...a, dia_semana: L.NOMES[L.dow(a.data)], semana_ano: L.semanaAno(a.data), semana_mes: L.semanaMes(a.data),
    uc_chave: a.uc_numero !== null ? `${a.curso_acronimo}-${a.uc_numero}` : null, conflitos: avisos.get(a.id) || [] })), bloqueios: fer });
});

// ---------- gravação ----------
async function historico(run, turmaId, aulaId, acao, de, para, detalhe, usuario) {
  await run('INSERT INTO aula_historico SET ?', [{ turma_id: turmaId, aula_id: aulaId, acao, de_data: de || null, para_data: para || null, detalhe: detalhe ? String(detalhe).slice(0, 255) : null, usuario_id: usuario }]);
}
async function ordinalDe(run, turmaId, conteudoId, grupo) {
  const r = await run('SELECT grupo FROM aulas WHERE turma_id=? AND conteudo_id=? AND status<>\'Cancelada\'', [turmaId, conteudoId]);
  return r.filter((x) => seq(grupo)(x.grupo)).length + 1;
}
async function dadosAula(body, turma, u, run = q) {
  const campos = await resolver(E.agenda.campos, u.unidade_id);
  const d = validar(campos, body);
  d.conteudo_id = fk(d.conteudo_id); d.docente_id = fk(d.docente_id); d.docente2_id = fk(d.docente2_id); d.sala_id = fk(d.sala_id);
  if (d.docente2_id) {
    if (!d.docente_id) throw new Erro('Dupla docência: informe primeiro o docente principal.');
    if (d.docente2_id === d.docente_id) throw new Erro('Dupla docência: o segundo docente precisa ser diferente do docente principal.');
  } else d.tema_dupla = null;
  if (d.tema_dupla !== undefined && d.tema_dupla !== null) d.tema_dupla = String(d.tema_dupla).trim() || null;
  if (!['Todos', 'A', 'B'].includes(d.grupo)) throw new Erro('Grupo inválido.');
  if (body.conta_dia === undefined) d.conta_dia = d.tipo === 'Aula' || d.conteudo_id ? 1 : 0;
  if (d.tipo === EXT.TIPO) {
    // toda atividade externa entra na carga do curso: num conteúdo, numa UC ou no Projeto Integrador
    const computa = EXT.COMPUTA_DE(body.externa);
    try { EXT.aplicarComputa(d, computa, body.externa?.uc_id); } catch (e) { throw new Erro(e.message); }
    await EXT.conferirUc(d, computa, turma, run);
    if (!d.docente_id) d.docente_id = await EXT.docenteDe(d, turma, run);
    if (!d.docente_id && !(Array.isArray(body.externa?.acompanhantes) && body.externa.acompanhantes.length)) throw new Erro('Informe o docente que acompanha a atividade externa (o do conteúdo, da UC ou do Projeto Integrador).');
  } else d.uc_id = null;
  if (d.tipo === 'Aula' && !d.conteudo_id) throw new Erro('Escolha o conteúdo da aula (ou mude o tipo do dia).');
  if (!d.conteudo_id && !d.titulo) throw new Erro('Informe um título para o dia sem conteúdo.');
  if (d.modalidade === 'EAD') d.sala_id = null;
  d.horas ??= Number(turma.horas_dia);
  await validarVinculos(d, turma, u, run);
  return d;
}

router.post('/turmas/:id/aulas', async (req, res) => {
  exigir(req.u, 'aulas', 3);
  const turma = await turmaDe(req.params.id, req.u);
  const d = await dadosAula(req.body, turma, req.u);
  const ext = await EXT.normalizar(req.body.externa, req.u);
  if ((await um('SELECT COUNT(*) n FROM aulas WHERE turma_id=?', [turma.id])).n >= MAX_POR_TURMA) throw new Erro(`Limite de ${MAX_POR_TURMA} aulas por turma.`);
  const id = await transacao(async (tq) => {
    if (d.conteudo_id) {
      const n = await ordinalDe(tq, turma.id, d.conteudo_id, d.grupo);
      const pa = (await tq('SELECT id, docente_id, docente2_id, tema_dupla, recursos FROM plano_aulas WHERE turma_id=? AND conteudo_id=? AND numero=?', [turma.id, d.conteudo_id, n]))[0];
      if (pa) { d.plano_aula_id = pa.id; if (!d.docente_id && pa.docente_id) { d.docente_id = pa.docente_id; if (!d.docente2_id && pa.docente2_id) { d.docente2_id = pa.docente2_id; d.tema_dupla ??= pa.tema_dupla; } } if (!d.recursos && pa.recursos) d.recursos = pa.recursos; }
    }
    const r = await tq('INSERT INTO aulas SET ?', [{ ...d, unidade_id: req.u.unidade_id, turma_id: turma.id, periodo: turma.periodo }]);
    if (d.tipo === EXT.TIPO && d.docente_id) EXT.incluirDocente(ext, d.docente_id);
    await EXT.gravar(tq, r.insertId, d.tipo, ext);
    await historico(tq, turma.id, r.insertId, 'criar', null, d.data, d.titulo || null, req.u.id);
    return r.insertId;
  });
  await auditar(req, 'incluir', 'aulas', id);
  const a = await aulaDe(id, req.u);
  res.status(201).json({ id, avisos: (await conflitos(req.u.unidade_id, [a])).get(id) });
});

router.get('/aulas/:id', async (req, res) => {
  exigir(req.u, 'aulas');
  const a = await aulaDe(req.params.id, req.u);
  const hist = await q(`SELECT h.acao, h.de_data, h.para_data, h.detalhe, h.criado_em, f.nome usuario FROM aula_historico h LEFT JOIN funcionarios f ON f.id=h.usuario_id WHERE h.aula_id=? ORDER BY h.id DESC LIMIT 50`, [a.id]);
  const plano = a.plano_aula_id ? await um('SELECT planejada, executada, recursos FROM plano_aulas WHERE id=?', [a.plano_aula_id]) : null;
  res.json({ ...a, historico: hist, plano, conflitos: (await conflitos(req.u.unidade_id, [a])).get(a.id) });
});

router.put('/aulas/:id', async (req, res) => {
  exigir(req.u, 'aulas', 2);
  const a = await aulaDe(req.params.id, req.u);
  const turma = await turmaDe(a.turma_id, req.u);
  let d, ext = null;
  if (nivel(req.u) >= 3) {
    d = await dadosAula(req.body, turma, req.u);
    ext = await EXT.normalizar(req.body.externa, req.u);
    if (d.conteudo_id !== a.conteudo_id) d.plano_aula_id = null;
    // Troca de docente feita na agenda, numa aula que vem do plano, é cobertura: guarda o previsto e protege a aula da atualização automática
    if (a.plano_aula_id && d.docente_id !== a.docente_id) {
      const previsto = a.docente_previsto_id || a.docente_id;
      d.docente_previsto_id = previsto && d.docente_id && d.docente_id !== previsto ? previsto : null;
    }
  } else { // docente: só a própria aula e só o que é do dia a dia
    if (!ehDocenteDe(a, req.u)) throw new Erro('Você só altera as suas aulas.', 403);
    const parcial = (await resolver(E.agenda.campos, req.u.unidade_id)).filter((c) => ['status', 'motivo', 'recursos', 'observacoes'].includes(c.nome));
    d = validar(parcial, { status: a.status, motivo: a.motivo, recursos: a.recursos, observacoes: a.observacoes, ...req.body });
  }
  await transacao(async (tq) => {
    await tq('UPDATE aulas SET ? WHERE id=?', [d, a.id]);
    if (d.tipo === EXT.TIPO && nivel(req.u) >= 3 && d.docente_id) EXT.incluirDocente(ext, d.docente_id);
    if (d.tipo !== undefined && nivel(req.u) >= 3) await EXT.gravar(tq, a.id, d.tipo, ext);
    if (d.data && d.data !== a.data) await historico(tq, turma.id, a.id, 'mover', a.data, d.data, d.motivo, req.u.id);
    if (d.status !== a.status) await historico(tq, turma.id, a.id, 'situação', null, null, `${a.status} → ${d.status}${d.motivo ? ` (${d.motivo})` : ''}`, req.u.id);
    if ((d.docente_id ?? a.docente_id) !== a.docente_id || (d.sala_id ?? a.sala_id) !== a.sala_id) await historico(tq, turma.id, a.id, 'troca', null, null, 'Docente ou sala alterados', req.u.id);
  });
  await auditar(req, 'alterar', 'aulas', a.id);
  res.json({ id: a.id, avisos: (await conflitos(req.u.unidade_id, [await aulaDe(a.id, req.u)])).get(a.id) });
});

// Cobertura: outro docente assume a aula (ou o dia da turma) sem mexer no planejamento. O docente que lecionou vale para o 70/30,
// a carga, a escala, os conflitos e o banco de horas; o previsto no plano fica guardado. Para desfazer, cubra com o docente previsto.
router.post('/aulas/:id/cobrir', async (req, res) => {
  exigir(req.u, 'aulas', 3);
  const a = await aulaDe(req.params.id, req.u);
  const turma = await turmaDe(a.turma_id, req.u);
  const did = fk(req.body?.docente_id);
  if (!did) throw new Erro('Escolha o docente que assumiu a aula.');
  await validarVinculos({ conteudo_id: null, docente_id: did, sala_id: null }, turma, req.u, q);
  const motivo = String(req.body?.motivo || '').trim().slice(0, 200) || null;
  const alvo = req.body?.dia
    ? await q("SELECT * FROM aulas WHERE turma_id=? AND data=? AND periodo=? AND status<>'Cancelada' AND docente_id <=> ?", [a.turma_id, a.data, a.periodo, a.docente_id])
    : [a];
  const nomes = new Map((await q('SELECT id, nome FROM funcionarios WHERE id IN (?)', [[did, ...alvo.map((x) => x.docente_id), ...alvo.map((x) => x.docente_previsto_id)].filter(Boolean)])).map((x) => [x.id, x.nome]));
  const atualizadas = [];
  await transacao(async (tq) => {
    for (const x of alvo) {
      const previsto = x.docente_previsto_id || x.docente_id;
      const volta = did === previsto; // quem cobre é o próprio titular: a cobertura é desfeita
      const set = { docente_id: did, docente_previsto_id: volta ? null : previsto, motivo_cobertura: volta ? null : motivo };
      if (x.docente2_id === did) { set.docente2_id = null; set.tema_dupla = null; } // não pode ser os dois ao mesmo tempo
      await tq('UPDATE aulas SET ? WHERE id=?', [set, x.id]);
      await historico(tq, x.turma_id, x.id, 'troca', null, null, volta ? `Cobertura desfeita: ${nomes.get(did)} volta à aula` : `Cobertura: ${nomes.get(did)} no lugar de ${nomes.get(previsto) || 'docente previsto'}${motivo ? ` (${motivo})` : ''}`, req.u.id);
      atualizadas.push({ ...x, ...set });
    }
  });
  await auditar(req, 'cobrir', 'aulas', a.id);
  const mapa = await conflitos(req.u.unidade_id, atualizadas);
  res.json({ atualizadas: atualizadas.length, avisos: [...mapa.values()].flat().filter((x) => x.nivel !== 'info').map((x) => x.texto) });
});

// Marcar como executada (ou voltar para planejada): um clique, para o docente ou a coordenação
router.post('/aulas/:id/situacao', async (req, res) => {
  exigir(req.u, 'aulas', 2);
  const a = await aulaDe(req.params.id, req.u);
  const status = req.body?.status;
  if (!['Planejada', 'Executada'].includes(status)) throw new Erro('Use Planejada ou Executada. Para cancelar, use o cancelamento com motivo.');
  if (nivel(req.u) < 3 && !ehDocenteDe(a, req.u)) throw new Erro('Você só altera as suas aulas.', 403);
  if (a.status === 'Cancelada') throw new Erro('Aula cancelada: reative pela edição da coordenação.');
  if (status === 'Executada' && a.data > hoje()) throw new Erro('Não é possível marcar como executada uma aula futura.');
  if (a.status !== status) {
    await q('UPDATE aulas SET status=? WHERE id=?', [status, a.id]);
    await historico(q, a.turma_id, a.id, 'situação', null, null, `${a.status} → ${status}`, req.u.id);
    await auditar(req, 'alterar', 'aulas', a.id);
  }
  res.json({ id: a.id, status });
});

// Fechamento: marca como executadas todas as aulas planejadas até uma data (coordenação)
router.post('/turmas/:id/aulas/executar', async (req, res) => {
  exigir(req.u, 'aulas', 3);
  const turma = await turmaDe(req.params.id, req.u);
  const ate = req.body?.ate;
  if (!dataValida(ate)) throw new Erro('Informe a data limite.');
  if (ate > hoje()) throw new Erro('A data limite não pode ser futura.');
  const alvo = await q(`SELECT id FROM aulas WHERE turma_id=? AND status='Planejada' AND data<=?`, [turma.id, ate]);
  if (req.query.simular !== '1' && alvo.length) {
    await transacao(async (tq) => {
      await tq(`UPDATE aulas SET status='Executada' WHERE turma_id=? AND status='Planejada' AND data<=?`, [turma.id, ate]);
      await historico(tq, turma.id, null, 'situação', null, null, `${alvo.length} aula(s) planejadas até ${ate} marcadas como executadas`, req.u.id);
    });
    await auditar(req, 'alterar', 'aulas', turma.id);
  }
  res.json({ simulado: req.query.simular === '1', alteradas: alvo.length });
});

router.delete('/aulas/:id', async (req, res) => {
  exigir(req.u, 'aulas', 3);
  const a = await aulaDe(req.params.id, req.u);
  await historico(q, a.turma_id, null, 'excluir', a.data, null, `Aula excluída (${a.titulo || a.conteudo_id || a.tipo})`, req.u.id);
  await q('DELETE FROM aulas WHERE id=?', [a.id]);
  await auditar(req, 'excluir', 'aulas', a.id);
  res.json({ ok: true });
});

// Mover para outro dia (arrastar e soltar). Em dia sem aula do calendário só com exceção explícita.
router.post('/aulas/:id/mover', async (req, res) => {
  exigir(req.u, 'aulas', 3);
  const a = await aulaDe(req.params.id, req.u);
  if (!dataValida(req.body?.data)) throw new Erro('Data inválida.');
  const grupo = req.body?.grupo && ['Todos', 'A', 'B'].includes(req.body.grupo) ? req.body.grupo : a.grupo;
  const excecao = req.body?.excecao === undefined ? a.excecao_calendario : (req.body.excecao ? 1 : 0);
  await q('UPDATE aulas SET data=?, grupo=?, excecao_calendario=? WHERE id=?', [req.body.data, grupo, excecao, a.id]);
  await historico(q, a.turma_id, a.id, 'mover', a.data, req.body.data, req.body.motivo, req.u.id);
  await auditar(req, 'mover', 'aulas', a.id);
  res.json({ id: a.id, avisos: (await conflitos(req.u.unidade_id, [await aulaDe(a.id, req.u)])).get(a.id) });
});

// ---------- remanejamento ----------
async function planejarDeslocamento(turma, u, { desde, n, escopo, ucId, extraMembros = [] }, run = q) {
  const bloq = await bloqueios(turma, L.somar(desde, -1), L.somar(desde, 1500), run);
  let membros = await run(`SELECT a.id, a.data, a.conteudo_id FROM aulas a WHERE a.turma_id=? AND a.data>=? AND a.status NOT IN ('Executada','Cancelada') AND a.excecao_calendario=0 AND a.modalidade<>'EAD' ORDER BY a.data, a.id`, [turma.id, desde]);
  if (escopo === 'uc') {
    const ks = new Set((await run('SELECT id FROM conteudos WHERE uc_id=?', [ucId])).map((k) => k.id));
    membros = membros.filter((m) => ks.has(m.conteudo_id));
  }
  membros = [...extraMembros, ...membros];
  try {
    const novo = escopo === 'uc' ? L.deslocarSlots(turma, membros, n, bloq) : L.deslocarTurma(turma, membros, desde, n, bloq);
    // aulas EAD andam pelo dia do EAD (ex.: sextas): só saem do lugar se caírem em dia sem aula ou atrás de outra EAD
    if (escopo !== 'uc' && turma.dia_ead) {
      const ead = await run(`SELECT a.id, a.data, a.conteudo_id FROM aulas a WHERE a.turma_id=? AND a.data>=? AND a.status NOT IN ('Executada','Cancelada') AND a.excecao_calendario=0 AND a.modalidade='EAD' ORDER BY a.data, a.id`, [turma.id, desde]);
      if (ead.length) {
        const novoEad = L.deslocarTurma({ ...turma, dias_semana: turma.dia_ead }, ead, desde, 0, bloq);
        membros = [...membros, ...ead]; novoEad.forEach((v, k) => novo.set(k, v));
      }
    }
    return { membros, novo, bloq };
  } catch (e) { throw new Erro(e.message); }
}
const mudancas = (membros, novo) => membros.filter((m) => novo.has(m.id) && novo.get(m.id) !== m.data).map((m) => ({ id: m.id, de: m.data, para: novo.get(m.id) }));

router.post('/turmas/:id/aulas/deslocar', async (req, res) => {
  exigir(req.u, 'aulas', 3);
  const turma = await turmaDe(req.params.id, req.u);
  const b = req.body || {};
  if (!dataValida(b.desde)) throw new Erro('Informe a data inicial do remanejamento.');
  const n = Number(b.n);
  if (!Number.isInteger(n) || n < -60 || n > 60) throw new Erro('O deslocamento deve ser um número inteiro de dias de aula (-60 a 60).');
  const escopo = b.escopo === 'uc' ? 'uc' : 'turma';
  if (escopo === 'uc' && (!fk(b.uc_id) || n < 0)) throw new Erro('Para remanejar uma UC informe a UC e um deslocamento positivo.');
  const { membros, novo } = await planejarDeslocamento(turma, req.u, { desde: b.desde, n, escopo, ucId: fk(b.uc_id) });
  const lista = mudancas(membros, novo);
  if (req.query.simular !== '1' && lista.length) {
    await transacao(async (tq) => {
      for (const m of lista) { await tq('UPDATE aulas SET data=? WHERE id=?', [m.para, m.id]); await historico(tq, turma.id, m.id, 'remanejar', m.de, m.para, b.motivo || `Deslocamento de ${n} dia(s) de aula`, req.u.id); }
    });
    await auditar(req, 'remanejar', 'aulas', turma.id);
  }
  res.json({ simulado: req.query.simular === '1', alteradas: lista.length, mudancas: lista });
});

// Aulas que caíram em dia sem aula (feriado lançado depois) voltam para dias válidos
async function ajustarCalendario(req, turma, simular) {
  const todas = await q(`SELECT id, data, modalidade FROM aulas WHERE turma_id=? AND status NOT IN ('Executada','Cancelada') AND excecao_calendario=0 ORDER BY data, id`, [turma.id]);
  const vazio = { simulado: simular, alteradas: 0, mudancas: [] };
  if (!todas.length) return vazio;
  const bloq = await bloqueios(turma, todas[0].data, L.somar(todas[todas.length - 1].data, 1), q);
  const dias = new Set(turma.dias_semana.split(',').map((x) => L.NOMES.indexOf(x)));
  const diasEad = new Set(turma.dia_ead ? [L.NOMES.indexOf(turma.dia_ead)] : []);
  const primeira = todas.find((a) => bloq(a.data, turma.periodo) || !(a.modalidade === 'EAD' && turma.dia_ead ? diasEad : dias).has(L.dow(a.data)));
  if (!primeira) return vazio;
  const { membros, novo } = await planejarDeslocamento(turma, req.u, { desde: primeira.data, n: 0, escopo: 'turma' });
  const lista = mudancas(membros, novo);
  if (!simular && lista.length) {
    await transacao(async (tq) => {
      for (const m of lista) { await tq('UPDATE aulas SET data=? WHERE id=?', [m.para, m.id]); await historico(tq, turma.id, m.id, 'calendário', m.de, m.para, 'Ajuste ao calendário', req.u.id); }
    });
    await auditar(req, 'ajustar-calendario', 'aulas', turma.id);
  }
  return { simulado: simular, alteradas: lista.length, mudancas: lista };
}
router.post('/turmas/:id/aulas/ajustar-calendario', async (req, res) => {
  exigir(req.u, 'aulas', 3);
  res.json(await ajustarCalendario(req, await turmaDe(req.params.id, req.u), req.query.simular === '1'));
});
// Todas as turmas de uma vez (depois de lançar um feriado, recesso ou emenda). Cada turma é ajustada em transação própria.
router.post('/aulas/ajustar-calendario-lote', async (req, res) => {
  exigir(req.u, 'aulas', 3);
  const simular = req.query.simular === '1';
  const ids = Array.isArray(req.body?.turma_ids) ? new Set(req.body.turma_ids.map(Number)) : null;
  const escL = escopo.turmas(req.u, 't', 'c');
  const turmas = (await q(`SELECT t.*, c.acronimo curso_acronimo, c.nome curso_nome FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.unidade_id=?${escL.sql}
    AND EXISTS (SELECT 1 FROM aulas a WHERE a.turma_id=t.id AND a.status NOT IN ('Executada','Cancelada') AND a.excecao_calendario=0) ORDER BY t.codigo`, [req.u.unidade_id, ...escL.params])).filter((t) => !ids || ids.has(t.id));
  const itens = [];
  for (const t of turmas) {
    try {
      const r = await ajustarCalendario(req, t, simular);
      if (r.alteradas || ids) itens.push({ id: t.id, codigo: t.codigo, curso: t.curso_acronimo, alteradas: r.alteradas, de: r.mudancas[0]?.de || null, para: r.mudancas[0]?.para || null, ultima: r.mudancas.length ? r.mudancas[r.mudancas.length - 1].para : null });
    } catch (e) { itens.push({ id: t.id, codigo: t.codigo, curso: t.curso_acronimo, alteradas: 0, erro: e.message }); }
  }
  res.json({ simulado: simular, turmas: itens, total_aulas: itens.reduce((s, x) => s + x.alteradas, 0) });
});

// Cancelar a aula (docente pode cancelar a própria) e, se pedido, repor o conteúdo empurrando as seguintes
router.post('/aulas/:id/cancelar', async (req, res) => {
  exigir(req.u, 'aulas', 2);
  const a = await aulaDe(req.params.id, req.u);
  const turma = await turmaDe(a.turma_id, req.u);
  const b = req.body || {};
  const repor = Boolean(b.repor);
  if (nivel(req.u) < 3 && (!ehDocenteDe(a, req.u) || repor)) throw new Erro('Docente cancela só a própria aula; a reposição é feita pela coordenação.', 403);
  if (a.status === 'Cancelada') throw new Erro('A aula já está cancelada.');
  const motivo = String(b.motivo || '').trim();
  if (!motivo || !(await itens('motivo_aula', req.u.unidade_id)).includes(motivo)) throw new Erro('Escolha o motivo do cancelamento.');
  const simular = req.query.simular === '1';
  let plano = { mudancas: [], clone: null };
  if (repor) {
    const escopo = b.escopo === 'uc' ? 'uc' : 'turma';
    const k = a.conteudo_id ? await um('SELECT uc_id FROM conteudos WHERE id=?', [a.conteudo_id]) : null;
    if (escopo === 'uc' && !k) throw new Erro('Aula sem conteúdo: use o remanejamento da turma.');
    const bloq = await bloqueios(turma, a.data, L.somar(a.data, 1500));
    const proximo = L.diasValidos(turma, L.somar(a.data, 1), 1, bloq)[0];
    if (!proximo) throw new Erro('Não há dia de aula disponível depois desta data.');
    const clone = { id: -1, data: proximo, novo: true };
    const { membros, novo } = await planejarDeslocamento(turma, req.u, escopo === 'uc'
      ? { desde: L.somar(a.data, 1), n: 1, escopo, ucId: k.uc_id, extraMembros: [{ id: -1, data: a.data, novo: true }] }
      : { desde: proximo, n: 0, escopo, extraMembros: [clone] });
    plano = { mudancas: mudancas(membros.filter((m) => m.id !== -1), novo), clone: novo.get(-1) };
  }
  if (!simular) {
    await transacao(async (tq) => {
      await tq('UPDATE aulas SET status=?, motivo=?, observacoes=COALESCE(?, observacoes) WHERE id=?', ['Cancelada', motivo, b.observacoes ? String(b.observacoes).slice(0, 1000) : null, a.id]);
      await historico(tq, turma.id, a.id, 'cancelar', a.data, null, motivo, req.u.id);
      for (const m of plano.mudancas) { await tq('UPDATE aulas SET data=? WHERE id=?', [m.para, m.id]); await historico(tq, turma.id, m.id, 'remanejar', m.de, m.para, `Reposição de aula cancelada (${motivo})`, req.u.id); }
      if (plano.clone) {
        const { id, criado_em, atualizado_em, ...copia } = a;
        const r = await tq('INSERT INTO aulas SET ?', [{ ...copia, data: plano.clone, status: 'Planejada', motivo: null, numero_manual: null, excecao_calendario: 0, observacoes: `Reposição da aula de ${a.data.split('-').reverse().join('/')}` }]);
        await historico(tq, turma.id, r.insertId, 'reposição', a.data, plano.clone, motivo, req.u.id);
      }
    });
    await auditar(req, 'cancelar', 'aulas', a.id);
  }
  res.json({ simulado: simular, repor: plano.clone ? { nova_data: plano.clone, remanejadas: plano.mudancas.length, mudancas: plano.mudancas } : null });
});

// ---------- lançamento por período ----------
// Lança as aulas por período. `tx` (opcional) é uma transação aberta por quem chamou (assistente de turma nova / cópia).
async function lancarAulas(req, turma, b, { simular = false, tx = null, max = 60 } = {}) {
  const run = tx || q;
  if (!dataValida(b.data_inicio)) throw new Erro('Informe a data inicial.');
  const ids = (Array.isArray(b.conteudo_ids) ? b.conteudo_ids : []).map(Number).filter(Boolean);
  if (!ids.length || ids.length > max) throw new Erro('Escolha de 1 a 60 conteúdos, na ordem em que serão lecionados.');
  const grupo = ['Todos', 'A', 'B'].includes(b.grupo) ? b.grupo : 'Todos';
  const modalidade = b.modalidade === 'EAD' ? 'EAD' : 'Presencial';
  const nomes = Array.isArray(b.dias_semana) && b.dias_semana.length ? b.dias_semana : String(turma.dias_semana).split(',');
  const padrao = new Set(nomes.map((x) => L.NOMES.indexOf(x)).filter((i) => i >= 0));
  if (!padrao.size) throw new Erro('Dias da semana inválidos.');
  const ctx = await contextoTurma(turma, run);
  const docente = fk(b.docente_id), sala = modalidade === 'EAD' ? null : (fk(b.sala_id) || fk(turma.sala_id));
  await validarVinculos({ conteudo_id: null, docente_id: docente, sala_id: sala }, turma, req.u, run);
  const horas = b.horas ? Number(b.horas) : Number(turma.horas_dia);
  if (!(horas > 0 && horas <= 12)) throw new Erro('Horas inválidas.');
  const existentes = await run('SELECT a.conteudo_id, a.grupo, a.data, a.status, p.dia_uc, k.uc_id FROM aulas a LEFT JOIN plano_aulas p ON p.id=a.plano_aula_id LEFT JOIN conteudos k ON k.id=a.conteudo_id WHERE a.turma_id=?', [turma.id]);
  if (existentes.length >= MAX_POR_TURMA) throw new Erro(`Limite de ${MAX_POR_TURMA} aulas por turma.`);
  const bloq = await bloqueios(turma, b.data_inicio, L.somar(b.data_inicio, 1500), run);
  const ocupados = new Set(existentes.filter((x) => x.status !== 'Cancelada' && (x.grupo === grupo || x.grupo === 'Todos' || grupo === 'Todos')).map((x) => x.data));
  const planoAulas = await run('SELECT id, conteudo_id, numero, docente_id, docente2_id, tema_dupla, sala_id, recursos, horas, dia_uc FROM plano_aulas WHERE turma_id=?', [turma.id]);
  const novas = [];
  let cursor = b.data_inicio;
  // Sequência do PO (após / em concomitância): lançamento novo de UCs inteiras, com as UCs que correm juntas presentes, usa a linha do tempo da sequência
  const seqPlano = ctx.sequencia;
  let porPosicao = null, posBase = 0;
  if (seqPlano?.ativa && modalidade === 'Presencial') {
    const ucsDosIds = new Set(ids.map((cid) => ctx.conteudos.find((x) => x.id === cid)?.uc_id));
    const completo = ctx.conteudos.filter((k) => ucsDosIds.has(k.uc_id)).every((k) => ids.includes(k.id));
    const fechado = ctx.ucs.every((u) => !ucsDosIds.has(u.id) || [...String(u.concomitante_ucs || '').split(',').filter(Boolean)].every((n) => { const o = ctx.ucs.find((x) => x.numero === Number(n)); return !o || ucsDosIds.has(o.id); }));
    const virgem = !existentes.some((x) => x.conteudo_id && ucsDosIds.has(x.uc_id) && x.status !== 'Cancelada');
    if (completo && fechado && virgem && !b.quantidade) {
      const pos = [...ucsDosIds].flatMap((id) => [...seqPlano.slots].filter(([k]) => k.startsWith(`${id}:`)).map(([, v]) => v));
      if (pos.length) {
        posBase = Math.min(...pos);
        const livres = L.diasValidos(turma, b.data_inicio, 1500, bloq, padrao, 2600).filter((d) => !ocupados.has(d));
        if (livres.length > Math.max(...pos) - posBase) porPosicao = livres;
      }
    }
  }
  // dia compartilhado: aulas do mesmo "dia da UC" caem na mesma data (o fim de um conteúdo e o começo do próximo)
  const dataDoDia = new Map(existentes.filter((x) => x.status !== 'Cancelada' && x.dia_uc && seq(grupo)(x.grupo)).map((x) => [`${x.uc_id}:${x.dia_uc}`, x.data]));
  for (const cid of ids) {
    const k = ctx.conteudos.find((x) => x.id === cid);
    if (!k) throw new Erro('Conteúdo não pertence ao curso da turma.');
    const ja = existentes.filter((x) => x.conteudo_id === cid && x.status !== 'Cancelada' && seq(grupo)(x.grupo)).length;
    const noPlano = planoAulas.filter((p) => p.conteudo_id === cid).length; // o Plano Coletivo da turma é quem define quantas aulas o conteúdo tem
    const falta = b.quantidade && ids.length === 1 ? Number(b.quantidade) : (noPlano || k.previstas) - ja;
    if (!Number.isInteger(falta) || falta < 0 || falta > 200) throw new Erro('Quantidade de aulas inválida.');
    for (let i = 0; i < falta; i++) {
      const pa = planoAulas.find((p) => p.conteudo_id === cid && p.numero === ja + i + 1);
      const fat = k.fatias[ja + i];
      // o Plano Coletivo manda; sem plano, vale a distribuição calculada; plano antigo (sem dia_uc) = um dia inteiro cada
      const diaUc = pa ? pa.dia_uc : (fat?.dia ?? null);
      const horasAula = pa ? (pa.horas ?? null) : (fat ? horasGravar(fat, turma.horas_dia) : null);
      const chave = diaUc ? `${k.uc_id}:${diaUc}` : null;
      let dia = chave ? dataDoDia.get(chave) : null;
      const posicao = porPosicao && diaUc ? seqPlano.slots.get(`${k.uc_id}:${diaUc}`) : undefined;
      if (!dia && posicao !== undefined && porPosicao[posicao - posBase]) {
        dia = porPosicao[posicao - posBase];
        ocupados.add(dia);
        dataDoDia.set(chave, dia);
      }
      if (!dia) {
        dia = L.diasValidos(turma, cursor, 400, bloq, padrao, 1500).find((d) => !ocupados.has(d));
        if (!dia) throw new Erro('Não há dias de aula suficientes no calendário para lançar tudo.');
        ocupados.add(dia); cursor = L.somar(dia, 1);
        if (chave) dataDoDia.set(chave, dia);
      }
      novas.push({ ...(pa?.sala_id && modalidade !== 'EAD' && !fk(b.sala_id) ? { sala_id: pa.sala_id } : {}), data: dia, conteudo_id: cid, plano_aula_id: pa?.id || null, docente_id: docente || pa?.docente_id || null, docente2_id: (docente && docente !== pa?.docente_id ? null : pa?.docente2_id) || null, tema_dupla: (docente && docente !== pa?.docente_id ? null : pa?.tema_dupla) || null, recursos: pa?.recursos || null, horas: horasAula !== null && horasAula !== undefined ? Number(horasAula) : horas });
    }
  }
  if (porPosicao) novas.sort((x, y) => (x.data < y.data ? -1 : x.data > y.data ? 1 : 0)); // UCs intercaladas: em ordem de data
  if (novas.length + existentes.length > MAX_POR_TURMA) throw new Erro(`Limite de ${MAX_POR_TURMA} aulas por turma.`);
  const base = { unidade_id: req.u.unidade_id, turma_id: turma.id, periodo: turma.periodo, grupo, tipo: 'Aula', modalidade, sala_id: sala, status: 'Planejada', conta_dia: 1 };
  let avisos = [];
  if (simular) {
    const mapa = await conflitos(req.u.unidade_id, novas.map((n, i) => ({ ...base, ...n, id: undefined, _tmp: i })), run);
    avisos = [...mapa.values()].flat();
  } else {
    const gravar = async (tq) => {
      for (const n of novas) { const r = await tq('INSERT INTO aulas SET ?', [{ ...base, ...n }]); await historico(tq, turma.id, r.insertId, 'criar', null, n.data, 'Lançamento por período', req.u.id); }
    };
    if (tx) await gravar(tx); else await transacao(gravar);
    if (!tx) await auditar(req, 'lançar', 'aulas', turma.id);
    const datas = novas.map((n) => n.data);
    if (datas.length) {
      const criadas = await run('SELECT * FROM aulas WHERE turma_id=? AND data BETWEEN ? AND ?', [turma.id, datas[0], datas[datas.length - 1]]);
      avisos = [...(await conflitos(req.u.unidade_id, criadas, run)).values()].flat();
    }
  }
  const resumoAv = {};
  avisos.filter((x) => x.nivel !== 'info').forEach((x) => { resumoAv[x.tipo] = (resumoAv[x.tipo] || 0) + 1; });
  let ordemUcs = null; // sequência do PO aplicada: início e fim de cada UC (as que correm juntas se sobrepõem)
  if (porPosicao) {
    ordemUcs = ctx.ucs.map((u) => { const ds = novas.filter((n) => ctx.conteudos.find((k) => k.id === n.conteudo_id)?.uc_id === u.id).map((n) => n.data).sort(); return ds.length ? { chave: u.chave, nome: u.nome, inicio: ds[0], fim: ds[ds.length - 1] } : null; }).filter(Boolean).sort((x, y) => (x.inicio < y.inicio ? -1 : x.inicio > y.inicio ? 1 : 0));
  }
  return { simulado: simular, sequencia: ordemUcs, criadas: novas.length, dias: new Set(novas.map((n) => n.data)).size, horas: novas.reduce((z, n) => z + Number(n.horas), 0), primeira: novas[0]?.data || null, ultima: novas[novas.length - 1]?.data || null, datas: novas.map((n) => n.data), avisos: resumoAv };
}
router.post('/turmas/:id/aulas/lancar', async (req, res) => {
  exigir(req.u, 'aulas', 3);
  const turma = await turmaDe(req.params.id, req.u);
  res.json(await lancarAulas(req, turma, req.body || {}, { simular: req.query.simular === '1' }));
});


// ---------- aulas EAD (curso com carga a distância, num dia fixo da semana) ----------
// Cada UC com "Dessas, EAD (h)" ganha aulas EAD, no dia da semana do EAD (ex.: sexta), a partir do início da UC
// (primeira aula presencial dela). Dia sem aula (feriado, emenda, Reunião Pedagógica) é pulado: a aula vai para o próximo dia do EAD.
// Pode rodar de novo: só cria o que falta de horas em cada UC.
async function lancarEad(req, turma, b, { simular = false, tx = null, auto = false } = {}) {
  const run = tx || q;
  const dec = (n) => Math.round(Number(n) * 10);
  const dia = b.dia_semana || turma.dia_ead;
  const ucs = await run('SELECT id, numero, nome, ch_ead FROM ucs WHERE curso_id=? AND ch_ead>0 ORDER BY numero', [turma.curso_id]);
  if (!ucs.length) { if (auto) return null; throw new Erro('Este curso não tem horas EAD nas UCs. Informe "Dessas, EAD (h)" em cada UC do curso.'); }
  if (!L.NOMES.includes(dia)) { if (auto) return null; throw new Erro('Informe o dia da semana do EAD (na turma ou neste lançamento).'); }
  const inicio = dataValida(b.data_inicio) ? b.data_inicio : turma.data_inicio;
  if (!dataValida(inicio)) throw new Erro('Informe a data inicial do EAD (ou a data de início da turma).');
  const docente = fk(b.docente_id);
  await validarVinculos({ conteudo_id: null, docente_id: docente, sala_id: null }, turma, req.u, run);
  const H = dec(b.horas ? Number(b.horas) : Number(turma.horas_dia));
  if (!(H > 0 && H <= 120)) throw new Erro('Horas inválidas.');
  const turmaEad = { ...turma, dias_semana: dia };
  const bloq = await bloqueios(turma, inicio, L.somar(inicio, 1500), run);
  const feitas = await run("SELECT data, uc_id, horas FROM aulas WHERE turma_id=? AND modalidade='EAD' AND status<>'Cancelada'", [turma.id]);
  const janelas = new Map((await run(`SELECT COALESCE(k.uc_id, a.uc_id) uc_id, MIN(a.data) ini FROM aulas a LEFT JOIN conteudos k ON k.id=a.conteudo_id
    WHERE a.turma_id=? AND a.modalidade='Presencial' AND a.status<>'Cancelada' AND COALESCE(k.uc_id, a.uc_id) IS NOT NULL GROUP BY COALESCE(k.uc_id, a.uc_id)`, [turma.id])).map((x) => [x.uc_id, x.ini]));
  const ocupados = new Set(feitas.map((x) => x.data));
  const novas = [], porUc = [];
  let cursor = inicio;
  // Atividades planejadas da UC (Aulas EAD do curso): a aula n recebe o título da atividade n; as da turma valem no lugar das do curso
  const ativ = await run(`SELECT uc_id, turma_id, titulo FROM atividades_ead WHERE uc_id IN (${ucs.map(() => '?').join(',')}) AND situacao<>'Arquivada' AND (turma_id IS NULL OR turma_id=?) ORDER BY numero, id`, [...ucs.map((x) => x.id), turma.id]);
  const atividadesDa = (id) => { const l = ativ.filter((x) => x.uc_id === id); const da = l.filter((x) => x.turma_id); return da.length ? da : l; };
  for (const u of ucs) {
    let falta = dec(u.ch_ead) - feitas.filter((x) => x.uc_id === u.id).reduce((s, x) => s + dec(x.horas), 0);
    if (falta <= 0) continue;
    const ini = janelas.get(u.id) && janelas.get(u.id) > inicio ? janelas.get(u.id) : cursor;
    const datas = L.diasValidos(turmaEad, ini, 400, bloq, null, 1500).filter((d) => !ocupados.has(d));
    let i = 0;
    const minhas = [];
    while (falta > 0) {
      const d = datas[i++];
      if (!d) throw new Erro(`Não há dias de EAD suficientes no calendário para a UC ${u.numero}.`);
      const h = Math.min(H, falta);
      const at = atividadesDa(u.id)[feitas.filter((x) => x.uc_id === u.id).length + minhas.length];
      minhas.push({ data: d, uc_id: u.id, horas: h / 10, titulo: `EAD - ${turma.curso_acronimo}-${u.numero} ${at ? at.titulo : u.nome}`.slice(0, 160) });
      ocupados.add(d); falta -= h;
    }
    cursor = L.somar(minhas[minhas.length - 1].data, 1);
    novas.push(...minhas);
    porUc.push({ uc: `${turma.curso_acronimo}-${u.numero}`, nome: u.nome, aulas: minhas.length, horas: minhas.reduce((s, x) => s + dec(x.horas), 0) / 10, primeira: minhas[0].data, ultima: minhas[minhas.length - 1].data });
  }
  novas.sort((a, z) => (a.data < z.data ? -1 : a.data > z.data ? 1 : 0));
  const base = { unidade_id: req.u.unidade_id, turma_id: turma.id, periodo: turma.periodo, grupo: 'Todos', tipo: 'Aula', modalidade: 'EAD', sala_id: null, docente_id: docente, status: 'Planejada', conta_dia: 1 };
  let avisos = [];
  if (simular) {
    avisos = [...(await conflitos(req.u.unidade_id, novas.map((n, i) => ({ ...base, ...n, id: undefined, _tmp: i })), run)).values()].flat();
  } else if (novas.length) {
    const gravar = async (t) => { for (const n of novas) { const r = await t('INSERT INTO aulas SET ?', [{ ...base, ...n }]); await historico(t, turma.id, r.insertId, 'criar', null, n.data, 'Lançamento do EAD', req.u.id); } };
    if (tx) await gravar(tx); else await transacao(gravar);
    if (!tx) await auditar(req, 'lançar', 'aulas', turma.id);
    const criadas = await run("SELECT * FROM aulas WHERE turma_id=? AND modalidade='EAD' AND data BETWEEN ? AND ?", [turma.id, novas[0].data, novas[novas.length - 1].data]);
    avisos = [...(await conflitos(req.u.unidade_id, criadas, run)).values()].flat();
  }
  const resumoAv = {};
  avisos.filter((x) => x.nivel !== 'info').forEach((x) => { resumoAv[x.tipo] = (resumoAv[x.tipo] || 0) + 1; });
  return { simulado: simular, dia_semana: dia, criadas: novas.length, horas: novas.reduce((s, n) => s + dec(n.horas), 0) / 10, primeira: novas[0]?.data || null, ultima: novas[novas.length - 1]?.data || null, por_uc: porUc, avisos: resumoAv };
}
router.post('/turmas/:id/aulas/lancar-ead', async (req, res) => {
  exigir(req.u, 'aulas', 3);
  const turma = await turmaDe(req.params.id, req.u);
  res.json(await lancarEad(req, turma, req.body || {}, { simular: req.query.simular === '1' }));
});

module.exports = { router, historico, conflitos, carregarTurma, turmaDe, contextoTurma, lancarAulas, lancarEad };
