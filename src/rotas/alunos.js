// Alunos da turma (carômetro): visível para docentes, coordenação e apoio; os alunos não acessam o sistema.
// Alunos não são apagados na rotina: a situação (desistente, cancelado, transferido...) mantém o volume da turma.
const express = require('express');
const router = express.Router();
const { q, um, transacao } = require('../db');
const { exigir, auditar, pode } = require('../auth');
const escopo = require('../lib/escopo');
const { Erro, validar, dataValida } = require('../lib/validacao');
const { resolver, itens } = require('../lib/listas');
const { SITUACOES_SAIDA } = require('../lib/listas-padrao');
const { gravar, apagar } = require('../lib/arquivos');
const E = require('../entidades');

const hoje = () => new Date().toISOString().slice(0, 10);
function idade(nasc, ref = new Date()) {
  if (!nasc) return null;
  const d = new Date(`${String(nasc).slice(0, 10)}T12:00:00`);
  let i = ref.getFullYear() - d.getFullYear();
  if (ref.getMonth() < d.getMonth() || (ref.getMonth() === d.getMonth() && ref.getDate() < d.getDate())) i--;
  return i;
}
const diasParaAniversario = (nasc, ref = new Date()) => {
  const d = new Date(`${String(nasc).slice(0, 10)}T12:00:00`);
  let prox = new Date(ref.getFullYear(), d.getMonth(), d.getDate(), 12);
  if (prox < new Date(ref.getFullYear(), ref.getMonth(), ref.getDate())) prox = new Date(ref.getFullYear() + 1, d.getMonth(), d.getDate(), 12);
  return Math.round((prox - new Date(ref.getFullYear(), ref.getMonth(), ref.getDate())) / 86400000);
};

async function turmaDe(id, u, run = q) {
  const t = (await run('SELECT t.*, c.acronimo curso_acronimo, c.nome curso_nome FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.id=? AND t.unidade_id=?', [Number(id) || 0, u.unidade_id]))[0];
  if (!t) throw new Erro('Turma não encontrada.', 404);
  return escopo.exigirTurma(u, t, Erro);
}
async function alunoDe(id, u, run = q) {
  const a = (await run('SELECT * FROM alunos WHERE id=? AND unidade_id=?', [Number(id) || 0, u.unidade_id]))[0];
  if (!a) throw new Erro('Aluno não encontrado.', 404);
  await escopo.exigirTurma(u, { id: a.turma_id }, Erro);
  return a;
}
// Esconde o que é só da coordenação
function visivel(a, u) {
  const r = { ...a, idade: idade(a.data_nascimento) };
  if (!pode(u, 'alunos_restrito', 1)) delete r.informacoes_restritas;
  return r;
}

async function dados(corpo, u, atual) {
  const campos = (await resolver(E.alunos.campos, u.unidade_id)).filter((c) => pode(u, 'alunos_restrito', 2) || c.nome !== 'informacoes_restritas');
  const d = validar(campos, corpo);
  if (d.email_senac && !/@senacsp\.edu\.br$/i.test(d.email_senac)) throw new Erro('O e-mail institucional deve terminar em @senacsp.edu.br.');
  if (d.data_nascimento && (d.data_nascimento > hoje() || d.data_nascimento < '1920-01-01')) throw new Erro('Data de nascimento inválida.');
  if (atual && !pode(u, 'alunos_restrito', 2)) delete d.informacoes_restritas;
  return d;
}

async function historico(run, aluno, { uc = null, de = null, para, motivo = null, data, usuario }) {
  await run('INSERT INTO aluno_historico SET ?', [{ aluno_id: aluno, data: data || hoje(), uc_id: uc, de_status: de, para_status: para, motivo, usuario_id: usuario }]);
}

// Aplica a nova situação do aluno às UCs a partir da UC informada
async function propagar(run, aluno, curso_id, novo, ucDe, usuario, data) {
  const ucs = await run('SELECT id, numero FROM ucs WHERE curso_id=? ORDER BY numero', [curso_id]);
  const inicio = ucs.find((x) => x.id === ucDe)?.numero;
  if (inicio === undefined) return;
  const atuais = new Map((await run('SELECT uc_id, status FROM aluno_uc WHERE aluno_id=?', [aluno.id])).map((x) => [x.uc_id, x.status]));
  for (const uc of ucs.filter((x) => x.numero >= inicio)) {
    const ant = atuais.get(uc.id);
    if (SITUACOES_SAIDA.includes(novo) && ant === 'Ativo') {
      await run('UPDATE aluno_uc SET status=? WHERE aluno_id=? AND uc_id=?', [novo, aluno.id, uc.id]);
      await historico(run, aluno.id, { uc: uc.id, de: ant, para: novo, data, usuario });
    } else if (novo === 'Ativo' && !aluno.qp && (ant === undefined || SITUACOES_SAIDA.includes(ant))) {
      await run('INSERT INTO aluno_uc (aluno_id, uc_id, status) VALUES (?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status)', [aluno.id, uc.id, 'Ativo']);
    }
  }
}

