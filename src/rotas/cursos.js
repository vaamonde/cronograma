// Cursos, saídas intermediárias, unidades curriculares, conteúdos e indicadores (PO/PC)
const router = require('express').Router();
const escopo = require('../lib/escopo');
const { q, um, transacao } = require('../db');
const { exigir, pode, auditar } = require('../auth');
const { Erro, validar } = require('../lib/validacao');
const { listar, sequenciar, textoSequencia } = require('../lib/sequencia');
const { calcularUc, normalizarCorrequisito, formatarCorrequisito, dec, horas } = require('../lib/carga');
const E = require('../entidades');
const { resolver } = require('../lib/listas');

const sem = (campos, ...nomes) => campos.filter((c) => !nomes.includes(c.nome));
const fk = (v) => (Number(v) > 0 ? Number(v) : null);

// ---------- acesso por unidade ----------
async function cursoDe(id, u, run = q) {
  const c = (await run('SELECT * FROM cursos WHERE id=? AND unidade_id=?', [Number(id) || 0, u.unidade_id]))[0];
  if (!c) throw new Erro('Curso não encontrado.', 404);
  return escopo.exigirCurso(u, c, Erro);
}
const CAMINHO = {
  saidas_intermediarias: 'JOIN cursos c ON c.id=x.curso_id',
  ucs: 'JOIN cursos c ON c.id=x.curso_id',
  conteudos: 'JOIN ucs p ON p.id=x.uc_id JOIN cursos c ON c.id=p.curso_id',
  indicadores: 'JOIN ucs p ON p.id=x.uc_id JOIN cursos c ON c.id=p.curso_id',
};
async function registro(tabela, id, u) {
  const r = await um(`SELECT x.*, c.id AS _curso FROM ${tabela} x ${CAMINHO[tabela]} WHERE x.id=? AND c.unidade_id=?`, [Number(id) || 0, u.unidade_id]);
  if (!r) throw new Erro('Registro não encontrado.', 404);
  await escopo.exigirCurso(u, { id: r._curso }, Erro);
  return r;
}

// Com acesso por área ligado, quem é restrito só cadastra curso numa das próprias áreas (senão perderia o acesso ao que acabou de criar)
function areaPermitida(u, area) {
  if (!u.escopo?.ativo) return;
  if (!area || !u.escopo.areas.includes(area)) throw new Erro('Escolha uma das suas áreas (centros de custo) para o curso.', 403);
}

// ---------- curso ----------
function prepararCurso(corpo, campos) {
  const d = validar(campos, corpo);
  d.acronimo = d.acronimo.toUpperCase();
  d.ch_ead = d.ch_ead ?? 0;
  if (d.ch_ead > d.ch_total) throw new Erro('A carga horária EAD não pode passar da total.');
  if (d.ch_presencial === null) d.ch_presencial = horas(dec(d.ch_total) - dec(d.ch_ead));
  if (dec(d.ch_presencial) + dec(d.ch_ead) !== dec(d.ch_total)) {
    throw new Erro(`Presencial (${d.ch_presencial}h) + EAD (${d.ch_ead}h) deve ser igual à carga horária total (${d.ch_total}h).`);
  }
  if (d.formato_oferta === 'Presencial' && d.ch_ead > 0) throw new Erro('Formato Presencial não tem EAD; use Híbrido.');
  return d;
}

