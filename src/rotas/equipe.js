// Funcionários (docentes, coordenação, apoio...), jornada, acesso e férias
const router = require('express').Router();
const { q, um, transacao } = require('../db');
const auth = require('../auth');
const { Erro, validar, dataValida } = require('../lib/validacao');
const entidades = require('../entidades');
const { resolver } = require('../lib/listas');
const E = require('../lib/escala');
const { exigir, pode, auditar } = auth;
const escopo = require('../lib/escopo');

const DA_UNIDADE = 'EXISTS (SELECT 1 FROM funcionario_unidade x WHERE x.funcionario_id=f.id AND x.unidade_id=?)';

async function buscar(id, u) {
  const f = await um(`SELECT f.* FROM funcionarios f WHERE f.id=? AND (?=1 OR ${DA_UNIDADE})`, [Number(id) || 0, u.todas_unidades, u.unidade_id]);
  if (!f) throw new Erro('Funcionário não encontrado.', 404);
  await escopo.exigirFuncionario(u, f.id, Erro);
  // Conta de administrador geral só é alterada por outro administrador geral
  return f;
}
const noGrupoAdministrador = async (fid) => Boolean(await um("SELECT 1 x FROM funcionario_grupo fg JOIN grupos g ON g.id=fg.grupo_id WHERE fg.funcionario_id=? AND g.nome='Administrador'", [fid]));
const protegerAdmin = (alvo, u) => {
  if (alvo.todas_unidades && !u.todas_unidades) throw new Erro('Somente o administrador geral altera este cadastro.', 403);
};

router.get('/funcionarios', async (req, res) => {
  exigir(req.u, 'funcionarios');
  const esc = escopo.equipe(req.u, 'f');
  // ?minhas=1: só quem divide área (centro de custo) com quem está consultando
  // ?minhas=1: quem divide área com você, quem tem você como coordenador direto e quem tem você como apoio
  const minhas = req.query.minhas === '1' ? ' AND (EXISTS (SELECT 1 FROM funcionario_areas a1 JOIN funcionario_areas a2 ON a2.area=a1.area WHERE a1.funcionario_id=f.id AND a2.funcionario_id=?) OR f.coordenador_id=? OR EXISTS (SELECT 1 FROM funcionario_apoios p WHERE p.funcionario_id=f.id AND p.apoio_id=?))' : '';
  res.json(await q(`SELECT f.id, f.nome, f.perfil, f.email, f.celular, f.ch_semanal, f.turnos, f.ativo, f.foto,
      (SELECT GROUP_CONCAT(a.area ORDER BY a.area SEPARATOR ', ') FROM funcionario_areas a WHERE a.funcionario_id=f.id) areas,
      (SELECT c.nome FROM funcionarios c WHERE c.id=f.coordenador_id) coordenador,
      (SELECT GROUP_CONCAT(p.nome ORDER BY p.nome SEPARATOR ', ') FROM funcionario_apoios fa JOIN funcionarios p ON p.id=fa.apoio_id WHERE fa.funcionario_id=f.id) apoios,
      (SELECT GROUP_CONCAT(DISTINCT c.acronimo ORDER BY c.acronimo SEPARATOR ', ') FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.situacao<>'Encerrada' AND (EXISTS (SELECT 1 FROM plano_aulas pa WHERE pa.turma_id=t.id AND (pa.docente_id=f.id OR pa.docente2_id=f.id)) OR EXISTS (SELECT 1 FROM aulas au WHERE au.turma_id=t.id AND (au.docente_id=f.id OR au.docente2_id=f.id)))) cursos,
      COALESCE((SELECT c.vinculo FROM contratos c WHERE c.funcionario_id=f.id ORDER BY (c.inicio<=CURDATE() AND (c.fim IS NULL OR c.fim>=CURDATE())) DESC, c.inicio DESC LIMIT 1), 'CLT') vinculo,
      (SELECT c.fim FROM contratos c WHERE c.funcionario_id=f.id AND c.fim IS NOT NULL AND c.fim>=CURDATE() AND c.inicio<=CURDATE() ORDER BY c.fim LIMIT 1) contrato_fim,
      CASE WHEN f.ativo=0 THEN 'Desativado' WHEN f.bloqueado=1 THEN 'Bloqueado' ELSE 'Ativo' END situacao
    FROM funcionarios f WHERE (${DA_UNIDADE} OR (f.sistema=1 AND ?=1))${minhas}${esc.sql} ORDER BY f.nome`, [req.u.unidade_id, req.u.todas_unidades, ...(minhas ? [req.u.id, req.u.id, req.u.id] : []), ...esc.params]));
});