async function resumo(turma, alunos, ucs, statusUc) {
  const por = {};
  alunos.forEach((a) => { por[a.situacao] = (por[a.situacao] || 0) + 1; });
  const saidas = alunos.filter((a) => SITUACOES_SAIDA.includes(a.situacao)).length;
  const matriculados = alunos.filter((a) => a.situacao !== 'Fila de espera').length;
  const base = turma.qtd_alunos_inicio || matriculados;
  const porUc = {};
  for (const [, mapa] of statusUc) for (const [uc, st] of Object.entries(mapa)) { porUc[uc] ??= {}; porUc[uc][st] = (porUc[uc][st] || 0) + 1; }
  const avisos = [];
  if (turma.qtd_alunos_inicio && matriculados !== turma.qtd_alunos_inicio) {
    avisos.push({ nivel: 'info', texto: `A turma começou com ${turma.qtd_alunos_inicio} aluno(s) e há ${matriculados} cadastrado(s) fora da fila de espera.` });
  }
  const menores = alunos.filter((a) => a.situacao === 'Ativo' && a.idade !== null && a.idade < 18).length;
  if (menores) avisos.push({ nivel: 'info', texto: `${menores} aluno(s) ativo(s) menor(es) de idade: confirme o responsável e use o nome de registro.` });
  const aniversario = alunos.filter((a) => a.situacao === 'Ativo' && a.data_nascimento && a.idade === 17 && diasParaAniversario(a.data_nascimento) <= 30);
  aniversario.forEach((a) => avisos.push({ nivel: 'info', texto: `${a.nome} completa 18 anos em até 30 dias: pergunte se deseja registrar o nome social.` }));
  const semEmail = alunos.filter((a) => a.situacao === 'Ativo' && !a.email_senac).length;
  if (semEmail) avisos.push({ nivel: 'warning', texto: `${semEmail} aluno(s) ativo(s) sem e-mail @senacsp.edu.br (necessário para o Teams).` });
  const sinal = alunos.filter((a) => a.situacao === 'Ativo' && (a.deficit || a.laudo)).length;
  if (sinal) avisos.push({ nivel: 'info', texto: `${sinal} aluno(s) com alerta de déficit ou laudo: veja a Avaliação diagnóstica e o Laudo.` });
  return {
    total: alunos.length, ativos: por.Ativo || 0, por_situacao: por, saidas, base,
    evasao: base ? Math.round((saidas / base) * 1000) / 10 : null, por_uc: porUc, avisos,
  };
}

router.get('/turmas/:id/alunos', async (req, res) => {
  exigir(req.u, 'alunos');
  const turma = await turmaDe(req.params.id, req.u);
  const ucs = await q('SELECT id, numero, tipo, ch FROM ucs WHERE curso_id=? ORDER BY numero', [turma.curso_id]);
  const alunos = (await q('SELECT * FROM alunos WHERE turma_id=? ORDER BY COALESCE(numero, 9999), nome', [turma.id])).map((a) => visivel(a, req.u));
  const linhas = await q('SELECT x.aluno_id, x.uc_id, x.status FROM aluno_uc x JOIN alunos a ON a.id=x.aluno_id WHERE a.turma_id=?', [turma.id]);
  const statusUc = new Map(alunos.map((a) => [a.id, {}]));
  linhas.forEach((l) => { statusUc.get(l.aluno_id)[l.uc_id] = l.status; });
  alunos.forEach((a) => { a.ucs = statusUc.get(a.id); });
  const situacoes = await itens('situacao_aluno', req.u.unidade_id);
  res.json({ turma, ucs: ucs.map((x) => ({ ...x, chave: `${turma.curso_acronimo}-${x.numero}` })), alunos, situacoes, resumo: await resumo(turma, alunos, ucs, statusUc) });
});

