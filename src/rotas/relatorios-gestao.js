// Relatórios de gestão (v2.9): visão da unidade toda, só consulta. Todos devolvem o mesmo formato:
// { titulo, resumo: [{ rotulo, valor, tom }], secoes: [{ titulo, nota, colunas, linhas }] }
// Cada célula é texto/número ou { t: texto, tom: 'danger|warning|success|info|secondary', href }.
const router = require('express').Router();
const escopo = require('../lib/escopo');
const { q, um } = require('../db');
const { exigir, pode } = require('../auth');
const { Erro, dataValida } = require('../lib/validacao');
const { calcularTurma } = require('../lib/frequencia');
const { carga } = require('../lib/carga-docente');
const { hojeLocal, segundaDaSemana } = require('../lib/data');
const { somar } = require('../lib/aulas');
const parametros = require('../lib/parametros');

const fk = (v) => (Number(v) > 0 ? Number(v) : null);
const r1 = (n) => Math.round(Number(n || 0) * 10) / 10;
const pct = (a, b) => (b ? Math.round(a / b * 1000) / 10 : null);
const cel = (t, tom, href) => ({ t, ...(tom ? { tom } : {}), ...(href ? { href } : {}) });
const ENCERRADAS = ['Encerrada', 'Encerrado', 'Cancelada', 'Cancelado'];
const NOMES_DIA = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

async function turmasDe(un, turmaId, todas = false, u = null) {
  const esc = u ? escopo.turmas(u, 't', 'c') : { sql: '', params: [] };
  if (turmaId) {
    const t = await um(`SELECT t.*, c.acronimo curso_acronimo FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.id=? AND t.unidade_id=?${esc.sql}`, [turmaId, un, ...esc.params]);
    if (!t) throw new Erro('Turma não encontrada.', 404);
    return [t];
  }
  return q(`SELECT t.*, c.acronimo curso_acronimo FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.unidade_id=? ${todas ? '' : "AND t.situacao NOT IN ('Encerrada','Encerrado','Cancelada','Cancelado')"}${esc.sql} ORDER BY t.codigo`, [un, ...esc.params]);
}
const intervalo = (req, padraoDias = 30) => {
  const ate = dataValida(req.query.ate) ? req.query.ate : hojeLocal();
  const de = dataValida(req.query.de) ? req.query.de : somar(ate, -padraoDias);
  if (de > ate) throw new Erro('A data inicial deve ser antes da final.');
  if ((Date.parse(ate) - Date.parse(de)) / 86400000 > 400) throw new Erro('Escolha um intervalo de até 13 meses.');
  return { de, ate };
};

const REL = {};

// ---------- 1) Carga horária: planejada x lançada x executada ----------
REL['carga-planejada'] = async (req) => {
  const un = req.u.unidade_id, detalhar = req.query.conteudos === '1';
  const turmas = await turmasDe(un, fk(req.query.turma_id), false, req.u);
  if (!turmas.length) return { resumo: [], secoes: [] };
  const ids = turmas.map((t) => t.id);
  const ag = await q(`SELECT a.turma_id, COALESCE(k.uc_id, a.uc_id) uc_id, a.conteudo_id, a.status, SUM(a.horas) h FROM aulas a LEFT JOIN conteudos k ON k.id=a.conteudo_id
    WHERE a.turma_id IN (?) AND a.status<>'Cancelada' AND a.conta_dia=1 GROUP BY a.turma_id, COALESCE(k.uc_id, a.uc_id), a.conteudo_id, a.status`, [ids]);
  const secoes = []; let totCh = 0, totL = 0, totE = 0;
  for (const t of turmas) {
    const ucs = await q('SELECT id, numero, nome, tipo, ch FROM ucs WHERE curso_id=? ORDER BY numero', [t.curso_id]);
    const conts = detalhar ? await q('SELECT k.id, k.uc_id, k.numero, k.nome, k.ch FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=? ORDER BY u.numero, k.numero', [t.curso_id]) : [];
    const doTurma = ag.filter((x) => x.turma_id === t.id);
    const soma = (fn, st) => doTurma.filter((x) => fn(x) && (!st || x.status === st)).reduce((s, x) => s + Number(x.h), 0);
    const linhas = [];
    for (const u of ucs) {
      const l = soma((x) => x.uc_id === u.id), e = soma((x) => x.uc_id === u.id, 'Executada');
      totCh += Number(u.ch); totL += l; totE += e;
      const saldo = r1(Number(u.ch) - l);
      linhas.push([`UC ${u.numero}`, u.nome, Number(u.ch), r1(l), r1(e), r1(l - e), cel(pct(e, Number(u.ch)) === null ? '-' : `${pct(e, Number(u.ch))}%`), cel(saldo, saldo < 0 ? 'danger' : saldo > 0 ? 'warning' : 'success')]);
      for (const k of conts.filter((c) => c.uc_id === u.id)) {
        const kl = soma((x) => x.conteudo_id === k.id), ke = soma((x) => x.conteudo_id === k.id, 'Executada');
        const ks = r1(Number(k.ch) - kl);
        linhas.push([cel(`   ${u.numero}.${k.numero}`, 'secondary'), cel(k.nome, 'secondary'), Number(k.ch), r1(kl), r1(ke), r1(kl - ke), cel(pct(ke, Number(k.ch)) === null ? '-' : `${pct(ke, Number(k.ch))}%`), cel(ks, ks < 0 ? 'danger' : ks > 0 ? 'warning' : 'success')]);
      }
    }
    secoes.push({ titulo: `${t.codigo} - ${t.curso_acronimo} (${t.periodo}, ${t.situacao})`, nota: 'Saldo = carga da UC menos horas lançadas: positivo falta lançar, negativo passou da carga. Atividade externa entra na UC.',
      colunas: ['', 'UC / conteúdo', 'Carga (h)', 'Lançada (h)', 'Executada (h)', 'A executar (h)', '% executado', 'Saldo (h)'], linhas });
  }
  return { resumo: [{ rotulo: 'Turmas', valor: turmas.length }, { rotulo: 'Carga prevista', valor: `${r1(totCh)} h` }, { rotulo: 'Lançada', valor: `${r1(totL)} h` }, { rotulo: 'Executada', valor: `${r1(totE)} h`, tom: 'success' }], secoes };
};