router.get('/cursos', async (req, res) => {
  exigir(req.u, 'cursos');
  const esc = escopo.cursos(req.u, 'c');
  res.json(await q(`SELECT c.*,
    (SELECT COUNT(*) FROM ucs WHERE curso_id=c.id) ucs_cadastradas,
    (SELECT COUNT(*) FROM ucs WHERE curso_id=c.id AND tipo='Projeto Integrador') pi_cadastrados,
    (SELECT COUNT(*) FROM saidas_intermediarias WHERE curso_id=c.id) saidas_cadastradas,
    (SELECT COALESCE(SUM(ch),0) FROM ucs WHERE curso_id=c.id) ch_ucs
    FROM cursos c WHERE c.unidade_id=?${esc.sql} ORDER BY c.acronimo, c.versao`, [req.u.unidade_id, ...esc.params]));
});
router.post('/cursos', async (req, res) => {
  exigir(req.u, 'cursos', 2);
  const dados = prepararCurso(req.body, await resolver(E.cursos.campos, req.u.unidade_id));
  areaPermitida(req.u, dados.area);
  const r = await q('INSERT INTO cursos SET ?', [{ ...dados, unidade_id: req.u.unidade_id }]);
  await auditar(req, 'incluir', 'cursos', r.insertId);
  res.status(201).json({ id: r.insertId });
});
router.put('/cursos/:id', async (req, res) => {
  exigir(req.u, 'cursos', 2);
  const c = await cursoDe(req.params.id, req.u);
  const dados = prepararCurso(req.body, await resolver(E.cursos.campos, req.u.unidade_id));
  if (dados.area !== c.area) areaPermitida(req.u, dados.area);
  await q('UPDATE cursos SET ? WHERE id=?', [dados, c.id]);
  await auditar(req, 'alterar', 'cursos', c.id);
  res.json({ id: c.id });
});
router.delete('/cursos/:id', async (req, res) => {
  exigir(req.u, 'cursos', 3);
  const c = await cursoDe(req.params.id, req.u);
  const tur = await q('SELECT codigo FROM turmas WHERE curso_id=? ORDER BY codigo', [c.id]);
  if (tur.length) throw new Erro(`Não é possível excluir o curso ${c.acronimo}: ele tem ${tur.length} turma(s) (${tur.slice(0, 5).map((t) => t.codigo).join(', ')}${tur.length > 5 ? '…' : ''}). Exclua as turmas primeiro ou mude a situação do curso para Encerrado.`, 409);
  const pdfs = await q('SELECT arquivo FROM curso_arquivos WHERE curso_id=?', [c.id]);
  await q('DELETE FROM cursos WHERE id=?', [c.id]); // apaga junto UCs, conteúdos e indicadores
  for (const a of pdfs) await require('../lib/arquivos').apagar('cursos', a.arquivo); // só depois de excluir de fato
  await auditar(req, 'excluir', 'cursos', c.id);
  res.json({ ok: true });
});

// ---------- estrutura completa + conferências ----------
async function estrutura(curso, run = q) {
  const saidas = await run('SELECT * FROM saidas_intermediarias WHERE curso_id=? ORDER BY ordem', [curso.id]);
  const ucs = await run(`SELECT u.*, (SELECT CONCAT(c2.acronimo, '-', u2.numero) FROM ucs u2 JOIN cursos c2 ON c2.id=u2.curso_id WHERE u2.id=u.origem_uc_id) origem_chave FROM ucs u WHERE u.curso_id=? ORDER BY u.numero`, [curso.id]);
  const conteudos = await run(`SELECT x.* FROM conteudos x JOIN ucs p ON p.id=x.uc_id WHERE p.curso_id=? ORDER BY x.uc_id, x.numero`, [curso.id]);
  const cob = new Map((await run('SELECT a.conteudo_id, COUNT(*) n FROM afinidades a JOIN conteudos k ON k.id=a.conteudo_id JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=? GROUP BY a.conteudo_id', [curso.id])).map((x) => [x.conteudo_id, x.n]));
  for (const k of conteudos) k.cobertura = cob.get(k.id) ?? 0;
  const indicadores = await run(`SELECT x.* FROM indicadores x JOIN ucs p ON p.id=x.uc_id WHERE p.curso_id=? ORDER BY x.uc_id, x.numero`, [curso.id]);
  const avisos = [];
  const add = (nivel, texto) => avisos.push({ nivel, texto });
  const porUc = (lista, id) => lista.filter((x) => x.uc_id === id);

  sequenciar(ucs, new Map(ucs.map((u) => [u.id, Math.max(1, Math.round(Number(u.ch) / 4))]))).avisos.forEach((t) => add('warning', t));
  for (const uc of ucs) {
    const cont = porUc(conteudos, uc.id);
    uc.calculo = calcularUc(uc, cont, curso);
    uc.correquisito_texto = formatarCorrequisito(uc.correquisito);
    uc.sequencia_texto = textoSequencia(uc);
    uc.indicadores_cadastrados = porUc(indicadores, uc.id).length;
    const k = uc.calculo, nome = `UC ${uc.numero}`;
    if (k.situacao === 'Sem conteúdos' && uc.tipo === 'Competência') add('info', `${nome}: sem conteúdos cadastrados.`);
    if (k.situacao === 'Incompleto') add('danger', `${nome}: conteúdos somam ${k.soma_conteudos}h, abaixo das ${uc.ch}h do PC.`);
    if (k.situacao === 'Excedente') add('warning', `${nome}: conteúdos somam ${k.soma_conteudos}h, acima das ${uc.ch}h do PC.`);
    const tol = Number(curso.tolerancia_excesso);
    // Por UC as horas são exatas (o último dia fica parcial); a tolerância só vale para o arredondamento Por conteúdo
    const dica = curso.arredondamento === 'Por conteúdo' ? ' Use o arredondamento Automático (ou Por UC) para as horas correrem dentro da UC.' : '';
    if (k.modo_noturno === 'Por conteúdo' && k.excesso_noturno > tol) add('warning', `${nome}: no turno da noite sobram ${k.excesso_noturno}h além do PC (tolerância ${tol}h).${dica}`);
    if (k.modo_diurno === 'Por conteúdo' && k.excesso_diurno > tol) add('warning', `${nome}: no turno diurno sobram ${k.excesso_diurno}h além do PC (tolerância ${tol}h).${dica}`);
    if (!curso.livre && uc.qtd_indicadores !== null && uc.indicadores_cadastrados !== uc.qtd_indicadores) {
      add('info', `${nome}: ${uc.indicadores_cadastrados} indicador(es) cadastrado(s) de ${uc.qtd_indicadores} previsto(s).`);
    }
  }
  const soma = (lista, f) => horas(lista.reduce((s, x) => s + dec(f(x) ?? 0), 0));
  const chUcs = soma(ucs, (x) => x.ch);
  if (ucs.length && chUcs !== Number(curso.ch_total)) add('danger', `UCs somam ${chUcs}h; o curso tem ${curso.ch_total}h no PC.`);
  const eadUcs = soma(ucs, (x) => x.ch_ead);
  if (ucs.length && eadUcs !== Number(curso.ch_ead)) add('warning', `EAD nas UCs soma ${eadUcs}h; o curso prevê ${curso.ch_ead}h.`);
  const pis = ucs.filter((x) => x.tipo === 'Projeto Integrador').length;
  if (curso.qtd_ucs !== null && ucs.length !== curso.qtd_ucs) add('info', `${ucs.length} UC(s) cadastrada(s) de ${curso.qtd_ucs} prevista(s).`);
  if (!curso.livre && curso.qtd_pi !== null && pis !== curso.qtd_pi) add('info', `${pis} Projeto(s) Integrador(es) de ${curso.qtd_pi} previsto(s).`);
  if (!curso.livre && curso.qtd_saidas !== null && saidas.length !== curso.qtd_saidas) add('info', `${saidas.length} saída(s) intermediária(s) de ${curso.qtd_saidas} prevista(s).`);
  for (const s of saidas) {
    s.ucs = ucs.filter((x) => x.saida_id === s.id).map((x) => x.numero);
    s.ch_ucs = soma(ucs.filter((x) => x.saida_id === s.id), (x) => x.ch);
    if (s.ch_prevista !== null && s.ucs.length && s.ch_ucs !== Number(s.ch_prevista)) {
      add('warning', `Saída ${s.ordem}: UCs somam ${s.ch_ucs}h; o PC prevê ${s.ch_prevista}h.`);
    }
    if (!curso.livre && !s.ucs.length) add('info', `Saída ${s.ordem} (${s.nome}) ainda não tem UCs associadas.`);
  }
  const semApto = conteudos.filter((k) => k.cobertura === 0).length;
  if (semApto) add('info', `${semApto} conteúdo(s) sem nenhum docente com afinidade (veja Afinidades).`);
  return { curso, saidas, ucs, conteudos, indicadores, avisos };
}

