// Faltas por aluno e UC, com base nas aulas executadas e na chamada. Em décimos de hora (3,5h não vira 3,4999).
const { q } = require('../db');
const { calcularUc, dec, horas } = require('./carga');
const { SITUACOES_SAIDA } = require('./listas-padrao');

const ATENCAO = 0.8; // a partir de 80% do limite de faltas o aluno entra em atenção

// Turma dividida: o grupo A é a primeira metade da lista em ordem alfabética, o B a segunda
function gruposDosAlunos(alunos) {
  const ordem = [...alunos].filter((a) => a.situacao === 'Ativo').sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const corte = Math.ceil(ordem.length / 2);
  return new Map(ordem.map((a, i) => [a.id, i < corte ? 'A' : 'B']));
}

async function calcularTurma(turmaId, unidadeId) {
  const [turma] = await q('SELECT t.*, c.acronimo curso_acronimo, c.frequencia_minima, c.horas_dia_diurno, c.horas_dia_noturno, c.arredondamento, c.tolerancia_excesso FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.id=? AND t.unidade_id=?', [turmaId, unidadeId]);
  if (!turma) return null;
  const ucs = await q('SELECT * FROM ucs WHERE curso_id=? ORDER BY numero', [turma.curso_id]);
  const conteudos = await q('SELECT k.* FROM conteudos k JOIN ucs x ON x.id=k.uc_id WHERE x.curso_id=?', [turma.curso_id]);
  const alunos = await q(`SELECT id, numero, nome, nome_social, situacao FROM alunos WHERE turma_id=? AND situacao<>'Fila de espera' ORDER BY COALESCE(numero, 9999), nome`, [turma.id]);
  const grupo = gruposDosAlunos(alunos);
  const aulas = await q(`SELECT a.id, a.data, a.horas, a.grupo, a.docente_id, a.chamada_em, k.uc_id FROM aulas a JOIN conteudos k ON k.id=a.conteudo_id
    WHERE a.turma_id=? AND a.status='Executada' ORDER BY a.data, a.id`, [turma.id]);
  const freq = aulas.length ? await q('SELECT aula_id, aluno_id, situacao FROM frequencia WHERE aula_id IN (?)', [aulas.map((x) => x.id)]) : [];
  const faltaDe = new Map(freq.map((f) => [`${f.aula_id}:${f.aluno_id}`, f.situacao]));
  const saiuDaUc = new Map((await q('SELECT aluno_id, uc_id, status FROM aluno_uc WHERE aluno_id IN (?)', [[0, ...alunos.map((a) => a.id)]])).map((x) => [`${x.aluno_id}:${x.uc_id}`, x.status]));

  const infoUc = ucs.map((uc) => {
    const calc = calcularUc(uc, conteudos.filter((k) => k.uc_id === uc.id), turma);
    const dela = aulas.filter((a) => a.uc_id === uc.id);
    return { id: uc.id, numero: uc.numero, nome: uc.nome, ch: Number(uc.ch), controla: Boolean(uc.controla_frequencia), limite_h: calc.limite_falta_h,
      ministradas_h: horas(dela.reduce((s, a) => s + dec(a.horas), 0)), aulas: dela.length, docente_ref: dela.at(-1)?.docente_id || null, sem_chamada: dela.filter((a) => !a.chamada_em).length };
  }).filter((u) => u.ministradas_h > 0 || u.controla);

  const linhas = alunos.map((al) => {
    const porUc = {};
    for (const u of infoUc) {
      if (!u.controla) continue;
      const sair = SITUACOES_SAIDA.includes(saiuDaUc.get(`${al.id}:${u.id}`));
      let min = 0, falta = 0, abon = 0;
      for (const a of aulas.filter((x) => x.uc_id === u.id)) {
        if (a.grupo !== 'Todos' && grupo.get(al.id) && a.grupo !== grupo.get(al.id)) continue; // aula do outro grupo
        min += dec(a.horas);
        const s = faltaDe.get(`${a.id}:${al.id}`);
        if (s === 'Falta') falta += dec(a.horas); else if (s === 'Abonada') abon += dec(a.horas);
      }
      const limite = u.limite_h === null ? null : dec(u.limite_h);
      const usado = limite ? falta / limite : (falta > 0 ? 2 : 0);
      porUc[u.id] = { ministradas_h: horas(min), faltas_h: horas(falta), abonadas_h: horas(abon), limite_h: u.limite_h, restante_h: limite === null ? null : horas(Math.max(limite - falta, 0)),
        frequencia_pct: min ? Math.round((1 - falta / min) * 1000) / 10 : null, saiu: sair,
        status: sair ? 'Fora da UC' : limite !== null && falta > limite ? 'Excedeu o limite' : usado >= ATENCAO ? 'Atenção' : 'Regular' };
    }
    return { id: al.id, numero: al.numero, nome: al.nome, nome_social: al.nome_social, situacao: al.situacao, grupo: grupo.get(al.id) || null, ucs: porUc };
  });
  return { turma: { id: turma.id, codigo: turma.codigo, curso: turma.curso_acronimo, frequencia_minima: turma.frequencia_minima, periodo: turma.periodo }, ucs: infoUc, alunos: linhas };
}

module.exports = { calcularTurma, gruposDosAlunos, ATENCAO };
