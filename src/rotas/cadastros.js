// CRUD genérico: anos, unidades, feriados, salas e documentos
const router = require('express').Router();
const escopo = require('../lib/escopo');
const { q, um, transacao } = require('../db');
const { exigir, auditar, pode } = require('../auth');
const { Erro, validar, dataValida } = require('../lib/validacao');
const { resumoAno, detalheMes, intervalo, PERIODOS } = require('../lib/calendario');
const entidades = require('../entidades');
const { resolver } = require('../lib/listas');
const parametros = require('../lib/parametros');
const { sugestoes: sugestoesFeriados, GRUPO_NACIONAL } = require('../lib/feriados');

const GENERICOS = ['anos', 'unidades', 'feriados', 'salas', 'parceiros', 'documentos', 'feedbacks'];
const COM_UNIDADE_OPCIONAL = ['feriados', 'documentos', 'feedbacks']; // unidade_id NULL = todas as unidades

// Restringe os registros à unidade da sessão
function filtro(nome, u) {
  if (nome === 'salas' || nome === 'parceiros') return { sql: 'unidade_id=?', p: [u.unidade_id] };
  if (COM_UNIDADE_OPCIONAL.includes(nome)) return { sql: '(unidade_id IS NULL OR unidade_id=?)', p: [u.unidade_id] };
  if (nome === 'unidades' && !u.todas_unidades) return { sql: 'id=?', p: [u.unidade_id] };
  return { sql: '1=1', p: [] };
}
async function buscar(nome, id, u) {
  const f = filtro(nome, u);
  const r = await um(`SELECT * FROM ${entidades[nome].tabela} WHERE id=? AND ${f.sql}`, [Number(id) || 0, ...f.p]);
  if (!r) throw new Erro('Registro não encontrado.', 404);
  return r;
}
// Registro que vale para todas as unidades só é alterado por quem administra todas
function protegerGlobal(nome, registro, u) {
  if (COM_UNIDADE_OPCIONAL.includes(nome) && registro.unidade_id === null && !u.todas_unidades) {
    throw new Erro('Registro geral (todas as unidades): somente o administrador geral altera.', 403);
  }
}

const feriadosDoAno = (ano, unidade) => q(
  "SELECT * FROM feriados WHERE data BETWEEN ? AND ? AND (unidade_id IS NULL OR unidade_id=?) AND turma_id IS NULL AND tipo IN ('Feriado','Emenda','Recesso','Dia Abonado','Dispensa da unidade') ORDER BY data",
  [`${ano}-01-01`, `${ano}-12-31`, unidade]);

router.get('/anos/:ano/resumo', async (req, res) => {
  exigir(req.u, 'anos');
  const ano = Number(req.params.ano);
  if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) throw new Erro('Ano inválido.');
  const feriados = await feriadosDoAno(ano, req.u.unidade_id);
  res.json({ ano, meses: resumoAno(ano, feriados) });
});

