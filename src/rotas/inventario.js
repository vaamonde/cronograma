// Inventário de equipamentos por laboratório, com histórico, saídas temporárias, substituição, baixa e chamados para a Manutenção.
// Equipamentos educacionais "protegidos" só mudam com permissão de nível 3 (Manutenção/Almoxarifado).
const router = require('express').Router();
const { q, um, transacao } = require('../db');
const { exigir, pode, auditar } = require('../auth');
const { Erro, validar, dataValida } = require('../lib/validacao');
const { resolver } = require('../lib/listas');
const E = require('../entidades');
const { enviarMensagem, texto } = require('./comunicacao');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('../config');
const { apagar } = require('../lib/arquivos');

const hoje = () => new Date().toISOString().slice(0, 10);
const br = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const PRIORIDADES = ['Normal', 'Alta', 'Urgente'];
const STATUS_CHAMADO = ['Aberto', 'Em atendimento', 'Resolvido', 'Cancelado'];
const CAMPOS_HW = ['tipo', 'classe', 'fabricante', 'modelo', 'numero_serie', 'cpu', 'ram', 'discos', 'placa_video', 'placas_rede', 'monitor', 'sistema_operacional', 'protegido', 'situacao', 'observacoes'];
const ROTULO = Object.fromEntries(E.equipamentos.campos.map((c) => [c.nome, c.rotulo]));

const SQL_LISTA = `SELECT e.*, s.acronimo sala, s.nome sala_nome,
  (SELECT sa.id FROM equipamento_saidas sa WHERE sa.equipamento_id=e.id AND sa.voltou_em IS NULL LIMIT 1) saida_id,
  (SELECT COUNT(*) FROM chamados c WHERE c.equipamento_id=e.id AND c.status IN ('Aberto','Em atendimento')) chamados_abertos
  FROM equipamentos e LEFT JOIN salas s ON s.id=e.sala_id`;

async function salaDe(id, u) {
  if (id === null || id === undefined || id === '' || Number(id) === 0) return null;
  const s = await um('SELECT id FROM salas WHERE id=? AND unidade_id=?', [Number(id) || 0, u.unidade_id]);
  if (!s) throw new Erro('Laboratório/sala inválido para esta unidade.');
  return s.id;
}
async function equip(id, u, run = q) {
  const e = (await run('SELECT * FROM equipamentos WHERE id=? AND unidade_id=?', [Number(id) || 0, u.unidade_id]))[0];
  if (!e) throw new Erro('Equipamento não encontrado.', 404);
  return e;
}
const exigirProtegido = (e, u) => { if (e.protegido) exigir(u, 'inventario', 3); };
const hist = (tq, equipamentoId, u, tipo, descricao) => tq('INSERT INTO equipamento_hist (equipamento_id, funcionario_id, usuario_nome, tipo, descricao) VALUES (?,?,?,?,?)',
  [equipamentoId, u.id, u.nome, tipo, String(descricao).slice(0, 500)]);
const nomeSala = async (id, run = q) => (id ? (await run('SELECT acronimo FROM salas WHERE id=?', [id]))[0]?.acronimo : null) || 'sem sala';

async function dadosEquip(u, corpo) {
  const d = validar(await resolver(E.equipamentos.campos, u.unidade_id), corpo);
  d.sala_id = await salaDe(corpo?.sala_id, u);
  if (d.patrimonio) d.patrimonio = d.patrimonio.toUpperCase();
  const dup = d.patrimonio && await um('SELECT id FROM equipamentos WHERE unidade_id=? AND patrimonio=? AND id<>?', [u.unidade_id, d.patrimonio, Number(corpo?.id) || 0]);
  if (dup) throw new Erro('Já existe equipamento com este patrimônio na unidade. Em caso de troca, use "Substituir".', 409);
  return d;
}

router.get('/inventario/opcoes', async (req, res) => {
  exigir(req.u, 'inventario');
  res.json({ salas: await q('SELECT id, acronimo, nome, tipo FROM salas WHERE unidade_id=? AND ativo=1 ORDER BY acronimo', [req.u.unidade_id]) });
});

