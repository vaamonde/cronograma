// Login, sessão e perfil do próprio usuário
const config = require('../config');
const router = require('express').Router();
const publico = require('express').Router();
const { q, um } = require('../db');
const auth = require('../auth');
const { Erro, validar } = require('../lib/validacao');
const entidades = require('../entidades');
const { entidadesResolvidas } = require('../lib/listas');
const parametros = require('../lib/parametros');

publico.get('/versao', (req, res) => res.json(require('../versao')));
// Monitoramento (Docker, Zabbix, Uptime Kuma...): responde 200 quando o sistema e o banco estão no ar, sem expor dados
publico.get('/saude', async (req, res) => {
  try { await q('SELECT 1'); res.json({ ok: true, versao: require('../versao').versao }); } catch { res.status(503).json({ ok: false }); }
});
publico.get('/unidades', async (req, res) => {
  res.json(await q('SELECT id, nome, acronimo FROM unidades WHERE ativo=1 ORDER BY nome'));
});
publico.get('/aparencia/:id', async (req, res) => {
  const id = Number(req.params.id) || 0;
  const a = await um('SELECT * FROM unidade_aparencia WHERE unidade_id=?', [id]);
  const links = await q('SELECT titulo, url FROM unidade_links WHERE unidade_id=? ORDER BY ordem, id', [id]);
  res.json({ ...(a || {}), links });
});

// Bloqueio temporário após tentativas erradas (por IP + usuário, e por IP)
const tentativas = new Map();
const JANELA = 15 * 60000;
function contar(chave, limite) {
  const t = tentativas.get(chave);
  if (t && t.ate > Date.now() && t.n >= limite) throw new Erro('Muitas tentativas. Aguarde 15 minutos.', 429);
}
function falhou(chave) {
  if (tentativas.size > 10000) tentativas.clear();
  const t = tentativas.get(chave);
  if (!t || t.ate <= Date.now()) tentativas.set(chave, { n: 1, ate: Date.now() + JANELA });
  else t.n++;
}

publico.post('/entrar', async (req, res) => {
  const usuario = String(req.body?.usuario || '').trim().toLowerCase().slice(0, 160);
  const senha = String(req.body?.senha || '').slice(0, 128);
  const unidade = Number(req.body?.unidade_id) || 0;
  const chave = `${req.ip}|${usuario}`;
  contar(chave, 5); contar(req.ip, 50);
  const f = await um('SELECT id, nome, senha_hash, todas_unidades FROM funcionarios WHERE ativo=1 AND bloqueado=0 AND (login=? OR email=?) ORDER BY login=? DESC LIMIT 1', [usuario, usuario, usuario]);
  const senhaOk = await auth.conferirSenha(senha, f?.senha_hash);
  const semUnidades = senhaOk && f.todas_unidades && !await um('SELECT id FROM unidades WHERE ativo=1 LIMIT 1');
  const unidadeOk = semUnidades || senhaOk && await um(`SELECT u.id FROM unidades u WHERE u.id=? AND u.ativo=1 AND (?=1 OR EXISTS
    (SELECT 1 FROM funcionario_unidade x WHERE x.unidade_id=u.id AND x.funcionario_id=?))`, [unidade, f.todas_unidades, f.id]);
  if (!unidadeOk) {
    falhou(chave); falhou(req.ip);
    if (f) await require('../lib/logs').registrar({ funcionario_id: f.id, usuario_nome: f.nome, acao: 'negado', funcao: 'Acesso ao sistema', entidade: 'sessao', descricao: senhaOk ? 'Entrada negada: unidade sem acesso' : 'Senha incorreta', ip: req.ip });
    throw new Erro('Usuário, senha ou unidade inválidos.', 401);
  }
  tentativas.delete(chave);
  const unidadeSessao = semUnidades ? null : unidade;
  await auth.abrirSessao(res, f.id, unidadeSessao);
  await q('UPDATE funcionarios SET login_anterior=login_em, login_em=NOW() WHERE id=?', [f.id]);
  await auth.auditar({ u: { id: f.id, unidade_id: unidadeSessao }, ip: req.ip }, 'entrar', 'sessao', null);
  res.json({ ok: true });
});

// Sinal de atividade do usuário (a tela envia enquanto há uso); exigirLogin já renova o último uso
// Consulta passiva (X-Atividade: passiva): confere se a sessão continua válida sem renová-la
router.get('/sessao', (req, res) => res.json({ ociosa_min: config.sessaoOciosaMin, restante_s: Math.max(0, config.sessaoOciosaMin * 60 - (req.u.ocioso_s || 0)) }));
router.post('/sessao/ativa', (req, res) => res.json({ ociosa_min: config.sessaoOciosaMin, restante_s: config.sessaoOciosaMin * 60 }));
router.post('/sair', async (req, res) => { await auth.fecharSessao(req, res); res.json({ ok: true }); });

router.get('/eu', async (req, res) => {
  const aparencia = await um('SELECT cor_primaria, logo, tema_padrao FROM unidade_aparencia WHERE unidade_id=?', [req.u.unidade_id]);
  const preferencias = await require('./preferencias').doUsuario(req.u.id);
  const { token_hash, ultimo_uso, ocioso_s, ...usuario } = req.u;
  const sessao = { ociosa_min: config.sessaoOciosaMin, restante_s: Math.max(0, config.sessaoOciosaMin * 60 - (ocioso_s || 0)) };
  res.json({ sessao, usuario, aparencia: aparencia || {}, preferencias, modulos: auth.MODULOS, entidades: await parametros.comPadroes(await entidadesResolvidas(entidades, req.u.unidade_id), req.u.unidade_id) });
});
router.get('/entidades', async (req, res) => {
  res.json(await parametros.comPadroes(await entidadesResolvidas(entidades, req.u.unidade_id), req.u.unidade_id));
});

router.post('/eu/senha', async (req, res) => {
  const { atual, nova } = req.body || {};
  const f = await um('SELECT senha_hash FROM funcionarios WHERE id=?', [req.u.id]);
  if (!await auth.conferirSenha(atual, f.senha_hash)) throw new Erro('Senha atual incorreta.');
  auth.validarSenha(nova);
  if (nova === atual) throw new Erro('A nova senha deve ser diferente da atual.');
  await q('UPDATE funcionarios SET senha_hash=?, trocar_senha=0 WHERE id=?', [await auth.gerarHash(nova), req.u.id]);
  await q('DELETE FROM sessoes WHERE funcionario_id=?', [req.u.id]);
  await auth.abrirSessao(res, req.u.id, req.u.unidade_id);
  res.json({ ok: true });
});

const meusCampos = entidades.funcionarios.campos.filter((c) => ['email_pessoal', 'celular', 'telefone'].includes(c.nome));
router.get('/eu/perfil', async (req, res) => {
  const f = await um('SELECT nome, perfil, email, email_pessoal, celular, telefone, ch_semanal, foto FROM funcionarios WHERE id=?', [req.u.id]);
  const ferias = await q('SELECT id, inicio, fim, situacao, observacao FROM ferias WHERE funcionario_id=? ORDER BY inicio DESC', [req.u.id]);
  res.json({ ...f, ferias });
});
router.put('/eu/perfil', async (req, res) => {
  await q('UPDATE funcionarios SET ? WHERE id=?', [validar(meusCampos, req.body), req.u.id]);
  await auth.auditar(req, 'alterar', 'perfil', req.u.id);
  res.json({ ok: true });
});

module.exports = { router, publico };