// Quadro-resumo do mês: como chegou nos números (semana a semana) + alertas para coordenação, apoio e docentes
router.get('/anos/:ano/mes/:mes', async (req, res) => {
  exigir(req.u, 'anos');
  const ano = Number(req.params.ano), mes = Number(req.params.mes);
  if (!Number.isInteger(ano) || ano < 2000 || ano > 2100 || !Number.isInteger(mes) || mes < 1 || mes > 12) throw new Erro('Mês inválido.');
  const feriados = await feriadosDoAno(ano, req.u.unidade_id);
  const par = await parametros.todos(req.u.unidade_id);
  const d = detalheMes(ano, mes, feriados, { 'Manhã': par.horas_manha, 'Tarde': par.horas_tarde, 'Noite': par.horas_noite, 'Sábado': par.horas_sabado });
  const de = `${ano}-${String(mes).padStart(2, '0')}-01`, ate = `${ano}-${String(mes).padStart(2, '0')}-${String(d.totalDias).padStart(2, '0')}`;
  const equipe = (req.u.permissoes?.aulas || 0) >= 3 || pode(req.u, 'funcionarios', 2);
  d.equipe = equipe;
  // aulas lançadas em dia/período sem aula (não marcadas como exceção)
  if (d.dias.length && pode(req.u, 'aulas')) {
    const eA = escopo.porTurma(req.u, 'a.turma_id');
    const aulas = await q(`SELECT a.data, COALESCE(a.periodo, t.periodo) periodo, t.codigo FROM aulas a JOIN turmas t ON t.id=a.turma_id
      WHERE t.unidade_id=? AND a.data BETWEEN ? AND ? AND a.status='Planejada' AND a.excecao_calendario=0 ${equipe ? '' : 'AND (a.docente_id=? OR a.docente2_id=?)'}${eA.sql}`, [...(equipe ? [req.u.unidade_id, de, ate] : [req.u.unidade_id, de, ate, req.u.id, req.u.id]), ...eA.params]);
    const porData = new Map(d.dias.map((x) => [x.data, x.periodos]));
    const afetadas = aulas.filter((a) => (porData.get(a.data) || []).includes(a.periodo));
    if (afetadas.length) {
      const turmas = [...new Set(afetadas.map((a) => a.codigo))];
      d.alertas.unshift({ nivel: 'danger', texto: `${afetadas.length} aula(s) ${equipe ? '' : 'suas '}lançada(s) em dia sem aula (${turmas.slice(0, 6).join(', ')}${turmas.length > 6 ? '...' : ''}). ${pode(req.u, 'aulas', 3) ? 'Use "Ajustar calendário de todas as turmas" em Aulas.' : 'Fale com a coordenação.'}` });
    }
  }
  d.ferias = await q(`SELECT v.id, f.nome, v.inicio, v.fim, v.situacao FROM ferias v JOIN funcionarios f ON f.id=v.funcionario_id JOIN funcionario_unidade u ON u.funcionario_id=f.id AND u.unidade_id=?
    WHERE v.fim>=? AND v.inicio<=? AND v.situacao<>'Reprovada' ${equipe ? '' : 'AND v.funcionario_id=?'} ORDER BY v.inicio, f.nome`, equipe ? [req.u.unidade_id, de, ate] : [req.u.unidade_id, de, ate, req.u.id]);
  if (d.ferias.length) d.alertas.push({ nivel: 'info', texto: equipe ? `${new Set(d.ferias.map((x) => x.nome)).size} docente(s) com férias neste mês: confira as aulas desses dias.` : 'Você tem férias neste mês.' });
  res.json(d);
});

// Lançamento de um intervalo (férias, recesso...). Ignora datas que já têm o período lançado.
// Quantas aulas já lançadas (ainda planejadas) caem nos dias/períodos de feriados que acabaram de ser cadastrados
async function impactoFeriados(unidadeId, linhas) {
  const bloqueia = linhas.filter((l) => ['Feriado', 'Emenda', 'Recesso', 'Dia Abonado', 'Dispensa da unidade'].includes(l.tipo));
  if (!bloqueia.length) return { aulas: 0, turmas: [], codigos: [] };
  const datas = [...new Set(bloqueia.map((l) => l.data))];
  const aulas = await q(`SELECT a.id, a.data, a.periodo, a.turma_id, t.codigo FROM aulas a JOIN turmas t ON t.id=a.turma_id
    WHERE a.unidade_id=? AND a.data IN (?) AND a.status='Planejada' AND a.excecao_calendario=0`, [unidadeId, datas]);
  const afetadas = aulas.filter((a) => bloqueia.some((l) => l.data === a.data && (!l.turma_id || l.turma_id === a.turma_id)
    && (String(l.periodos || '').split(',').includes(a.periodo) || (new Date(`${a.data}T12:00:00Z`).getUTCDay() === 6 && String(l.periodos || '').split(',').includes('Sábado')))));
  const codigos = [...new Set(afetadas.map((a) => a.codigo))].sort();
  return { aulas: afetadas.length, turmas: codigos.length, codigos: codigos.slice(0, 12) };
}

