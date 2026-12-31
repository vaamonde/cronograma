// Estoque de materiais de consumo e ferramentas: quanto temos, onde está, o que comprar e o que descartar.
// Almoxarifado geral: mediante solicitação (só o Almoxarifado movimenta). Almoxarifado da coordenação e laboratórios: acesso livre.
// Não controlamos o consumo por docente: o saldo é ajustado nas conferências e o que falta vira lista de compras.
const router = require('express').Router();
const { q, um, transacao } = require('../db');
const { exigir, pode, auditar } = require('../auth');
const { Erro, validar, dataValida } = require('../lib/validacao');
const { resolver } = require('../lib/listas');
const E = require('../entidades');
const { texto } = require('./comunicacao');
const { apagar } = require('../lib/arquivos');

const TIPOS_MOV = ['Entrada', 'Saída', 'Ajuste', 'Transferência', 'Descarte', 'Devolução', 'Compra'];
const num = (v, rotulo = 'Quantidade') => {
  const n = Number(String(v ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 9999999) throw new Erro(`${rotulo} inválida.`);
  return Math.round(n * 100) / 100;
};
async function localDe(id, u, run = q) {
  const l = (await run('SELECT * FROM locais_estoque WHERE id=? AND unidade_id=?', [Number(id) || 0, u.unidade_id]))[0];
  if (!l) throw new Erro('Local de estoque inválido.');
  return l;
}
async function materialDe(id, u, run = q) {
  const m = (await run('SELECT * FROM materiais WHERE id=? AND unidade_id=?', [Number(id) || 0, u.unidade_id]))[0];
  if (!m) throw new Erro('Material inválido.');
  return m;
}
const nivelLocal = (l) => (l.acesso === 'Mediante solicitação' ? 3 : 2);
async function salaDe(id, u) {
  if (!id || Number(id) === 0) return null;
  if (!await um('SELECT id FROM salas WHERE id=? AND unidade_id=?', [Number(id), u.unidade_id])) throw new Erro('Laboratório inválido.');
  return Number(id);
}

// Movimenta o saldo dentro de uma transação, com trava na linha de saldo
async function mover(tq, u, { material, local, tipo, qtd, destino = null, motivo = null, turma = null, solicitacao = null, estornoDe = null }) {
  const saldoDe = async (loc) => {
    await tq('INSERT IGNORE INTO estoque_saldo (material_id, local_id, quantidade) VALUES (?,?,0)', [material.id, loc]);
    return Number((await tq('SELECT quantidade FROM estoque_saldo WHERE material_id=? AND local_id=? FOR UPDATE', [material.id, loc]))[0].quantidade);
  };
  const antes = await saldoDe(local.id);
  let depois;
  if (['Entrada', 'Devolução', 'Compra'].includes(tipo)) depois = antes + qtd;
  else if (tipo === 'Ajuste') depois = qtd; // quantidade = saldo contado
  else {
    if (qtd > antes) throw new Erro(`Saldo insuficiente em ${local.nome}: há ${antes} ${material.unidade_medida}.`, 409);
    depois = antes - qtd;
  }
  await tq('UPDATE estoque_saldo SET quantidade=? WHERE material_id=? AND local_id=?', [Math.round(depois * 100) / 100, material.id, local.id]);
  if (tipo === 'Transferência') {
    await saldoDe(destino.id);
    await tq('UPDATE estoque_saldo SET quantidade=quantidade+? WHERE material_id=? AND local_id=?', [qtd, material.id, destino.id]);
  }
  const r = await tq(`INSERT INTO estoque_mov (unidade_id, material_id, local_id, local_destino_id, tipo, quantidade, saldo_antes, saldo_depois, motivo, turma_id, funcionario_id, usuario_nome, solicitacao_id, estorno_de)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [u.unidade_id, material.id, local.id, destino?.id || null, tipo, qtd, antes, Math.round(depois * 100) / 100, motivo ? String(motivo).slice(0, 300) : null, turma, u.id, u.nome, solicitacao, estornoDe]);
  return r.insertId;
}

router.get('/estoque/opcoes', async (req, res) => {
  exigir(req.u, 'estoque');
  const un = req.u.unidade_id;
  res.json({
    locais: await q('SELECT id, nome, tipo, acesso, chave_em, ativo FROM locais_estoque WHERE unidade_id=? ORDER BY ativo DESC, nome', [un]),
    materiais: await q('SELECT id, nome, unidade_medida, natureza, categoria, ativo FROM materiais WHERE unidade_id=? ORDER BY ativo DESC, nome', [un]),
    salas: await q('SELECT id, acronimo, nome FROM salas WHERE unidade_id=? AND ativo=1 ORDER BY acronimo', [un]),
    turmas: await q("SELECT id, codigo FROM turmas WHERE unidade_id=? AND situacao<>'Encerrada' ORDER BY codigo", [un]),
    nivel: { inventario: req.u.permissoes.inventario || 0, estoque: req.u.permissoes.estoque || 0 },
  });
});

// ---------- Locais ----------
router.get('/estoque/locais', async (req, res) => {
  exigir(req.u, 'estoque');
  res.json(await q(`SELECT l.*, s.acronimo sala, (SELECT COUNT(*) FROM estoque_saldo x WHERE x.local_id=l.id AND x.quantidade>0) itens,
      (SELECT MAX(v.quando) FROM estoque_mov v WHERE v.local_id=l.id AND v.motivo LIKE 'Contagem geral%' AND v.estornado=0) ultima_contagem
    FROM locais_estoque l LEFT JOIN salas s ON s.id=l.sala_id WHERE l.unidade_id=? ORDER BY l.nome`, [req.u.unidade_id]));
});
async function dadosLocal(u, corpo) {
  const d = validar(await resolver(E.locais_estoque.campos, u.unidade_id), corpo);
  d.sala_id = await salaDe(corpo?.sala_id, u);
  return d;
}
router.post('/estoque/locais', async (req, res) => {
  exigir(req.u, 'estoque', 3);
  const r = await q('INSERT INTO locais_estoque SET ?', [{ ...await dadosLocal(req.u, req.body), unidade_id: req.u.unidade_id }]);
  await auditar(req, 'incluir', 'locais_estoque', r.insertId);
  res.status(201).json({ id: r.insertId });
});
router.put('/estoque/locais/:id', async (req, res) => {
  exigir(req.u, 'estoque', 3);
  const l = await localDe(req.params.id, req.u);
  await q('UPDATE locais_estoque SET ? WHERE id=?', [await dadosLocal(req.u, req.body), l.id]);
  await auditar(req, 'alterar', 'locais_estoque', l.id);
  res.json({ id: l.id });
});
router.delete('/estoque/locais/:id', async (req, res) => {
  exigir(req.u, 'estoque', 3);
  const l = await localDe(req.params.id, req.u);
  if (Number((await um('SELECT COUNT(*) n FROM estoque_mov WHERE local_id=? OR local_destino_id=?', [l.id, l.id])).n)) throw new Erro('Este local tem movimentações. Desative em vez de excluir.', 409);
  await q('DELETE FROM locais_estoque WHERE id=?', [l.id]);
  await auditar(req, 'excluir', 'locais_estoque', l.id);
  res.json({ ok: true });
});

// ---------- Materiais ----------
const SQL_MAT = `SELECT m.*, COALESCE(SUM(s.quantidade),0) saldo,
  GROUP_CONCAT(CASE WHEN s.quantidade>0 THEN CONCAT(l.nome, ': ', TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM s.quantidade))) END ORDER BY l.nome SEPARATOR '; ') locais
  FROM materiais m LEFT JOIN estoque_saldo s ON s.material_id=m.id LEFT JOIN locais_estoque l ON l.id=s.local_id`;
const situacao = (m) => (Number(m.saldo) <= 0 ? 'Zerado' : Number(m.saldo) < Number(m.estoque_minimo) ? 'Abaixo do mínimo' : 'Normal');
router.get('/materiais', async (req, res) => {
  exigir(req.u, 'estoque');
  const r = await q(`${SQL_MAT} WHERE m.unidade_id=? GROUP BY m.id ORDER BY m.ativo DESC, m.nome`, [req.u.unidade_id]);
  res.json(r.map((m) => ({ ...m, saldo: Number(m.saldo), estoque_minimo: Number(m.estoque_minimo), preco_medio: m.preco_medio === null ? null : Number(m.preco_medio), valor_estoque: m.preco_medio === null ? null : Math.round(Number(m.saldo) * Number(m.preco_medio) * 100) / 100, situacao_estoque: m.ativo ? situacao(m) : 'Inativo' })));
});
router.get('/materiais/:id', async (req, res) => {
  exigir(req.u, 'estoque');
  const m = await materialDe(req.params.id, req.u);
  res.json({
    ...m,
    saldos: await q('SELECT l.id local_id, l.nome local, l.acesso, s.quantidade FROM estoque_saldo s JOIN locais_estoque l ON l.id=s.local_id WHERE s.material_id=? ORDER BY l.nome', [m.id]),
    movimentos: await q(`SELECT v.*, l.nome local, d.nome destino FROM estoque_mov v JOIN locais_estoque l ON l.id=v.local_id LEFT JOIN locais_estoque d ON d.id=v.local_destino_id WHERE v.material_id=? ORDER BY v.id DESC LIMIT 100`, [m.id]),
  });
});
async function dadosMaterial(u, corpo) {
  const d = validar(await resolver(E.materiais.campos, u.unidade_id), corpo);
  d.estoque_minimo = d.estoque_minimo ?? 0;
  d.preco_medio = d.preco_medio === undefined || d.preco_medio === '' ? null : d.preco_medio;
  return d;
}
router.post('/materiais', async (req, res) => {
  exigir(req.u, 'estoque', 2);
  const r = await q('INSERT INTO materiais SET ?', [{ ...await dadosMaterial(req.u, req.body), unidade_id: req.u.unidade_id }]);
  await auditar(req, 'incluir', 'materiais', r.insertId);
  res.status(201).json({ id: r.insertId });
});
router.put('/materiais/:id', async (req, res) => {
  exigir(req.u, 'estoque', 2);
  const m = await materialDe(req.params.id, req.u);
  await q('UPDATE materiais SET ? WHERE id=?', [await dadosMaterial(req.u, req.body), m.id]);
  await auditar(req, 'alterar', 'materiais', m.id);
  res.json({ id: m.id });
});
router.delete('/materiais/:id', async (req, res) => {
  exigir(req.u, 'estoque', 3);
  const m = await materialDe(req.params.id, req.u);
  if (Number((await um('SELECT COUNT(*) n FROM estoque_mov WHERE material_id=?', [m.id])).n)) throw new Erro('Este material tem movimentações. Desative em vez de excluir.', 409);
  await q('DELETE FROM materiais WHERE id=?', [m.id]);
  await apagar('estoque', m.foto);
  await auditar(req, 'excluir', 'materiais', m.id);
  res.json({ ok: true });
});

// ---------- Movimentações ----------
router.post('/estoque/movimentos', async (req, res) => {
  exigir(req.u, 'estoque', 2);
  const tipo = req.body?.tipo;
  if (!TIPOS_MOV.includes(tipo)) throw new Erro('Tipo de movimentação inválido.');
  const qtd = num(req.body?.quantidade);
  if (tipo !== 'Ajuste' && qtd <= 0) throw new Erro('Informe uma quantidade maior que zero.');
  const motivo = ['Ajuste', 'Descarte'].includes(tipo) ? texto(req.body?.motivo, 300, 'o motivo') : String(req.body?.motivo || '').trim().slice(0, 300) || null;
  const id = await transacao(async (tq) => {
    const material = await materialDe(req.body?.material_id, req.u, tq);
    const local = await localDe(req.body?.local_id, req.u, tq);
    exigir(req.u, 'estoque', nivelLocal(local));
    let destino = null;
    if (tipo === 'Transferência') {
      destino = await localDe(req.body?.local_destino_id, req.u, tq);
      if (destino.id === local.id) throw new Erro('Origem e destino precisam ser diferentes.');
      exigir(req.u, 'estoque', nivelLocal(destino));
    }
    const turma = Number(req.body?.turma_id) > 0 ? (await tq('SELECT id FROM turmas WHERE id=? AND unidade_id=?', [Number(req.body.turma_id), req.u.unidade_id]))[0]?.id : null;
    return mover(tq, req.u, { material, local, tipo, qtd, destino, motivo, turma: turma || null });
  });
  await auditar(req, 'incluir', 'estoque_mov', id);
  res.status(201).json({ id });
});

router.get('/estoque/movimentos', async (req, res) => {
  exigir(req.u, 'estoque');
  const cond = ['v.unidade_id=?']; const p = [req.u.unidade_id];
  if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.de || '')) { cond.push('v.quando>=?'); p.push(`${req.query.de} 00:00:00`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.ate || '')) { cond.push('v.quando<=?'); p.push(`${req.query.ate} 23:59:59`); }
  if (TIPOS_MOV.includes(req.query.tipo)) { cond.push('v.tipo=?'); p.push(req.query.tipo); }
  if (Number(req.query.material_id) > 0) { cond.push('v.material_id=?'); p.push(Number(req.query.material_id)); }
  if (Number(req.query.local_id) > 0) { cond.push('(v.local_id=? OR v.local_destino_id=?)'); p.push(Number(req.query.local_id), Number(req.query.local_id)); }
  res.json(await q(`SELECT v.id, v.quando, v.tipo, v.estornado, v.estorno_de, v.solicitacao_id, v.quantidade, v.saldo_antes, v.saldo_depois, v.motivo, v.usuario_nome, m.nome material, m.unidade_medida, m.preco_medio, l.nome local, d.nome destino, t.codigo turma
    FROM estoque_mov v JOIN materiais m ON m.id=v.material_id JOIN locais_estoque l ON l.id=v.local_id LEFT JOIN locais_estoque d ON d.id=v.local_destino_id LEFT JOIN turmas t ON t.id=v.turma_id
    WHERE ${cond.join(' AND ')} ORDER BY v.id DESC LIMIT 1000`, p));
});

// ---------- Contagem geral (locais de uso livre sem anotação) ----------
router.get('/estoque/contagem/:local', async (req, res) => {
  exigir(req.u, 'estoque', 2);
  const l = await localDe(req.params.local, req.u);
  exigir(req.u, 'estoque', nivelLocal(l));
  const itens = await q(`SELECT m.id material_id, m.nome, m.categoria, m.unidade_medida, COALESCE(s.quantidade,0) saldo FROM materiais m
    LEFT JOIN estoque_saldo s ON s.material_id=m.id AND s.local_id=? WHERE m.unidade_id=? AND m.ativo=1 ORDER BY (COALESCE(s.quantidade,0)>0) DESC, m.categoria, m.nome`, [l.id, req.u.unidade_id]);
  res.json({ local: { id: l.id, nome: l.nome, chave_em: l.chave_em, baixa_por_contagem: l.baixa_por_contagem }, itens: itens.map((x) => ({ ...x, saldo: Number(x.saldo) })) });
});
router.post('/estoque/contagem/:local', async (req, res) => {
  exigir(req.u, 'estoque', 2);
  const lista = Array.isArray(req.body?.itens) ? req.body.itens.slice(0, 500) : [];
  const obs = String(req.body?.observacao || '').trim().slice(0, 150);
  const r = await transacao(async (tq) => {
    const local = await localDe(req.params.local, req.u, tq);
    exigir(req.u, 'estoque', nivelLocal(local));
    let ajustados = 0, iguais = 0, baixa = 0;
    for (const x of lista) {
      if (x?.contado === '' || x?.contado === null || x?.contado === undefined) continue; // item não contado: não mexe
      const material = await materialDe(x.material_id, req.u, tq);
      const qtd = num(x.contado, 'Quantidade contada');
      await tq('INSERT IGNORE INTO estoque_saldo (material_id, local_id, quantidade) VALUES (?,?,0)', [material.id, local.id]);
      const antes = Number((await tq('SELECT quantidade FROM estoque_saldo WHERE material_id=? AND local_id=? FOR UPDATE', [material.id, local.id]))[0].quantidade);
      if (antes === qtd) { iguais++; continue; }
      await mover(tq, req.u, { material, local, tipo: 'Ajuste', qtd, motivo: `Contagem geral${obs ? `: ${obs}` : ''}` });
      ajustados++; if (qtd < antes) baixa += (antes - qtd) * Number(material.preco_medio || 0);
    }
    return { ajustados, iguais, baixa_valor: Math.round(baixa * 100) / 100 };
  });
  await auditar(req, 'contagem', 'locais_estoque', Number(req.params.local));
  res.json(r);
});

// ---------- Relatórios ----------
router.get('/estoque/comprar', async (req, res) => {
  exigir(req.u, 'estoque');
  const r = await q(`${SQL_MAT} WHERE m.unidade_id=? AND m.ativo=1 GROUP BY m.id HAVING saldo < m.estoque_minimo OR saldo <= 0 ORDER BY m.categoria, m.nome`, [req.u.unidade_id]);
  const pend = await q("SELECT material_id, SUM(quantidade) qtd FROM solicitacoes WHERE unidade_id=? AND tipo='Compra' AND status IN ('Pendente','Aprovada','Atendida') AND material_id IS NOT NULL GROUP BY material_id", [req.u.unidade_id]);
  const mp = new Map(pend.map((x) => [x.material_id, Number(x.qtd)]));
  res.json(r.filter((m) => Number(m.estoque_minimo) > 0 || Number(m.saldo) <= 0).map((m) => ({ ...m, saldo: Number(m.saldo), estoque_minimo: Number(m.estoque_minimo),
    falta: Math.max(0, Math.round((Number(m.estoque_minimo) - Number(m.saldo)) * 100) / 100), situacao_estoque: situacao(m), em_compra: mp.get(m.id) || 0 })));
});
router.get('/estoque/resumo', async (req, res) => {
  exigir(req.u, 'estoque');
  const un = req.u.unidade_id;
  const mats = (await q(`${SQL_MAT} WHERE m.unidade_id=? AND m.ativo=1 GROUP BY m.id`, [un])).map((m) => ({ ...m, s: situacao(m) }));
  res.json({
    materiais: mats.length, abaixo_minimo: mats.filter((m) => m.s === 'Abaixo do mínimo').length, zerados: mats.filter((m) => m.s === 'Zerado').length,
    pendentes: Number((await um("SELECT COUNT(*) n FROM solicitacoes WHERE unidade_id=? AND status='Pendente'", [un])).n),
    descartes_90d: Number((await um("SELECT COALESCE(SUM(1),0) n FROM estoque_mov WHERE unidade_id=? AND tipo='Descarte' AND quando > NOW() - INTERVAL 90 DAY", [un])).n),
    valor_total: Math.round(mats.reduce((a, m) => a + (m.preco_medio === null ? 0 : Number(m.saldo) * Number(m.preco_medio)), 0) * 100) / 100,
    sem_preco: mats.filter((m) => m.preco_medio === null).length,
    por_categoria: await q(`SELECT m.categoria, COUNT(*) materiais, COALESCE(SUM(sd.q),0) itens FROM materiais m LEFT JOIN (SELECT material_id, SUM(quantidade) q FROM estoque_saldo GROUP BY material_id) sd ON sd.material_id=m.id
      WHERE m.unidade_id=? AND m.ativo=1 GROUP BY m.categoria ORDER BY materiais DESC`, [un]),
  });
});

// ---------- Solicitações de uso (almoxarifado) e de compra ----------
router.get('/solicitacoes', async (req, res) => {
  exigir(req.u, 'estoque');
  const cond = ['s.unidade_id=?']; const p = [req.u.unidade_id];
  if (!pode(req.u, 'estoque', 2)) { cond.push('s.solicitante_id=?'); p.push(req.u.id); }
  if (req.query.status === 'abertas') cond.push("s.status IN ('Pendente','Aprovada','Atendida')");
  else if (req.query.status) { cond.push('s.status=?'); p.push(String(req.query.status).slice(0, 20)); }
  if (['Uso', 'Compra'].includes(req.query.tipo)) { cond.push('s.tipo=?'); p.push(req.query.tipo); }
  res.json(await q(`SELECT s.*, m.nome material, m.unidade_medida, m.natureza, l.nome local, t.codigo turma FROM solicitacoes s LEFT JOIN materiais m ON m.id=s.material_id
    LEFT JOIN locais_estoque l ON l.id=s.local_id LEFT JOIN turmas t ON t.id=s.turma_id WHERE ${cond.join(' AND ')} ORDER BY FIELD(s.status,'Pendente','Aprovada','Atendida','Devolvida','Recebida','Negada','Cancelada'), s.id DESC LIMIT 500`, p));
});

router.post('/solicitacoes', async (req, res) => {
  exigir(req.u, 'estoque');
  const tipo = req.body?.tipo === 'Compra' ? 'Compra' : 'Uso';
  const qtd = num(req.body?.quantidade);
  if (qtd <= 0) throw new Erro('Informe uma quantidade maior que zero.');
  let material = null, local = null;
  if (Number(req.body?.material_id) > 0) material = await materialDe(req.body.material_id, req.u);
  if (Number(req.body?.local_id) > 0) local = await localDe(req.body.local_id, req.u);
  const descricao = req.body?.descricao ? texto(req.body.descricao, 200, 'a descrição') : null;
  if (tipo === 'Uso' && (!material || !local)) throw new Erro('Escolha o material e o local onde ele está.');
  if (tipo === 'Compra' && !material && !descricao) throw new Erro('Escolha o material ou descreva o item a comprar.');
  const nec = req.body?.necessidade || null;
  if (nec && !dataValida(nec)) throw new Erro('Data de necessidade inválida.');
  const turma = Number(req.body?.turma_id) > 0 ? (await um('SELECT id FROM turmas WHERE id=? AND unidade_id=?', [Number(req.body.turma_id), req.u.unidade_id]))?.id : null;
  const r = await q('INSERT INTO solicitacoes (unidade_id, tipo, material_id, descricao, quantidade, local_id, turma_id, necessidade, justificativa, solicitante_id, solicitante_nome) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    [req.u.unidade_id, tipo, material?.id || null, descricao, qtd, local?.id || null, turma || null, nec, String(req.body?.justificativa || '').trim().slice(0, 400) || null, req.u.id, req.u.nome]);
  await auditar(req, 'incluir', 'solicitacoes', r.insertId);
  res.status(201).json({ id: r.insertId });
});

// Desfaz todas as movimentações de uma solicitação (saldo líquido por local) com lançamentos de estorno
async function estornarSolicitacao(tq, u, s, motivo) {
  const movs = await tq('SELECT local_id, tipo, quantidade FROM estoque_mov WHERE solicitacao_id=? AND unidade_id=?', [s.id, u.unidade_id]);
  const liquido = new Map();
  for (const v of movs) liquido.set(v.local_id, (liquido.get(v.local_id) || 0) + (['Compra', 'Devolução', 'Entrada'].includes(v.tipo) ? 1 : -1) * Number(v.quantidade));
  if (!s.material_id) return;
  const material = await materialDe(s.material_id, u, tq);
  for (const [localId, n] of liquido) {
    const q2 = Math.round(Math.abs(n) * 100) / 100;
    if (!q2) continue;
    const local = await localDe(localId, u, tq);
    exigir(u, 'estoque', nivelLocal(local));
    await mover(tq, u, { material, local, tipo: n > 0 ? 'Saída' : 'Entrada', qtd: q2, motivo: `Estorno da solicitação #${s.id}: ${motivo}`, solicitacao: s.id });
  }
}