router.get('/equipamentos', async (req, res) => {
  exigir(req.u, 'inventario');
  const cond = ['e.unidade_id=?']; const p = [req.u.unidade_id];
  if (Number(req.query.sala_id) > 0) { cond.push('e.sala_id=?'); p.push(Number(req.query.sala_id)); }
  if (req.query.situacao) { cond.push('e.situacao=?'); p.push(String(req.query.situacao).slice(0, 60)); }
  if (req.query.tipo) { cond.push('e.tipo=?'); p.push(String(req.query.tipo).slice(0, 60)); }
  res.json(await q(`${SQL_LISTA} WHERE ${cond.join(' AND ')} ORDER BY s.acronimo, e.posicao, e.patrimonio, e.id`, p));
});

router.get('/equipamentos/:id', async (req, res) => {
  exigir(req.u, 'inventario');
  const e = (await q(`${SQL_LISTA} WHERE e.id=? AND e.unidade_id=?`, [Number(req.params.id) || 0, req.u.unidade_id]))[0];
  if (!e) throw new Erro('Equipamento não encontrado.', 404);
  res.json({
    ...e,
    historico: await q('SELECT id, quando, usuario_nome, tipo, descricao FROM equipamento_hist WHERE equipamento_id=? ORDER BY id DESC LIMIT 300', [e.id]),
    saidas: await q('SELECT * FROM equipamento_saidas WHERE equipamento_id=? ORDER BY id DESC LIMIT 50', [e.id]),
    chamados: await q('SELECT id, titulo, status, prioridade, aberto_em, aberto_nome FROM chamados WHERE equipamento_id=? ORDER BY id DESC LIMIT 50', [e.id]),
    substitui: e.substitui_id ? await um('SELECT id, patrimonio, modelo FROM equipamentos WHERE id=?', [e.substitui_id]) : null,
    substituido_por: await um('SELECT id, patrimonio, modelo FROM equipamentos WHERE substitui_id=? AND unidade_id=? LIMIT 1', [e.id, req.u.unidade_id]),
  });
});

router.post('/equipamentos', async (req, res) => {
  exigir(req.u, 'inventario', 2);
  const d = await dadosEquip(req.u, req.body);
  if (d.protegido) exigir(req.u, 'inventario', 3);
  const id = await transacao(async (tq) => {
    const r = await tq('INSERT INTO equipamentos SET ?', [{ ...d, unidade_id: req.u.unidade_id }]);
    await hist(tq, r.insertId, req.u, 'Cadastro', `Cadastrado em ${await nomeSala(d.sala_id, tq)}${d.posicao ? `, ${d.posicao}` : ''}${d.patrimonio ? `. Patrimônio ${d.patrimonio}` : ''}.`);
    return r.insertId;
  });
  await auditar(req, 'incluir', 'equipamentos', id);
  res.status(201).json({ id });
});