router.get('/cursos/:id/estrutura', async (req, res) => {
  exigir(req.u, 'cursos');
  const r = await estrutura(await cursoDe(req.params.id, req.u));
  if (!pode(req.u, 'ucs')) { r.ucs = []; }
  if (!pode(req.u, 'conteudos')) r.conteudos = [];
  else r.docentes = await q(`SELECT f.id, f.nome FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1 AND f.perfil='Docente' ORDER BY f.nome`, [req.u.unidade_id]);
  if (!pode(req.u, 'indicadores')) r.indicadores = [];
  res.json(r);
});

// Pendências para o Painel
async function pendencias(unidadeId) {
  const cursos = await q("SELECT * FROM cursos WHERE unidade_id=? AND situacao<>'Encerrado' ORDER BY acronimo", [unidadeId]);
  const r = [];
  for (const c of cursos) {
    const n = (await estrutura(c)).avisos.filter((a) => a.nivel !== 'info').length;
    if (n) r.push({ curso: c, qtd: n });
  }
  return r;
}

// ---------- saídas intermediárias ----------
router.post('/cursos/:id/saidas', async (req, res) => {
  exigir(req.u, 'cursos', 2);
  const c = await cursoDe(req.params.id, req.u);
  const r = await q('INSERT INTO saidas_intermediarias SET ?', [{ ...validar(E.saidas.campos, req.body), curso_id: c.id }]);
  await auditar(req, 'incluir', 'saidas', r.insertId);
  res.status(201).json({ id: r.insertId });
});
router.put('/saidas/:id', async (req, res) => {
  exigir(req.u, 'cursos', 2);
  const s = await registro('saidas_intermediarias', req.params.id, req.u);
  await q('UPDATE saidas_intermediarias SET ? WHERE id=?', [validar(E.saidas.campos, req.body), s.id]);
  await auditar(req, 'alterar', 'saidas', s.id);
  res.json({ id: s.id });
});
router.delete('/saidas/:id', async (req, res) => {
  exigir(req.u, 'cursos', 3);
  const s = await registro('saidas_intermediarias', req.params.id, req.u);
  await q('DELETE FROM saidas_intermediarias WHERE id=?', [s.id]); // as UCs ficam sem saída
  await auditar(req, 'excluir', 'saidas', s.id);
  res.json({ ok: true });
});