router.get('/alunos/busca', async (req, res) => {
  exigir(req.u, 'alunos');
  const t = String(req.query.q || '').trim();
  if (t.length < 2) return res.json([]);
  const like = `%${t.replace(/[\\%_]/g, '\\$&')}%`;
  const esc = escopo.turmas(req.u, 't', 'c');
  res.json((await q(`SELECT a.id, a.nome, a.nome_social, a.id_ss, a.situacao, a.turma_id, t.codigo turma FROM alunos a JOIN turmas t ON t.id=a.turma_id JOIN cursos c ON c.id=t.curso_id
    WHERE a.unidade_id=? AND (a.nome LIKE ? OR a.nome_social LIKE ? OR a.id_ss LIKE ? OR a.email_senac LIKE ?)${esc.sql} ORDER BY a.nome LIMIT 30`, [req.u.unidade_id, like, like, like, like, ...esc.params])));
});

router.get('/alunos/:id', async (req, res) => {
  exigir(req.u, 'alunos');
  const a = await alunoDe(req.params.id, req.u);
  const ucs = await q('SELECT uc_id, status FROM aluno_uc WHERE aluno_id=?', [a.id]);
  const hist = await q(`SELECT h.data, h.de_status, h.para_status, h.motivo, h.uc_id, f.nome usuario FROM aluno_historico h LEFT JOIN funcionarios f ON f.id=h.usuario_id
    WHERE h.aluno_id=? ORDER BY h.data DESC, h.id DESC LIMIT 100`, [a.id]);
  const r = visivel(a, req.u);
  r.ucs = Object.fromEntries(ucs.map((x) => [x.uc_id, x.status]));
  r.historico = hist;
  await auditar(req, 'consultar', 'alunos', a.id);
  res.json(r);
});


// ---------- ocorrências do aluno ----------
// Ocorrência "restrita" só aparece para quem vê as informações restritas (coordenação pedagógica).
router.get('/alunos/:id/ocorrencias', async (req, res) => {
  exigir(req.u, 'alunos');
  const a = await alunoDe(req.params.id, req.u);
  const ver = pode(req.u, 'alunos_restrito', 1);
  const r = await q(`SELECT o.id, o.data, o.tipo, o.descricao, o.restrita, o.registrado_por, f.nome registrado_por_nome, o.criado_em FROM aluno_ocorrencias o LEFT JOIN funcionarios f ON f.id=o.registrado_por
    WHERE o.aluno_id=? ${ver ? '' : 'AND o.restrita=0'} ORDER BY o.data DESC, o.id DESC LIMIT 200`, [a.id]);
  res.json({ itens: r.map((x) => ({ ...x, restrita: Boolean(x.restrita), minha: x.registrado_por === req.u.id })), tipos: await itens('tipo_ocorrencia', req.u.unidade_id) });
});
async function dadosOcorrencia(body, u) {
  const tipos = await itens('tipo_ocorrencia', u.unidade_id);
  const tipo = String(body?.tipo || '').trim();
  if (!tipos.includes(tipo)) throw new Erro('Escolha o tipo da ocorrência.');
  const data = String(body?.data || hoje());
  if (!dataValida(data) || data > hoje()) throw new Erro('Informe uma data válida, que não seja futura.');
  const descricao = String(body?.descricao || '').trim();
  if (descricao.length < 3) throw new Erro('Descreva a ocorrência.');
  if (descricao.length > 3000) throw new Erro('A descrição passa de 3000 caracteres.');
  const restrita = Boolean(body?.restrita);
  if (restrita && !pode(u, 'alunos_restrito', 2)) throw new Erro('Só quem edita informações restritas registra ocorrência restrita.', 403);
  return { data, tipo, descricao, restrita: restrita ? 1 : 0 };
}
router.post('/alunos/:id/ocorrencias', async (req, res) => {
  exigir(req.u, 'alunos', 2);
  const a = await alunoDe(req.params.id, req.u);
  const d = await dadosOcorrencia(req.body, req.u);
  const r = await q('INSERT INTO aluno_ocorrencias SET ?', [{ ...d, aluno_id: a.id, registrado_por: req.u.id }]);
  await auditar(req, 'incluir', 'aluno_ocorrencias', r.insertId);
  res.status(201).json({ id: r.insertId });
});
async function ocorrenciaDe(id, u) {
  const o = await um('SELECT o.*, a.unidade_id FROM aluno_ocorrencias o JOIN alunos a ON a.id=o.aluno_id WHERE o.id=?', [Number(id) || 0]);
  if (!o || o.unidade_id !== u.unidade_id) throw new Erro('Ocorrência não encontrada.', 404);
  if (o.restrita && !pode(u, 'alunos_restrito', 1)) throw new Erro('Ocorrência não encontrada.', 404);
  return o;
}
router.put('/ocorrencias/:id', async (req, res) => {
  exigir(req.u, 'alunos', 2);
  const o = await ocorrenciaDe(req.params.id, req.u);
  if (o.registrado_por !== req.u.id && !pode(req.u, 'alunos', 3)) throw new Erro('Só quem registrou (ou a coordenação) altera a ocorrência.', 403);
  const d = await dadosOcorrencia(req.body, req.u);
  await q('UPDATE aluno_ocorrencias SET ? WHERE id=?', [d, o.id]);
  await auditar(req, 'alterar', 'aluno_ocorrencias', o.id);
  res.json({ ok: true });
});
router.delete('/ocorrencias/:id', async (req, res) => {
  exigir(req.u, 'alunos', 2);
  const o = await ocorrenciaDe(req.params.id, req.u);
  if (o.registrado_por !== req.u.id && !pode(req.u, 'alunos', 3)) throw new Erro('Só quem registrou (ou a coordenação) exclui a ocorrência.', 403);
  await q('DELETE FROM aluno_ocorrencias WHERE id=?', [o.id]);
  await auditar(req, 'excluir', 'aluno_ocorrencias', o.id);
  res.json({ ok: true });
});

