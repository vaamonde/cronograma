// Docente padrão do plano de uma turma (v2.10.17).
// Curso técnico: o "Docente principal" é por UC (tabela turma_uc_docentes). Curso livre: é o da turma (turmas.docente_principal_id).
// A UC tem prioridade; sem ela vale o principal da turma. É só o padrão: cada conteúdo/aula pode ter outro docente.

async function docentePadrao(run, turmaId, ucId) {
  if (ucId) {
    const r = (await run('SELECT docente_id FROM turma_uc_docentes WHERE turma_id=? AND uc_id=?', [turmaId, ucId]))[0];
    if (r?.docente_id) return r.docente_id;
  }
  return (await run('SELECT docente_principal_id d FROM turmas WHERE id=?', [turmaId]))[0]?.d ?? null;
}

module.exports = { docentePadrao };
