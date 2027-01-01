// Carrega o curso da turma e calcula como a carga horária vira aulas (ver distribuicao.js)
const { q } = require('../db');
const { distribuirCurso } = require('./distribuicao');
const { aplicarEad } = require('./ead');

async function distribuicaoDaTurma(turma, run = q) {
  const curso = (await run('SELECT id, acronimo, arredondamento FROM cursos WHERE id=?', [turma.curso_id]))[0];
  const ucs = await run('SELECT id, numero, ch, ch_ead FROM ucs WHERE curso_id=? ORDER BY numero', [turma.curso_id]);
  const conteudos = await run('SELECT k.id, k.uc_id, k.numero, k.ch, k.docente_id FROM conteudos k JOIN ucs u ON u.id=k.uc_id WHERE u.curso_id=? ORDER BY u.numero, k.numero', [turma.curso_id]);
  aplicarEad(ucs, conteudos); // curso com EAD: só as horas presenciais viram dias de aula presencial
  const modo = curso?.arredondamento === 'Por conteúdo' ? 'Por conteúdo' : 'Por UC';
  const d = distribuirCurso(ucs, conteudos, Number(turma.horas_dia), modo);
  return { modo, ucs, conteudos, ...d };
}

module.exports = { distribuicaoDaTurma };