router.post('/turmas/:id/alunos', async (req, res) => {
  exigir(req.u, 'alunos', 2);
  const turma = await turmaDe(req.params.id, req.u);
  const d = await dados(req.body, req.u);
  if (d.id_ss && await um('SELECT 1 x FROM alunos WHERE turma_id=? AND id_ss=?', [turma.id, d.id_ss])) throw new Erro('Já existe aluno com este ID-SS na turma.', 409);
  const id = await transacao(async (tq) => {
    if (!d.numero) d.numero = ((await tq('SELECT MAX(numero) m FROM alunos WHERE turma_id=?', [turma.id]))[0].m || 0) + 1;
    const r = await tq('INSERT INTO alunos SET ?', [{ ...d, unidade_id: req.u.unidade_id, turma_id: turma.id, data_situacao: hoje() }]);
    const aluno = { id: r.insertId, qp: d.qp };
    await historico(tq, aluno.id, { para: d.situacao, motivo: 'Cadastro', usuario: req.u.id });
    if (d.situacao === 'Ativo' && !d.qp) {
      const ucs = await tq('SELECT id FROM ucs WHERE curso_id=?', [turma.curso_id]);
      if (ucs.length) await tq('INSERT INTO aluno_uc (aluno_id, uc_id, status) VALUES ?', [ucs.map((x) => [aluno.id, x.id, 'Ativo'])]);
    }
    return aluno.id;
  });
  await auditar(req, 'incluir', 'alunos', id);
  res.status(201).json({ id });
});

router.put('/alunos/:id', async (req, res) => {
  exigir(req.u, 'alunos', 2);
  const a = await alunoDe(req.params.id, req.u);
  const turma = await turmaDe(a.turma_id, req.u);
  const d = await dados(req.body, req.u, a);
  if (d.numero === null) delete d.numero; // sem número informado: mantém o da chamada
  if (d.id_ss && await um('SELECT 1 x FROM alunos WHERE turma_id=? AND id_ss=? AND id<>?', [a.turma_id, d.id_ss, a.id])) throw new Erro('Já existe aluno com este ID-SS na turma.', 409);
  const dataSit = req.body?.data_situacao && dataValida(req.body.data_situacao) ? req.body.data_situacao : hoje();
  const ucDe = Number(req.body?.a_partir_uc_id) || null;
  await transacao(async (tq) => {
    if (d.situacao !== a.situacao) {
      d.data_situacao = dataSit;
      await historico(tq, a.id, { de: a.situacao, para: d.situacao, motivo: d.motivo_saida, data: dataSit, usuario: req.u.id });
      if (ucDe) await propagar(tq, { ...a, qp: d.qp }, turma.curso_id, d.situacao, ucDe, req.u.id, dataSit);
    }
    await tq('UPDATE alunos SET ? WHERE id=?', [d, a.id]);
  });
  await auditar(req, 'alterar', 'alunos', a.id);
  res.json({ id: a.id });
});