router.get('/funcionarios/:id', async (req, res) => {
  exigir(req.u, 'funcionarios');
  const f = await buscar(req.params.id, req.u);
  delete f.senha_hash;
  f.unidades = (await q('SELECT unidade_id FROM funcionario_unidade WHERE funcionario_id=?', [f.id])).map((x) => x.unidade_id);
  f.jornada = Object.fromEntries((await q('SELECT dia, horas FROM funcionario_jornada WHERE funcionario_id=?', [f.id])).map((x) => [x.dia, x.horas]));
  f.escala = Object.fromEntries((await q('SELECT dia, TIME_FORMAT(entrada, "%H:%i") entrada, TIME_FORMAT(saida, "%H:%i") saida FROM funcionario_escala WHERE funcionario_id=?', [f.id])).map((x) => [x.dia, { entrada: x.entrada, saida: x.saida }]));
  f.contratos = await q('SELECT id, vinculo, inicio, fim, carencia_meses, observacao FROM contratos WHERE funcionario_id=? ORDER BY inicio DESC', [f.id]);
  f.grupos = (await q('SELECT grupo_id FROM funcionario_grupo WHERE funcionario_id=?', [f.id])).map((x) => x.grupo_id);
  f.ferias = await q('SELECT * FROM ferias WHERE funcionario_id=? ORDER BY inicio DESC', [f.id]);
  f.areas = (await q('SELECT area FROM funcionario_areas WHERE funcionario_id=? ORDER BY area', [f.id])).map((x) => x.area).join(',');
  f.coordenador_nome = f.coordenador_id ? (await um('SELECT nome FROM funcionarios WHERE id=?', [f.coordenador_id]))?.nome || null : null;
  f.apoios = (await q('SELECT p.id, p.nome FROM funcionario_apoios fa JOIN funcionarios p ON p.id=fa.apoio_id WHERE fa.funcionario_id=? ORDER BY p.nome', [f.id]));
  f.cursos = await cursosDoDocente(f.id);
  f.equipe = await equipeDe(f.id, req.u);
  if (!pode(req.u, 'acessos', 1)) for (const k of ['login', 'grupos', 'todas_unidades', 'trocar_senha']) delete f[k];
  res.json(f);
});

// Cursos e turmas em que o docente está enturmado (plano coletivo ou agenda), sem as turmas encerradas
const cursosDoDocente = (id) => q(`SELECT c.id, c.acronimo, c.nome, GROUP_CONCAT(DISTINCT t.codigo ORDER BY t.codigo SEPARATOR ', ') turmas
  FROM turmas t JOIN cursos c ON c.id=t.curso_id
  WHERE t.situacao<>'Encerrada' AND (EXISTS (SELECT 1 FROM plano_aulas pa WHERE pa.turma_id=t.id AND (pa.docente_id=? OR pa.docente2_id=?)) OR EXISTS (SELECT 1 FROM aulas au WHERE au.turma_id=t.id AND (au.docente_id=? OR au.docente2_id=?)))
  GROUP BY c.id, c.acronimo, c.nome ORDER BY c.acronimo`, [id, id, id, id]);
