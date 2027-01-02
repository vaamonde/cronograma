// Gerador de alertas das aulas. Cada problema tem uma chave: aparece uma vez, some quando é resolvido
// e volta (como não lido) se acontecer de novo. Roda sozinho, no máximo a cada 5 minutos por unidade.
const { q, um } = require('../db');
const L = require('./aulas');
const { diasUc } = require('./previsao');
const { carga } = require('./carga-docente');
const { calcularTurma } = require('./frequencia');
const { hojeLocal } = require('./data');
const parametros = require('./parametros');
const { faltasSeguidas, gruposDosAlunos } = require('./frequencia');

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

  const par = await parametros.todos(un);
  const jc = par.alerta_conflitos_dias, jd = par.alerta_sem_docente_dias;
  // Conflitos nos próximos N dias (Configurações)
  const prox = await q(`SELECT a.* FROM aulas a WHERE a.unidade_id=? AND a.turma_id IN (?) AND a.data BETWEEN ? AND ? AND a.status<>'Cancelada'`, [un, ids, h0, L.somar(h0, jc)]);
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
    if (tipo.startsWith('conf-')) add({ chave, tipo: 'conflito', nivel: 'danger', titulo: `Conflito: ${NOME[g.tipo]}`, texto: `Turma ${cod.get(g.turma)}: ${plural(g.n, 'aula com', 'aulas com')} ${NOME[g.tipo]} nos próximos ${jc} dias (a primeira em ${br(g.primeira)}).`, rota });
    else if (tipo === 'ferias') add({ chave, tipo: 'conflito', nivel: 'danger', titulo: 'Aula em período de férias do docente', texto: `${nomes.get(g.docente) || 'Docente'}: ${plural(g.n, 'aula cai', 'aulas caem')} em férias aprovadas (a primeira em ${br(g.primeira)}).`, rota: 'aulas/agenda', docente_id: g.docente });
    else if (tipo === 'escala') add({ chave, tipo: 'escala', nivel: 'warning', titulo: 'Aulas fora da escala (banco de horas)', texto: `${nomes.get(g.docente) || 'Docente'}: ${plural(g.n, 'aula fora', 'aulas fora')} da escala nos próximos ${jc} dias (a primeira em ${br(g.primeira)}).`, rota: 'aulas/agenda', docente_id: g.docente });
    else if (tipo === 'calendario') add({ chave, tipo: 'calendario', nivel: 'warning', titulo: 'Aulas em dia sem aula', texto: `Turma ${cod.get(g.turma)}: ${plural(g.n, 'aula está', 'aulas estão')} em feriado, emenda ou dia fora da turma (a primeira em ${br(g.primeira)}). Use "Ajustar ao calendário".`, rota });
    else add({ chave, tipo: 'capacidade', nivel: 'warning', titulo: 'Sala menor que a turma', texto: `Turma ${cod.get(g.turma)}: ${plural(g.n, 'aula', 'aulas')} em sala com capacidade menor que o número de alunos. Considere dividir a turma em A e B.`, rota });
  }

  // Sem docente ou sala nos próximos N dias (Configurações)
  for (const [col, chave, titulo, nivel] of [['docente_id IS NULL', 'semdoc', 'Aulas sem docente', 'warning'], ["modalidade='Presencial' AND sala_id IS NULL", 'semsala', 'Aulas sem sala', 'info']]) {
    const r = await q(`SELECT turma_id, COUNT(*) n, MIN(data) primeira FROM aulas WHERE unidade_id=? AND turma_id IN (?) AND data BETWEEN ? AND ? AND status='Planejada' AND tipo='Aula' AND ${col} GROUP BY turma_id`, [un, ids, h0, L.somar(h0, jd)]);
    r.forEach((x) => add({ chave: `${chave}:${x.turma_id}`, tipo: 'planejamento', nivel, titulo, texto: `Turma ${cod.get(x.turma_id)}: ${plural(Number(x.n), 'aula', 'aulas')} nos próximos ${jd} dias ${chave === 'semdoc' ? 'sem docente' : 'presenciais sem sala'} (a primeira em ${br(x.primeira)}).`, rota: `aulas/${x.turma_id}` }));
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
  const agg = await q(`SELECT a.turma_id, COALESCE(k.uc_id, a.uc_id) uc_id, COUNT(DISTINCT a.data) lanc, COUNT(DISTINCT CASE WHEN a.status='Executada' THEN a.data END) exec, MAX(a.data) fim
    FROM aulas a LEFT JOIN conteudos k ON k.id=a.conteudo_id WHERE a.unidade_id=? AND a.turma_id IN (?) AND a.status<>'Cancelada' AND a.conta_dia=1 AND COALESCE(k.uc_id, a.uc_id) IS NOT NULL GROUP BY a.turma_id, COALESCE(k.uc_id, a.uc_id)`, [un, ids]);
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

// Docência: carga 70/30, formações com validade, exigência do MEC, chamadas pendentes e faltas perto do limite
async function candidatosDocencia(un) {
  const out = [];
  const add = (c) => out.push({ rota: null, modulo: 'aulas', ...c });
  const hoje = hojeLocal();
  // 70/30: média das duas próximas semanas (só o docente e a coordenação enxergam)
  for (const d of await carga(un, { semanas: 2 })) {
    if (d.ch_semanal === null || d.media_pct === null) continue;
    if (['Acima da meta', 'Sobrecarga'].includes(d.situacao)) {
      add({ chave: `carga:${d.id}`, tipo: 'carga', nivel: d.situacao === 'Sobrecarga' ? 'warning' : 'info', docente_id: d.id, rota: 'relatorios/carga',
        titulo: d.situacao === 'Sobrecarga' ? 'Carga de aulas acima de 100%' : 'Pouco tempo de planejamento (70/30)',
        texto: `${d.nome}: ${String(d.media_pct).replace('.', ',')}% da carga semanal em aula (meta ${d.meta}%). Falta tempo para fechar diário, lançar feedback e fazer os treinamentos PDE.` });
    } else if (d.situacao === 'Abaixo da meta') {
      add({ chave: `carga:${d.id}`, tipo: 'carga', nivel: 'warning', docente_id: d.id, rota: 'relatorios/carga', titulo: 'Carga enturmada abaixo da meta (70/30)',
        texto: `${d.nome}: só ${String(d.media_pct).replace('.', ',')}% da carga semanal está em aulas (meta ${d.meta}%). Há horas disponíveis para novas turmas ou planejamento.` });
    }
  }
  const jf = (await parametros.todos(un)).alerta_formacao_dias;
  // Treinamentos e certificações que vencem em até N dias ou já venceram (Configurações)
  const fo = await q(`SELECT fo.id, fo.funcionario_id, f.nome, fo.tipo, fo.titulo, fo.vence_em, DATEDIFF(fo.vence_em, ?) dias FROM funcionario_formacoes fo JOIN funcionarios f ON f.id=fo.funcionario_id
    JOIN funcionario_unidade u ON u.funcionario_id=f.id AND u.unidade_id=? WHERE f.ativo=1 AND fo.vence_em IS NOT NULL AND DATEDIFF(fo.vence_em, ?) <= ?`, [hoje, un, hoje, jf]);
  for (const x of fo) {
    add({ chave: `formacao:${x.id}`, tipo: 'formacao', nivel: x.dias < 0 ? 'danger' : 'warning', docente_id: x.funcionario_id, rota: `funcionarios/${x.funcionario_id}`,
      titulo: x.dias < 0 ? `${x.tipo} vencida` : `${x.tipo} vence em ${x.dias} dia(s)`, texto: `${x.nome}: ${x.titulo} ${x.dias < 0 ? `venceu em ${br(x.vence_em)}` : `vence em ${br(x.vence_em)}`}.` });
  }
  // Docente de curso técnico sem a formação de docência exigida pelo MEC (aviso suave)
  const mec = await q(`SELECT f.id, f.nome FROM funcionarios f JOIN funcionario_unidade u ON u.funcionario_id=f.id AND u.unidade_id=? WHERE f.ativo=1 AND f.perfil='Docente'
    AND (f.formacao_docencia IS NULL OR f.formacao_docencia='' OR f.formacao_docencia IN ('Não possui','Em andamento'))
    AND EXISTS (SELECT 1 FROM aulas a JOIN conteudos k ON k.id=a.conteudo_id JOIN ucs x ON x.id=k.uc_id JOIN cursos c ON c.id=x.curso_id WHERE (a.docente_id=f.id OR a.docente2_id=f.id) AND c.tipo LIKE '%Técnic%' AND a.data >= CURDATE() - INTERVAL 6 MONTH)`, [un]);
  for (const d of mec) add({ chave: `mec:${d.id}`, tipo: 'formacao', nivel: 'info', docente_id: d.id, rota: `funcionarios/${d.id}`, titulo: 'Formação de docência (MEC)',
    texto: `${d.nome} leciona em curso técnico e ainda não tem Licenciatura, Pedagogia ou Pós em Docência do Ensino Técnico registrada (exigência do MEC a partir de 2030).` });
  // Chamadas pendentes: aulas executadas de UC com controle de frequência, sem chamada, há mais de 1 dia
  const pend = await q(`SELECT a.doc_id docente_id, f.nome, COUNT(*) n, MIN(a.data) primeira FROM aulas_docente a JOIN conteudos k ON k.id=a.conteudo_id JOIN ucs x ON x.id=k.uc_id JOIN funcionarios f ON f.id=a.doc_id
    WHERE a.unidade_id=? AND a.status='Executada' AND a.chamada_em IS NULL AND x.controla_frequencia=1 AND a.data < ? GROUP BY a.doc_id, f.nome`, [un, hoje]);
  for (const x of pend) add({ chave: `chamada:${x.docente_id}`, tipo: 'frequencia', nivel: 'warning', docente_id: x.docente_id, rota: 'aulas/agenda', titulo: 'Chamada pendente',
    texto: `${x.nome}: ${plural(Number(x.n), 'aula executada sem chamada', 'aulas executadas sem chamada')} (a primeira em ${br(x.primeira)}). Registre as faltas para o controle de frequência.` });
  // Docente principal / responsável da UC: avisa quando todas as aulas lançadas da UC já foram executadas (hora de fechar a UC; no Projeto Integrador, também a Saída Intermediária)
  const fechar = await q(`SELECT tud.turma_id, tud.docente_id, f.nome, t.codigo, x.id uc_id, x.numero, x.nome uc_nome, x.tipo, c.acronimo,
      COUNT(*) total, SUM(a.status='Executada') feitas
    FROM turma_uc_docentes tud JOIN turmas t ON t.id=tud.turma_id AND t.unidade_id=? JOIN cursos c ON c.id=t.curso_id JOIN ucs x ON x.id=tud.uc_id JOIN funcionarios f ON f.id=tud.docente_id
    JOIN conteudos k ON k.uc_id=x.id JOIN aulas a ON a.conteudo_id=k.id AND a.turma_id=t.id AND a.status<>'Cancelada'
    WHERE tud.docente_id IS NOT NULL AND t.situacao NOT IN (${ENCERRADAS.map(() => '?').join(',')}) GROUP BY tud.turma_id, tud.docente_id, f.nome, t.codigo, x.id, x.numero, x.nome, x.tipo, c.acronimo HAVING total > 0 AND total = feitas`, [un, ...ENCERRADAS]);
  for (const x of fechar) add({ chave: `fechar-uc:${x.turma_id}:${x.uc_id}`, tipo: 'planejamento', nivel: 'info', docente_id: x.docente_id, rota: `turmas/${x.turma_id}`,
    titulo: /integrador/i.test(`${x.tipo} ${x.uc_nome}`) ? 'Fechar o Projeto Integrador e a saída intermediária' : 'Fechar a UC',
    texto: `${x.nome}: todas as aulas de ${x.acronimo}-${x.numero} (${x.uc_nome}) da turma ${x.codigo} foram executadas. Como ${/integrador/i.test(`${x.tipo} ${x.uc_nome}`) ? 'docente responsável' : 'docente principal'}, faça o fechamento da UC${/integrador/i.test(`${x.tipo} ${x.uc_nome}`) ? ' e da saída intermediária' : ''}.` });
  // Faltas por UC perto do limite (ou acima dele)
  const turmas = await q(`SELECT id, codigo FROM turmas WHERE unidade_id=? AND situacao NOT IN (${ENCERRADAS.map(() => '?').join(',')})`, [un, ...ENCERRADAS]);
  for (const t of turmas) {
    const r = await calcularTurma(t.id, un);
    if (!r) continue;
    for (const al of r.alunos.filter((x) => x.situacao === 'Ativo')) {
      for (const uc of r.ucs.filter((x) => x.controla)) {
        const f = al.ucs[uc.id];
        if (!f || !['Atenção', 'Excedeu o limite'].includes(f.status)) continue;
        add({ chave: `faltas:${al.id}:${uc.id}`, tipo: 'frequencia', nivel: f.status === 'Atenção' ? 'warning' : 'danger', docente_id: uc.docente_ref, rota: `alunos/${t.id}/${al.id}`,
          titulo: f.status === 'Atenção' ? 'Aluno perto do limite de faltas' : 'Aluno acima do limite de faltas',
          texto: `${t.codigo} · ${al.nome}: ${String(f.faltas_h).replace('.', ',')}h de falta na UC ${uc.numero} (limite ${String(f.limite_h).replace('.', ',')}h).` });
      }
    }
  }
  return out;
}

// Contratos PJ/PF: contrato perto do fim e aulas fora do período contratado (a turma deve começar e terminar dentro do contrato)
async function candidatosContratos(un) {
  const out = [];
  const add = (c) => out.push({ rota: null, modulo: 'aulas', docente_id: null, ...c });
  const hoje = hojeLocal();
  const jct = (await parametros.todos(un)).alerta_contrato_dias;
  const fim = await q(`SELECT c.id, c.funcionario_id, f.nome, c.vinculo, c.fim, DATEDIFF(c.fim, ?) dias FROM contratos c JOIN funcionarios f ON f.id=c.funcionario_id
    JOIN funcionario_unidade u ON u.funcionario_id=f.id AND u.unidade_id=? WHERE f.ativo=1 AND c.vinculo<>'CLT' AND c.fim IS NOT NULL AND c.fim>=? AND DATEDIFF(c.fim, ?)<=?
    AND NOT EXISTS (SELECT 1 FROM contratos n WHERE n.funcionario_id=c.funcionario_id AND n.id<>c.id AND n.inicio<=DATE_ADD(c.fim, INTERVAL 1 DAY) AND (n.fim IS NULL OR n.fim>c.fim))`, [hoje, un, hoje, hoje, jct]);
  for (const x of fim) {
    add({ chave: `contrato-fim:${x.id}`, tipo: 'contrato', nivel: x.dias <= 15 ? 'warning' : 'info', rota: `funcionarios/${x.funcionario_id}`, titulo: `Contrato ${x.vinculo} termina em ${x.dias} dia(s)`,
      texto: `${x.nome}: o contrato ${x.vinculo} termina em ${br(x.fim)}. Confira as turmas dele: nenhuma aula pode passar dessa data.` });
  }
  const fora = await q(`SELECT a.docente_id, f.nome, a.turma_id, t.codigo, COUNT(*) n, MIN(a.data) primeira, MAX(a.data) ultima,
      (SELECT GROUP_CONCAT(CONCAT(x.vinculo, ' ', DATE_FORMAT(x.inicio,'%d/%m/%Y'), COALESCE(CONCAT(' a ', DATE_FORMAT(x.fim,'%d/%m/%Y')), '')) ORDER BY x.inicio SEPARATOR '; ') FROM contratos x WHERE x.funcionario_id=a.docente_id) contratos
    FROM aulas a JOIN funcionarios f ON f.id=a.docente_id JOIN turmas t ON t.id=a.turma_id
    WHERE a.unidade_id=? AND a.status<>'Cancelada' AND a.data>=? - INTERVAL 7 DAY
      AND EXISTS (SELECT 1 FROM contratos x WHERE x.funcionario_id=a.docente_id)
      AND NOT EXISTS (SELECT 1 FROM contratos x WHERE x.funcionario_id=a.docente_id AND x.inicio<=a.data AND (x.fim IS NULL OR x.fim>=a.data))
    GROUP BY a.docente_id, f.nome, a.turma_id, t.codigo`, [un, hoje]);
  for (const x of fora) {
    add({ chave: `contrato-fora:${x.docente_id}:${x.turma_id}`, tipo: 'contrato', nivel: 'danger', rota: `funcionarios/${x.docente_id}`, titulo: 'Aulas fora do período do contrato',
      texto: `Turma ${x.codigo}: ${plural(Number(x.n), 'aula de', 'aulas de')} ${x.nome} fora do contrato (de ${br(x.primeira)} a ${br(x.ultima)}). Contratos: ${x.contratos}. PJ/PF devem iniciar e terminar a turma dentro do contrato.` });
  }
  return out;
}

// Alunos: faltas seguidas (quantidade em Configurações)
async function candidatosAlunos(un) {
  const out = [];
  const limite = (await parametros.todos(un)).alerta_faltas_seguidas;
  const turmas = await q(`SELECT id, codigo FROM turmas WHERE unidade_id=? AND situacao NOT IN (${ENCERRADAS.map(() => '?').join(',')})`, [un, ...ENCERRADAS]);
  for (const t of turmas) {
    const alunos = await q(`SELECT id, nome, nome_social, situacao FROM alunos WHERE turma_id=? AND situacao<>'Fila de espera' ORDER BY nome`, [t.id]);
    if (!alunos.length) continue;
    const seg = await faltasSeguidas(t.id, alunos, gruposDosAlunos(alunos));
    const doc = (await um(`SELECT docente_id FROM aulas WHERE turma_id=? AND status='Executada' AND docente_id IS NOT NULL ORDER BY data DESC, id DESC LIMIT 1`, [t.id]))?.docente_id || null;
    for (const al of alunos) {
      const x = seg.get(al.id);
      if (!x || x.n < limite) continue;
      out.push({ chave: `faltas-seguidas:${al.id}`, modulo: 'aulas', tipo: 'frequencia', nivel: x.n >= limite * 2 ? 'danger' : 'warning', rota: `alunos/${t.id}`, docente_id: doc,
        titulo: 'Aluno com faltas seguidas', texto: `Turma ${t.codigo}: ${al.nome_social || al.nome} faltou ${plural(x.n, 'dia de aula seguido', 'dias de aula seguidos')} (desde ${br(x.desde)}). Entre em contato e registre a ocorrência.` });
    }
  }
  return out;
}

// Reservas de espaços e atividades externas
async function candidatosReservas(un) {
  const out = [];
  const add = (c) => out.push({ rota: null, docente_id: null, ...c });
  const hoje = hojeLocal();
  const resp = await q(`SELECT s.responsavel_id, COUNT(*) n, MIN(r.data) primeira FROM reservas r JOIN salas s ON s.id=r.sala_id
    WHERE r.unidade_id=? AND r.status='Solicitada' AND r.data>=? AND s.responsavel_id IS NOT NULL GROUP BY s.responsavel_id`, [un, hoje]);
  resp.forEach((x) => add({ chave: `reserva-resp:${x.responsavel_id}`, modulo: 'reservas-resp', tipo: 'reserva', nivel: 'warning', rota: 'reservas', docente_id: x.responsavel_id,
    titulo: 'Pedidos de uso de espaço para aprovar', texto: `${plural(Number(x.n), 'pedido aguarda', 'pedidos aguardam')} a sua aprovação como responsável pelo espaço (o mais próximo é de ${br(x.primeira)}).` }));
  const visto = await um(`SELECT COUNT(*) n, MIN(data) primeira FROM reservas WHERE unidade_id=? AND status='Aguardando visto' AND data>=?`, [un, hoje]);
  if (Number(visto.n)) add({ chave: 'reserva-visto', modulo: 'reservas', tipo: 'reserva', nivel: 'warning', rota: 'reservas', titulo: 'Reservas aguardando o visto da coordenação',
    texto: `${plural(Number(visto.n), 'pedido aguarda', 'pedidos aguardam')} o visto da coordenação (o mais próximo é de ${br(visto.primeira)}).` });
  // Atividade externa com menores de idade sem autorização, nos próximos 14 dias
  const ext = await q(`SELECT a.id, a.data, a.titulo, t.codigo,
      (SELECT COUNT(*) FROM alunos al WHERE al.turma_id=a.turma_id AND al.situacao='Ativo' AND al.data_nascimento IS NOT NULL AND TIMESTAMPDIFF(YEAR, al.data_nascimento, a.data) < 18
        AND NOT EXISTS (SELECT 1 FROM atividade_autorizacoes x WHERE x.aula_id=a.id AND x.aluno_id=al.id AND x.situacao='Autorizado')) pend
    FROM aulas a JOIN turmas t ON t.id=a.turma_id WHERE a.unidade_id=? AND a.tipo='Atividade externa' AND a.status<>'Cancelada' AND a.data BETWEEN ? AND DATE_ADD(?, INTERVAL 14 DAY)`, [un, hoje, hoje]);
  ext.filter((x) => Number(x.pend)).forEach((x) => add({ chave: `externa-autoriz:${x.id}`, modulo: 'aulas', tipo: 'atividade-externa', nivel: 'warning', rota: 'aulas/agenda',
    titulo: 'Atividade externa sem autorização de menores', texto: `Turma ${x.codigo}, ${br(x.data)} (${x.titulo || 'atividade externa'}): ${plural(Number(x.pend), 'aluno menor de idade sem autorização registrada', 'alunos menores de idade sem autorização registrada')}.` }));
  return out;
}

// Projetos: etapas atrasadas (para o orientador/líder), serviços do Lab Maker a analisar ou com entrega próxima (coordenação)
async function candidatosProjetos(un) {
  const out = [];
  const add = (c) => out.push({ rota: 'projetos', docente_id: null, ...c });
  const hoje = hojeLocal();
  const atr = await q(`SELECT p.id, p.titulo, COALESCE(p.orientador_id, p.lider_id) resp, COUNT(*) n, MIN(e.fim) desde FROM projeto_etapas e JOIN projetos p ON p.id=e.projeto_id
    WHERE p.unidade_id=? AND p.status IN ('Aprovado','Em andamento') AND e.status<>'Concluída' AND e.fim IS NOT NULL AND e.fim<? GROUP BY p.id, p.titulo, p.orientador_id, p.lider_id`, [un, hoje]);
  atr.forEach((x) => add({ chave: `projeto-etapa:${x.id}`, modulo: x.resp ? 'projetos-resp' : 'projetos', docente_id: x.resp, tipo: 'projeto', nivel: 'warning',
    titulo: 'Projeto com etapa atrasada', texto: `${x.titulo}: ${plural(Number(x.n), 'etapa passou', 'etapas passaram')} do prazo (a mais antiga venceu em ${br(x.desde)}).` }));
  const ana = await um("SELECT COUNT(*) n FROM projetos WHERE unidade_id=? AND tipo='Serviço Lab Maker' AND status='Proposta' AND COALESCE(viabilidade,'A analisar')='A analisar'", [un]);
  if (Number(ana.n)) add({ chave: 'projeto-viabilidade', modulo: 'projetos', tipo: 'projeto', nivel: 'info', titulo: 'Serviços do Lab Maker para analisar',
    texto: `${plural(Number(ana.n), 'solicitação aguarda', 'solicitações aguardam')} a análise de viabilidade.` });
  const ent = await q(`SELECT id, titulo, entrega_prevista FROM projetos WHERE unidade_id=? AND tipo='Serviço Lab Maker' AND status IN ('Aprovado','Em andamento') AND entrega_prevista IS NOT NULL
    AND entrega_prevista<=DATE_ADD(?, INTERVAL 7 DAY)`, [un, hoje]);
  ent.forEach((x) => add({ chave: `projeto-entrega:${x.id}`, modulo: 'projetos', tipo: 'projeto', nivel: x.entrega_prevista < hoje ? 'danger' : 'warning',
    titulo: x.entrega_prevista < hoje ? 'Serviço do Lab Maker com entrega atrasada' : 'Serviço do Lab Maker com entrega próxima', texto: `${x.titulo}: entrega prevista para ${br(x.entrega_prevista)}.` }));
  return out;
}

// Quadro de Avisos: cada aviso no ar vira um alerta para toda a equipe (some quando o aviso é encerrado ou expira)
async function candidatosAvisos(un) {
  const r = await q(`SELECT id, titulo, texto, importante FROM avisos a WHERE a.unidade_id=? AND a.encerrado_em IS NULL AND a.publicar_em <= NOW() AND (a.expirar_em IS NULL OR a.expirar_em > NOW())`, [un]);
  return r.map((x) => ({ chave: `aviso:${x.id}`, modulo: 'avisos', tipo: 'aviso', nivel: x.importante ? 'warning' : 'info', rota: 'avisos', docente_id: null,
    titulo: `Aviso: ${x.titulo}`.slice(0, 200), texto: String(x.texto).replace(/\s+/g, ' ').slice(0, 300) }));
}

// Banco de horas (v2.10): só a coordenação vê. docente_id fica nulo para o alerta nunca chegar ao próprio docente.
async function candidatosBancoHoras(un) {
  const D = require('./banco-horas-db');
  const B = require('./banco-horas');
  const { hojeLocal } = require('./data');
  const hoje = hojeLocal();
  const r = await D.regras(un);
  const out = [];
  const fh = (m) => B.hm(m);
  for (const f of await D.controlados(un)) {
    const escala = await D.escalaDe(f.id);
    const e = await D.saldoEstimado(un, f.id, hoje, escala);
    const rota = `bancohoras/${f.id}`;
    if (e.estimado_min <= -r.alertaNeg) out.push({ chave: `bh-neg:${f.id}`, modulo: 'bancohoras', tipo: 'banco-horas', nivel: 'warning', rota, docente_id: null, titulo: `Banco de horas negativo: ${f.nome}`, texto: `Saldo estimado de ${fh(e.estimado_min)} h. Planeje compensação ou cobertura de aulas.` });
    else if (e.estimado_min >= r.alertaPos) out.push({ chave: `bh-pos:${f.id}`, modulo: 'bancohoras', tipo: 'banco-horas', nivel: 'info', rota, docente_id: null, titulo: `Banco de horas alto: ${f.nome}`, texto: `Saldo estimado de ${fh(e.estimado_min)} h a compensar. Planeje as folgas com a agenda de aulas.` });
    const linhas = await q('SELECT * FROM bh_dias WHERE funcionario_id=? AND data BETWEEN ? AND ? AND abonado=0', [f.id, D.somaDias(hoje, -45), hoje]);
    const pend = linhas.filter((x) => B.situacaoDia(x.saldo_min, x, { credito: r.credito, debito: r.debito, aviso: r.aviso }).pendente).length;
    if (pend) out.push({ chave: `bh-just:${f.id}`, modulo: 'bancohoras', tipo: 'banco-horas', nivel: 'info', rota, docente_id: null, titulo: `Dias sem justificativa: ${f.nome}`, texto: `${pend} dia(s) com crédito acima de ${r.credito} min ou débito acima de ${r.debito} min sem motivo (a carta precisa dele).` });
  }
  const comp = await q(`SELECT c.id, c.funcionario_id, c.data, c.situacao, c.minutos, f.nome FROM bh_compensacoes c JOIN funcionarios f ON f.id=c.funcionario_id
    WHERE c.unidade_id=? AND c.situacao IN ('Solicitada','Autorizada') AND c.data>=? AND c.data<=DATE_ADD(?, INTERVAL 30 DAY)`, [un, hoje, hoje]);
  const { impacto } = require('../rotas/banco-horas');
  for (const c of comp) {
    const data = String(c.data).slice(0, 10), br = data.split('-').reverse().join('/');
    const imp = await impacto(un, c.funcionario_id, data);
    if (c.situacao === 'Solicitada') out.push({ chave: `bh-comp:${c.id}`, modulo: 'bancohoras', tipo: 'banco-horas', nivel: imp.aulas ? 'warning' : 'info', rota: 'bancohoras/compensacoes', docente_id: null,
      titulo: `Compensação pedida: ${c.nome} em ${br}`, texto: `${fh(c.minutos)} h.${imp.aulas ? ` Atenção: ${imp.aulas} aula(s) nesse dia (${imp.turmas.join(', ')}) precisam de remanejamento.` : ' Sem aulas nesse dia.'}` });
    else if (imp.aulas) out.push({ chave: `bh-conflito:${c.id}`, modulo: 'bancohoras', tipo: 'banco-horas', nivel: 'danger', rota: 'bancohoras/compensacoes', docente_id: null,
      titulo: `Compensação autorizada com aulas: ${c.nome} em ${br}`, texto: `${imp.aulas} aula(s) (${imp.turmas.join(', ')}) ainda estão com o docente nesse dia. Remaneje ou troque o docente.` });
  }
  return out;
}

// Bloqueio, desbloqueio, desativação e reativação de usuários nos últimos 30 dias: avisa os administradores e o coordenador direto da pessoa
async function candidatosAcesso(un) {
  const ev = await q(`SELECT e.id, e.acao, e.em, f.id fid, f.nome, f.coordenador_id, p.nome por FROM acesso_eventos e JOIN funcionarios f ON f.id=e.funcionario_id
    JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? LEFT JOIN funcionarios p ON p.id=e.feito_por WHERE e.em >= NOW() - INTERVAL 30 DAY`, [un]);
  const out = [];
  for (const e of ev) {
    const nivel = e.acao === 'Bloqueado' || e.acao === 'Desativado' ? 'warning' : 'info';
    const quando = new Date(e.em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const base = { tipo: 'acesso', nivel, rota: `funcionarios/${e.fid}`, pessoa_id: e.fid, titulo: `Usuário ${e.acao.toLowerCase()}: ${e.nome}`, texto: `${e.acao} por ${e.por || 'sistema'} em ${quando}.` };
    out.push({ ...base, chave: `acesso:${e.id}`, modulo: 'acesso', docente_id: null });
    if (e.coordenador_id) out.push({ ...base, chave: `acessoc:${e.id}`, modulo: 'acesso-coord', docente_id: e.coordenador_id });
  }
  return out;
}

async function gerar(unidadeId, conflitos) {
  const lista = [...await candidatosAulas(unidadeId, conflitos), ...await candidatosAlmox(unidadeId), ...await candidatosDocencia(unidadeId), ...await candidatosContratos(unidadeId), ...await candidatosReservas(unidadeId), ...await candidatosAlunos(unidadeId), ...await candidatosProjetos(unidadeId), ...await candidatosAvisos(unidadeId), ...await candidatosBancoHoras(unidadeId), ...await candidatosAcesso(unidadeId)];
  const atuais = new Map((await q('SELECT id, chave, resolvido FROM alertas WHERE unidade_id=?', [unidadeId])).map((x) => [x.chave, x]));
  // Sobre qual curso e qual pessoa é cada alerta (o acesso por área usa isso para mostrar cada alerta só a quem enxerga o curso/pessoa)
  const turmaCurso = new Map((await q('SELECT id, curso_id FROM turmas WHERE unidade_id=?', [unidadeId])).map((x) => [x.id, x.curso_id]));
  const compFunc = new Map((await q('SELECT id, funcionario_id FROM bh_compensacoes WHERE unidade_id=?', [unidadeId])).map((x) => [x.id, x.funcionario_id]));
  const derivar = (c) => {
    let curso = c.curso_id ?? null, pessoa = c.pessoa_id ?? null;
    const bh = /^bh-(neg|pos|just):(\d+)$/.exec(c.chave), bc = /^bh-(comp|conflito):(\d+)$/.exec(c.chave);
    if (bh) pessoa = Number(bh[2]); else if (bc) pessoa = compFunc.get(Number(bc[2])) ?? null;
    const r = /^(aulas|alunos|turmas)\/(\d+)/.exec(c.rota || ''), f = /^funcionarios\/(\d+)/.exec(c.rota || ''), k = /^cursos\/(\d+)/.exec(c.rota || '');
    if (curso === null && r) curso = turmaCurso.get(Number(r[2])) ?? null;
    if (curso === null && k) curso = Number(k[1]);
    if (pessoa === null && f) pessoa = Number(f[1]);
    return [curso, pessoa];
  };
  for (const c of lista) {
    const ex = atuais.get(c.chave);
    const [cursoId, pessoaId] = derivar(c);
    if (!ex) await q('INSERT INTO alertas (unidade_id, chave, tipo, nivel, titulo, texto, rota, docente_id, modulo, curso_id, pessoa_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [unidadeId, c.chave, c.tipo, c.nivel, c.titulo, c.texto.slice(0, 600), c.rota, c.docente_id, c.modulo, cursoId, pessoaId]);
    else {
      await q('UPDATE alertas SET nivel=?, titulo=?, texto=?, rota=?, docente_id=?, curso_id=?, pessoa_id=?, resolvido=0, resolvido_em=NULL WHERE id=?', [c.nivel, c.titulo, c.texto.slice(0, 600), c.rota, c.docente_id, cursoId, pessoaId, ex.id]);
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

// Faz a próxima consulta recalcular os alertas da unidade (usado quando acontece um evento, como bloquear um usuário)
function invalidar(unidadeId) { ultimaExecucao.delete(unidadeId); }

module.exports = { garantir, gerar, invalidar };
