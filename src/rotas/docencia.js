// Projeto Integrador e Afinidades dos docentes
const router = require('express').Router();
const { q, um, transacao } = require('../db');
const { exigir, auditar } = require('../auth');
const { Erro, validar } = require('../lib/validacao');
const E = require('../entidades');
const escopo = require('../lib/escopo');

const fk = (v) => (Number(v) > 0 ? Number(v) : null);
const nivelDe = (u, m) => u.permissoes?.[m] || 0;

async function cursoDe(id, u) {
  const c = await um('SELECT * FROM cursos WHERE id=? AND unidade_id=?', [Number(id) || 0, u.unidade_id]);
  if (!c) throw new Erro('Curso não encontrado.', 404);
  return escopo.exigirCurso(u, c, Erro);
}
async function ucDe(id, u) {
  const uc = await um('SELECT x.*, c.acronimo FROM ucs x JOIN cursos c ON c.id=x.curso_id WHERE x.id=? AND c.unidade_id=?', [Number(id) || 0, u.unidade_id]);
  if (!uc) throw new Erro('UC não encontrada.', 404);
  await escopo.exigirCurso(u, { id: uc.curso_id }, Erro);
  return uc;
}

// ---------- Projeto Integrador ----------
router.get('/cursos/:id/projetos', async (req, res) => {
  exigir(req.u, 'projetos');
  const c = await cursoDe(req.params.id, req.u);
  const ucs = await q("SELECT id, numero, nome, ch, correquisito FROM ucs WHERE curso_id=? AND tipo='Projeto Integrador' ORDER BY numero", [c.id]);
  const projetos = await q(`SELECT p.*, t.codigo turma_codigo, f.nome atualizado_por_nome FROM projetos_integradores p
    JOIN ucs u ON u.id=p.uc_id LEFT JOIN turmas t ON t.id=p.turma_id LEFT JOIN funcionarios f ON f.id=p.atualizado_por
    WHERE u.curso_id=? ORDER BY p.turma_id IS NOT NULL, p.titulo`, [c.id]);
  const turmas = await q('SELECT id, codigo FROM turmas WHERE curso_id=? ORDER BY codigo', [c.id]);
  for (const u of ucs) {
    u.chave = `${c.acronimo}-${u.numero}`;
    u.abrange = u.correquisito ? u.correquisito.split(',').map(Number) : [];
  }
  res.json({ curso: c, ucs, projetos, turmas });
});
async function prepararProjeto(corpo, uc, u) {
  if (uc.tipo !== 'Projeto Integrador') throw new Erro('Esta UC não é do tipo Projeto Integrador.');
  const d = validar(E.projetos.campos, corpo);
  d.turma_id = fk(corpo?.turma_id);
  if (d.turma_id && !(await um('SELECT 1 x FROM turmas WHERE id=? AND curso_id=? AND unidade_id=?', [d.turma_id, uc.curso_id, u.unidade_id]))) {
    throw new Erro('Turma de outro curso ou unidade.');
  }
  d.atualizado_por = u.id;
  return d;
}
router.post('/ucs/:id/projetos', async (req, res) => {
  exigir(req.u, 'projetos', 2);
  const uc = await ucDe(req.params.id, req.u);
  const r = await q('INSERT INTO projetos_integradores SET ?', [{ ...await prepararProjeto(req.body, uc, req.u), uc_id: uc.id }]);
  await auditar(req, 'incluir', 'projetos', r.insertId);
  res.status(201).json({ id: r.insertId });
});
async function projetoDe(id, u) {
  const p = await um(`SELECT p.*, x.curso_id FROM projetos_integradores p JOIN ucs x ON x.id=p.uc_id JOIN cursos c ON c.id=x.curso_id
    WHERE p.id=? AND c.unidade_id=?`, [Number(id) || 0, u.unidade_id]);
  if (!p) throw new Erro('Projeto não encontrado.', 404);
  await escopo.exigirCurso(u, { id: p.curso_id }, Erro);
  return p;
}
router.put('/projetos/:id', async (req, res) => {
  exigir(req.u, 'projetos', 2);
  const p = await projetoDe(req.params.id, req.u);
  const uc = await ucDe(p.uc_id, req.u);
  await q('UPDATE projetos_integradores SET ? WHERE id=?', [await prepararProjeto(req.body, uc, req.u), p.id]);
  await auditar(req, 'alterar', 'projetos', p.id);
  res.json({ id: p.id });
});
router.delete('/projetos/:id', async (req, res) => {
  exigir(req.u, 'projetos', 3);
  const p = await projetoDe(req.params.id, req.u);
  await q('DELETE FROM projetos_integradores WHERE id=?', [p.id]);
  await auditar(req, 'excluir', 'projetos', p.id);
  res.json({ ok: true });
});

