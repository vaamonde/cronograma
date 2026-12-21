// Gerador de alertas das aulas. Cada problema tem uma chave: aparece uma vez, some quando é resolvido
// e volta (como não lido) se acontecer de novo. Roda sozinho, no máximo a cada 5 minutos por unidade.
const { q, um } = require('../db');
const L = require('./aulas');
const { diasUc } = require('./previsao');

const ENCERRADAS = ['Encerrada', 'Encerrado', 'Cancelada', 'Cancelado'];
const SAIDAS = ['Desistente', 'Cancelado', 'Transferido', 'Trancado'];
const br = (d) => String(d).split('-').reverse().join('/');
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
const ultimaExecucao = new Map(); // unidade -> { quando, promessa }
const INTERVALO = 5 * 60 * 1000;

async function candidatosAulas(un, conflitos) {
  const hoje = new Date(); const h0 = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
  const out = [];
  const add = (c) => out.push({ rota: null, docente_id: null, modulo: 'aulas', ...c });
  const turmas = await q(`SELECT t.id, t.codigo, t.periodo, t.horas_dia, t.data_inicio, t.situacao, t.curso_id, t.qtd_alunos_inicio, c.acronimo, c.arredondamento
    FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.unidade_id=? AND t.situacao NOT IN (${ENCERRADAS.map(() => '?').join(',')})`, [un, ...ENCERRADAS]);
  if (!turmas.length) return out;
  const cod = new Map(turmas.map((t) => [t.id, t.codigo]));
  const ids = turmas.map((t) => t.id);

  // Conflitos nos próximos 30 dias
  const prox = await q(`SELECT a.* FROM aulas a WHERE a.unidade_id=? AND a.turma_id IN (?) AND a.data BETWEEN ? AND ? AND a.status<>'Cancelada'`, [un, ids, h0, L.somar(h0, 30)]);
  const conf = await conflitos(un, prox);
  const grupos = new Map();
  const junta = (chave, a, extra = {}) => { const g = grupos.get(chave) || { n: 0, primeira: a.data, ...extra }; g.n++; if (a.data < g.primeira) g.primeira = a.data; grupos.set(chave, g); };
  const nomes = new Map((await q('SELECT id, nome FROM funcionarios WHERE id IN (?)', [[0, ...new Set(prox.map((a) => a.docente_id).filter(Boolean))]])).map((x) => [x.id, x.nome]));
  for (const a of prox) {
    const lista = conf.get(a.id) || [];
    for (const tipo of ['docente', 'sala', 'turma']) if (lista.some((c) => c.nivel === 'danger' && c.tipo === tipo)) junta(`conf-${tipo}:${a.turma_id}`, a, { turma: a.turma_id, tipo });
    if (lista.some((c) => c.nivel === 'danger' && c.tipo === 'escala') && a.docente_id) junta(`ferias:${a.docente_id}`, a, { docente: a.docente_id });
    if (lista.some((c) => c.nivel === 'warning' && c.tipo === 'escala') && a.docente_id) junta(`escala:${a.docente_id}`, a, { docente: a.docente_id });
    if (lista.some((c) => c.nivel === 'warning' && c.tipo === 'calendario')) junta(`calendario:${a.turma_id}`, a, { turma: a.turma_id });
    if (lista.some((c) => c.tipo === 'capacidade')) junta(`capacidade:${a.turma_id}`, a, { turma: a.turma_id });
  }
  const NOME = { docente: 'docente em duas turmas ao mesmo tempo', sala: 'sala ocupada por outra turma', turma: 'turma com dois lançamentos no mesmo dia' };
  for (const [chave, g] of grupos) {
    const [tipo, ref] = chave.split(':');
    const rota = g.turma ? `aulas/${g.turma}` : 'aulas/agenda';
    if (tipo.startsWith('conf-')) add({ chave, tipo: 'conflito', nivel: 'danger', titulo: `Conflito: ${NOME[g.tipo]}`, texto: `Turma ${cod.get(g.turma)}: ${plural(g.n, 'aula com', 'aulas com')} ${NOME[g.tipo]} nos próximos 30 dias (a primeira em ${br(g.primeira)}).`, rota });
    else if (tipo === 'ferias') add({ chave, tipo: 'conflito', nivel: 'danger', titulo: 'Aula em período de férias do docente', texto: `${nomes.get(g.docente) || 'Docente'}: ${plural(g.n, 'aula cai', 'aulas caem')} em férias aprovadas (a primeira em ${br(g.primeira)}).`, rota: 'aulas/agenda', docente_id: g.docente });
    else if (tipo === 'escala') add({ chave, tipo: 'escala', nivel: 'warning', titulo: 'Aulas fora da escala (banco de horas)', texto: `${nomes.get(g.docente) || 'Docente'}: ${plural(g.n, 'aula fora', 'aulas fora')} da escala nos próximos 30 dias (a primeira em ${br(g.primeira)}).`, rota: 'aulas/agenda', docente_id: g.docente });
    else if (tipo === 'calendario') add({ chave, tipo: 'calendario', nivel: 'warning', titulo: 'Aulas em dia sem aula', texto: `Turma ${cod.get(g.turma)}: ${plural(g.n, 'aula está', 'aulas estão')} em feriado, emenda ou dia fora da turma (a primeira em ${br(g.primeira)}). Use "Ajustar ao calendário".`, rota });
    else add({ chave, tipo: 'capacidade', nivel: 'warning', titulo: 'Sala menor que a turma', texto: `Turma ${cod.get(g.turma)}: ${plural(g.n, 'aula', 'aulas')} em sala com capacidade menor que o número de alunos. Considere dividir a turma em A e B.`, rota });
  }

  // Sem docente ou sala nos próximos 14 dias
  for (const [col, chave, titulo, nivel] of [['docente_id IS NULL', 'semdoc', 'Aulas sem docente', 'warning'], ["modalidade='Presencial' AND sala_id IS NULL", 'semsala', 'Aulas sem sala', 'info']]) {
    const r = await q(`SELECT turma_id, COUNT(*) n, MIN(data) primeira FROM aulas WHERE unidade_id=? AND turma_id IN (?) AND data BETWEEN ? AND ? AND status='Planejada' AND tipo='Aula' AND ${col} GROUP BY turma_id`, [un, ids, h0, L.somar(h0, 14)]);
    r.forEach((x) => add({ chave: `${chave}:${x.turma_id}`, tipo: 'planejamento', nivel, titulo, texto: `Turma ${cod.get(x.turma_id)}: ${plural(Number(x.n), 'aula', 'aulas')} nos próximos 14 dias ${chave === 'semdoc' ? 'sem docente' : 'presenciais sem sala'} (a primeira em ${br(x.primeira)}).`, rota: `aulas/${x.turma_id}` }));
  }

  // Aulas passadas ainda "Planejada": falta registrar executada ou cancelada
  const atraso = await q(`SELECT turma_id, docente_id, COUNT(*) n, MIN(data) primeira FROM aulas WHERE unidade_id=? AND turma_id IN (?) AND data<? AND status='Planejada' GROUP BY turma_id, docente_id`, [un, ids, h0]);
  const porTurma = new Map(), porDoc = new Map();
  for (const x of atraso) {
    const t = porTurma.get(x.turma_id) || { n: 0, primeira: x.primeira }; t.n += Number(x.n); if (x.primeira < t.primeira) t.primeira = x.primeira; porTurma.set(x.turma_id, t);
    if (x.docente_id) { const d = porDoc.get(x.docente_id) || { n: 0, primeira: x.primeira }; d.n += Number(x.n); if (x.primeira < d.primeira) d.primeira = x.primeira; porDoc.set(x.docente_id, d); }
  }
  porTurma.forEach((x, id) => add({ chave: `atraso:${id}`, tipo: 'registro', nivel: 'warning', titulo: 'Aulas passadas sem registro', texto: `Turma ${cod.get(id)}: ${plural(x.n, 'aula passada ainda está', 'aulas passadas ainda estão')} como Planejada (desde ${br(x.primeira)}). Marque como executada ou cancele.`, rota: `aulas/${id}` }));
  if (porDoc.size) {
    const dn = new Map((await q('SELECT id, nome FROM funcionarios WHERE id IN (?)', [[...porDoc.keys()]])).map((x) => [x.id, x.nome]));
    porDoc.forEach((x, id) => add({ chave: `atraso-doc:${id}`, tipo: 'registro', nivel: 'warning', titulo: 'Registre suas aulas', texto: `${dn.get(id) || 'Docente'}: ${plural(x.n, 'aula sua já passou', 'aulas suas já passaram')} e ${x.n === 1 ? 'continua' : 'continuam'} como Planejada (desde ${br(x.primeira)}).`, rota: 'aulas/agenda', docente_id: id }));
  }

  // UC atrasada: o período lançado acabou e não fechou a quantidade de aulas
  const cursos = new Map();
  const estrutura = async (cursoId) => {
    if (!cursos.has(cursoId)) {
      const ucs = await q('SELECT id, numero, ch FROM ucs WHERE curso_id=? ORDER BY numero', [cursoId]);
      const ks = await q('SELECT k.uc_id, k.ch FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=?', [cursoId]);
      cursos.set(cursoId, { ucs, ks });
    }
    return cursos.get(cursoId);
  };
  const agg = await q(`SELECT a.turma_id, k.uc_id, COUNT(DISTINCT a.data) lanc, COUNT(DISTINCT CASE WHEN a.status='Executada' THEN a.data END) exec, MAX(a.data) fim
    FROM aulas a JOIN conteudos k ON k.id=a.conteudo_id WHERE a.unidade_id=? AND a.turma_id IN (?) AND a.status<>'Cancelada' AND a.conta_dia=1 GROUP BY a.turma_id, k.uc_id`, [un, ids]);
  for (const t of turmas) {
    const e = await estrutura(t.curso_id);
    for (const x of agg.filter((y) => y.turma_id === t.id)) {
      const uc = e.ucs.find((u) => u.id === x.uc_id);
      if (!uc || x.fim >= h0) continue;
      const prev = diasUc(uc, e.ks.filter((k) => k.uc_id === uc.id), t, Number(t.horas_dia));
      if (Number(x.exec) < prev) add({ chave: `uc-atrasada:${t.id}:${uc.id}`, tipo: 'uc', nivel: 'warning', titulo: 'UC atrasada', texto: `Turma ${t.codigo}, ${t.acronimo}-${uc.numero}: o período lançado terminou em ${br(x.fim)} com ${x.exec} de ${prev} aulas executadas (faltam ${prev - x.exec}).`, rota: `aulas/${t.id}` });
    }
    const lanc = await um('SELECT COUNT(*) n FROM aulas WHERE turma_id=?', [t.id]);
    if (t.data_inicio && t.data_inicio <= h0 && !Number(lanc.n)) add({ chave: `sem-aulas:${t.id}`, tipo: 'planejamento', nivel: 'warning', titulo: 'Turma sem aulas lançadas', texto: `Turma ${t.codigo} iniciou em ${br(t.data_inicio)} e ainda não tem aulas lançadas.`, rota: `aulas/${t.id}` });
  }

  // Evasão alta
  const ev = await q(`SELECT t.id, t.codigo, t.qtd_alunos_inicio base, SUM(al.situacao IN (${SAIDAS.map(() => '?').join(',')})) saidas, SUM(al.situacao<>'Fila de espera') matric FROM turmas t JOIN alunos al ON al.turma_id=t.id WHERE t.id IN (?) GROUP BY t.id, t.codigo, t.qtd_alunos_inicio`, [...SAIDAS, ids]);
  ev.forEach((x) => {
    const base = Number(x.base) || Number(x.matric);
    const pct = base ? Math.round((Number(x.saidas) / base) * 100) : 0;
    if (pct >= 20) add({ chave: `evasao:${x.id}`, tipo: 'evasao', nivel: pct >= 30 ? 'danger' : 'warning', titulo: 'Evasão alta na turma', texto: `Turma ${x.codigo}: ${x.saidas} saída(s) em ${base} aluno(s) no início (${pct}% de evasão).`, rota: `alunos/${x.id}` });
  });
  return out;
}