// Docentes que têm este funcionário como coordenador direto ou apoio, com os cursos de cada um
async function equipeDe(id, u) {
  const l = await q(`SELECT f.id, f.nome, f.perfil, f.ativo, IF(f.coordenador_id=?, 'Coordenador direto', 'Apoio') papel FROM funcionarios f
    WHERE (f.coordenador_id=? OR EXISTS (SELECT 1 FROM funcionario_apoios p WHERE p.funcionario_id=f.id AND p.apoio_id=?))
      AND (?=1 OR ${DA_UNIDADE}) ORDER BY f.nome`, [id, id, id, u.todas_unidades, u.unidade_id]);
  for (const x of l) x.cursos = (await cursosDoDocente(x.id)).map((c) => c.acronimo).join(', ');
  return l;
}
// Coordenador direto (perfil Coordenador) e apoios (perfil Apoio): ativos e da mesma unidade
async function vinculos(b, atual, unidadeId) {
  const out = {};
  const ativosDoPerfil = async (ids, perfil) => {
    if (!ids.length) return [];
    const ok = await q(`SELECT f.id FROM funcionarios f WHERE f.id IN (?) AND f.perfil=? AND f.ativo=1 AND EXISTS (SELECT 1 FROM funcionario_unidade x WHERE x.funcionario_id=f.id AND x.unidade_id=?)`, [ids, perfil, unidadeId]);
    if (ok.length !== ids.length) throw new Erro(`Escolha apenas ${perfil === 'Coordenador' ? 'coordenadores' : 'apoios'} ativos desta unidade.`);
    return ids;
  };
  if (b.coordenador_id !== undefined) {
    const c = b.coordenador_id === null || b.coordenador_id === '' ? null : Number(b.coordenador_id);
    if (c !== null) { if (!Number.isInteger(c) || c === atual?.id) throw new Erro('Coordenador direto inválido.'); await ativosDoPerfil([c], 'Coordenador'); }
    out.coordenador_id = c;
  }
  if (b.apoios !== undefined) {
    const ids = [...new Set((Array.isArray(b.apoios) ? b.apoios : []).map(Number).filter(Boolean))];
    if (ids.length > 10 || ids.includes(atual?.id)) throw new Erro('Apoios inválidos (máximo 10).');
    out.apoios = await ativosDoPerfil(ids, 'Apoio');
  }
  return out;
}