// ---------- UCs ----------
async function prepararUc(corpo, cursoId, run = q) {
  const d = validar(E.ucs.campos, corpo);
  d.ch_ead = d.ch_ead ?? 0;
  if (d.ch_ead > d.ch) throw new Erro('A parte EAD não pode passar da carga horária da UC.');
  const corr = normalizarCorrequisito(d.correquisito, d.numero);
  if (corr === null) throw new Erro('Correquisito: informe nºs de UC como "1, 2 e 3", "1-4" ou "Nenhum" (sem citar a própria UC).');
  d.correquisito = corr;
  for (const [campo, rotulo] of [['apos_ucs', 'Desenvolver após'], ['concomitante_ucs', 'Em concomitância com']]) {
    const v = normalizarCorrequisito(d[campo], d.numero);
    if (v === null) throw new Erro(`${rotulo}: informe nºs de UC como "1, 2 e 3", "1-4" ou deixe vazio (sem citar a própria UC).`);
    d[campo] = v;
  }
  const igual = listar(d.apos_ucs).filter((n) => listar(d.concomitante_ucs).includes(n));
  if (igual.length) throw new Erro(`A UC ${igual[0]} não pode estar em "após" e em "concomitância" ao mesmo tempo. Escolha uma das duas.`);
  d.saida_id = fk(d.saida_id);
  if (d.saida_id && !(await run('SELECT id FROM saidas_intermediarias WHERE id=? AND curso_id=?', [d.saida_id, cursoId])).length) {
    throw new Erro('Saída intermediária de outro curso.');
  }
  return d;
}
router.post('/cursos/:id/ucs', async (req, res) => {
  exigir(req.u, 'ucs', 2);
  const c = await cursoDe(req.params.id, req.u);
  const r = await q('INSERT INTO ucs SET ?', [{ ...await prepararUc(req.body, c.id), curso_id: c.id }]);
  await auditar(req, 'incluir', 'ucs', r.insertId);
  res.status(201).json({ id: r.insertId });
});