// Inventário e estoque: chamados abertos, equipamentos fora do prazo, estoque baixo e solicitações pendentes
async function candidatosAlmox(un) {
  const out = [];
  const add = (c) => out.push({ rota: null, docente_id: null, ...c });
  const mats = await q(`SELECT m.id, m.nome, m.unidade_medida, m.estoque_minimo, COALESCE(SUM(s.quantidade),0) saldo FROM materiais m LEFT JOIN estoque_saldo s ON s.material_id=m.id
    WHERE m.unidade_id=? AND m.ativo=1 AND m.estoque_minimo>0 GROUP BY m.id HAVING saldo < m.estoque_minimo`, [un]);
  for (const m of mats) {
    const zero = Number(m.saldo) <= 0;
    add({ chave: `estoque:${m.id}`, modulo: 'estoque', tipo: 'estoque', nivel: zero ? 'danger' : 'warning', rota: 'estoque/comprar', titulo: zero ? 'Material zerado' : 'Estoque abaixo do mínimo',
      texto: `${m.nome}: ${Number(m.saldo)} ${m.unidade_medida} em estoque (mínimo ${Number(m.estoque_minimo)}). Inclua na lista de compras.` });
  }
  const ch = await q(`SELECT c.id, c.titulo, c.prioridade, c.status, DATEDIFF(CURDATE(), DATE(c.aberto_em)) dias, e.patrimonio, s.acronimo sala FROM chamados c LEFT JOIN equipamentos e ON e.id=c.equipamento_id
    LEFT JOIN salas s ON s.id=COALESCE(e.sala_id, c.sala_id) WHERE c.unidade_id=? AND c.status IN ('Aberto','Em atendimento')`, [un]);
  for (const c of ch) {
    add({ chave: `chamado:${c.id}`, modulo: 'inventario', tipo: 'chamado', nivel: c.prioridade === 'Urgente' ? 'danger' : c.prioridade === 'Alta' || c.dias >= 7 ? 'warning' : 'info', rota: 'inventario/chamados',
      titulo: `Chamado ${c.status === 'Aberto' ? 'aberto' : 'em atendimento'}${c.dias >= 7 ? ` há ${c.dias} dias` : ''}`, texto: `#${c.id} ${c.titulo}${c.sala ? ` (${c.sala})` : ''}${c.patrimonio ? `, patrimônio ${c.patrimonio}` : ''}. Prioridade ${c.prioridade}.` });
  }
  const sa = await q(`SELECT sa.id, sa.retorno_previsto, e.patrimonio, e.modelo FROM equipamento_saidas sa JOIN equipamentos e ON e.id=sa.equipamento_id
    WHERE e.unidade_id=? AND sa.voltou_em IS NULL AND sa.retorno_previsto < CURDATE()`, [un]);
  for (const x of sa) add({ chave: `saida:${x.id}`, modulo: 'inventario', tipo: 'equipamento', nivel: 'warning', rota: 'inventario', titulo: 'Equipamento fora do laboratório além do prazo', texto: `${x.modelo || 'Equipamento'}${x.patrimonio ? ` (patrimônio ${x.patrimonio})` : ''} deveria ter voltado em ${br(x.retorno_previsto)}.` });
  const pend = await um("SELECT COUNT(*) n FROM solicitacoes WHERE unidade_id=? AND status='Pendente'", [un]);
  if (Number(pend.n)) add({ chave: 'solicitacoes-pendentes', modulo: 'estoque', tipo: 'estoque', nivel: 'info', rota: 'estoque/solicitacoes', titulo: 'Solicitações de material pendentes', texto: `${plural(Number(pend.n), 'solicitação aguarda', 'solicitações aguardam')} resposta.` });
  return out;
}

