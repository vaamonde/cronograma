// Docente: carga 70/30, treinamentos PDE, certificações (com validade) e exigência de formação do MEC
const router = require('express').Router();
const { q, um } = require('../db');
const { exigir, auditar, pode } = require('../auth');
const { Erro, validar, dataValida } = require('../lib/validacao');
const { carga } = require('../lib/carga-docente');
const escopo = require('../lib/escopo');
const { hojeLocal } = require('../lib/data');

const coordenacao = (u) => (u.permissoes?.aulas || 0) >= 3 || pode(u, 'funcionarios', 2);
const TIPOS = ['Treinamento PDE', 'Certificação', 'Outro curso'];
const ATENDE_MEC = ['Licenciatura', 'Pedagogia', 'Pós-graduação em Docência do Ensino Técnico'];

async function pessoa(id, u) {
  const f = await um(`SELECT f.id, f.nome, f.perfil FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.id=?`, [u.unidade_id, Number(id) || 0]);
  if (!f) throw new Erro('Funcionário não encontrado.', 404);
  await escopo.exigirFuncionario(u, f.id, Erro);
  return f;
}
// O próprio docente cuida das suas informações; a coordenação cuida de todos
const podeEditar = (u, f) => f.id === u.id || pode(u, 'funcionarios', 2);

// ---------- Carga 70/30: só o docente (a própria) e a coordenação veem ----------
router.get('/docentes/carga', async (req, res) => {
  exigir(req.u, 'aulas');
  const semanas = Math.min(Math.max(Number(req.query.semanas) || 4, 1), 12);
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(req.query.desde || '') ? req.query.desde : null;
  const so = coordenacao(req.u) ? (Number(req.query.docente) > 0 ? Number(req.query.docente) : null) : req.u.id;
  const meus = await escopo.idsEquipe(req.u);
  const lista = (await carga(req.u.unidade_id, { semanas, docenteId: so, desde })).filter((d) => !meus || meus.has(d.id));
  res.json({ margem: 5, semanas, itens: lista });
});

// ---------- Formações ----------
router.get('/funcionarios/:id/formacoes', async (req, res) => {
  if (Number(req.params.id) !== req.u.id) exigir(req.u, 'funcionarios');
  const f = await pessoa(req.params.id, req.u);
  res.json(await q('SELECT * FROM funcionario_formacoes WHERE funcionario_id=? ORDER BY COALESCE(vence_em, obtido_em) DESC, id DESC', [f.id]));
});
async function dados(_u, corpo) {
  const d = validar([
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'enum', obrig: true, opcoes: TIPOS },
    { nome: 'titulo', rotulo: 'Título', tipo: 'texto', obrig: true, max: 160 },
    { nome: 'emissor', rotulo: 'Fabricante / emissor', tipo: 'texto', max: 80 },
    { nome: 'obtido_em', rotulo: 'Obtido em', tipo: 'data' }, { nome: 'vence_em', rotulo: 'Vence em', tipo: 'data' },
    { nome: 'registrado_ss', rotulo: 'Registrado no Sistema SS', tipo: 'bool' }, { nome: 'observacao', rotulo: 'Observação', tipo: 'texto', max: 255 },
  ], corpo);
  if (d.obtido_em && d.vence_em && d.vence_em < d.obtido_em) throw new Erro('O vencimento não pode ser anterior à data em que foi obtido.');
  return d;
}
router.post('/funcionarios/:id/formacoes', async (req, res) => {
  if (Number(req.params.id) !== req.u.id) exigir(req.u, 'funcionarios');
  const f = await pessoa(req.params.id, req.u);
  if (!podeEditar(req.u, f)) throw new Erro('Só o próprio docente ou a coordenação altera estas informações.', 403);
  const r = await q('INSERT INTO funcionario_formacoes SET ?', [{ ...await dados(req.u, req.body), funcionario_id: f.id, atualizado_por: req.u.id }]);
  await auditar(req, 'incluir', 'formacoes', r.insertId);
  res.status(201).json({ id: r.insertId });
});
async function formacao(id, u) {
  const x = await um(`SELECT fo.* FROM funcionario_formacoes fo JOIN funcionario_unidade un ON un.funcionario_id=fo.funcionario_id AND un.unidade_id=? WHERE fo.id=?`, [u.unidade_id, Number(id) || 0]);
  if (!x) throw new Erro('Registro não encontrado.', 404);
  if (!(x.funcionario_id === u.id || pode(u, 'funcionarios', 2))) throw new Erro('Só o próprio docente ou a coordenação altera estas informações.', 403);
  return x;
}
router.put('/formacoes/:id', async (req, res) => {
  const x = await formacao(req.params.id, req.u);
  await q('UPDATE funcionario_formacoes SET ?, atualizado_por=? WHERE id=?', [await dados(req.u, req.body), req.u.id, x.id]);
  await auditar(req, 'alterar', 'formacoes', x.id);
  res.json({ id: x.id });
});
router.delete('/formacoes/:id', async (req, res) => {
  const x = await formacao(req.params.id, req.u);
  await q('DELETE FROM funcionario_formacoes WHERE id=?', [x.id]);
  await auditar(req, 'excluir', 'formacoes', x.id);
  res.json({ ok: true });
});