// ---------- 2) Frequência por turma e risco de reprovação por faltas ----------
REL['frequencia-risco'] = async (req) => {
  exigir(req.u, 'alunos');
  const un = req.u.unidade_id;
  const turmas = await turmasDe(un, fk(req.query.turma_id), false, req.u);
  const resumoT = [], emRisco = [];
  let nExc = 0, nAt = 0, nAtivos = 0;
  for (const t of turmas) {
    const r = await calcularTurma(t.id, un);
    if (!r) continue;
    const ativos = r.alunos.filter((a) => a.situacao === 'Ativo');
    let exc = 0, at = 0, somaFreq = 0, nFreq = 0;
    for (const a of ativos) {
      const us = Object.entries(a.ucs).filter(([, x]) => x.status !== 'Fora da UC');
      const piores = us.filter(([, x]) => x.status === 'Excedeu o limite' || x.status === 'Atenção');
      for (const [, x] of us) if (x.frequencia_pct !== null) { somaFreq += x.frequencia_pct; nFreq++; }
      const nivel = us.some(([, x]) => x.status === 'Excedeu o limite') ? 'Excedeu' : piores.length ? 'Atenção' : (a.seguidas >= 3 ? 'Atenção' : 'Regular');
      if (nivel === 'Excedeu') exc++; else if (nivel === 'Atenção') at++;
      if (nivel !== 'Regular') {
        emRisco.push([cel(t.codigo), cel(a.nome_social || a.nome, null, `#/alunos/${t.id}/${a.id}`), cel(nivel === 'Excedeu' ? 'Passou do limite (reprovado por falta)' : 'Perto do limite', nivel === 'Excedeu' ? 'danger' : 'warning'),
          piores.map(([uid, x]) => `UC ${r.ucs.find((u) => u.id === Number(uid))?.numero}: ${r1(x.faltas_h)}/${r1(x.limite_h)} h`).join('; ') || '-', a.seguidas ? `${a.seguidas} dia(s) seguidos` : '-']);
      }
    }
    nExc += exc; nAt += at; nAtivos += ativos.length;
    resumoT.push([cel(t.codigo, null, `#/alunos/${t.id}`), t.curso_acronimo, ativos.length, nFreq ? `${r1(somaFreq / nFreq)}%` : 'sem chamada', cel(exc, exc ? 'danger' : null), cel(at, at ? 'warning' : null), ativos.length - exc - at]);
  }
  emRisco.sort((a, b) => (a[2].tom === 'danger' ? 0 : 1) - (b[2].tom === 'danger' ? 0 : 1));
  return { resumo: [{ rotulo: 'Alunos ativos', valor: nAtivos }, { rotulo: 'Passaram do limite', valor: nExc, tom: nExc ? 'danger' : 'success' }, { rotulo: 'Perto do limite', valor: nAt, tom: nAt ? 'warning' : 'success' }],
    secoes: [{ titulo: 'Por turma', nota: 'O limite de faltas de cada UC é 25% da carga horária (ou a frequência mínima do curso). "Perto do limite" = 80% do limite ou 3 dias seguidos de falta. Falta abonada não conta.',
      colunas: ['Turma', 'Curso', 'Alunos ativos', 'Frequência média', 'Passaram do limite', 'Perto do limite', 'Regulares'], linhas: resumoT },
    { titulo: 'Alunos em risco', colunas: ['Turma', 'Aluno', 'Situação', 'UCs críticas (faltas/limite)', 'Faltas seguidas'], linhas: emRisco }] };
};

