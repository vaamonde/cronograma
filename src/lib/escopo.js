// Acesso por área (centro de custo). Desligado por padrão (parâmetro "escopo_por_area").
// Ligado: Coordenador e Docente enxergam só os cursos/turmas das suas áreas (Coordenador: também os docentes e apoios delas);
// Gerência, Secretaria, Apoio, Recepção e administradores enxergam tudo (prestam serviço para todos).
// Curso sem área cadastrada fica visível a todos até ser classificado. Perdeu a área: perde o acesso; voltou: vê de novo todo o histórico.
const { q, um } = require('../db');
const parametros = require('./parametros');

const PERFIS_RESTRITOS = ['Coordenador', 'Docente'];

/** Carrega em u.escopo { ativo, areas } (uma vez por requisição). */
async function carregar(u) {
  if (u.escopo) return u.escopo;
  let ativo = false;
  if (u.unidade_id && !u.todas_unidades && PERFIS_RESTRITOS.includes(u.perfil)) {
    ativo = Number(await parametros.valor(u.unidade_id, 'escopo_por_area')) === 1;
  }
  const areas = ativo ? (await q('SELECT area FROM funcionario_areas WHERE funcionario_id=?', [u.id])).map((x) => x.area) : [];
  u.escopo = { ativo, areas };
  return u.escopo;
}

const vazio = { sql: '', params: [] };

/** Condição para consultas que já têm cursos (alias c): só os cursos das áreas do usuário, sem área, ou em que ele leciona. */
function cursos(u, c = 'c') {
  const e = u.escopo;
  if (!e?.ativo) return vazio;
  const partes = [`${c}.area IS NULL`, `EXISTS (SELECT 1 FROM turmas _t JOIN plano_aulas _pa ON _pa.turma_id=_t.id WHERE _t.curso_id=${c}.id AND (_pa.docente_id=? OR _pa.docente2_id=?))`,
    `EXISTS (SELECT 1 FROM turmas _t2 JOIN aulas _a ON _a.turma_id=_t2.id WHERE _t2.curso_id=${c}.id AND (_a.docente_id=? OR _a.docente2_id=?))`];
  const params = [u.id, u.id, u.id, u.id];
  if (e.areas.length) { partes.push(`${c}.area IN (?)`); params.push(e.areas); }
  return { sql: ` AND (${partes.join(' OR ')})`, params };
}

/** Idem para turmas (alias t) ligadas a cursos (alias c). */
function turmas(u, t = 't', c = 'c') {
  const e = u.escopo;
  if (!e?.ativo) return vazio;
  const partes = [`${c}.area IS NULL`, `EXISTS (SELECT 1 FROM plano_aulas _pa WHERE _pa.turma_id=${t}.id AND (_pa.docente_id=? OR _pa.docente2_id=?))`, `EXISTS (SELECT 1 FROM aulas _a WHERE _a.turma_id=${t}.id AND (_a.docente_id=? OR _a.docente2_id=?))`];
  const params = [u.id, u.id, u.id, u.id];
  if (e.areas.length) { partes.push(`${c}.area IN (?)`); params.push(e.areas); }
  return { sql: ` AND (${partes.join(' OR ')})`, params };
}

/** Para tabelas com turma_id (aulas, alunos, plano_aulas...): só as linhas das turmas visíveis. coluna = 'a.turma_id', por exemplo. */
function porTurma(u, coluna) {
  const f = turmas(u, 't', 'c');
  if (!f.sql) return vazio;
  return { sql: ` AND ${coluna} IN (SELECT t.id FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE 1=1${f.sql})`, params: f.params };
}

/** Ids dos funcionários visíveis (para filtrar resultados já calculados, como a carga dos docentes). null = sem restrição. */
async function idsEquipe(u) {
  const f = equipe(u, 'f');
  if (!f.sql) return null;
  return new Set((await q(`SELECT f.id FROM funcionarios f WHERE 1=1${f.sql}`, f.params)).map((x) => x.id));
}

/** Funcionários (alias f) visíveis: quem divide área com o usuário, quem não tem área (serviço compartilhado) e o próprio. Só para Coordenador. */
function equipe(u, f = 'f') {
  const e = u.escopo;
  if (!e?.ativo) return vazio;
  if (u.perfil !== 'Coordenador') return { sql: ` AND (${f}.id=? OR ${f}.perfil<>'Docente')`, params: [u.id] }; // docente vê a equipe de apoio, não os colegas de outras áreas
  const partes = [`${f}.id=?`, `NOT EXISTS (SELECT 1 FROM funcionario_areas _fa WHERE _fa.funcionario_id=${f}.id)`, `${f}.coordenador_id=?`];
  const params = [u.id, u.id, u.id, u.id];
  if (e.areas.length) { partes.push(`EXISTS (SELECT 1 FROM funcionario_areas _fb WHERE _fb.funcionario_id=${f}.id AND _fb.area IN (?))`); params.push(e.areas); }
  return { sql: ` AND (${partes.join(' OR ')})`, params };
}

/** Confere um curso já carregado (com .area e .id); 404 para não revelar que existe. */
async function exigirCurso(u, curso, Erro) {
  await carregar(u);
  const f = cursos(u, 'c');
  if (!f.sql) return curso;
  const ok = await um(`SELECT c.id FROM cursos c WHERE c.id=?${f.sql}`, [curso.id, ...f.params]);
  if (!ok) throw new Erro('Curso não encontrado.', 404);
  return curso;
}
async function exigirTurma(u, turma, Erro) {
  await carregar(u);
  const f = turmas(u, 't', 'c');
  if (!f.sql) return turma;
  const ok = await um(`SELECT t.id FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.id=?${f.sql}`, [turma.id, ...f.params]);
  if (!ok) throw new Erro('Turma não encontrada.', 404);
  return turma;
}
async function exigirFuncionario(u, id, Erro) {
  await carregar(u);
  const f = equipe(u, 'f');
  if (!f.sql) return;
  const ok = await um(`SELECT f.id FROM funcionarios f WHERE f.id=?${f.sql}`, [id, ...f.params]);
  if (!ok) throw new Erro('Funcionário não encontrado.', 404);
}

// Quem o usuário enxerga nas telas de acompanhamento (calendário por período):
//  - administrador geral: tudo;
//  - docente: só o seu;
//  - coordenador e apoio: os docentes que têm o usuário como coordenador direto ou apoio (e ele mesmo);
//    enquanto nenhum vínculo estiver cadastrado, enxergam a unidade toda, como antes dos vínculos existirem;
//  - demais perfis (secretaria etc.): a unidade toda se tiverem permissão de equipe/aulas, senão só o seu.
// Retorna null (sem restrição) ou um Set com os ids de funcionários visíveis.

async function docentesVisiveis(u) {
  if (u.todas_unidades) return null;
  if (u.perfil === 'Docente') return new Set([u.id]);
  if (u.perfil === 'Coordenador' || u.perfil === 'Apoio') {
    const lig = await q('SELECT id FROM funcionarios WHERE coordenador_id=? UNION SELECT funcionario_id FROM funcionario_apoios WHERE apoio_id=?', [u.id, u.id]);
    return lig.length ? new Set([u.id, ...lig.map((x) => x.id)]) : null;
  }
  return (u.permissoes?.aulas || 0) >= 3 || (u.permissoes?.funcionarios || 0) >= 2 ? null : new Set([u.id]);
}
module.exports = { docentesVisiveis, carregar, cursos, turmas, equipe, porTurma, idsEquipe, exigirCurso, exigirTurma, exigirFuncionario };
