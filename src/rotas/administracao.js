// Administração: e-mail (SMTP/MTA) e retenção dos logs. Só quem administra usuários e grupos.
const router = require('express').Router();
const { q } = require('../db');
const { exigir, auditar } = require('../auth');
const { Erro } = require('../lib/validacao');
const email = require('../lib/email');
const retencao = require('../lib/retencao');
const { enviarResumo, destinatarios } = require('../lib/email-alertas');

// ---------- E-mail (SMTP) ----------
router.get('/admin/email', async (req, res) => {
  exigir(req.u, 'acessos', 2);
  res.json({ ...await email.lerPublico(req.u.unidade_id), segurancas: email.SEGURANCA, destinatarios: (await destinatarios(req.u.unidade_id)).length });
});
router.put('/admin/email', async (req, res) => {
  exigir(req.u, 'acessos', 3);
  await email.salvar(req.u.unidade_id, req.body || {});
  await auditar(req, 'alterar', 'smtp', req.u.unidade_id); // o log guarda só o nome dos campos, nunca a senha
  res.json({ ok: true });
});
router.post('/admin/email/testar', async (req, res) => {
  exigir(req.u, 'acessos', 3);
  const para = String(req.body?.para || '').trim();
  if (!email.REGEX_EMAIL.test(para)) throw new Erro('Informe um e-mail de destino válido para o teste.');
  await email.enviar(req.u.unidade_id, { para, assunto: 'Cronograma: teste de e-mail', texto: 'Se você recebeu esta mensagem, o envio de e-mail do Cronograma está funcionando.' }, { exigirAtivo: false });
  await auditar(req, 'outro', 'smtp_teste', req.u.unidade_id);
  res.json({ ok: true });
});
router.post('/admin/email/resumo', async (req, res) => {
  exigir(req.u, 'acessos', 3);
  const r = await enviarResumo(req.u.unidade_id, { forcar: true });
  await auditar(req, 'outro', 'smtp_resumo', req.u.unidade_id);
  res.json(r);
});

// ---------- Retenção dos logs ----------
router.get('/admin/retencao', async (req, res) => {
  exigir(req.u, 'acessos', 2);
  res.json(await retencao.situacao(req.u.unidade_id));
});
const celula = (v) => { const s = String(v ?? '').replace(/\r?\n/g, ' '); return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
router.get('/admin/retencao/exportar', async (req, res) => {
  exigir(req.u, 'acessos', 3);
  const p = await retencao.plano(req.u.unidade_id);
  const linhas = await q(`SELECT quando, usuario_nome, acao, funcao, entidade, registro_id, descricao, metodo, rota, status, ip FROM logs
    WHERE (unidade_id=? OR unidade_id IS NULL) AND quando < ? ORDER BY id LIMIT 200000`, [req.u.unidade_id, `${p.corte} 00:00:00`]);
  await auditar(req, 'consulta', 'retencao_exportar', req.u.unidade_id);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="logs-anteriores-a-${p.corte}.csv"`, 'Cache-Control': 'no-store' });
  const cab = ['quando', 'usuario', 'acao', 'funcao', 'entidade', 'registro', 'descricao', 'metodo', 'rota', 'status', 'ip'];
  res.send(`\uFEFF${[cab.join(';'), ...linhas.map((l) => [l.quando, l.usuario_nome, l.acao, l.funcao, l.entidade, l.registro_id, l.descricao, l.metodo, l.rota, l.status, l.ip].map(celula).join(';'))].join('\r\n')}\r\n`);
});
router.post('/admin/retencao/executar', async (req, res) => {
  exigir(req.u, 'acessos', 3);
  if (req.body?.confirmar !== true) throw new Erro('Confirme a limpeza para continuar.');
  const r = await retencao.executar(req.u.unidade_id, { id: req.u.id, nome: req.u.nome });
  res.json(r);
});

module.exports = { router };