// Editar a solicitação enquanto está Pendente ou Aprovada (erros de digitação, quantidade, material...)
router.put('/solicitacoes/:id', async (req, res) => {
  exigir(req.u, 'estoque');
  const s = await um('SELECT * FROM solicitacoes WHERE id=? AND unidade_id=?', [Number(req.params.id) || 0, req.u.unidade_id]);
  if (!s) throw new Erro('Solicitação não encontrada.', 404);
  if (!(s.solicitante_id === req.u.id || pode(req.u, 'estoque', 2))) throw new Erro('Sem permissão para editar.', 403);
  if (!['Pendente', 'Aprovada'].includes(s.status)) throw new Erro('Só é possível editar solicitação pendente ou aprovada. Se já foi atendida, estorne primeiro.', 409);
  const qtd = num(req.body?.quantidade);
  if (qtd <= 0) throw new Erro('Informe uma quantidade maior que zero.');
  let material = null, local = null;
  if (Number(req.body?.material_id) > 0) material = await materialDe(req.body.material_id, req.u);
  if (Number(req.body?.local_id) > 0) local = await localDe(req.body.local_id, req.u);
  const descricao = req.body?.descricao ? texto(req.body.descricao, 200, 'a descrição') : null;
  if (s.tipo === 'Uso' && (!material || !local)) throw new Erro('Escolha o material e o local onde ele está.');
  if (s.tipo === 'Compra' && !material && !descricao) throw new Erro('Escolha o material ou descreva o item a comprar.');
  const nec = req.body?.necessidade || null;
  if (nec && !dataValida(nec)) throw new Erro('Data de necessidade inválida.');
  const turma = Number(req.body?.turma_id) > 0 ? (await um('SELECT id FROM turmas WHERE id=? AND unidade_id=?', [Number(req.body.turma_id), req.u.unidade_id]))?.id : null;
  await q('UPDATE solicitacoes SET material_id=?, descricao=?, quantidade=?, local_id=?, turma_id=?, necessidade=?, justificativa=?, editado_em=NOW() WHERE id=?',
    [material?.id || null, descricao, qtd, local?.id || null, turma || null, nec, String(req.body?.justificativa || '').trim().slice(0, 400) || null, s.id]);
  await auditar(req, 'alterar', 'solicitacoes', s.id);
  res.json({ id: s.id });
});