// Reaproveitar uma UC de outro curso (ex.: curso livre que usa módulos de um curso técnico): copia a UC, os conteúdos escolhidos e as afinidades dos docentes
router.post('/cursos/:id/ucs/reaproveitar', async (req, res) => {
  exigir(req.u, 'ucs', 2);
  const destino = await cursoDe(req.params.id, req.u);
  const origem = (await q('SELECT u.*, c.acronimo curso_acronimo FROM ucs u JOIN cursos c ON c.id=u.curso_id WHERE u.id=? AND c.unidade_id=?', [Number(req.body?.uc_id) || 0, req.u.unidade_id]))[0];
  if (!origem) throw new Erro('UC de origem não encontrada nesta unidade.', 404);
  await escopo.exigirCurso(req.u, { id: origem.curso_id }, Erro);
  const todos = await q('SELECT * FROM conteudos WHERE uc_id=? ORDER BY numero', [origem.id]);
  const pedidos = Array.isArray(req.body?.conteudo_ids) ? req.body.conteudo_ids.map(Number).filter(Boolean) : [];
  const escolhidos = pedidos.length ? todos.filter((k) => pedidos.includes(k.id)) : todos;
  if (pedidos.length && escolhidos.length !== new Set(pedidos).size) throw new Erro('Conteúdo não pertence à UC de origem.');
  const completa = escolhidos.length === todos.length;
  const ch = escolhidos.length ? escolhidos.reduce((s, k) => s + dec(k.ch), 0) / 10 : Number(origem.ch);
  const numero = Number(req.body?.numero) > 0 ? Number(req.body.numero) : ((await um('SELECT COALESCE(MAX(numero),0)+1 n FROM ucs WHERE curso_id=?', [destino.id])).n);
  const nome = String(req.body?.nome || '').trim().slice(0, 400) || origem.nome;
  if ((await um('SELECT id FROM ucs WHERE curso_id=? AND numero=?', [destino.id, numero]))) throw new Erro(`O curso já tem a UC ${numero}. Informe outro número.`, 409);
  const novaId = await transacao(async (tq) => {
    const r = await tq('INSERT INTO ucs SET ?', [{ curso_id: destino.id, numero, nome, tipo: 'Competência', ch, ch_ead: completa ? origem.ch_ead : 0, correquisito: '', qtd_indicadores: null,
      controla_frequencia: origem.controla_frequencia, origem_uc_id: origem.id, perfil_docente: origem.perfil_docente, apresentacao: origem.apresentacao, habilidades: origem.habilidades,
      atitudes: origem.atitudes, bibliografia_basica: origem.bibliografia_basica, bibliografia_complementar: origem.bibliografia_complementar }]);
    let n = 0, afin = 0;
    for (const k of escolhidos) {
      const c = await tq('INSERT INTO conteudos SET ?', [{ uc_id: r.insertId, numero: ++n, nome: k.nome, ch: k.ch, docente_id: k.docente_id, descricao: k.descricao, observacoes: k.observacoes }]);
      const a = await tq('INSERT INTO afinidades (funcionario_id, conteudo_id, nivel) SELECT funcionario_id, ?, nivel FROM afinidades WHERE conteudo_id=?', [c.insertId, k.id]);
      afin += a.affectedRows;
    }
    return { id: r.insertId, conteudos: n, afinidades: afin };
  });
  await auditar(req, 'reaproveitar', 'ucs', novaId.id);
  res.status(201).json({ ...novaId, ch, origem: `${origem.curso_acronimo}-${origem.numero}` });
});
router.put('/ucs/:id', async (req, res) => {
  exigir(req.u, 'ucs', 2);
  const uc = await registro('ucs', req.params.id, req.u);
  await q('UPDATE ucs SET ? WHERE id=?', [await prepararUc(req.body, uc.curso_id), uc.id]);
  await auditar(req, 'alterar', 'ucs', uc.id);
  res.json({ id: uc.id });
});
router.delete('/ucs/:id', async (req, res) => {
  exigir(req.u, 'ucs', 3);
  const uc = await registro('ucs', req.params.id, req.u);
  await q('DELETE FROM ucs WHERE id=?', [uc.id]);
  await auditar(req, 'excluir', 'ucs', uc.id);
  res.json({ ok: true });
});

// ---------- conteúdos ----------
async function proximoNumero(tabela, ucId, run = q) {
  return (await run(`SELECT COALESCE(MAX(numero),0)+1 n FROM ${tabela} WHERE uc_id=?`, [ucId]))[0].n;
}
async function prepararConteudo(corpo, uc, unidadeId, run = q) {
  const d = validar(E.conteudos.campos, corpo);
  d.docente_id = fk(d.docente_id);
  if (d.docente_id && !(await run('SELECT 1 FROM funcionario_unidade WHERE funcionario_id=? AND unidade_id=?', [d.docente_id, unidadeId])).length) {
    throw new Erro('Docente não pertence a esta unidade.');
  }
  return d;
}
router.post('/ucs/:id/conteudos', async (req, res) => {
  exigir(req.u, 'conteudos', 2);
  const uc = await registro('ucs', req.params.id, req.u);
  const d = await prepararConteudo(req.body, uc, req.u.unidade_id);
  d.numero ??= await proximoNumero('conteudos', uc.id);
  const r = await q('INSERT INTO conteudos SET ?', [{ ...d, uc_id: uc.id }]);
  await auditar(req, 'incluir', 'conteudos', r.insertId);
  res.status(201).json({ id: r.insertId });
});
router.put('/conteudos/:id', async (req, res) => {
  exigir(req.u, 'conteudos', 2);
  const x = await registro('conteudos', req.params.id, req.u);
  const d = await prepararConteudo(req.body, x, req.u.unidade_id);
  d.numero ??= x.numero;
  await q('UPDATE conteudos SET ? WHERE id=?', [d, x.id]);
  await auditar(req, 'alterar', 'conteudos', x.id);
  res.json({ id: x.id });
});
router.delete('/conteudos/:id', async (req, res) => {
  exigir(req.u, 'conteudos', 3);
  const x = await registro('conteudos', req.params.id, req.u);
  await q('DELETE FROM conteudos WHERE id=?', [x.id]);
  await auditar(req, 'excluir', 'conteudos', x.id);
  res.json({ ok: true });
});