async function salvar(req, atual) {
  const b = req.body || {};
  const dados = validar(await resolver(entidades.funcionarios.campos, req.u.unidade_id), b);
  if (atual) protegerAdmin(atual, req.u);
  // Áreas / centros de custo ficam em tabela própria. Docente tem uma só e quem muda é a coordenação.
  const areasPedidas = b.areas === undefined ? null : String(dados.areas || '').split(',').filter(Boolean);
  delete dados.areas;
  if (areasPedidas) {
    if (!(pode(req.u, 'funcionarios', 2))) throw new Erro('Só a coordenação altera a área.', 403);
    if (req.u.escopo?.ativo) { // com acesso por área ligado, o rodízio de áreas é da Gerência: o coordenador só mexe dentro das próprias áreas
      const dele = atual ? (await q('SELECT area FROM funcionario_areas WHERE funcionario_id=?', [atual.id])).map((x) => x.area) : [];
      const minhas = req.u.escopo.areas;
      if (![...areasPedidas, ...dele].every((a) => minhas.includes(a))) throw new Erro('A troca de áreas (rodízio) é feita pela Gerência ou pela administração.', 403);
    }
    if (dados.perfil !== 'Coordenador' && areasPedidas.length > 1) throw new Erro('Docentes e demais perfis pertencem a uma só área; coordenadores podem ter várias.');
  }

  const vinc = await vinculos(b, atual, req.u.unidade_id);
  if (vinc.coordenador_id !== undefined) dados.coordenador_id = vinc.coordenador_id;
  // Escala 5x2 flexível: entrada e saída por dia (as horas líquidas são calculadas). A jornada só em horas (modelo antigo) continua aceita.
  let jornada = null, escala = null;
  if (b.escala !== undefined) {
    // Os horários da unidade só valem para quem atua nela
    const vinculado = !atual || await um('SELECT 1 x FROM funcionario_unidade WHERE funcionario_id=? AND unidade_id=?', [atual.id, req.u.unidade_id]);
    const horarios = vinculado ? await require('./horarios').horariosDaUnidade(req.u.unidade_id) : null;
    const r = E.validarEscala(b.escala || {}, horarios);
    if (r.erros.length) throw new Erro(r.erros.join(' '));
    escala = r.itens;
    jornada = r.itens.map((i) => [i.dia, i.horas]);
  } else if (b.jornada !== undefined) {
    jornada = [1, 2, 3, 4, 5, 6].map((dia) => [dia, Number(String(b.jornada?.[dia] || 0).replace(',', '.'))]).filter(([, h]) => h !== 0);
    if (jornada.some(([, h]) => !(h > 0 && h <= 12))) throw new Erro('Horas por dia devem estar entre 0 e 12.');
    if (jornada.length > 5) throw new Erro(`Escala 5x2: são ${jornada.length} dias trabalhados; o máximo é 5, com 2 dias de descanso por semana.`);
    escala = []; // jornada só em horas: não há horários de entrada e saída
  }

  // Unidades: quem não é administrador geral só inclui/retira a própria unidade
  const antigas = atual ? (await q('SELECT unidade_id FROM funcionario_unidade WHERE funcionario_id=?', [atual.id])).map((x) => x.unidade_id) : [];
  const pedidas = Array.isArray(b.unidades) ? [...new Set(b.unidades.map(Number).filter(Boolean))] : antigas;
  const unidades = req.u.todas_unidades ? pedidas
    : [...antigas.filter((i) => i !== req.u.unidade_id), ...(!atual || pedidas.includes(req.u.unidade_id) ? [req.u.unidade_id] : [])];
  if (!unidades.length && !atual?.sistema) throw new Erro('Vincule o funcionário a pelo menos uma unidade.');

  // Dados de acesso ao sistema: exigem permissão em "Usuários e Grupos"
  let grupos;
  const querAcesso = ['login', 'senha', 'grupos', 'todas_unidades', 'bloqueado'].some((k) => b[k] !== undefined);
  if (querAcesso) {
    exigir(req.u, 'acessos', 2);
    if (b.bloqueado !== undefined) dados.bloqueado = b.bloqueado ? 1 : 0;
    if (b.login !== undefined) {
      const login = String(b.login || '').trim().toLowerCase();
      if (login && !/^[a-z0-9._-]{3,60}$/.test(login)) throw new Erro('Login: 3 a 60 letras, números, ponto, hífen ou sublinhado.');
      dados.login = login || null;
    }
    if (b.senha) {
      auth.validarSenha(b.senha);
      dados.senha_hash = await auth.gerarHash(b.senha);
      dados.trocar_senha = 1;
    }
    if (b.todas_unidades !== undefined && req.u.todas_unidades) dados.todas_unidades = b.todas_unidades ? 1 : 0;
    if (Array.isArray(b.grupos)) grupos = [...new Set(b.grupos.map(Number).filter(Boolean))];
  }
  // Para efeito de segurança, quem está no grupo Administrador só é bloqueado/desativado pelo administrador geral
  if (atual && !req.u.todas_unidades && (Number(dados.ativo) !== Number(atual.ativo) || (dados.bloqueado !== undefined && Number(dados.bloqueado) !== Number(atual.bloqueado)))
      && await noGrupoAdministrador(atual.id)) throw new Erro('Esta conta é do grupo Administrador; somente o administrador geral bloqueia ou desativa.', 403);
  // Quem não é administrador geral não mexe no acesso de contas com outras unidades,
  // nem concede permissões maiores que as próprias
  if (atual?.senha_hash && (Number(dados.ativo) !== Number(atual.ativo)
      || (dados.bloqueado !== undefined && dados.bloqueado !== atual.bloqueado))) exigir(req.u, 'acessos', 2);
  if (!req.u.todas_unidades) {
    const mexeAcesso = dados.senha_hash || (atual && dados.login !== undefined && dados.login !== atual.login)
      || (atual?.senha_hash && dados.email !== atual.email);
    if (mexeAcesso && atual && atual.id !== req.u.id && antigas.some((i) => i !== req.u.unidade_id)) {
      throw new Erro('Esta conta atua em outras unidades; peça ao administrador geral.', 403);
    }
    if (mexeAcesso && atual && atual.id !== req.u.id) {
      const doAlvo = await q('SELECT p.modulo, p.nivel FROM grupo_permissoes p JOIN funcionario_grupo g ON g.grupo_id=p.grupo_id WHERE g.funcionario_id=?', [atual.id]);
      if (doAlvo.some((p) => !pode(req.u, p.modulo, p.nivel))) throw new Erro('Esta conta tem permissões maiores que as suas.', 403);
    }
    if (grupos?.length) {
      const perms = await q('SELECT modulo, nivel FROM grupo_permissoes WHERE grupo_id IN (?)', [grupos]);
      if (perms.some((p) => !pode(req.u, p.modulo, p.nivel))) throw new Erro('Você não pode conceder permissões maiores que as suas.', 403);
    }
  }
  // A conta admin mantém o login e o alcance geral
  if (atual?.sistema) { delete dados.login; delete dados.todas_unidades; }
  // E-mail também serve para entrar: trocar o e-mail de uma conta é mexer no acesso
  if (atual?.senha_hash && dados.email !== atual.email && atual.id !== req.u.id) exigir(req.u, 'acessos', 2);
  if (atual?.id === req.u.id && (!dados.ativo || dados.bloqueado || (grupos && !req.u.todas_unidades))) {
    const meus = (await q('SELECT grupo_id FROM funcionario_grupo WHERE funcionario_id=?', [atual.id])).map((x) => x.grupo_id);
    if (!dados.ativo || dados.bloqueado || grupos.sort().join() !== meus.sort().join()) throw new Erro('Você não pode desativar ou bloquear ou mudar os grupos do próprio usuário.');
  }

  const id = await transacao(async (tq) => {
    let id = atual?.id;
    if (id) await tq('UPDATE funcionarios SET ? WHERE id=?', [dados, id]);
    else id = (await tq('INSERT INTO funcionarios SET ?', [dados])).insertId;
    await tq('DELETE FROM funcionario_unidade WHERE funcionario_id=?', [id]);
    if (unidades.length) await tq('INSERT INTO funcionario_unidade VALUES ?', [unidades.map((u) => [id, u])]);
    if (jornada) {
      await tq('DELETE FROM funcionario_jornada WHERE funcionario_id=?', [id]);
      if (jornada.length) await tq('INSERT INTO funcionario_jornada VALUES ?', [jornada.map(([d, h]) => [id, d, h])]);
      await tq('DELETE FROM funcionario_escala WHERE funcionario_id=?', [id]);
      if (escala.length) await tq('INSERT INTO funcionario_escala (funcionario_id, dia, entrada, saida) VALUES ?', [escala.map((i) => [id, i.dia, i.entrada, i.saida])]);
    }
    if (grupos) {
      await tq('DELETE FROM funcionario_grupo WHERE funcionario_id=?', [id]);
      if (grupos.length) await tq('INSERT INTO funcionario_grupo VALUES ?', [grupos.map((g) => [id, g])]);
    }
    if (vinc.apoios) {
      await tq('DELETE FROM funcionario_apoios WHERE funcionario_id=?', [id]);
      if (vinc.apoios.length) await tq('INSERT INTO funcionario_apoios (funcionario_id, apoio_id) VALUES ?', [vinc.apoios.map((a) => [id, a])]);
    }
    if (areasPedidas) {
      // histórico do rodízio: fecha a área que saiu e abre a que entrou
      const antes = (await tq('SELECT area FROM funcionario_areas WHERE funcionario_id=?', [id])).map((x) => x.area);
      for (const a of antes.filter((x) => !areasPedidas.includes(x))) await tq('UPDATE funcionario_areas_hist SET ate=CURDATE() WHERE funcionario_id=? AND area=? AND ate IS NULL', [id, a]);
      for (const a of areasPedidas.filter((x) => !antes.includes(x))) await tq('INSERT INTO funcionario_areas_hist (funcionario_id, area, desde, alterado_por) VALUES (?,?,CURDATE(),?)', [id, a, req.u.id]);
      await tq('DELETE FROM funcionario_areas WHERE funcionario_id=?', [id]);
      if (areasPedidas.length) await tq('INSERT INTO funcionario_areas (funcionario_id, area) VALUES ?', [areasPedidas.map((a) => [id, a])]);
    }
    if (atual) {
      const evs = [];
      if (dados.bloqueado !== undefined && Number(dados.bloqueado) !== Number(atual.bloqueado)) evs.push(dados.bloqueado ? 'Bloqueado' : 'Desbloqueado');
      if (Number(dados.ativo) !== Number(atual.ativo)) evs.push(dados.ativo ? 'Reativado' : 'Desativado');
      for (const acao of evs) await tq('INSERT INTO acesso_eventos (funcionario_id, acao, feito_por) VALUES (?,?,?)', [id, acao, req.u.id]);
    }
    if (atual) await auth.exigirAdministrador(tq);
    // Senha redefinida ou conta bloqueada/desativada encerra as sessões abertas
    if ((dados.senha_hash && id !== req.u.id) || !dados.ativo || dados.bloqueado) await tq('DELETE FROM sessoes WHERE funcionario_id=?', [id]);
    return id;
  });
  if (atual && req.u.unidade_id) require('../lib/alertas').invalidar(req.u.unidade_id);
  await auditar(req, atual ? 'alterar' : 'incluir', 'funcionarios', id);
  return { id };
}