// Estorno de uma movimentação lançada por engano: cria o lançamento inverso e marca o original
router.post('/estoque/movimentos/:id/estornar', async (req, res) => {
  exigir(req.u, 'estoque', 2);
  const motivo = texto(req.body?.motivo, 300, 'o motivo do estorno');
  const id = await transacao(async (tq) => {
    const v = (await tq('SELECT * FROM estoque_mov WHERE id=? AND unidade_id=? FOR UPDATE', [Number(req.params.id) || 0, req.u.unidade_id]))[0];
    if (!v) throw new Erro('Movimentação não encontrada.', 404);
    if (v.estornado) throw new Erro('Esta movimentação já foi estornada.', 409);
    if (v.estorno_de) throw new Erro('Um estorno não pode ser estornado. Faça um novo lançamento.', 409);
    if (v.solicitacao_id) throw new Erro(`Esta movimentação veio da solicitação #${v.solicitacao_id}. Estorne ou cancele pela solicitação.`, 409);
    const material = await materialDe(v.material_id, req.u, tq);
    const local = await localDe(v.local_id, req.u, tq);
    exigir(req.u, 'estoque', nivelLocal(local));
    const qtd = Number(v.quantidade);
    const rotulo = `Estorno do lançamento #${v.id}: ${motivo}`;
    let novo;
    if (['Entrada', 'Compra', 'Devolução'].includes(v.tipo)) novo = await mover(tq, req.u, { material, local, tipo: 'Saída', qtd, motivo: rotulo, estornoDe: v.id });
    else if (['Saída', 'Descarte'].includes(v.tipo)) novo = await mover(tq, req.u, { material, local, tipo: 'Entrada', qtd, motivo: rotulo, estornoDe: v.id });
    else if (v.tipo === 'Transferência') {
      const destino = await localDe(v.local_destino_id, req.u, tq);
      exigir(req.u, 'estoque', nivelLocal(destino));
      novo = await mover(tq, req.u, { material, local: destino, tipo: 'Transferência', qtd, destino: local, motivo: rotulo, estornoDe: v.id });
    } else if (v.tipo === 'Ajuste') {
      const atual = Number((await tq('SELECT quantidade FROM estoque_saldo WHERE material_id=? AND local_id=?', [v.material_id, v.local_id]))[0]?.quantidade ?? 0);
      if (Math.abs(atual - Number(v.saldo_depois)) > 0.001) throw new Erro('O saldo já mudou depois deste ajuste. Faça um novo ajuste com a contagem atual.', 409);
      novo = await mover(tq, req.u, { material, local, tipo: 'Ajuste', qtd: Number(v.saldo_antes), motivo: rotulo, estornoDe: v.id });
    } else throw new Erro('Tipo de movimentação não pode ser estornado.');
    await tq('UPDATE estoque_mov SET estornado=1 WHERE id=?', [v.id]);
    return novo;
  });
  await auditar(req, 'estornar', 'estoque_mov', id);
  res.status(201).json({ id });
});

