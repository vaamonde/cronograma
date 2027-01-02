// Chamada das aulas executadas e controle de faltas por aluno e UC
const router = require('express').Router();
const { q, um, transacao } = require('../db');
const { exigir, auditar, pode } = require('../auth');
const { Erro } = require('../lib/validacao');
const { calcularTurma, gruposDosAlunos } = require('../lib/frequencia');
const { SITUACOES_SAIDA } = require('../lib/listas-padrao');
const parametros = require('../lib/parametros');

const nivelAulas = (u) => u.permissoes?.aulas || 0;

async function aulaDe(id, u) {
  const a = await um(`SELECT a.*, t.codigo turma, t.curso_id, k.uc_id, x.numero uc_numero, x.nome uc_nome, x.controla_frequencia FROM aulas a JOIN turmas t ON t.id=a.turma_id
    LEFT JOIN conteudos k ON k.id=a.conteudo_id LEFT JOIN ucs x ON x.id=k.uc_id WHERE a.id=? AND a.unidade_id=?`, [Number(id) || 0, u.unidade_id]);
  if (!a) throw new Erro('Aula não encontrada.', 404);
  await require('../lib/escopo').exigirTurma(u, { id: a.turma_id }, Erro);
  return a;
}
// A coordenação (Aulas nível 3) faz a chamada de qualquer aula; o docente, só das suas
function podeChamar(u, a) {
  exigir(u, 'aulas', 2);
  if (nivelAulas(u) < 3 && a.docente_id !== u.id && a.docente2_id !== u.id) throw new Erro('Você só faz a chamada das suas aulas.', 403);
}
async function alunosDaAula(a) {
  const todos = await q(`SELECT id, numero, nome, nome_social, situacao FROM alunos WHERE turma_id=? AND situacao<>'Fila de espera' ORDER BY COALESCE(numero, 9999), nome`, [a.turma_id]);
  const grupo = gruposDosAlunos(todos);
  const saiu = a.uc_id ? new Set((await q('SELECT aluno_id FROM aluno_uc WHERE uc_id=? AND status IN (?)', [a.uc_id, SITUACOES_SAIDA])).map((x) => x.aluno_id)) : new Set();
  return todos.filter((al) => al.situacao === 'Ativo' && !saiu.has(al.id) && (a.grupo === 'Todos' || grupo.get(al.id) === a.grupo));
}

router.get('/aulas/:id/chamada', async (req, res) => {
  const a = await aulaDe(req.params.id, req.u);
  podeChamar(req.u, a);
  const alunos = await alunosDaAula(a);
  const marcas = new Map((await q('SELECT aluno_id, situacao, obs FROM frequencia WHERE aula_id=?', [a.id])).map((f) => [f.aluno_id, f]));
  const resumo = a.uc_id ? await calcularTurma(a.turma_id, req.u.unidade_id) : null;
  res.json({
    aula: { id: a.id, data: a.data, status: a.status, turma_id: a.turma_id, turma: a.turma, uc: a.uc_numero ? `UC ${a.uc_numero} - ${a.uc_nome}` : (a.titulo || a.tipo), horas: Number(a.horas), grupo: a.grupo, chamada_em: a.chamada_em, controla_frequencia: a.uc_id ? Boolean(a.controla_frequencia) : false },
    alunos: alunos.map((al) => {
      const r = resumo?.alunos.find((x) => x.id === al.id)?.ucs[a.uc_id];
      return { id: al.id, numero: al.numero, nome: al.nome_social || al.nome, situacao: marcas.get(al.id)?.situacao || 'Presente', obs: marcas.get(al.id)?.obs || '',
        faltas_h: r?.faltas_h ?? null, limite_h: r?.limite_h ?? null, status_uc: r?.status || null };
    }),
  });
});