async function gerar(unidadeId, conflitos) {
  const lista = [...await candidatosAulas(unidadeId, conflitos), ...await candidatosAlmox(unidadeId)];
  const atuais = new Map((await q('SELECT id, chave, resolvido FROM alertas WHERE unidade_id=?', [unidadeId])).map((x) => [x.chave, x]));
  for (const c of lista) {
    const ex = atuais.get(c.chave);
    if (!ex) await q('INSERT INTO alertas (unidade_id, chave, tipo, nivel, titulo, texto, rota, docente_id, modulo) VALUES (?,?,?,?,?,?,?,?,?)', [unidadeId, c.chave, c.tipo, c.nivel, c.titulo, c.texto.slice(0, 600), c.rota, c.docente_id, c.modulo]);
    else {
      await q('UPDATE alertas SET nivel=?, titulo=?, texto=?, rota=?, docente_id=?, resolvido=0, resolvido_em=NULL WHERE id=?', [c.nivel, c.titulo, c.texto.slice(0, 600), c.rota, c.docente_id, ex.id]);
      if (ex.resolvido) await q('DELETE FROM alerta_leitura WHERE alerta_id=? AND lido=1 AND fixado=0', [ex.id]); // voltou a acontecer: reaparece como não lido
    }
  }
  const vivas = lista.map((c) => c.chave);
  await q(`UPDATE alertas SET resolvido=1, resolvido_em=NOW() WHERE unidade_id=? AND resolvido=0 ${vivas.length ? 'AND chave NOT IN (?)' : ''}`, vivas.length ? [unidadeId, vivas] : [unidadeId]);
  await q('DELETE FROM alertas WHERE unidade_id=? AND resolvido=1 AND resolvido_em < NOW() - INTERVAL 60 DAY', [unidadeId]);
  return lista.length;
}

/** Atualiza os alertas da unidade se já passou o intervalo (ou se forçado). Chamadas simultâneas esperam a mesma execução. */
async function garantir(unidadeId, conflitos, forcar = false) {
  const e = ultimaExecucao.get(unidadeId);
  if (e?.promessa) return e.promessa;
  if (!forcar && e && Date.now() - e.quando < INTERVALO) return null;
  const promessa = gerar(unidadeId, conflitos).finally(() => ultimaExecucao.set(unidadeId, { quando: Date.now(), promessa: null }));
  ultimaExecucao.set(unidadeId, { quando: e?.quando || 0, promessa });
  return promessa;
}

module.exports = { garantir, gerar };