router.post('/feriados/lote', async (req, res) => {
  exigir(req.u, 'feriados', 2);
  await calendarioDaGerencia(req.u, null);
  const b = req.body || {};
  const dados = validar(await resolver(entidades.feriados.campos.filter((c) => c.nome !== 'data'), req.u.unidade_id), b);
  if (!dataValida(b.inicio) || !dataValida(b.fim) || b.fim < b.inicio) throw new Erro('Informe um intervalo de datas válido.');
  if ((Date.parse(b.fim) - Date.parse(b.inicio)) / 86400000 > 366) throw new Erro('Intervalo máximo de um ano.');
  const unidade = b.geral && req.u.todas_unidades ? null : req.u.unidade_id;
  const periodos = dados.periodos.split(',');
  const dias = [1, 2, 3, 4, 5];
  if (periodos.includes('Sábado')) dias.push(6);
  let criados = 0, ignorados = 0;
  const novos = [];
  await transacao(async (tq) => {
    for (const data of intervalo(b.inicio, b.fim, dias)) {
      const sabado = new Date(data).getUTCDay() === 6;
      let livres = periodos.filter((p) => (p === 'Sábado') === sabado);
      const existentes = await tq('SELECT periodos FROM feriados WHERE data=? AND (unidade_id IS NULL OR unidade_id <=> ?) AND turma_id <=> ?', [data, unidade, dados.turma_id]);
      livres = livres.filter((p) => !existentes.some((e) => e.periodos.split(',').includes(p)));
      if (!livres.length) { ignorados++; continue; }
      await tq('INSERT INTO feriados SET ?', [{ ...dados, periodos: livres.join(','), data, unidade_id: unidade }]);
      novos.push({ data, tipo: dados.tipo, periodos: livres.join(','), turma_id: dados.turma_id });
      criados++;
    }
  });
  await auditar(req, 'lote', 'feriados', null);
  res.json({ criados, ignorados, afetadas: await impactoFeriados(req.u.unidade_id, novos) });
});

// Sugestão de feriados do ano (nacionais, móveis, estadual e municipal de SP): a unidade escolhe o que cadastrar
const NOMES_DIA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
async function sugestoesDoAno(ano, unidade) {
  const lista = sugestoesFeriados(ano);
  const existentes = await q("SELECT data, descricao FROM feriados WHERE data BETWEEN ? AND ? AND (unidade_id IS NULL OR unidade_id=?) AND turma_id IS NULL AND tipo IN ('Feriado','Emenda','Recesso','Dia Abonado','Dispensa da unidade')", [`${ano}-01-01`, `${ano}-12-31`, unidade]);
  const tipos = (await q("SELECT valor FROM listas_opcoes WHERE chave='tipo_feriado' AND (unidade_id IS NULL OR unidade_id=?)", [unidade])).map((x) => x.valor);
  return lista.map((s) => ({ ...s, tipo: tipos.includes(s.tipo) ? s.tipo : 'Feriado', dia_semana: NOMES_DIA[new Date(`${s.data}T12:00:00Z`).getUTCDay()],
    existente: existentes.find((x) => x.data === s.data)?.descricao ?? null }));
}
const anoDaRequisicao = (v) => { const ano = Number(v); if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) throw new Erro('Ano inválido.'); return ano; };

router.get('/feriados/sugestoes', async (req, res) => {
  exigir(req.u, 'feriados');
  const ano = anoDaRequisicao(req.query.ano);
  res.json({ ano, itens: await sugestoesDoAno(ano, req.u.unidade_id) });
});