// Duplicar: cria vários equipamentos iguais (mesmo hardware) mudando só patrimônio, série e posição. Ex.: 31 computadores do Lab45.
router.post('/equipamentos/:id/duplicar', async (req, res) => {
  exigir(req.u, 'inventario', 2);
  const e = await equip(req.params.id, req.u);
  if (e.protegido) exigir(req.u, 'inventario', 3);
  const itens = Array.isArray(req.body?.itens) ? req.body.itens : [];
  if (!itens.length) throw new Erro('Informe pelo menos um item (patrimônio) para criar.');
  if (itens.length > 100) throw new Erro('Crie no máximo 100 itens por vez.');
  const sala = req.body?.sala_id === undefined ? e.sala_id : await salaDe(req.body.sala_id, req.u);
  const lim = (v, n) => (v === null || v === undefined ? '' : String(v).trim().slice(0, n));
  const novos = itens.map((i) => ({ patrimonio: lim(i?.patrimonio, 40).toUpperCase(), numero_serie: lim(i?.numero_serie, 80), posicao: lim(i?.posicao, 120) }));
  const pats = novos.map((n) => n.patrimonio).filter(Boolean);
  const repetidos = pats.filter((p, i) => pats.indexOf(p) !== i);
  if (repetidos.length) throw new Erro(`Patrimônio repetido na lista: ${[...new Set(repetidos)].slice(0, 5).join(', ')}.`, 409);
  if (pats.length) {
    const ja = await q('SELECT patrimonio FROM equipamentos WHERE unidade_id=? AND patrimonio IN (?)', [req.u.unidade_id, pats]);
    if (ja.length) throw new Erro(`Já existe(m) na unidade: ${ja.slice(0, 5).map((x) => x.patrimonio).join(', ')}${ja.length > 5 ? '...' : ''}.`, 409);
  }
  const base = {};
  for (const k of ['tipo', 'classe', 'fabricante', 'modelo', 'cpu', 'ram', 'discos', 'placa_video', 'placas_rede', 'monitor', 'sistema_operacional', 'situacao', 'protegido', 'observacoes']) base[k] = e[k];
  const ids = await transacao(async (tq) => {
    const criados = [];
    for (const n of novos) {
      let foto = null;
      if (e.foto) { // cada item guarda sua própria cópia: apagar a foto de um não afeta os outros
        foto = `${crypto.randomBytes(16).toString('hex')}${path.extname(e.foto)}`;
        await fs.copyFile(path.join(config.uploadDir, 'inventario', e.foto), path.join(config.uploadDir, 'inventario', foto)).catch(() => { foto = null; });
      }
      const r = await tq('INSERT INTO equipamentos SET ?', [{ ...base, unidade_id: req.u.unidade_id, sala_id: sala, patrimonio: n.patrimonio || null, numero_serie: n.numero_serie || null, posicao: n.posicao || null, foto }]);
      await hist(tq, r.insertId, req.u, 'Cadastro', `Duplicado do equipamento #${e.id}${e.patrimonio ? ` (${e.patrimonio})` : ''} em ${await nomeSala(sala, tq)}${n.posicao ? `, ${n.posicao}` : ''}${n.patrimonio ? `. Patrimônio ${n.patrimonio}` : ''}.`);
      criados.push(r.insertId);
    }
    return criados;
  });
  await auditar(req, 'incluir', 'equipamentos', ids[0]);
  res.status(201).json({ criados: ids.length, ids });
});

router.put('/equipamentos/:id', async (req, res) => {
  exigir(req.u, 'inventario', 2);
  const e = await equip(req.params.id, req.u);
  exigirProtegido(e, req.u);
  const d = await dadosEquip(req.u, { ...req.body, id: e.id });
  if (d.protegido && !e.protegido) exigir(req.u, 'inventario', 3);
  await transacao(async (tq) => {
    await tq('UPDATE equipamentos SET ? WHERE id=?', [d, e.id]);
    if ((e.sala_id || null) !== (d.sala_id || null) || (e.posicao || '') !== (d.posicao || '')) {
      await hist(tq, e.id, req.u, 'Mudança de local', `De ${await nomeSala(e.sala_id, tq)}${e.posicao ? ` (${e.posicao})` : ''} para ${await nomeSala(d.sala_id, tq)}${d.posicao ? ` (${d.posicao})` : ''}.`);
    }
    if ((e.patrimonio || '') !== (d.patrimonio || '')) await hist(tq, e.id, req.u, 'Mudança de patrimônio', `De ${e.patrimonio || 'sem patrimônio'} para ${d.patrimonio || 'sem patrimônio'}.`);
    if (e.situacao !== d.situacao) await hist(tq, e.id, req.u, 'Situação', `De ${e.situacao} para ${d.situacao}.`);
    const mudou = CAMPOS_HW.filter((k) => !['situacao'].includes(k) && String(e[k] ?? '') !== String(d[k] ?? '')).map((k) => ROTULO[k] || k);
    if (mudou.length) await hist(tq, e.id, req.u, 'Alteração', `Campos alterados: ${mudou.join(', ')}.`);
  });
  await auditar(req, 'alterar', 'equipamentos', e.id);
  res.json({ id: e.id });
});