// ---------- Aulas EAD (atividades de pesquisa, trabalho e projeto da UC) ----------
router.get('/cursos/:id/ead', async (req, res) => {
  exigir(req.u, 'projetos');
  const c = await cursoDe(req.params.id, req.u);
  const ucs = await q('SELECT id, numero, nome, ch, ch_ead FROM ucs WHERE curso_id=? AND ch_ead>0 ORDER BY numero', [c.id]);
  const atividades = await q(`SELECT a.*, t.codigo turma_codigo, k.nome conteudo_nome, f.nome atualizado_por_nome FROM atividades_ead a
    JOIN ucs u ON u.id=a.uc_id LEFT JOIN turmas t ON t.id=a.turma_id LEFT JOIN conteudos k ON k.id=a.conteudo_id LEFT JOIN funcionarios f ON f.id=a.atualizado_por
    WHERE u.curso_id=? ORDER BY a.turma_id IS NOT NULL, a.numero, a.id`, [c.id]);
  const turmas = await q('SELECT id, codigo FROM turmas WHERE curso_id=? ORDER BY codigo', [c.id]);
  const conteudos = await q('SELECT k.id, k.uc_id, k.numero, k.nome FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=? ORDER BY u.numero, k.numero', [c.id]);
  for (const u of ucs) u.chave = `${c.acronimo}-${u.numero}`;
  res.json({ curso: c, ucs, atividades, turmas, conteudos });
});
async function prepararEad(corpo, uc, u) {
  if (!(Number(uc.ch_ead) > 0)) throw new Erro('Esta UC não tem horas EAD. Informe "Dessas, EAD (h)" na UC.');
  const d = validar(E.atividades_ead.campos, corpo);
  d.turma_id = fk(corpo?.turma_id);
  if (d.turma_id && !(await um('SELECT 1 x FROM turmas WHERE id=? AND curso_id=? AND unidade_id=?', [d.turma_id, uc.curso_id, u.unidade_id]))) throw new Erro('Turma de outro curso ou unidade.');
  d.conteudo_id = fk(d.conteudo_id);
  if (d.conteudo_id && !(await um('SELECT 1 x FROM conteudos WHERE id=? AND uc_id=?', [d.conteudo_id, uc.id]))) throw new Erro('Conteúdo de outra UC.');
  d.atualizado_por = u.id;
  return d;
}
router.post('/ucs/:id/ead', async (req, res) => {
  exigir(req.u, 'projetos', 2);
  const uc = await ucDe(req.params.id, req.u);
  const r = await q('INSERT INTO atividades_ead SET ?', [{ ...await prepararEad(req.body, uc, req.u), uc_id: uc.id }]);
  await auditar(req, 'incluir', 'atividades_ead', r.insertId);
  res.status(201).json({ id: r.insertId });
});
async function eadDe(id, u) {
  const a = await um(`SELECT a.*, x.curso_id FROM atividades_ead a JOIN ucs x ON x.id=a.uc_id JOIN cursos c ON c.id=x.curso_id WHERE a.id=? AND c.unidade_id=?`, [Number(id) || 0, u.unidade_id]);
  if (!a) throw new Erro('Atividade não encontrada.', 404);
  await escopo.exigirCurso(u, { id: a.curso_id }, Erro);
  return a;
}
router.put('/ead/:id', async (req, res) => {
  exigir(req.u, 'projetos', 2);
  const a = await eadDe(req.params.id, req.u);
  const uc = await ucDe(a.uc_id, req.u);
  await q('UPDATE atividades_ead SET ? WHERE id=?', [await prepararEad(req.body, uc, req.u), a.id]);
  await auditar(req, 'alterar', 'atividades_ead', a.id);
  res.json({ id: a.id });
});
router.delete('/ead/:id', async (req, res) => {
  exigir(req.u, 'projetos', 3);
  const a = await eadDe(req.params.id, req.u);
  await q('DELETE FROM atividades_ead WHERE id=?', [a.id]);
  await auditar(req, 'excluir', 'atividades_ead', a.id);
  res.json({ ok: true });
});