// ---------- 3) Ocupação de salas e laboratórios ----------
REL['ocupacao-salas'] = async (req) => {
  const un = req.u.unidade_id;
  const { de, ate } = intervalo(req, 30);
  const periodos = ['Manhã', 'Tarde', 'Noite'].filter((p) => !req.query.periodo || req.query.periodo === 'Todos' || req.query.periodo === p);
  if (!periodos.length) throw new Erro('Período inválido.');
  const par = await parametros.todos(un);
  const horasPer = { Manhã: Number(par.horas_manha || 4), Tarde: Number(par.horas_tarde || 4), Noite: Number(par.horas_noite || 3.5) };
  const bloq = await q(`SELECT data, periodos FROM feriados WHERE data BETWEEN ? AND ? AND (unidade_id IS NULL OR unidade_id=?) AND turma_id IS NULL AND tipo IN ('Feriado','Emenda','Recesso','Dia Abonado','Dispensa da unidade')`, [de, ate, un]);
  const bloqueado = (d, p) => bloq.some((b) => b.data === d && (!b.periodos || String(b.periodos).split(',').includes(p)));
  let slots = 0;
  const diasUteis = [];
  for (let d = de; d <= ate; d = somar(d, 1)) {
    const w = (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 = segunda
    if (w > 4) continue;
    const ps = periodos.filter((p) => !bloqueado(d, p));
    if (ps.length) { diasUteis.push([d, ps]); slots += ps.length; }
  }
  const salas = await q("SELECT id, acronimo, nome, tipo FROM salas WHERE unidade_id=? AND ativo=1 AND tipo<>'Externa' ORDER BY acronimo", [un]);
  const aulas = await q(`SELECT sala_id, data, periodo, SUM(horas) h FROM aulas WHERE unidade_id=? AND sala_id IS NOT NULL AND data BETWEEN ? AND ? AND status<>'Cancelada' AND modalidade='Presencial' GROUP BY sala_id, data, periodo`, [un, de, ate]);
  const reservas = await q(`SELECT sala_id, data, hora_inicio, hora_fim FROM reservas WHERE unidade_id=? AND data BETWEEN ? AND ? AND status IN ('Aprovada','Realizada')`, [un, de, ate]);
  const perDe = (hi) => (hi < '12:00:00' ? 'Manhã' : hi < '18:00:00' ? 'Tarde' : 'Noite');
  const util = new Set(diasUteis.flatMap(([d, ps]) => ps.map((p) => `${d}|${p}`)));
  const linhas = []; let tOcup = 0, tSlots = 0;
  for (const s of salas) {
    const ocup = new Set(); let hAula = 0, hRes = 0;
    for (const a of aulas.filter((x) => x.sala_id === s.id)) { hAula += Number(a.h); if (util.has(`${a.data}|${a.periodo}`)) ocup.add(`${a.data}|${a.periodo}`); }
    for (const r of reservas.filter((x) => x.sala_id === s.id)) {
      const p = perDe(r.hora_inicio);
      hRes += (Date.parse(`1970-01-01T${r.hora_fim}Z`) - Date.parse(`1970-01-01T${r.hora_inicio}Z`)) / 3600000;
      if (util.has(`${r.data}|${p}`)) ocup.add(`${r.data}|${p}`);
    }
    const livres = slots - ocup.size;
    const horasLivres = [...util].filter((k) => !ocup.has(k)).reduce((sum, k) => sum + horasPer[k.split('|')[1]], 0);
    const p = pct(ocup.size, slots);
    tOcup += ocup.size; tSlots += slots;
    linhas.push([cel(`${s.acronimo} - ${s.nome}`), s.tipo, slots, ocup.size, livres, cel(p === null ? '-' : `${p}%`, p === null ? null : p >= 85 ? 'danger' : p >= 40 ? 'success' : 'warning'), r1(horasLivres), r1(hAula), r1(hRes)]);
  }
  linhas.sort((a, b) => parseFloat(String(b[5].t)) - parseFloat(String(a[5].t)));
  return { resumo: [{ rotulo: 'Espaços', valor: salas.length }, { rotulo: 'Dias úteis no intervalo', valor: diasUteis.length }, { rotulo: 'Ocupação geral', valor: tSlots ? `${pct(tOcup, tSlots)}%` : '-' }],
    secoes: [{ titulo: `Ocupação de ${de.split('-').reverse().join('/')} a ${ate.split('-').reverse().join('/')}`,
      nota: 'Um período (manhã, tarde ou noite) de um dia útil conta como ocupado se há aula presencial ou reserva aprovada. Feriados, emendas e recesso saem da conta. Horas livres usam as horas por período de Configurações.',
      colunas: ['Espaço', 'Tipo', 'Períodos disponíveis', 'Ocupados', 'Livres', 'Ocupação', 'Horas livres', 'Horas de aula', 'Horas de reserva'], linhas }] };
};

// ---------- 4) Uso de equipamentos ----------
REL['equipamentos-uso'] = async (req) => {
  const un = req.u.unidade_id;
  const { de, ate } = intervalo(req, 90);
  const rot = (e) => `${e.tipo} ${e.patrimonio || ''}`.trim();
  const res = await q(`SELECT e.id, e.tipo, e.patrimonio, COUNT(*) n, MAX(r.data) ultima FROM reserva_equipamentos x JOIN reservas r ON r.id=x.reserva_id JOIN equipamentos e ON e.id=x.equipamento_id
    WHERE r.unidade_id=? AND r.data BETWEEN ? AND ? AND r.status IN ('Aprovada','Realizada') GROUP BY e.id, e.tipo, e.patrimonio ORDER BY n DESC, e.tipo LIMIT 200`, [un, de, ate]);
  const cham = await q(`SELECT COALESCE(CONCAT(e.tipo,' ',COALESCE(e.patrimonio,'')), s.acronimo, 'Sem vínculo') alvo, COUNT(*) n, SUM(c.status IN ('Aberto','Em atendimento')) abertos, SUM(c.prioridade='Urgente') urgentes,
      ROUND(AVG(CASE WHEN c.resolvido_em IS NOT NULL THEN TIMESTAMPDIFF(HOUR, c.aberto_em, c.resolvido_em) END)/24,1) dias_medio
    FROM chamados c LEFT JOIN equipamentos e ON e.id=c.equipamento_id LEFT JOIN salas s ON s.id=c.sala_id WHERE c.unidade_id=? AND DATE(c.aberto_em) BETWEEN ? AND ? GROUP BY alvo ORDER BY n DESC LIMIT 200`, [un, de, ate]);
  const sai = await q(`SELECT e.tipo, e.patrimonio, s.motivo, s.destino, s.responsavel_nome, s.saiu_em, s.retorno_previsto, s.voltou_em FROM equipamento_saidas s JOIN equipamentos e ON e.id=s.equipamento_id
    WHERE e.unidade_id=? AND (s.voltou_em IS NULL OR s.saiu_em BETWEEN ? AND ?) ORDER BY (s.voltou_em IS NULL) DESC, s.saiu_em DESC LIMIT 300`, [un, de, ate]);
  const hoje = hojeLocal();
  const atrasada = (s) => !s.voltou_em && s.retorno_previsto && s.retorno_previsto < hoje;
  const br = (d) => (d ? String(d).split('-').reverse().join('/') : '-');
  return { resumo: [{ rotulo: 'Equipamentos reservados', valor: res.length }, { rotulo: 'Chamados no período', valor: cham.reduce((s, c) => s + Number(c.n), 0) },
      { rotulo: 'Chamados em aberto', valor: cham.reduce((s, c) => s + Number(c.abertos), 0), tom: cham.some((c) => Number(c.abertos)) ? 'warning' : 'success' },
      { rotulo: 'Fora do laboratório agora', valor: sai.filter((s) => !s.voltou_em).length, tom: sai.some(atrasada) ? 'danger' : null }],
    secoes: [{ titulo: 'Reservas com equipamento', colunas: ['Equipamento', 'Reservas', 'Última reserva'], linhas: res.map((e) => [rot(e), Number(e.n), br(e.ultima)]) },
      { titulo: 'Chamados da manutenção', colunas: ['Equipamento ou espaço', 'Chamados', 'Em aberto', 'Urgentes', 'Dias médios para resolver'], linhas: cham.map((c) => [c.alvo.trim(), Number(c.n), cel(Number(c.abertos), Number(c.abertos) ? 'warning' : null), Number(c.urgentes), c.dias_medio ?? '-']) },
      { titulo: 'Saídas temporárias', nota: 'Mostra tudo o que ainda não voltou e as saídas do período. Vermelho: retorno previsto já passou.',
        colunas: ['Equipamento', 'Motivo', 'Destino', 'Responsável', 'Saiu em', 'Retorno previsto', 'Voltou em'],
        linhas: sai.map((s) => [rot(s), s.motivo, s.destino || '-', s.responsavel_nome || '-', br(s.saiu_em), cel(br(s.retorno_previsto), atrasada(s) ? 'danger' : null), s.voltou_em ? br(s.voltou_em) : cel('não voltou', 'warning')]) }] };
};

// ---------- 5) Projetos: andamento, horas e custo ----------
REL['projetos-resumo'] = async (req) => {
  exigir(req.u, 'gprojetos');
  const un = req.u.unidade_id;
  const ano = Number(req.query.ano) || new Date().getFullYear();
  const par = await parametros.todos(un);
  const valorHora = Number(par.projeto_valor_hora || 0);
  const proj = await q(`SELECT p.id, p.titulo, p.tipo, p.status, p.percentual, p.data_inicio, p.data_fim, p.outros_custos, t.codigo turma, o.nome orientador,
      COALESCE((SELECT SUM(h.horas) FROM projeto_horas h WHERE h.projeto_id=p.id),0) horas,
      COALESCE((SELECT SUM(m.horas_alocadas) FROM projeto_membros m WHERE m.projeto_id=p.id AND m.funcionario_id IS NOT NULL),0) alocadas
    FROM projetos p LEFT JOIN turmas t ON t.id=p.turma_id LEFT JOIN funcionarios o ON o.id=COALESCE(p.orientador_id, p.lider_id)
    WHERE p.unidade_id=? AND (YEAR(COALESCE(p.data_inicio, p.data_fim, p.criado_em))=? OR p.status IN ('Aprovado','Em andamento'))${escopo.porTurma(req.u, 'p.turma_id').sql.replace(/^ AND (.*)$/, ' AND (p.turma_id IS NULL OR $1)')} ORDER BY p.tipo, p.status, p.titulo`, [un, ano, ...escopo.porTurma(req.u, 'p.turma_id').params]);
  const horasProf = await q(`SELECT f.nome, p.tipo, SUM(h.horas) h, COUNT(DISTINCT p.id) n FROM projeto_horas h JOIN projetos p ON p.id=h.projeto_id JOIN funcionarios f ON f.id=h.funcionario_id
    WHERE p.unidade_id=? AND YEAR(h.data)=? GROUP BY f.id, f.nome, p.tipo ORDER BY f.nome, p.tipo`, [un, ano]);
  const lab = proj.filter((p) => p.tipo === 'Serviço Lab Maker');
  const custoDe = (p) => Math.round((Number(p.horas) * valorHora + Number(p.outros_custos || 0)) * 100) / 100;
  const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const br = (d) => (d ? String(d).split('-').reverse().join('/') : '-');
  const atras = (p) => p.data_fim && p.data_fim < hojeLocal() && ['Aprovado', 'Em andamento'].includes(p.status);
  return { resumo: [{ rotulo: 'Projetos', valor: proj.length }, { rotulo: 'Em andamento', valor: proj.filter((p) => p.status === 'Em andamento').length }, { rotulo: 'Concluídos', valor: proj.filter((p) => p.status === 'Concluído').length, tom: 'success' },
      { rotulo: 'Horas lançadas', valor: `${r1(proj.reduce((s, p) => s + Number(p.horas), 0))} h` }, { rotulo: 'Custo Lab Maker', valor: brl(lab.reduce((s, p) => s + custoDe(p), 0)) }],
    secoes: [{ titulo: `Projetos de ${ano} e em andamento`, colunas: ['Projeto', 'Tipo', 'Turma', 'Responsável', 'Situação', 'Evolução', 'Término previsto', 'Horas feitas / alocadas'],
      linhas: proj.map((p) => [p.titulo, p.tipo, p.turma || '-', p.orientador || '-', p.status, `${p.percentual}%`, cel(br(p.data_fim), atras(p) ? 'danger' : null), `${r1(p.horas)} / ${r1(p.alocadas)}`]) },
    { titulo: `Horas por professor em ${ano}`, colunas: ['Professor', 'Tipo de projeto', 'Projetos', 'Horas'], linhas: horasProf.map((x) => [x.nome, x.tipo, Number(x.n), r1(x.h)]) },
    { titulo: 'Custo dos serviços do Lab Maker', nota: valorHora ? `Horas x ${brl(valorHora)} (Configurações > Projetos) mais outros custos.` : 'O valor da hora está zerado em Configurações > Projetos: o custo mostra só os outros custos.',
      colunas: ['Serviço', 'Solicitante', 'Situação', 'Horas', 'Outros custos', 'Custo total'], linhas: lab.map((p) => [p.titulo, '-', p.status, r1(p.horas), brl(p.outros_custos || 0), cel(brl(custoDe(p)), 'info')]) }] };
};

// ---------- 6) Atividades externas do ano ----------
REL.coberturas = async (req) => {
  const un = req.u.unidade_id;
  const { de, ate } = intervalo(req, 90);
  const e = escopo.porTurma(req.u, 'a.turma_id');
  const l = await q(`SELECT a.data, a.horas, a.status, a.motivo_cobertura motivo, t.codigo turma, k.nome conteudo, prev.nome previsto, quem.nome lecionou
    FROM aulas a JOIN turmas t ON t.id=a.turma_id LEFT JOIN conteudos k ON k.id=a.conteudo_id JOIN funcionarios quem ON quem.id=a.docente_id JOIN funcionarios prev ON prev.id=a.docente_previsto_id
    WHERE a.unidade_id=? AND a.docente_previsto_id<>a.docente_id AND a.status<>'Cancelada' AND a.data BETWEEN ? AND ?${e.sql} ORDER BY a.data, t.codigo`, [un, de, ate, ...e.params]);
  const br = (d) => String(d).split('-').reverse().join('/');
  const por = new Map();
  for (const x of l) { const v = por.get(x.lecionou) || { aulas: 0, horas: 0 }; v.aulas++; v.horas += Number(x.horas); por.set(x.lecionou, v); }
  return { resumo: [{ rotulo: 'Aulas cobertas', valor: l.length }, { rotulo: 'Horas', valor: `${r1(l.reduce((s, x) => s + Number(x.horas), 0))} h` }, { rotulo: 'Docentes que cobriram', valor: por.size }],
    secoes: [{ titulo: 'Horas cobertas por docente', nota: 'Quem lecionou a aula: conta no 70/30, na carga e no Banco de Horas dele.', colunas: ['Docente', 'Aulas', 'Horas'], linhas: [...por.entries()].sort((a, b) => b[1].horas - a[1].horas).map(([n, v]) => [n, v.aulas, `${r1(v.horas)} h`]) },
      { titulo: 'Aulas com cobertura', colunas: ['Data', 'Turma', 'Conteúdo', 'Previsto', 'Lecionou', 'Horas', 'Motivo', 'Situação'], linhas: l.map((x) => [br(x.data), x.turma, x.conteudo || '-', x.previsto, x.lecionou, Number(x.horas), x.motivo || '-', x.status]) }] };
};
REL['externas-ano'] = async (req) => {
  const un = req.u.unidade_id;
  const ano = Number(req.query.ano) || new Date().getFullYear();
  const l = await q(`SELECT a.id, a.data, a.titulo, a.status, a.horas, t.codigo turma, e.local, e.custo, e.computa, p.nome parceiro, d.nome docente,
      (SELECT GROUP_CONCAT(f.nome ORDER BY f.nome SEPARATOR ', ') FROM aula_acompanhantes x JOIN funcionarios f ON f.id=x.funcionario_id WHERE x.aula_id=a.id) acomp,
      (SELECT COUNT(*) FROM atividade_autorizacoes z WHERE z.aula_id=a.id AND z.situacao='Autorizado') ok,
      (SELECT COUNT(*) FROM atividade_autorizacoes z WHERE z.aula_id=a.id AND z.situacao='Pendente') pend,
      (SELECT COUNT(*) FROM atividade_autorizacoes z WHERE z.aula_id=a.id AND z.situacao='Não autorizado') nao
    FROM aulas a JOIN turmas t ON t.id=a.turma_id LEFT JOIN atividades_externas e ON e.aula_id=a.id LEFT JOIN parceiros p ON p.id=e.parceiro_id LEFT JOIN funcionarios d ON d.id=a.docente_id
    WHERE a.unidade_id=? AND a.tipo='Atividade externa' AND YEAR(a.data)=? AND a.status<>'Cancelada'${escopo.porTurma(req.u, 'a.turma_id').sql} ORDER BY a.data`, [un, ano, ...escopo.porTurma(req.u, 'a.turma_id').params]);
  const br = (d) => String(d).split('-').reverse().join('/');
  const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const porTurma = new Map();
  for (const x of l) porTurma.set(x.turma, (porTurma.get(x.turma) || 0) + Number(x.horas));
  return { resumo: [{ rotulo: 'Atividades', valor: l.length }, { rotulo: 'Horas', valor: `${r1(l.reduce((s, x) => s + Number(x.horas), 0))} h` }, { rotulo: 'Turmas', valor: porTurma.size },
      { rotulo: 'Custo informado', valor: brl(l.reduce((s, x) => s + Number(x.custo || 0), 0)) }, { rotulo: 'Autorizações pendentes', valor: l.reduce((s, x) => s + Number(x.pend), 0), tom: l.some((x) => Number(x.pend) && x.status === 'Planejada') ? 'warning' : null }],
    secoes: [{ titulo: `Atividades externas de ${ano}`, nota: 'Toda atividade externa entra na carga do curso (conteúdo, UC ou Projeto Integrador) e tem docente acompanhante. Autorizações: de menores de idade.',
      colunas: ['Data', 'Turma', 'Atividade', 'Local / parceiro', 'Computa', 'Horas', 'Docente e acompanhantes', 'Autorizações (ok / pend. / não)', 'Custo', 'Situação'],
      linhas: l.map((x) => [br(x.data), x.turma, x.titulo || '-', [x.local, x.parceiro].filter(Boolean).join(' / ') || '-', x.computa || '-', r1(x.horas), [x.docente, x.acomp].filter(Boolean).join(' + ') || cel('sem docente', 'danger'),
        (x.ok + x.pend + x.nao) ? cel(`${x.ok} / ${x.pend} / ${x.nao}`, x.pend && x.status === 'Planejada' ? 'warning' : null) : '-', x.custo ? brl(x.custo) : '-', x.status]) },
    { titulo: 'Horas por turma', colunas: ['Turma', 'Horas de atividade externa'], linhas: [...porTurma].map(([t, h]) => [t, r1(h)]) }] };
};

// ---------- 7) Evasão e conclusão ----------
REL.evasao = async (req) => {
  exigir(req.u, 'alunos');
  const un = req.u.unidade_id;
  const curso = fk(req.query.curso_id);
  const w = ['a.unidade_id=?', "a.situacao<>'Fila de espera'"], p = [un];
  const eT = escopo.porTurma(req.u, 'a.turma_id');
  if (eT.sql) { w.push(eT.sql.replace(/^ AND /, '')); p.push(...eT.params); }
  if (curso) { w.push('t.curso_id=?'); p.push(curso); }
  const l = await q(`SELECT t.id, t.codigo, c.acronimo curso, t.situacao tsit, SUM(1) total, SUM(a.situacao='Ativo') ativos, SUM(a.situacao='Concluído') concluidos,
      SUM(a.situacao IN ('Desistente','Cancelado','Transferido','Trancado')) saidas, SUM(a.situacao='Desistente') desist, SUM(a.situacao='Cancelado') cancel, SUM(a.situacao='Transferido') transf, SUM(a.situacao='Trancado') tranc
    FROM alunos a JOIN turmas t ON t.id=a.turma_id JOIN cursos c ON c.id=t.curso_id WHERE ${w.join(' AND ')} GROUP BY t.id, t.codigo, c.acronimo, t.situacao ORDER BY c.acronimo, t.codigo`, p);
  const motivos = await q(`SELECT a.situacao, COALESCE(NULLIF(TRIM(a.motivo_saida),''), '(motivo não informado)') motivo, COUNT(*) n FROM alunos a JOIN turmas t ON t.id=a.turma_id
    WHERE ${w.join(' AND ')} AND a.situacao IN ('Desistente','Cancelado','Transferido','Trancado') GROUP BY a.situacao, motivo ORDER BY n DESC LIMIT 100`, p);
  const porCurso = new Map();
  for (const x of l) { const c = porCurso.get(x.curso) || { total: 0, saidas: 0, concl: 0 }; c.total += Number(x.total); c.saidas += Number(x.saidas); c.concl += Number(x.concluidos); porCurso.set(x.curso, c); }
  const tot = l.reduce((s, x) => s + Number(x.total), 0), sai = l.reduce((s, x) => s + Number(x.saidas), 0);
  return { resumo: [{ rotulo: 'Alunos matriculados', valor: tot }, { rotulo: 'Saídas', valor: sai, tom: sai ? 'warning' : 'success' }, { rotulo: 'Evasão geral', valor: tot ? `${pct(sai, tot)}%` : '-' }, { rotulo: 'Concluíram', valor: l.reduce((s, x) => s + Number(x.concluidos), 0), tom: 'success' }],
    secoes: [{ titulo: 'Por turma', nota: 'Evasão = desistentes, cancelados, transferidos e trancados sobre o total matriculado (sem fila de espera).',
      colunas: ['Turma', 'Curso', 'Matriculados', 'Ativos', 'Concluíram', 'Desistentes', 'Cancelados', 'Transferidos', 'Trancados', 'Evasão'],
      linhas: l.map((x) => [cel(x.codigo, null, `#/alunos/${x.id}`), x.curso, Number(x.total), Number(x.ativos), Number(x.concluidos), Number(x.desist), Number(x.cancel), Number(x.transf), Number(x.tranc),
        cel(`${pct(Number(x.saidas), Number(x.total)) ?? 0}%`, Number(x.saidas) / Number(x.total) >= 0.2 ? 'danger' : Number(x.saidas) ? 'warning' : 'success')]) },
    { titulo: 'Por curso', colunas: ['Curso', 'Matriculados', 'Saídas', 'Evasão', 'Concluíram'], linhas: [...porCurso].map(([c, x]) => [c, x.total, x.saidas, `${pct(x.saidas, x.total) ?? 0}%`, x.concl]) },
    { titulo: 'Motivos de saída', nota: 'Texto livre registrado no cadastro do aluno; só contagens, sem nomes.', colunas: ['Situação', 'Motivo', 'Alunos'], linhas: motivos.map((m) => [m.situacao, m.motivo, Number(m.n)]) }] };
};

// ---------- 8) Cobertura de afinidades ----------
REL['cobertura-afinidades'] = async (req) => {
  const un = req.u.unidade_id;
  const eC = escopo.cursos(req.u, 'c');
  const cursos = await q(`SELECT c.id, c.acronimo, c.versao FROM cursos c WHERE c.unidade_id=?${eC.sql} ORDER BY c.acronimo, c.versao`, [un, ...eC.params]);
  const c = fk(req.query.curso_id) ? cursos.find((x) => x.id === fk(req.query.curso_id)) : cursos[0];
  if (!c) return { resumo: [], secoes: [] };
  const k = await q(`SELECT k.id, u.numero uc, k.numero, k.nome, k.ch,
      SUM(a.nivel=3) av, SUM(a.nivel=2) it, SUM(a.nivel=1) ba FROM conteudos k JOIN ucs u ON u.id=k.uc_id LEFT JOIN afinidades a ON a.conteudo_id=k.id
      AND EXISTS (SELECT 1 FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.id=a.funcionario_id AND f.ativo=1)
      WHERE u.curso_id=? GROUP BY k.id, u.numero, k.numero, k.nome, k.ch ORDER BY u.numero, k.numero`, [un, c.id]);
  const aptos = (x) => Number(x.av) + Number(x.it) + Number(x.ba);
  const sem = k.filter((x) => aptos(x) === 0), um1 = k.filter((x) => aptos(x) === 1);
  const linha = (x) => [`${x.uc}.${x.numero}`, x.nome, Number(x.ch), Number(x.av), Number(x.it), Number(x.ba), cel(aptos(x), aptos(x) === 0 ? 'danger' : aptos(x) === 1 ? 'warning' : 'success')];
  const cab = ['UC.Cont.', 'Conteúdo', 'Carga (h)', 'Avançado', 'Intermediário', 'Básico', 'Docentes aptos'];
  return { resumo: [{ rotulo: 'Curso', valor: `${c.acronimo} v${c.versao}` }, { rotulo: 'Conteúdos', valor: k.length }, { rotulo: 'Sem docente apto', valor: sem.length, tom: sem.length ? 'danger' : 'success' }, { rotulo: 'Só um docente apto', valor: um1.length, tom: um1.length ? 'warning' : 'success' }],
    secoes: [{ titulo: 'Conteúdos sem nenhum docente apto', nota: 'Docentes ativos da unidade com afinidade (qualquer nível) no conteúdo. Para marcar rápido, use Afinidades > Aplicar em lote.', colunas: cab, linhas: sem.map(linha) },
      { titulo: 'Conteúdos com um só docente apto (risco de ficar sem substituto)', colunas: cab, linhas: um1.map(linha) },
      { titulo: 'Todos os conteúdos', colunas: cab, linhas: k.map(linha) }] };
};

// ---------- 9) Leituras dos avisos ----------
REL['leituras-avisos'] = async (req) => {
  exigir(req.u, 'avisos', 2);
  const un = req.u.unidade_id;
  const { de, ate } = intervalo(req, 90);
  const todos = pode(req.u, 'avisos', 3);
  const total = Number((await um(`SELECT COUNT(*) n FROM funcionarios f WHERE f.ativo=1 AND f.bloqueado=0 AND f.senha_hash IS NOT NULL AND (f.todas_unidades=1 OR EXISTS (SELECT 1 FROM funcionario_unidade x WHERE x.funcionario_id=f.id AND x.unidade_id=?))`, [un])).n);
  const l = await q(`SELECT a.id, a.titulo, a.importante, a.publicar_em, a.expirar_em, a.encerrado_em, f.nome autor, (SELECT COUNT(*) FROM aviso_leitura x WHERE x.aviso_id=a.id) lidos
    FROM avisos a LEFT JOIN funcionarios f ON f.id=a.criado_por WHERE a.unidade_id=? AND DATE(a.publicar_em) BETWEEN ? AND ? ${todos ? '' : 'AND a.criado_por=?'} ORDER BY a.publicar_em DESC LIMIT 300`, todos ? [un, de, ate] : [un, de, ate, req.u.id]);
  const agora = (await um("SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s') t")).t;
  const sit = (a) => (a.encerrado_em ? 'Encerrado' : a.expirar_em && a.expirar_em <= agora ? 'Expirado' : a.publicar_em > agora ? 'Agendado' : 'No ar');
  const br = (d) => (d ? String(d).slice(0, 16).split(/[ T]/).map((p, i) => (i ? p : p.split('-').reverse().join('/'))).join(' ') : '-');
  return { resumo: [{ rotulo: 'Avisos no período', valor: l.length }, { rotulo: 'Equipe', valor: total }, { rotulo: 'Leitura média', valor: l.length && total ? `${pct(l.reduce((s, a) => s + Number(a.lidos), 0), l.length * total)}%` : '-' }],
    secoes: [{ titulo: 'Avisos publicados', nota: todos ? 'A coordenação vê todos os avisos; cada pessoa que publica vê os seus. O detalhe de quem leu está no próprio aviso (botão Leituras).' : 'Mostra os avisos que você publicou.',
      colunas: ['Publicado em', 'Aviso', 'Por', 'Situação', 'Saiu / sai em', 'Leram', '% da equipe'],
      linhas: l.map((a) => [br(a.publicar_em), cel(a.titulo, a.importante ? 'warning' : null, '#/avisos/historico'), a.autor || '-', sit(a), br(a.encerrado_em || a.expirar_em), `${a.lidos} de ${total}`, cel(total ? `${pct(Number(a.lidos), total)}%` : '-', total && Number(a.lidos) / total < 0.5 && sit(a) !== 'No ar' ? 'warning' : null)]) }] };
};

// ---------- 10) Agenda semanal do docente ----------
REL['agenda-docente'] = async (req) => {
  const un = req.u.unidade_id;
  let doc = fk(req.query.docente_id);
  if (!pode(req.u, 'aulas', 3)) doc = req.u.id; // quem não coordena vê só a própria agenda
  if (!doc) {
    const primeiro = await um("SELECT f.id FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1 AND f.perfil IN ('Docente','Coordenador') ORDER BY f.nome LIMIT 1", [un]);
    doc = primeiro?.id;
  }
  const f = doc ? await um('SELECT f.id, f.nome FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.id=?', [un, doc]) : null;
  if (f) await escopo.exigirFuncionario(req.u, f.id, Erro);
  if (!f) return { resumo: [], secoes: [] };
  const seg = segundaDaSemana(dataValida(req.query.semana) ? req.query.semana : hojeLocal());
  const fim = somar(seg, 5);
  const aulas = await q(`SELECT a.data, a.periodo, a.horas, a.status, a.tipo, a.titulo, t.codigo turma, COALESCE(k.nome, u.nome, a.titulo, a.tipo) assunto, s.acronimo sala, a.modalidade
    FROM aulas a JOIN turmas t ON t.id=a.turma_id LEFT JOIN conteudos k ON k.id=a.conteudo_id LEFT JOIN ucs u ON u.id=COALESCE(k.uc_id, a.uc_id) LEFT JOIN salas s ON s.id=a.sala_id
    WHERE a.unidade_id=? AND a.data BETWEEN ? AND ? AND a.status<>'Cancelada' AND (a.docente_id=? OR a.docente2_id=? OR EXISTS (SELECT 1 FROM aula_acompanhantes x WHERE x.aula_id=a.id AND x.funcionario_id=?)) ORDER BY a.data, a.id`, [un, seg, fim, f.id, f.id, f.id]);
  const dias = Array.from({ length: 6 }, (_, i) => somar(seg, i));
  const linhas = ['Manhã', 'Tarde', 'Noite'].map((p) => [p, ...dias.map((d) => {
    const x = aulas.filter((a) => a.data === d && a.periodo === p);
    return x.length ? x.map((a) => `${a.turma} - ${a.assunto}${a.sala ? ` (${a.sala})` : a.modalidade === 'EAD' ? ' (EAD)' : ''}${a.status === 'Executada' ? ' ✓' : ''}`).join('\n') : '';
  })]);
  const c = (await carga(un, { semanas: 1, docenteId: f.id, desde: seg }))[0];
  const s1 = c?.semanas?.[0];
  const horasAula = r1(aulas.reduce((s, a) => s + Number(a.horas), 0));
  return { resumo: [{ rotulo: 'Docente', valor: f.nome }, { rotulo: 'Aulas na semana', valor: aulas.length }, { rotulo: 'Horas de aula', valor: `${horasAula} h` },
      { rotulo: 'Projetos', valor: `${r1(s1?.proj_h || 0)} h` }, { rotulo: 'Em sala (meta ' + (c?.meta ?? 70) + '%)', valor: s1?.pct == null ? 'sem carga semanal' : `${s1.pct}%`, tom: s1?.situacao === 'Sobrecarga' ? 'danger' : s1?.situacao === 'Equilibrada' ? 'success' : 'warning' },
      { rotulo: 'Para planejamento', valor: s1?.plan_h == null ? '-' : `${s1.plan_h} h` }],
    secoes: [{ titulo: `Semana de ${seg.split('-').reverse().join('/')} a ${fim.split('-').reverse().join('/')}`, nota: '✓ = aula executada. A divisão 70/30 usa a carga semanal do cadastro do docente, descontando feriados e férias.',
      colunas: ['Período', ...dias.map((d, i) => `${NOMES_DIA[i]} ${d.slice(8)}/${d.slice(5, 7)}`)], linhas, quebra: true }] };
};

// ---------- 11) Horas a compensar: recesso, dispensa e emenda (Banco de Horas) ----------
const hm = (min) => { const n = Math.abs(Math.round(min || 0)); return `${min < 0 ? '-' : ''}${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
REL['horas-compensar'] = async (req) => {
  exigir(req.u, 'bancohoras');
  const D = require('../lib/banco-horas-db');
  const un = req.u.unidade_id;
  const ym = /^\d{4}-\d{2}$/.test(String(req.query.mes || '')) ? req.query.mes : hojeLocal().slice(0, 7);
  const de = `${ym}-01`, ate = D.ultimoDiaDoMes(ym);
  const todos = pode(req.u, 'bancohoras', 3);
  let pessoas = await D.controlados(un, todos ? fk(req.query.docente_id) : req.u.id, req.u);
  if (!todos) pessoas = pessoas.filter((p) => p.id === req.u.id);
  const hoje = hojeLocal();
  const grupos = { Recesso: 'recesso', 'Dispensa da unidade': 'dispensa', 'Emenda de feriado': 'emenda' };
  const linhas = [], detalhe = [];
  const tot = { recesso: 0, dispensa: 0, emenda: 0 };
  for (const p of pessoas) {
    const escala = await D.escalaDe(p.id);
    const reais = await q('SELECT data, tipo, motivo, abonado, saldo_min, previsto_min FROM bh_dias WHERE funcionario_id=? AND data BETWEEN ? AND ? ORDER BY data', [p.id, de, ate]);
    const existentes = new Set(reais.map((x) => String(x.data).slice(0, 10)));
    const virt = D.virtuais(escala, await D.calendario(un, p.id, de, ate), de, ate, existentes);
    const itens = [...reais.map((x) => ({ data: String(x.data).slice(0, 10), tipo: x.tipo, abonado: x.abonado, saldo: x.saldo_min, motivo: x.motivo, lancado: true })),
      ...virt.map((x) => ({ data: x.data, tipo: x.tipo, abonado: x.abonado, saldo: x.saldo_min, motivo: x.motivo, lancado: false }))].sort((a, b) => (a.data < b.data ? -1 : 1));
    const soma = { recesso: 0, dispensa: 0, emenda: 0 };
    let saldoMes = 0;
    for (const x of itens) {
      saldoMes += x.saldo;
      const g = grupos[x.tipo];
      if (!g || x.abonado || x.saldo >= 0) continue;
      soma[g] += -x.saldo;
      detalhe.push([p.nome, x.data.split('-').reverse().join('/'), x.tipo, hm(-x.saldo), x.lancado ? 'Lançado' : 'Pelo calendário', x.motivo || '']);
    }
    for (const g of Object.keys(soma)) tot[g] += soma[g];
    const aPagar = soma.recesso + soma.dispensa + soma.emenda;
    const est = await D.saldoEstimado(un, p.id, hoje < ate ? hoje : ate, escala);
    linhas.push([cel(p.nome, null, `#/bancohoras/${p.id}/mes/${ym}`), hm(soma.recesso), hm(soma.dispensa), hm(soma.emenda), cel(hm(aPagar), aPagar ? 'warning' : null), cel(hm(saldoMes), saldoMes < 0 ? 'danger' : 'success'), cel(hm(est.estimado_min), est.estimado_min < 0 ? 'danger' : 'success')]);
  }
  const total = tot.recesso + tot.dispensa + tot.emenda;
  const [a, m] = ym.split('-');
  return { resumo: [{ rotulo: 'Mês', valor: `${m}/${a}` }, { rotulo: 'Docentes', valor: pessoas.length }, { rotulo: 'Recesso', valor: `${hm(tot.recesso)} h` },
      { rotulo: 'Dispensa da unidade', valor: `${hm(tot.dispensa)} h` }, { rotulo: 'Emendas', valor: `${hm(tot.emenda)} h` }, { rotulo: 'Total a compensar', valor: `${hm(total)} h`, tom: total ? 'warning' : 'success' }],
    secoes: [{ titulo: `Horas a compensar em ${m}/${a}`, nota: 'Recesso, dispensa da unidade e emenda não geram aula, mas as horas ficam a pagar (débito no banco de horas). Feriado e Dia Abonado não entram. "Saldo do mês" soma tudo o que foi lançado no mês; "Saldo estimado" é o último saldo do RH mais os lançamentos depois dele.',
      colunas: ['Docente', 'Recesso', 'Dispensa', 'Emenda', 'A compensar no mês', 'Saldo do mês', 'Saldo estimado'], linhas },
    { titulo: 'Dia a dia', nota: todos ? 'Dados de banco de horas são sensíveis (LGPD): acesso restrito à coordenação e ao próprio docente.' : 'Só os seus dados.', colunas: ['Docente', 'Dia', 'Tipo', 'Horas', 'Origem', 'Motivo'], linhas: detalhe }] };
};