// Cadastro feito por engano (sem movimentação): pode excluir. Os demais casos usam Baixa, que preserva o histórico.
router.delete('/equipamentos/:id', async (req, res) => {
  exigir(req.u, 'inventario', 3);
  const e = await equip(req.params.id, req.u);
  const mov = await um("SELECT COUNT(*) n FROM equipamento_hist WHERE equipamento_id=? AND tipo<>'Cadastro'", [e.id]);
  const ch = await um('SELECT COUNT(*) n FROM chamados WHERE equipamento_id=?', [e.id]);
  const sub = await um('SELECT COUNT(*) n FROM equipamentos WHERE substitui_id=?', [e.id]);
  if (Number(mov.n) || Number(ch.n) || Number(sub.n)) throw new Erro('Este equipamento tem histórico. Use "Dar baixa" para preservar o registro.', 409);
  await q('DELETE FROM equipamentos WHERE id=?', [e.id]);
  await apagar('inventario', e.foto);
  await auditar(req, 'excluir', 'equipamentos', e.id);
  res.json({ ok: true });
});

router.post('/equipamentos/:id/baixa', async (req, res) => {
  exigir(req.u, 'inventario', 3);
  const e = await equip(req.params.id, req.u);
  if (e.situacao === 'Baixado') throw new Erro('Equipamento já está baixado.');
  const motivo = texto(req.body?.motivo, 300, 'o motivo da baixa');
  await transacao(async (tq) => {
    await tq("UPDATE equipamentos SET situacao='Baixado', sala_id=NULL, posicao=NULL WHERE id=?", [e.id]);
    await tq("UPDATE equipamento_saidas SET voltou_em=CURDATE() WHERE equipamento_id=? AND voltou_em IS NULL", [e.id]);
    await tq("UPDATE chamados SET status='Cancelado', resolvido_em=NOW() WHERE equipamento_id=? AND status IN ('Aberto','Em atendimento')", [e.id]);
    await hist(tq, e.id, req.u, 'Baixa', `Baixado (estava em ${await nomeSala(e.sala_id, tq)}${e.posicao ? `, ${e.posicao}` : ''}). Motivo: ${motivo}`);
  });
  await auditar(req, 'baixa', 'equipamentos', e.id);
  res.json({ ok: true });
});

// Substituição: o equipamento antigo fica no histórico e o novo assume o lugar e a posição na sala
router.post('/equipamentos/:id/substituir', async (req, res) => {
  exigir(req.u, 'inventario', 2);
  const e = await equip(req.params.id, req.u);
  exigirProtegido(e, req.u);
  if (['Substituído', 'Baixado'].includes(e.situacao)) throw new Erro('Este equipamento já saiu de uso.');
  const motivo = texto(req.body?.motivo, 300, 'o motivo da substituição');
  const d = await dadosEquip(req.u, { ...req.body?.novo, sala_id: e.sala_id, posicao: e.posicao, situacao: 'Em uso' });
  if (d.patrimonio && d.patrimonio === e.patrimonio) throw new Erro('O novo equipamento precisa ter outro patrimônio.');
  const novo = await transacao(async (tq) => {
    await tq("UPDATE equipamentos SET situacao='Substituído', sala_id=NULL, posicao=NULL WHERE id=?", [e.id]);
    await tq("UPDATE chamados SET status='Resolvido', resolvido_em=NOW(), solucao=CONCAT(COALESCE(solucao,''), ' Equipamento substituído.') WHERE equipamento_id=? AND status IN ('Aberto','Em atendimento')", [e.id]);
    const r = await tq('INSERT INTO equipamentos SET ?', [{ ...d, unidade_id: req.u.unidade_id, substitui_id: e.id }]);
    await hist(tq, e.id, req.u, 'Substituição', `Substituído pelo equipamento #${r.insertId}${d.patrimonio ? ` (patrimônio ${d.patrimonio})` : ''}. Estava em ${await nomeSala(e.sala_id, tq)}${e.posicao ? `, ${e.posicao}` : ''}. Motivo: ${motivo}`);
    await hist(tq, r.insertId, req.u, 'Cadastro', `Substitui o equipamento #${e.id}${e.patrimonio ? ` (patrimônio ${e.patrimonio})` : ''} em ${await nomeSala(e.sala_id, tq)}${e.posicao ? `, ${e.posicao}` : ''}.`);
    return r.insertId;
  });
  await auditar(req, 'substituir', 'equipamentos', e.id);
  res.status(201).json({ id: novo });
});