// Vários dias de uma vez (ex.: período lançado sem querer): excluir ou alterar tipo, períodos, abrangência, descrição e horário
router.post('/feriados/acao-lote', async (req, res) => {
  const acao = req.body?.acao;
  if (!['excluir', 'alterar'].includes(acao)) throw new Erro('Escolha excluir ou alterar.');
  exigir(req.u, 'feriados', acao === 'excluir' ? 3 : 2);
  const ids = [...new Set((Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter(Boolean))];
  if (!ids.length) throw new Erro('Marque pelo menos um dia.');
  if (ids.length > 400) throw new Erro('Máximo de 400 dias por vez.');
  const regs = [];
  for (const id of ids) {
    const r = await buscar('feriados', id, req.u);
    protegerGlobal('feriados', r, req.u);
    await calendarioDaGerencia(req.u, r.turma_id);
    regs.push(r);
  }
  let mudaram = {};
  if (acao === 'alterar') {
    const b = req.body.campos || {};
    const permitidos = entidades.feriados.campos.filter((c) => ['tipo', 'descricao', 'periodos', 'aplica_a', 'hora_ini', 'hora_fim'].includes(c.nome) && b[c.nome] !== undefined && b[c.nome] !== '');
    if (!permitidos.length) throw new Erro('Informe pelo menos um campo para alterar.');
    const defs = (await resolver(permitidos, req.u.unidade_id)).map((c) => ({ ...c, obrig: false }));
    mudaram = validar(defs, b);
    if (mudaram.hora_ini && mudaram.hora_fim && mudaram.hora_fim <= mudaram.hora_ini) throw new Erro('O horário final precisa ser depois do inicial.');
    if (mudaram.periodos !== undefined) { // não deixa dois lançamentos com o mesmo período no mesmo dia
      for (const r of regs) {
        const outros = await q('SELECT periodos FROM feriados WHERE data=? AND id NOT IN (?) AND (unidade_id IS NULL OR ? IS NULL OR unidade_id=?) AND turma_id <=> ?', [r.data, ids, r.unidade_id, r.unidade_id, r.turma_id]);
        const usados = new Set(outros.flatMap((o) => o.periodos.split(',')));
        if (mudaram.periodos.split(',').some((x) => usados.has(x))) throw new Erro(`Já existe outro lançamento em ${String(r.data).split('-').reverse().join('/')} para esse período.`, 409);
      }
    }
  }
  await transacao(async (tq) => {
    for (const r of regs) {
      if (acao === 'excluir') await tq('DELETE FROM feriados WHERE id=?', [r.id]);
      else await tq('UPDATE feriados SET ? WHERE id=?', [mudaram, r.id]);
    }
  });
  await auditar(req, acao === 'excluir' ? 'excluir' : 'alterar', 'feriados', null);
  res.json({ afetados: regs.length, ...(acao === 'alterar' ? { afetadas: await impactoFeriados(req.u.unidade_id, regs.map((r) => ({ ...r, ...mudaram, data: String(r.data).slice(0, 10) }))) } : {}) });
});
router.post('/feriados/sugestoes', async (req, res) => {
  exigir(req.u, 'feriados', 2);
  await calendarioDaGerencia(req.u, null);
  const ano = anoDaRequisicao(req.body?.ano);
  const ids = new Set(Array.isArray(req.body?.ids) ? req.body.ids.map(String) : []);
  if (!ids.size) throw new Erro('Marque ao menos um feriado.');
  const escolhidos = (await sugestoesDoAno(ano, req.u.unidade_id)).filter((s) => ids.has(s.id));
  let criados = 0, ignorados = 0;
  const novos = [];
  await transacao(async (tq) => {
    for (const s of escolhidos) {
      if (s.existente) { ignorados++; continue; }
      // Feriados nacionais podem valer para todas as unidades (somente administrador geral)
      const unidade = req.body.geral && req.u.todas_unidades && s.grupo === GRUPO_NACIONAL ? null : req.u.unidade_id;
      await tq('INSERT INTO feriados SET ?', [{ data: s.data, tipo: s.tipo, descricao: s.descricao, periodos: s.periodos, unidade_id: unidade }]);
      novos.push({ data: s.data, tipo: s.tipo, periodos: s.periodos, turma_id: null });
      criados++;
    }
  });
  await auditar(req, 'lote', 'feriados', null);
  res.json({ criados, ignorados, afetadas: await impactoFeriados(req.u.unidade_id, novos) });
});

router.param('cadastro', (req, res, next, nome) => (GENERICOS.includes(nome) ? next() : next('router')));

router.get('/:cadastro', async (req, res) => {
  const nome = req.params.cadastro;
  // documentação é leitura livre para quem está logado
  if (nome !== 'documentos') exigir(req.u, nome);
  const f = filtro(nome, req.u);
  let sql = f.sql; const p = [...f.p];
  if (nome === 'feriados' && /^\d{4}$/.test(req.query.ano || '')) { sql += ' AND YEAR(data)=?'; p.push(Number(req.query.ano)); }
  res.json(await q(`SELECT * FROM ${entidades[nome].tabela} WHERE ${sql} ORDER BY ${entidades[nome].ordem}`, p));
});

async function preparar(nome, req, atual) {
  const e = entidades[nome];
  const dados = validar(await resolver(e.campos, req.u.unidade_id), req.body);
  if (nome === 'unidades') dados.acronimo = dados.acronimo.toUpperCase();
  if (nome === 'unidades' && !dados.ativo && (atual?.id === req.u.unidade_id || !req.u.unidade_id)) {
    throw new Erro('A unidade em uso precisa ficar ativa.');
  }
  if (nome === 'salas' || nome === 'parceiros') dados.unidade_id = req.u.unidade_id;
  if (COM_UNIDADE_OPCIONAL.includes(nome)) {
    dados.unidade_id = req.body?.geral && req.u.todas_unidades ? null : req.u.unidade_id;
  }
  if (nome === 'feriados') {
    if (dados.hora_ini && dados.hora_fim && dados.hora_fim <= dados.hora_ini) throw new Erro('O horário final precisa ser depois do inicial.');
    const outros = await q('SELECT periodos FROM feriados WHERE data=? AND id<>? AND (unidade_id IS NULL OR ? IS NULL OR unidade_id=?) AND turma_id <=> ?',
      [dados.data, atual?.id || 0, dados.unidade_id, dados.unidade_id, dados.turma_id]);
    const usados = new Set(outros.flatMap((o) => o.periodos.split(',')));
    const repetidos = PERIODOS.filter((x) => usados.has(x) && dados.periodos.split(',').includes(x));
    if (repetidos.length) throw new Erro(`Já existe lançamento nesta data para: ${repetidos.join(', ')}.`, 409);
  }
  return dados;
}

// Com acesso por área ligado, o calendário da unidade (feriados, recessos, dias abonados) é da Gerência/administração; quem é restrito só lança evento de turma própria
async function calendarioDaGerencia(u, turmaId) {
  if (!u.escopo?.ativo) return;
  if (!turmaId) throw new Erro('O calendário da unidade é decidido pela Gerência. Você pode lançar sem aula apenas para uma turma sua.', 403);
  await escopo.exigirTurma(u, { id: turmaId }, Erro);
}

router.post('/:cadastro', async (req, res) => {
  const nome = req.params.cadastro;
  exigir(req.u, nome, 2);
  if (nome === 'unidades' && !req.u.todas_unidades) throw new Erro('Somente o administrador geral cria unidades.', 403);
  const dadosNovos = await preparar(nome, req);
  if (nome === 'feriados') await calendarioDaGerencia(req.u, dadosNovos.turma_id);
  const r = await q(`INSERT INTO ${entidades[nome].tabela} SET ?`, [dadosNovos]);
  // Primeira unidade: a sessão do administrador passa a usá-la
  if (nome === 'unidades' && !req.u.unidade_id) {
    await q('UPDATE sessoes SET unidade_id=? WHERE token_hash=?', [r.insertId, req.u.token_hash]);
    req.u.unidade_id = r.insertId;
  }
  await auditar(req, 'incluir', nome, r.insertId);
  res.status(201).json({ id: r.insertId, ...(nome === 'feriados' ? { afetadas: await impactoFeriados(req.u.unidade_id, [dadosNovos]) } : {}) });
});

router.put('/:cadastro/:id', async (req, res) => {
  const nome = req.params.cadastro;
  exigir(req.u, nome, 2);
  const atual = await buscar(nome, req.params.id, req.u);
  protegerGlobal(nome, atual, req.u);
  const dadosAlt = await preparar(nome, req, atual);
  if (nome === 'feriados') { await calendarioDaGerencia(req.u, atual.turma_id); await calendarioDaGerencia(req.u, dadosAlt.turma_id); }
  await q(`UPDATE ${entidades[nome].tabela} SET ? WHERE id=?`, [dadosAlt, atual.id]);
  await auditar(req, 'alterar', nome, atual.id);
  res.json({ id: atual.id, ...(nome === 'feriados' ? { afetadas: await impactoFeriados(req.u.unidade_id, [dadosAlt]) } : {}) });
});

router.delete('/:cadastro/:id', async (req, res) => {
  const nome = req.params.cadastro;
  exigir(req.u, nome, 3);
  const atual = await buscar(nome, req.params.id, req.u);
  protegerGlobal(nome, atual, req.u);
  if (nome === 'feriados') await calendarioDaGerencia(req.u, atual.turma_id);
  if (nome === 'unidades' && (!req.u.todas_unidades || atual.id === req.u.unidade_id)) {
    throw new Erro('Não é possível excluir esta unidade.', 403);
  }
  await q(`DELETE FROM ${entidades[nome].tabela} WHERE id=?`, [atual.id]);
  if (nome === 'salas') await require('./salas').limparArquivos(atual.id);
  await auditar(req, 'excluir', nome, atual.id);
  res.json({ ok: true });
});

module.exports = router;