router.put('/aulas/:id/chamada', async (req, res) => {
  const a = await aulaDe(req.params.id, req.u);
  podeChamar(req.u, a);
  if (a.status !== 'Executada') throw new Erro('Marque a aula como executada antes de fazer a chamada.', 409);
  const faltas = Array.isArray(req.body?.faltas) ? req.body.faltas : [];
  const permitidos = new Map((await alunosDaAula(a)).map((x) => [x.id, x]));
  const linhas = [];
  for (const f of faltas) {
    const id = Number(f?.aluno_id);
    if (!permitidos.has(id)) throw new Erro('Aluno não pertence a esta aula (turma, grupo ou UC).');
    if (!['Falta', 'Abonada'].includes(f.situacao)) continue; // Presente: não grava
    if (linhas.some((l) => l[1] === id)) throw new Erro('Aluno repetido na chamada.');
    linhas.push([a.id, id, f.situacao, String(f.obs || '').trim().slice(0, 160) || null, req.u.id]);
  }
  await transacao(async (tq) => {
    await tq('DELETE FROM frequencia WHERE aula_id=?', [a.id]);
    if (linhas.length) await tq('INSERT INTO frequencia (aula_id, aluno_id, situacao, obs, registrado_por) VALUES ?', [linhas]);
    await tq('UPDATE aulas SET chamada_em=NOW() WHERE id=?', [a.id]);
    // Aula de 3,5 h dividida em dois conteúdos no mesmo dia (horas correndo na UC): a chamada do dia vale para as aulas
    // do mesmo dia ainda sem chamada; quem faltou o dia falta nos dois trechos e cada trecho pode ser ajustado depois.
    const irmas = await tq(`SELECT x.id, x.turma_id, x.grupo, COALESCE(k.uc_id, x.uc_id) uc_id FROM aulas x LEFT JOIN conteudos k ON k.id=x.conteudo_id
      WHERE x.turma_id=? AND x.data=? AND x.grupo=? AND x.id<>? AND x.status='Executada' AND x.chamada_em IS NULL AND x.tipo='Aula'`, [a.turma_id, a.data, a.grupo, a.id]);
    for (const ir of irmas) {
      const ok = new Set((await alunosDaAula(ir)).map((x) => x.id));
      const ls = linhas.filter((l) => ok.has(l[1])).map((l) => [ir.id, l[1], l[2], l[3], l[4]]);
      if (ls.length) await tq('INSERT INTO frequencia (aula_id, aluno_id, situacao, obs, registrado_por) VALUES ?', [ls]);
      await tq('UPDATE aulas SET chamada_em=NOW() WHERE id=?', [ir.id]);
    }
  });
  await auditar(req, 'chamada', 'aulas', a.id);
  const resumo = a.uc_id ? await calcularTurma(a.turma_id, req.u.unidade_id) : null;
  const avisos = resumo ? resumo.alunos.filter((x) => linhas.some((l) => l[1] === x.id) && ['Atenção', 'Excedeu o limite'].includes(x.ucs[a.uc_id]?.status))
    .map((x) => ({ aluno: x.nome, status: x.ucs[a.uc_id].status, faltas_h: x.ucs[a.uc_id].faltas_h, limite_h: x.ucs[a.uc_id].limite_h })) : [];
  res.json({ faltas: linhas.length, avisos });
});

// Matriz da turma: alunos x UCs
router.get('/turmas/:id/frequencia', async (req, res) => {
  exigir(req.u, 'alunos');
  const r = await calcularTurma(Number(req.params.id) || 0, req.u.unidade_id);
  if (!r) throw new Erro('Turma não encontrada.', 404);
  res.json({ ...r, limite_seguidas: await parametros.valor(req.u.unidade_id, 'alerta_faltas_seguidas') });
});

// Detalhe de um aluno: faltas por UC e cada falta lançada
router.get('/alunos/:id/frequencia', async (req, res) => {
  exigir(req.u, 'alunos');
  const al = await um('SELECT id, turma_id, nome FROM alunos WHERE id=? AND unidade_id=?', [Number(req.params.id) || 0, req.u.unidade_id]);
  if (!al) throw new Erro('Aluno não encontrado.', 404);
  const r = await calcularTurma(al.turma_id, req.u.unidade_id);
  const eu = r.alunos.find((x) => x.id === al.id);
  const lancadas = await q(`SELECT f.situacao, f.obs, a.id aula_id, a.data, a.horas, x.numero uc_numero, x.nome uc_nome FROM frequencia f JOIN aulas a ON a.id=f.aula_id LEFT JOIN conteudos k ON k.id=a.conteudo_id
    LEFT JOIN ucs x ON x.id=k.uc_id WHERE f.aluno_id=? ORDER BY a.data DESC`, [al.id]);
  res.json({ aluno: { id: al.id, nome: al.nome, grupo: eu?.grupo || null }, ucs: r.ucs.filter((u) => u.controla).map((u) => ({ ...u, ...(eu?.ucs[u.id] || {}) })), faltas: lancadas });
});

module.exports = { router };