// ---------- indicadores ----------
async function prepararIndicador(corpo, ucId, run = q) {
  const d = validar(E.indicadores.campos, corpo);
  d.conteudo_id = fk(d.conteudo_id);
  if (d.conteudo_id && !(await run('SELECT 1 FROM conteudos WHERE id=? AND uc_id=?', [d.conteudo_id, ucId])).length) {
    throw new Erro('O conteúdo escolhido não pertence a esta UC.');
  }
  if (d.correlacao !== null) {
    const c = normalizarCorrequisito(d.correlacao, -1);
    if (c === null) throw new Erro('Correlação: use números como "1, 2, 3".');
    d.correlacao = c.replaceAll(',', ', ');
  }
  return d;
}
router.post('/ucs/:id/indicadores', async (req, res) => {
  exigir(req.u, 'indicadores', 2);
  const uc = await registro('ucs', req.params.id, req.u);
  const d = await prepararIndicador(req.body, uc.id);
  d.numero ??= await proximoNumero('indicadores', uc.id);
  const r = await q('INSERT INTO indicadores SET ?', [{ ...d, uc_id: uc.id }]);
  await auditar(req, 'incluir', 'indicadores', r.insertId);
  res.status(201).json({ id: r.insertId });
});
router.put('/indicadores/:id', async (req, res) => {
  exigir(req.u, 'indicadores', 2);
  const x = await registro('indicadores', req.params.id, req.u);
  const d = await prepararIndicador(req.body, x.uc_id);
  d.numero ??= x.numero;
  await q('UPDATE indicadores SET ? WHERE id=?', [d, x.id]);
  await auditar(req, 'alterar', 'indicadores', x.id);
  res.json({ id: x.id });
});
router.delete('/indicadores/:id', async (req, res) => {
  exigir(req.u, 'indicadores', 3);
  const x = await registro('indicadores', req.params.id, req.u);
  await q('DELETE FROM indicadores WHERE id=?', [x.id]);
  await auditar(req, 'excluir', 'indicadores', x.id);
  res.json({ ok: true });
});

// ---------- copiar o curso (estrutura completa) para outra unidade ----------
router.post('/cursos/:id/copiar', async (req, res) => {
  exigir(req.u, 'cursos', 2);
  if (!req.u.todas_unidades) throw new Erro('Somente o administrador geral copia cursos entre unidades.', 403);
  const c = await cursoDe(req.params.id, req.u);
  const destino = Number(req.body?.unidade_id);
  if (!destino || destino === c.unidade_id || !await um('SELECT id FROM unidades WHERE id=? AND ativo=1', [destino])) throw new Erro('Escolha outra unidade ativa.');
  if (await um('SELECT id FROM cursos WHERE unidade_id=? AND acronimo=? AND versao=?', [destino, c.acronimo, c.versao])) {
    throw new Erro('A unidade de destino já tem este curso nesta versão.', 409);
  }
  const novo = await transacao(async (tq) => {
    const { id, unidade_id, ...resto } = c;
    const idCurso = (await tq('INSERT INTO cursos SET ?', [{ ...resto, unidade_id: destino }])).insertId;
    const mapaSaida = new Map();
    for (const s of await tq('SELECT * FROM saidas_intermediarias WHERE curso_id=?', [c.id])) {
      const { id: sid, curso_id, ...r } = s;
      mapaSaida.set(sid, (await tq('INSERT INTO saidas_intermediarias SET ?', [{ ...r, curso_id: idCurso }])).insertId);
    }
    for (const uc of await tq('SELECT * FROM ucs WHERE curso_id=?', [c.id])) {
      const { id: uid, curso_id, saida_id, ...r } = uc;
      const novoUc = (await tq('INSERT INTO ucs SET ?', [{ ...r, curso_id: idCurso, saida_id: mapaSaida.get(saida_id) ?? null }])).insertId;
      const mapaCont = new Map();
      for (const k of await tq('SELECT * FROM conteudos WHERE uc_id=?', [uid])) {
        const { id: kid, uc_id, docente_id, ...kr } = k; // docente é da unidade de origem: não copia
        mapaCont.set(kid, (await tq('INSERT INTO conteudos SET ?', [{ ...kr, uc_id: novoUc }])).insertId);
      }
      for (const i of await tq('SELECT * FROM indicadores WHERE uc_id=?', [uid])) {
        const { id: iid, uc_id, conteudo_id, ...ir } = i;
        await tq('INSERT INTO indicadores SET ?', [{ ...ir, uc_id: novoUc, conteudo_id: mapaCont.get(conteudo_id) ?? null }]);
      }
    }
    return idCurso;
  });
  await auditar(req, 'copiar', 'cursos', novo);
  res.status(201).json({ id: novo });
});