router.post('/equipamentos/:id/saida', async (req, res) => {
  exigir(req.u, 'inventario', 2);
  const e = await equip(req.params.id, req.u);
  exigirProtegido(e, req.u);
  if (['Substituído', 'Baixado'].includes(e.situacao)) throw new Erro('Este equipamento não está em uso.');
  if (await um('SELECT id FROM equipamento_saidas WHERE equipamento_id=? AND voltou_em IS NULL', [e.id])) throw new Erro('Este equipamento já está fora do laboratório.');
  const motivo = texto(req.body?.motivo, 200, 'o motivo da saída');
  const destino = String(req.body?.destino || '').trim().slice(0, 160) || null;
  const saiu = req.body?.saiu_em || hoje(), ret = req.body?.retorno_previsto || null;
  if (!dataValida(saiu) || (ret && !dataValida(ret)) || (ret && ret < saiu)) throw new Erro('Datas inválidas.');
  await transacao(async (tq) => {
    await tq('INSERT INTO equipamento_saidas (equipamento_id, saiu_em, retorno_previsto, motivo, destino, responsavel_id, responsavel_nome, sala_origem_id, posicao_origem) VALUES (?,?,?,?,?,?,?,?,?)',
      [e.id, saiu, ret, motivo, destino, req.u.id, req.u.nome, e.sala_id, e.posicao]);
    await tq("UPDATE equipamentos SET situacao='Fora do laboratório' WHERE id=?", [e.id]);
    await hist(tq, e.id, req.u, 'Saída temporária', `Saiu de ${await nomeSala(e.sala_id, tq)}${e.posicao ? ` (${e.posicao})` : ''}. Motivo: ${motivo}${destino ? `. Destino: ${destino}` : ''}${ret ? `. Retorno previsto: ${br(ret)}` : ''}.`);
  });
  await auditar(req, 'saida', 'equipamentos', e.id);
  res.status(201).json({ ok: true });
});

router.post('/equipamentos/:id/retorno', async (req, res) => {
  exigir(req.u, 'inventario', 2);
  const e = await equip(req.params.id, req.u);
  exigirProtegido(e, req.u);
  const s = await um('SELECT * FROM equipamento_saidas WHERE equipamento_id=? AND voltou_em IS NULL', [e.id]);
  if (!s) throw new Erro('Este equipamento não está fora do laboratório.');
  await transacao(async (tq) => {
    await tq('UPDATE equipamento_saidas SET voltou_em=CURDATE() WHERE id=?', [s.id]);
    await tq("UPDATE equipamentos SET situacao='Em uso' WHERE id=?", [e.id]);
    await hist(tq, e.id, req.u, 'Retorno', `Voltou para ${await nomeSala(e.sala_id, tq)}${e.posicao ? ` (${e.posicao})` : ''}.`);
  });
  await auditar(req, 'retorno', 'equipamentos', e.id);
  res.json({ ok: true });
});