// Relatório da coordenação: tudo que vence ou venceu + requisito de formação do MEC
router.get('/docentes/formacoes', async (req, res) => {
  exigir(req.u, 'funcionarios');
  if (!coordenacao(req.u)) throw new Erro('Relatório da coordenação.', 403);
  const hoje = hojeLocal();
  const escE = escopo.equipe(req.u, 'f');
  const itens = await q(`SELECT fo.id, fo.funcionario_id, f.nome docente, fo.tipo, fo.titulo, fo.emissor, fo.obtido_em, fo.vence_em, fo.registrado_ss, DATEDIFF(fo.vence_em, ?) dias
    FROM funcionario_formacoes fo JOIN funcionarios f ON f.id=fo.funcionario_id JOIN funcionario_unidade u ON u.funcionario_id=f.id AND u.unidade_id=? WHERE f.ativo=1${escE.sql} ORDER BY fo.vence_em IS NULL, fo.vence_em, f.nome`, [hoje, req.u.unidade_id, ...escE.params]);
  const docs = await q(`SELECT f.id, f.nome, f.perfil, f.formacao_docencia,
      (SELECT COUNT(*) FROM aulas a JOIN conteudos k ON k.id=a.conteudo_id JOIN ucs x ON x.id=k.uc_id JOIN cursos c ON c.id=x.curso_id WHERE (a.docente_id=f.id OR a.docente2_id=f.id) AND c.tipo LIKE '%Técnic%' AND a.data >= CURDATE() - INTERVAL 12 MONTH) aulas_tecnico
    FROM funcionarios f JOIN funcionario_unidade u ON u.funcionario_id=f.id AND u.unidade_id=? WHERE f.ativo=1 AND f.perfil IN ('Docente','Coordenador')${escE.sql} ORDER BY f.nome`, [req.u.unidade_id, ...escE.params]);
  res.json({
    hoje, formacoes: itens.map((x) => ({ ...x, situacao: x.vence_em === null ? 'Sem validade' : x.dias < 0 ? 'Vencida' : x.dias <= 60 ? 'Vence em até 60 dias' : 'Em dia' })),
    mec: docs.map((d) => ({ id: d.id, nome: d.nome, formacao: d.formacao_docencia || '', leciona_tecnico: Number(d.aulas_tecnico) > 0, atende: String(d.formacao_docencia || '').split(',').some((x) => ATENDE_MEC.includes(x)) })),
  });
});

module.exports = { router, TIPOS, ATENDE_MEC };