// Situação do aluno em uma UC (status em branco = não cursa)
router.put('/alunos/:id/uc', async (req, res) => {
  exigir(req.u, 'alunos', 2);
  const a = await alunoDe(req.params.id, req.u);
  const turma = await turmaDe(a.turma_id, req.u);
  const uc = await um('SELECT id FROM ucs WHERE id=? AND curso_id=?', [Number(req.body?.uc_id) || 0, turma.curso_id]);
  if (!uc) throw new Erro('UC não pertence ao curso da turma.');
  const status = String(req.body?.status ?? '').trim();
  if (status && !(await itens('situacao_aluno', req.u.unidade_id)).includes(status)) throw new Erro('Situação inválida.');
  const ant = (await um('SELECT status FROM aluno_uc WHERE aluno_id=? AND uc_id=?', [a.id, uc.id]))?.status || null;
  if ((status || null) !== ant) {
    await transacao(async (tq) => {
      if (status) await tq('INSERT INTO aluno_uc (aluno_id, uc_id, status) VALUES (?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status)', [a.id, uc.id, status]);
      else await tq('DELETE FROM aluno_uc WHERE aluno_id=? AND uc_id=?', [a.id, uc.id]);
      await historico(tq, a.id, { uc: uc.id, de: ant, para: status || 'Não cursa', motivo: req.body?.motivo ? String(req.body.motivo).slice(0, 255) : null, usuario: req.u.id });
    });
  }
  await auditar(req, 'alterar', 'aluno_uc', a.id);
  res.json({ ok: true });
});

// Exclusão só em caso de erro de cadastro: o normal é mudar a situação
router.delete('/alunos/:id', async (req, res) => {
  exigir(req.u, 'alunos', 3);
  const a = await alunoDe(req.params.id, req.u);
  await q('DELETE FROM alunos WHERE id=?', [a.id]);
  await apagar('alunos', a.foto);
  await auditar(req, 'excluir', 'alunos', a.id);
  res.json({ ok: true });
});

router.post('/alunos/:id/foto', express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '3mb' }), async (req, res) => {
  exigir(req.u, 'alunos', 2);
  const a = await alunoDe(req.params.id, req.u);
  const nome = await gravar('alunos', req.body);
  await q('UPDATE alunos SET foto=? WHERE id=?', [nome, a.id]);
  await apagar('alunos', a.foto);
  await auditar(req, 'foto', 'alunos', a.id);
  res.json({ arquivo: nome });
});

// Importação da chamada do Sistema SS: linhas já separadas pela tela (ID-SS, nome, nascimento, e-mail)
router.post('/turmas/:id/alunos/importar', async (req, res) => {
  exigir(req.u, 'alunos', 2);
  const turma = await turmaDe(req.params.id, req.u);
  const linhas = Array.isArray(req.body?.linhas) ? req.body.linhas : [];
  if (!linhas.length || linhas.length > 150) throw new Erro('Informe de 1 a 150 alunos.');
  const simular = req.query.simular === '1';
  const campos = (await resolver(E.alunos.campos, req.u.unidade_id)).filter((c) => ['id_ss', 'nome', 'data_nascimento', 'email_senac', 'email', 'genero'].includes(c.nome));
  const existentes = new Set((await q('SELECT id_ss FROM alunos WHERE turma_id=? AND id_ss IS NOT NULL', [turma.id])).map((x) => x.id_ss));
  const ok = [], erros = [], vistos = new Set();
  linhas.forEach((l, i) => {
    try {
      const d = validar(campos, l);
      if (d.email_senac && !/@senacsp\.edu\.br$/i.test(d.email_senac)) throw new Erro('e-mail institucional deve terminar em @senacsp.edu.br');
      if (d.data_nascimento && d.data_nascimento > hoje()) throw new Erro('data de nascimento futura');
      if (d.id_ss && (existentes.has(d.id_ss) || vistos.has(d.id_ss))) throw new Erro('ID-SS já cadastrado na turma');
      if (d.id_ss) vistos.add(d.id_ss);
      ok.push(d);
    } catch (e) { erros.push({ linha: i + 1, erro: e.message }); }
  });
  if (!simular && !erros.length) {
    const ucs = await q('SELECT id FROM ucs WHERE curso_id=?', [turma.curso_id]);
    await transacao(async (tq) => {
      let n = (await tq('SELECT MAX(numero) m FROM alunos WHERE turma_id=?', [turma.id]))[0].m || 0;
      for (const d of ok) {
        const r = await tq('INSERT INTO alunos SET ?', [{ ...d, numero: ++n, situacao: 'Ativo', unidade_id: req.u.unidade_id, turma_id: turma.id, data_situacao: hoje() }]);
        await historico(tq, r.insertId, { para: 'Ativo', motivo: 'Importação da chamada', usuario: req.u.id });
        if (ucs.length) await tq('INSERT INTO aluno_uc (aluno_id, uc_id, status) VALUES ?', [ucs.map((x) => [r.insertId, x.id, 'Ativo'])]);
      }
    });
    await auditar(req, 'importar', 'alunos', turma.id);
  }
  res.json({ simulado: simular || erros.length > 0, validos: ok.length, erros });
});

module.exports = { router, idade };