router.post('/funcionarios', async (req, res) => {
  exigir(req.u, 'funcionarios', 2);
  res.status(201).json(await salvar(req));
});
router.put('/funcionarios/:id', async (req, res) => {
  exigir(req.u, 'funcionarios', 2);
  res.json(await salvar(req, await buscar(req.params.id, req.u)));
});
router.delete('/funcionarios/:id', async (req, res) => {
  exigir(req.u, 'funcionarios', 3);
  const f = await buscar(req.params.id, req.u);
  protegerAdmin(f, req.u);
  if (f.sistema) throw new Erro('O usuário admin não pode ser excluído. Use bloquear ou desativar.', 403);
  if (f.id === req.u.id) throw new Erro('Você não pode excluir o próprio usuário.');
  if (await noGrupoAdministrador(f.id)) throw new Erro('Usuário do grupo Administrador não pode ser excluído (segurança). Use bloquear ou desativar.', 403);
  if (f.senha_hash) exigir(req.u, 'acessos', 3);
  if (!req.u.todas_unidades) {
    const n = await um('SELECT COUNT(*) n FROM funcionario_unidade WHERE funcionario_id=?', [f.id]);
    if (n.n > 1) throw new Erro('Funcionário atua em outras unidades; desmarque apenas a sua.', 403);
  }
  await q('UPDATE funcionarios SET coordenador_id=NULL WHERE coordenador_id=?', [f.id]);
  await q('DELETE FROM funcionarios WHERE id=?', [f.id]);
  await auditar(req, 'excluir', 'funcionarios', f.id);
  res.json({ ok: true });
});