// Ações sobre a solicitação: aprovar, negar, atender (saída do estoque ou compra feita), receber (entrada da compra), devolver (ferramenta) e cancelar
router.post('/solicitacoes/:id/acao', async (req, res) => {
  exigir(req.u, 'estoque');
  const acao = String(req.body?.acao || '');
  const resposta = String(req.body?.resposta || '').trim().slice(0, 300) || null;
  await transacao(async (tq) => {
    const s = (await tq('SELECT * FROM solicitacoes WHERE id=? AND unidade_id=? FOR UPDATE', [Number(req.params.id) || 0, req.u.unidade_id]))[0];
    if (!s) throw new Erro('Solicitação não encontrada.', 404);
    const local = s.local_id ? await localDe(s.local_id, req.u, tq) : null;
    const nivel = s.tipo === 'Uso' && local ? nivelLocal(local) : 2;
    const marcar = (status) => tq('UPDATE solicitacoes SET status=?, resolvido_por=?, resolvido_nome=?, resolvido_em=NOW(), resposta=COALESCE(?, resposta) WHERE id=?', [status, req.u.id, req.u.nome, resposta, s.id]);
    const abertas = ['Pendente', 'Aprovada'];
    if (acao === 'cancelar') {
      if (!(s.solicitante_id === req.u.id || pode(req.u, 'estoque', 2))) throw new Erro('Sem permissão para cancelar.', 403);
      if (abertas.includes(s.status)) return marcar('Cancelada');
      if (!['Atendida', 'Recebida', 'Devolvida'].includes(s.status)) throw new Erro('Esta solicitação não pode mais ser cancelada.');
      // Já movimentou o estoque (lançamento por engano): cancela desfazendo as movimentações
      exigir(req.u, 'estoque', nivel);
      if (!resposta) throw new Erro('Informe o motivo do cancelamento.');
      await estornarSolicitacao(tq, req.u, s, resposta);
      return marcar('Cancelada');
    }
    if (acao === 'estornar') {
      exigir(req.u, 'estoque', nivel);
      if (!['Atendida', 'Recebida', 'Devolvida'].includes(s.status)) throw new Erro('Só é possível estornar o que já movimentou o estoque.');
      if (!resposta) throw new Erro('Informe o motivo do estorno.');
      await estornarSolicitacao(tq, req.u, s, resposta);
      await tq("UPDATE solicitacoes SET status='Pendente', resolvido_por=NULL, resolvido_nome=NULL, resolvido_em=NULL, resposta=? WHERE id=?", [`Estornada: ${resposta}`.slice(0, 300), s.id]);
      return undefined;
    }
    exigir(req.u, 'estoque', nivel);
    if (acao === 'aprovar' || acao === 'negar') {
      if (s.status !== 'Pendente') throw new Erro('A solicitação não está pendente.');
      return marcar(acao === 'aprovar' ? 'Aprovada' : 'Negada');
    }
    if (acao === 'atender') {
      if (!abertas.includes(s.status)) throw new Erro('A solicitação não está em aberto.');
      if (s.tipo === 'Uso') {
        await mover(tq, req.u, { material: await materialDe(s.material_id, req.u, tq), local, tipo: 'Saída', qtd: Number(s.quantidade), motivo: `Solicitação #${s.id} de ${s.solicitante_nome}`, turma: s.turma_id, solicitacao: s.id });
      }
      return marcar('Atendida');
    }
    if (acao === 'devolver') {
      if (s.tipo !== 'Uso' || s.status !== 'Atendida') throw new Erro('Só é possível devolver o que foi retirado.');
      const m = await materialDe(s.material_id, req.u, tq);
      if (m.natureza !== 'Ferramenta') throw new Erro('Material de consumo não volta ao estoque. Registre a sobra como Entrada.');
      await mover(tq, req.u, { material: m, local, tipo: 'Devolução', qtd: Number(req.body?.quantidade) > 0 ? num(req.body.quantidade) : Number(s.quantidade), motivo: `Devolução da solicitação #${s.id}`, solicitacao: s.id });
      return marcar('Devolvida');
    }
    if (acao === 'receber') {
      if (s.tipo !== 'Compra' || !['Aprovada', 'Atendida'].includes(s.status)) throw new Erro('Só é possível receber compras aprovadas.');
      if (!s.material_id) throw new Erro('Cadastre o material antes de dar entrada (a solicitação tem só descrição).');
      const destino = await localDe(req.body?.local_id || s.local_id, req.u, tq);
      exigir(req.u, 'estoque', nivelLocal(destino));
      await mover(tq, req.u, { material: await materialDe(s.material_id, req.u, tq), local: destino, tipo: 'Compra', qtd: Number(req.body?.quantidade) > 0 ? num(req.body.quantidade) : Number(s.quantidade), motivo: `Compra da solicitação #${s.id}`, solicitacao: s.id });
      return marcar('Recebida');
    }
    throw new Erro('Ação inválida.');
  });
  await auditar(req, 'alterar', 'solicitacoes', Number(req.params.id));
  res.json({ ok: true });
});

module.exports = router;
module.exports.mover = mover; module.exports.materialDe = materialDe; module.exports.localDe = localDe; module.exports.nivelLocal = nivelLocal;