// ---------- importação de PO/PC em JSON (gerado manualmente ou com apoio de IA) ----------
const FORMATO = 'cronograma-curso/1';
const SIMULACAO = Symbol('simulacao');
const lista = (v, rot, max) => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max) throw new Erro(`${rot}: esperado uma lista com até ${max} itens.`);
  if (v.some((x) => x === null || typeof x !== 'object' || Array.isArray(x))) throw new Erro(`${rot}: cada item deve ser um objeto.`);
  return v;
};
async function importar(corpo, u, simular) {
  if (!corpo || corpo.formato !== FORMATO) throw new Erro(`Arquivo inválido: o campo "formato" deve ser "${FORMATO}".`);
  const cursoDados = prepararCurso(corpo.curso || {}, await resolver(E.cursos.campos, u.unidade_id));
  const camposUc = sem(E.ucs.campos, 'saida_id');
  const camposCont = sem(E.conteudos.campos, 'docente_id');
  const camposInd = sem(E.indicadores.campos, 'conteudo_id');
  const resumo = { curso: '', saidas: 0, ucs: 0, conteudos: 0, indicadores: 0 };
  const saidasIn = lista(corpo.saidas, 'saidas', 50);
  const ucsIn = lista(corpo.ucs, 'ucs', 200);
  // valida tudo antes de gravar
  const saidasOk = saidasIn.map((s, i) => ({ ordem: s.ordem ?? i + 1, ...s })).map((s) => validar(E.saidas.campos, s));
  const ucsOk = ucsIn.map((x) => {
    const uc = validar(camposUc, x);
    uc.ch_ead = uc.ch_ead ?? 0;
    if (uc.ch_ead > uc.ch) throw new Erro(`UC ${uc.numero}: EAD maior que a carga horária.`);
    const corr = normalizarCorrequisito(uc.correquisito, uc.numero);
    if (corr === null) throw new Erro(`UC ${uc.numero}: correquisito inválido.`);
    uc.correquisito = corr;
    for (const campo of ['apos_ucs', 'concomitante_ucs']) {
      const v = normalizarCorrequisito(uc[campo], uc.numero);
      if (v === null) throw new Erro(`UC ${uc.numero}: ${campo === 'apos_ucs' ? '"após"' : '"concomitância"'} inválido.`);
      uc[campo] = v;
    }
    const saida = x.saida === undefined || x.saida === null ? null : Number(x.saida);
    if (saida !== null && !saidasOk.some((s) => s.ordem === saida)) throw new Erro(`UC ${uc.numero}: saída ${x.saida} não existe na lista "saidas".`);
    const conteudos = lista(x.conteudos, `UC ${uc.numero} conteudos`, 99).map((k, i) => validar(camposCont, { numero: i + 1, ...k }));
    const indicadores = lista(x.indicadores, `UC ${uc.numero} indicadores`, 99).map((k, i) => {
      const ind = validar(camposInd, { numero: i + 1, ...k });
      const cn = k.conteudo === undefined || k.conteudo === null ? null : Number(k.conteudo);
      if (cn !== null && !conteudos.some((cc) => cc.numero === cn)) throw new Erro(`UC ${uc.numero}, indicador ${ind.numero}: conteúdo ${k.conteudo} não existe.`);
      if (ind.correlacao !== null) {
        const cr = normalizarCorrequisito(ind.correlacao, -1);
        if (cr === null) throw new Erro(`UC ${uc.numero}, indicador ${ind.numero}: correlação inválida.`);
        ind.correlacao = cr.replaceAll(',', ', ');
      }
      return { ind, cn };
    });
    if (new Set(conteudos.map((y) => y.numero)).size !== conteudos.length) throw new Erro(`UC ${uc.numero}: número de conteúdo repetido.`);
    if (new Set(indicadores.map((y) => y.ind.numero)).size !== indicadores.length) throw new Erro(`UC ${uc.numero}: número de indicador repetido.`);
    return { uc, saida, conteudos, indicadores };
  });
  if (new Set(ucsOk.map((x) => x.uc.numero)).size !== ucsOk.length) throw new Erro('Há números de UC repetidos.');
  if (new Set(saidasOk.map((x) => x.ordem)).size !== saidasOk.length) throw new Erro('Há saídas com a mesma ordem.');

  let estruturaFinal;
  try {
    await transacao(async (tq) => {
      const ex = (await tq('SELECT id FROM cursos WHERE unidade_id=? AND acronimo=? AND versao=?', [u.unidade_id, cursoDados.acronimo, cursoDados.versao]))[0];
      if (u.escopo?.ativo) {
        if (ex) await escopo.exigirCurso(u, { id: ex.id }, Erro);
        if (!cursoDados.area && u.escopo.areas.length === 1) cursoDados.area = u.escopo.areas[0];
        areaPermitida(u, cursoDados.area);
      }
      let cursoId;
      if (ex) { await tq('UPDATE cursos SET ? WHERE id=?', [cursoDados, ex.id]); cursoId = ex.id; resumo.curso = 'atualizado'; }
      else { cursoId = (await tq('INSERT INTO cursos SET ?', [{ ...cursoDados, unidade_id: u.unidade_id }])).insertId; resumo.curso = 'novo'; }
      const mapaSaida = new Map();
      for (const s of saidasOk) {
        await tq('INSERT INTO saidas_intermediarias SET ? ON DUPLICATE KEY UPDATE ?', [{ ...s, curso_id: cursoId }, s]);
        mapaSaida.set(s.ordem, (await tq('SELECT id FROM saidas_intermediarias WHERE curso_id=? AND ordem=?', [cursoId, s.ordem]))[0].id);
        resumo.saidas++;
      }
      for (const { uc, saida, conteudos, indicadores } of ucsOk) {
        const dados = { ...uc, curso_id: cursoId, saida_id: saida === null ? null : mapaSaida.get(saida) };
        await tq('INSERT INTO ucs SET ? ON DUPLICATE KEY UPDATE ?', [dados, dados]);
        const ucId = (await tq('SELECT id FROM ucs WHERE curso_id=? AND numero=?', [cursoId, uc.numero]))[0].id;
        resumo.ucs++;
        const mapaCont = new Map();
        for (const k of conteudos) {
          await tq('INSERT INTO conteudos SET ? ON DUPLICATE KEY UPDATE ?', [{ ...k, uc_id: ucId }, k]);
          mapaCont.set(k.numero, (await tq('SELECT id FROM conteudos WHERE uc_id=? AND numero=?', [ucId, k.numero]))[0].id);
          resumo.conteudos++;
        }
        for (const { ind, cn } of indicadores) {
          const dd = { ...ind, uc_id: ucId, conteudo_id: cn === null ? null : mapaCont.get(cn) };
          await tq('INSERT INTO indicadores SET ? ON DUPLICATE KEY UPDATE ?', [dd, dd]);
          resumo.indicadores++;
        }
      }
      estruturaFinal = await estrutura(await cursoDe(cursoId, u, tq), tq);
      if (simular) throw SIMULACAO; // desfaz tudo: era só uma prévia
    });
  } catch (e) { if (e !== SIMULACAO) throw e; }
  return { simulado: simular, resumo, avisos: estruturaFinal.avisos };
}
// Exporta o curso inteiro no mesmo formato da importação (cópia de segurança de um curso, ou levar para outra instalação)
router.get('/cursos/:id/exportar', async (req, res) => {
  exigir(req.u, 'cursos', 1);
  const c = await cursoDe(req.params.id, req.u);
  const pick = (lin, campos) => Object.fromEntries(campos.map((f) => f.nome).filter((n) => lin[n] !== null && lin[n] !== undefined).map((n) => [n, lin[n]]));
  const saidas = await q('SELECT * FROM saidas_intermediarias WHERE curso_id=? ORDER BY ordem', [c.id]);
  const ucs = await q('SELECT * FROM ucs WHERE curso_id=? ORDER BY numero', [c.id]);
  const out = { formato: FORMATO, exportado_em: new Date().toISOString().slice(0, 19), curso: pick(c, E.cursos.campos),
    saidas: saidas.map((x) => pick(x, E.saidas.campos)), ucs: [] };
  for (const uc of ucs) {
    const cont = await q('SELECT * FROM conteudos WHERE uc_id=? ORDER BY numero', [uc.id]);
    const ind = await q('SELECT i.*, k.numero conteudo_numero FROM indicadores i LEFT JOIN conteudos k ON k.id=i.conteudo_id WHERE i.uc_id=? ORDER BY i.numero', [uc.id]);
    const sd = saidas.find((x) => x.id === uc.saida_id);
    out.ucs.push({ ...pick(uc, sem(E.ucs.campos, 'saida_id')), ...(sd ? { saida: sd.ordem } : {}),
      conteudos: cont.map((k) => pick(k, sem(E.conteudos.campos, 'docente_id'))),
      indicadores: ind.map((i) => ({ ...pick(i, sem(E.indicadores.campos, 'conteudo_id')), ...(i.conteudo_numero ? { conteudo: i.conteudo_numero } : {}) })) });
  }
  await auditar(req, 'exportar', 'cursos', c.id);
  res.setHeader('Content-Disposition', `attachment; filename="curso-${c.acronimo}-v${c.versao}.json"`);
  res.type('application/json').send(JSON.stringify(out, null, 1));
});

router.post('/cursos/importar', async (req, res) => {
  exigir(req.u, 'cursos', 2);
  for (const m of ['ucs', 'conteudos', 'indicadores']) exigir(req.u, m, 2);
  const simular = req.query.simular === '1';
  const r = await importar(req.body, req.u, simular);
  if (!simular) await auditar(req, 'importar', 'cursos', null);
  res.json(r);
});

module.exports = { router, pendencias };