// ----- Férias -----
function periodo(b) {
  if (!dataValida(b?.inicio) || !dataValida(b?.fim) || b.fim < b.inicio) throw new Erro('Informe início e fim válidos.');
  if ((Date.parse(b.fim) - Date.parse(b.inicio)) / 86400000 > 60) throw new Erro('Período de férias acima de 60 dias.');
  return [b.inicio, b.fim];
}
// O próprio funcionário solicita; a coordenação lança para a equipe
router.post('/ferias', async (req, res) => {
  const alvo = Number(req.body?.funcionario_id) || req.u.id;
  if (alvo !== req.u.id) { exigir(req.u, 'funcionarios', 2); protegerAdmin(await buscar(alvo, req.u), req.u); }
  const [inicio, fim] = periodo(req.body);
  const choque = await um("SELECT id FROM ferias WHERE funcionario_id=? AND situacao<>'Reprovada' AND inicio<=? AND fim>=?", [alvo, fim, inicio]);
  if (choque) throw new Erro('Já existe um período de férias sobreposto.', 409);
  const r = await q('INSERT INTO ferias (funcionario_id, inicio, fim, observacao) VALUES (?,?,?,?)',
    [alvo, inicio, fim, String(req.body.observacao || '').slice(0, 255)]);
  await auditar(req, 'solicitar', 'ferias', r.insertId);
  res.status(201).json({ id: r.insertId });
});
async function feriasVisivel(id, u) {
  const x = await um('SELECT * FROM ferias WHERE id=?', [Number(id) || 0]);
  if (!x) throw new Erro('Férias não encontradas.', 404);
  if (x.funcionario_id !== u.id) { exigir(u, 'funcionarios', 2); await buscar(x.funcionario_id, u); }
  return x;
}
router.put('/ferias/:id/decisao', async (req, res) => {
  exigir(req.u, 'funcionarios', 2);
  const x = await feriasVisivel(req.params.id, req.u);
  if (x.funcionario_id === req.u.id && !req.u.todas_unidades) throw new Erro('A aprovação das próprias férias cabe a outra pessoa.', 403);
  if (!['Aprovada', 'Reprovada'].includes(req.body?.situacao)) throw new Erro('Decisão inválida.');
  await q('UPDATE ferias SET situacao=?, decidido_por=?, decidido_em=NOW() WHERE id=?', [req.body.situacao, req.u.id, x.id]);
  await auditar(req, req.body.situacao.toLowerCase(), 'ferias', x.id);
  res.json({ ok: true });
});
router.delete('/ferias/:id', async (req, res) => {
  const x = await feriasVisivel(req.params.id, req.u);
  if (x.situacao !== 'Solicitada') exigir(req.u, 'funcionarios', 2);
  await q('DELETE FROM ferias WHERE id=?', [x.id]);
  await auditar(req, 'excluir', 'ferias', x.id);
  res.json({ ok: true });
});

module.exports = router;