// ================= Chamados para a Manutenção =================
router.get('/chamados', async (req, res) => {
  exigir(req.u, 'inventario');
  const cond = ['c.unidade_id=?']; const p = [req.u.unidade_id];
  if (req.query.status === 'abertos') cond.push("c.status IN ('Aberto','Em atendimento')");
  else if (STATUS_CHAMADO.includes(req.query.status)) { cond.push('c.status=?'); p.push(req.query.status); }
  // Quem não é da Manutenção/coordenação vê só os chamados que abriu
  if (!pode(req.u, 'inventario', 2)) { cond.push('c.aberto_por=?'); p.push(req.u.id); }
  res.json(await q(`SELECT c.*, e.patrimonio, e.modelo, e.posicao, s.acronimo sala FROM chamados c LEFT JOIN equipamentos e ON e.id=c.equipamento_id LEFT JOIN salas s ON s.id=COALESCE(e.sala_id, c.sala_id)
    WHERE ${cond.join(' AND ')} ORDER BY FIELD(c.status,'Aberto','Em atendimento','Resolvido','Cancelado'), FIELD(c.prioridade,'Urgente','Alta','Normal'), c.id DESC LIMIT 500`, p));
});

router.post('/chamados', async (req, res) => {
  exigir(req.u, 'inventario');
  const titulo = texto(req.body?.titulo, 160, 'o título do problema');
  const descricao = req.body?.descricao ? texto(req.body.descricao, 3000, 'a descrição') : null;
  const prioridade = PRIORIDADES.includes(req.body?.prioridade) ? req.body.prioridade : 'Normal';
  let eq = null;
  if (Number(req.body?.equipamento_id) > 0) eq = await equip(req.body.equipamento_id, req.u);
  const sala = eq ? eq.sala_id : await salaDe(req.body?.sala_id, req.u);
  const r = await q('INSERT INTO chamados (unidade_id, equipamento_id, sala_id, titulo, descricao, prioridade, aberto_por, aberto_nome) VALUES (?,?,?,?,?,?,?,?)',
    [req.u.unidade_id, eq?.id || null, sala, titulo, descricao, prioridade, req.u.id, req.u.nome]);
  if (eq) await hist(q, eq.id, req.u, 'Chamado', `Chamado #${r.insertId} aberto: ${titulo}.`);
  // Avisa o grupo Manutenção por mensagem interna (se o grupo existir)
  const g = await um("SELECT id FROM grupos WHERE nome='Manutenção'");
  if (g) {
    const local = sala ? await nomeSala(sala) : '';
    await enviarMensagem(req.u, { assunto: `Chamado #${r.insertId} (${prioridade}): ${titulo}`.slice(0, 150), corpo: `Aberto por ${req.u.nome}.\n${eq ? `Equipamento: ${eq.modelo || eq.tipo}${eq.patrimonio ? ` (patrimônio ${eq.patrimonio})` : ''}\n` : ''}${local ? `Local: ${local}${eq?.posicao ? `, ${eq.posicao}` : ''}\n` : ''}\n${descricao || ''}`, paraG: [g.id], semLimite: true }).catch(() => {});
  }
  await auditar(req, 'incluir', 'chamados', r.insertId);
  res.status(201).json({ id: r.insertId });
});