// ---------- 12) Custo estimado de materiais usados ----------
const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
REL['estoque-custo'] = async (req) => {
  exigir(req.u, 'estoque');
  const un = req.u.unidade_id;
  const { de, ate } = intervalo(req, 30);
  const mov = await q(`SELECT v.tipo, v.quantidade, m.id material_id, m.nome, m.categoria, m.unidade_medida, m.preco_medio, t.codigo turma
    FROM estoque_mov v JOIN materiais m ON m.id=v.material_id LEFT JOIN turmas t ON t.id=v.turma_id
    WHERE v.unidade_id=? AND v.tipo IN ('Saída','Descarte') AND v.estornado=0 AND v.estorno_de IS NULL AND v.quando BETWEEN ? AND ?`, [un, `${de} 00:00:00`, `${ate} 23:59:59`]);
  const custo = (x) => Number(x.quantidade) * Number(x.preco_medio || 0);
  const porMat = new Map(), porTurma = new Map();
  for (const x of mov) {
    const m = porMat.get(x.material_id) || { x, saida: 0, descarte: 0, custo: 0 };
    if (x.tipo === 'Descarte') m.descarte += Number(x.quantidade); else m.saida += Number(x.quantidade);
    m.custo += custo(x); porMat.set(x.material_id, m);
    if (x.tipo === 'Saída') { const k = x.turma || '(sem turma)'; const t = porTurma.get(k) || { itens: 0, custo: 0 }; t.itens++; t.custo += custo(x); porTurma.set(k, t); }
  }
  const total = [...porMat.values()].reduce((a, m) => a + m.custo, 0);
  const semPreco = [...porMat.values()].filter((m) => m.x.preco_medio === null).length;
  const linhas = [...porMat.values()].sort((a, b) => b.custo - a.custo).map((m) => [m.x.nome, m.x.categoria, `${r1(m.saida)} ${m.x.unidade_medida}`, m.descarte ? `${r1(m.descarte)} ${m.x.unidade_medida}` : '', m.x.preco_medio === null ? cel('sem preço', 'secondary') : brl(m.x.preco_medio), brl(m.custo)]);
  return { resumo: [{ rotulo: 'Período', valor: `${de.split('-').reverse().join('/')} a ${ate.split('-').reverse().join('/')}` }, { rotulo: 'Materiais usados', valor: porMat.size }, { rotulo: 'Custo estimado', valor: brl(total) },
      { rotulo: 'Sem preço médio', valor: semPreco, tom: semPreco ? 'warning' : 'success' }],
    secoes: [{ titulo: 'Por material', nota: 'Saídas e descartes do período (estornos não entram) vezes o preço médio cadastrado no material. Serve só como noção de custo; locais de contagem geral entram quando a contagem baixa o estoque (Ajuste não entra neste custo).', colunas: ['Material', 'Categoria', 'Saída', 'Descarte', 'Preço médio', 'Custo estimado'], linhas },
      { titulo: 'Por turma (saídas com turma informada)', colunas: ['Turma', 'Retiradas', 'Custo estimado'], linhas: [...porTurma].sort((a, b) => b[1].custo - a[1].custo).map(([k, v]) => [k, v.itens, brl(v.custo)]) }] };
};

router.get('/relatorios-g/:chave', async (req, res) => {
  exigir(req.u, 'relatorios');
  const fn = REL[req.params.chave];
  if (!fn) throw new Erro('Relatório não encontrado.', 404);
  const r = await fn(req);
  res.json({ chave: req.params.chave, ...r });
});

module.exports = { router, REL };