// ---------- Afinidades ----------
router.get('/cursos/:id/afinidades', async (req, res) => {
  exigir(req.u, 'afinidades');
  const c = await cursoDe(req.params.id, req.u);
  const docentes = await q(`SELECT f.id, f.nome FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=?
    WHERE f.ativo=1 AND f.perfil IN ('Docente','Coordenador') ORDER BY f.nome`, [req.u.unidade_id]);
  const ucs = await q('SELECT id, numero, nome, tipo FROM ucs WHERE curso_id=? ORDER BY numero', [c.id]);
  const conteudos = await q('SELECT k.id, k.uc_id, k.numero, k.nome FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=? ORDER BY u.numero, k.numero', [c.id]);
  const matriz = await q(`SELECT a.funcionario_id f, a.conteudo_id c, a.nivel n FROM afinidades a JOIN conteudos k ON k.id=a.conteudo_id
    JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=?`, [c.id]);
  for (const u of ucs) u.chave = `${c.acronimo}-${u.numero}`;
  for (const k of conteudos) k.aptos = matriz.filter((m) => m.c === k.id).length;
  res.json({ curso: c, docentes, ucs, conteudos, matriz, pode_todos: nivelDe(req.u, 'afinidades') >= 3, eu: req.u.id });
});
router.put('/afinidades', async (req, res) => {
  exigir(req.u, 'afinidades', 2);
  const fid = fk(req.body?.funcionario_id), kid = fk(req.body?.conteudo_id), nivel = Number(req.body?.nivel);
  if (!fid || !kid || !Number.isInteger(nivel) || nivel < 0 || nivel > 3) throw new Erro('Dados inválidos.');
  if (nivelDe(req.u, 'afinidades') < 3 && fid !== req.u.id) throw new Erro('Você só altera a sua própria afinidade.', 403);
  if (!await um(`SELECT 1 x FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.id=? AND f.ativo=1`, [req.u.unidade_id, fid])) throw new Erro('Docente inválido.');
  const kc = await um('SELECT c.id FROM conteudos k JOIN ucs u ON u.id=k.uc_id JOIN cursos c ON c.id=u.curso_id WHERE k.id=? AND c.unidade_id=?', [kid, req.u.unidade_id]);
  if (!kc) throw new Erro('Conteúdo não encontrado.', 404);
  await escopo.exigirCurso(req.u, kc, Erro);
  if (nivel === 0) await q('DELETE FROM afinidades WHERE funcionario_id=? AND conteudo_id=?', [fid, kid]);
  else await q('INSERT INTO afinidades (funcionario_id, conteudo_id, nivel) VALUES (?,?,?) ON DUPLICATE KEY UPDATE nivel=VALUES(nivel)', [fid, kid, nivel]);
  res.json({ ok: true });
});

// Aplicar o mesmo nível a vários docentes e várias UCs de uma vez (ex.: Avançado nas UCs 1 a 8, depois as exceções)
router.put('/afinidades/lote', async (req, res) => {
  exigir(req.u, 'afinidades', 2);
  const ids = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const fids = ids(req.body?.funcionario_ids), uids = ids(req.body?.uc_ids), nivel = Number(req.body?.nivel);
  const soVazias = Boolean(req.body?.so_vazias);
  if (!fids.length || !uids.length || !Number.isInteger(nivel) || nivel < 0 || nivel > 3) throw new Erro('Escolha ao menos um docente, uma UC e o nível.');
  if (fids.length > 200 || uids.length > 100) throw new Erro('Seleção grande demais.');
  if (nivelDe(req.u, 'afinidades') < 3 && (fids.length !== 1 || fids[0] !== req.u.id)) throw new Erro('Você só altera a sua própria afinidade.', 403);
  const docs = await q(`SELECT f.id FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1 AND f.id IN (?)`, [req.u.unidade_id, fids]);
  if (docs.length !== fids.length) throw new Erro('Docente inválido.');
  const esc = escopo.cursos(req.u, 'c');
  const cont = await q(`SELECT k.id FROM conteudos k JOIN ucs u ON u.id=k.uc_id JOIN cursos c ON c.id=u.curso_id WHERE u.id IN (?) AND c.unidade_id=?${esc.sql}`, [uids, req.u.unidade_id, ...esc.params]);
  if (!cont.length) throw new Erro('As UCs escolhidas não têm conteúdos cadastrados.');
  const cids = cont.map((k) => k.id);
  let alterados = 0;
  await transacao(async (tq) => {
    if (nivel === 0) {
      const r = await tq(`DELETE FROM afinidades WHERE funcionario_id IN (?) AND conteudo_id IN (?)${soVazias ? ' AND 0' : ''}`, [fids, cids]);
      alterados = r.affectedRows;
    } else {
      const linhas = fids.flatMap((f) => cids.map((k) => [f, k, nivel]));
      for (let i = 0; i < linhas.length; i += 1000) {
        const lote = linhas.slice(i, i + 1000);
        const r = await tq(`INSERT ${soVazias ? 'IGNORE ' : ''}INTO afinidades (funcionario_id, conteudo_id, nivel) VALUES ? ${soVazias ? '' : 'ON DUPLICATE KEY UPDATE nivel=VALUES(nivel)'}`, [lote]);
        alterados += soVazias ? r.affectedRows : lote.length;
      }
    }
  });
  await auditar(req, 'alterar', 'afinidades', null);
  res.json({ ok: true, alterados, conteudos: cids.length, docentes: fids.length });
});

module.exports = { router };