router.put('/chamados/:id', async (req, res) => {
  exigir(req.u, 'inventario', 2);
  const c = await um('SELECT * FROM chamados WHERE id=? AND unidade_id=?', [Number(req.params.id) || 0, req.u.unidade_id]);
  if (!c) throw new Erro('Chamado não encontrado.', 404);
  const status = STATUS_CHAMADO.includes(req.body?.status) ? req.body.status : c.status;
  const prioridade = PRIORIDADES.includes(req.body?.prioridade) ? req.body.prioridade : c.prioridade;
  const solucao = req.body?.solucao !== undefined ? (String(req.body.solucao || '').trim().slice(0, 3000) || null) : c.solucao;
  if (status === 'Resolvido' && !solucao) throw new Erro('Descreva a solução para resolver o chamado.');
  const fecha = ['Resolvido', 'Cancelado'].includes(status);
  await transacao(async (tq) => {
    await tq('UPDATE chamados SET status=?, prioridade=?, solucao=?, atendido_por=?, atendido_nome=?, resolvido_em=? WHERE id=?',
      [status, prioridade, solucao, req.u.id, req.u.nome, fecha ? (c.resolvido_em || new Date()) : null, c.id]);
    if (c.equipamento_id && status !== c.status) {
      const e = (await tq('SELECT situacao FROM equipamentos WHERE id=?', [c.equipamento_id]))[0];
      if (status === 'Em atendimento' && e?.situacao === 'Em uso') await tq("UPDATE equipamentos SET situacao='Em manutenção' WHERE id=?", [c.equipamento_id]);
      if (fecha && e?.situacao === 'Em manutenção') await tq("UPDATE equipamentos SET situacao='Em uso' WHERE id=?", [c.equipamento_id]);
      await hist(tq, c.equipamento_id, req.u, 'Manutenção', `Chamado #${c.id}: ${status}${status === 'Resolvido' && solucao ? `. Solução: ${solucao.slice(0, 200)}` : ''}.`);
    }
  });
  await auditar(req, 'alterar', 'chamados', c.id);
  res.json({ id: c.id });
});

// ================= Resumo e movimentações (relatórios de auditoria) =================
router.get('/inventario/resumo', async (req, res) => {
  exigir(req.u, 'inventario');
  const un = req.u.unidade_id;
  res.json({
    por_sala: await q(`SELECT COALESCE(s.acronimo,'(sem sala)') sala, COUNT(*) total, SUM(e.tipo IN ('Desktop','iMac / Apple')) desktops, SUM(e.tipo='Notebook') notebooks,
      SUM(e.situacao='Em manutenção') manutencao, SUM(e.situacao='Fora do laboratório') fora, SUM(e.protegido=1) protegidos
      FROM equipamentos e LEFT JOIN salas s ON s.id=e.sala_id WHERE e.unidade_id=? AND e.situacao NOT IN ('Baixado','Substituído') GROUP BY s.acronimo ORDER BY s.acronimo`, [un]),
    por_tipo: await q("SELECT tipo, COUNT(*) total FROM equipamentos WHERE unidade_id=? AND situacao NOT IN ('Baixado','Substituído') GROUP BY tipo ORDER BY total DESC", [un]),
    por_situacao: await q('SELECT situacao, COUNT(*) total FROM equipamentos WHERE unidade_id=? GROUP BY situacao ORDER BY total DESC', [un]),
    chamados_abertos: Number((await um("SELECT COUNT(*) n FROM chamados WHERE unidade_id=? AND status IN ('Aberto','Em atendimento')", [un])).n),
    fora_do_prazo: await q(`SELECT e.id, e.patrimonio, e.modelo, s.acronimo sala, sa.retorno_previsto, sa.motivo FROM equipamento_saidas sa JOIN equipamentos e ON e.id=sa.equipamento_id LEFT JOIN salas s ON s.id=sa.sala_origem_id
      WHERE e.unidade_id=? AND sa.voltou_em IS NULL AND sa.retorno_previsto < CURDATE()`, [un]),
  });
});

router.get('/inventario/movimentos', async (req, res) => {
  exigir(req.u, 'inventario');
  const cond = ['e.unidade_id=?']; const p = [req.u.unidade_id];
  if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.de || '')) { cond.push('h.quando>=?'); p.push(`${req.query.de} 00:00:00`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.ate || '')) { cond.push('h.quando<=?'); p.push(`${req.query.ate} 23:59:59`); }
  if (req.query.tipo) { cond.push('h.tipo=?'); p.push(String(req.query.tipo).slice(0, 30)); }
  res.json(await q(`SELECT h.id, h.quando, h.usuario_nome, h.tipo, h.descricao, e.id equipamento_id, e.patrimonio, e.modelo, e.tipo equipamento_tipo
    FROM equipamento_hist h JOIN equipamentos e ON e.id=h.equipamento_id WHERE ${cond.join(' AND ')} ORDER BY h.id DESC LIMIT 1000`, p));
});

module.exports = router;
