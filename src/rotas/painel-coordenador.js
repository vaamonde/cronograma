// Painel do coordenador: o que precisa de decisão ou atenção hoje, em uma tela só.
const router = require('express').Router();
const { q, um } = require('../db');
const { exigir, pode } = require('../auth');
const { hojeLocal } = require('../lib/data');
const { carga } = require('../lib/carga-docente');
const { conflitos } = require('./aulas');
const alertas = require('../lib/alertas');
const escopo = require('../lib/escopo');

router.get('/painel-coordenador', async (req, res) => {
  exigir(req.u, 'aulas', 3);
  const un = req.u.unidade_id, hoje = hojeLocal();
  const n = async (sql, p) => Number((await um(sql, p)).n);
  const { listarAlertas } = require('./comunicacao');
  await alertas.garantir(un, conflitos);

  const eT = escopo.turmas(req.u, 't', 'c');
  const eA = escopo.porTurma(req.u, 'turma_id'); // aulas e alunos só das turmas visíveis
  const kpis = {
    turmas: await n(`SELECT COUNT(*) n FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.unidade_id=? AND t.situacao='Em andamento'${eT.sql}`, [un, ...eT.params]),
    aulas_hoje: await n(`SELECT COUNT(*) n FROM aulas WHERE unidade_id=? AND data=? AND status<>'Cancelada'${eA.sql}`, [un, hoje, ...eA.params]),
    sem_docente: await n(`SELECT COUNT(*) n FROM aulas WHERE unidade_id=? AND data BETWEEN ? AND DATE_ADD(?, INTERVAL 14 DAY) AND status='Planejada' AND docente_id IS NULL${eA.sql}`, [un, hoje, hoje, ...eA.params]),
    sem_fechamento: await n(`SELECT COUNT(*) n FROM aulas WHERE unidade_id=? AND data<? AND data>=DATE_SUB(?, INTERVAL 60 DAY) AND status='Planejada'${eA.sql}`, [un, hoje, hoje, ...eA.params]),
    alunos_ativos: await n(`SELECT COUNT(*) n FROM alunos WHERE unidade_id=? AND situacao='Ativo'${eA.sql}`, [un, ...eA.params]),
  };

  const turmas = await q(`SELECT t.id, t.codigo, c.nome curso, t.periodo,
      (SELECT COUNT(*) FROM alunos a WHERE a.turma_id=t.id AND a.situacao='Ativo') alunos,
      (SELECT COUNT(*) FROM aulas x WHERE x.turma_id=t.id AND x.status<>'Cancelada') lancadas,
      (SELECT COUNT(*) FROM aulas x WHERE x.turma_id=t.id AND x.status='Executada') executadas,
      (SELECT COUNT(*) FROM aulas x WHERE x.turma_id=t.id AND x.status='Planejada' AND x.data<?) atrasadas,
      (SELECT MAX(x.data) FROM aulas x WHERE x.turma_id=t.id AND x.status<>'Cancelada') ultima
    FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.unidade_id=? AND t.situacao='Em andamento'${eT.sql} ORDER BY t.codigo LIMIT 60`, [hoje, un, ...eT.params]);

  const pend = [];
  const add = (nivel, texto, rota, qtd) => { if (qtd) pend.push({ nivel, texto: texto.replace('{n}', qtd), rota }); };
  if (pode(req.u, 'reservas')) {
    add('warning', '{n} reserva(s) aguardando o visto da coordenação', 'reservas', await n("SELECT COUNT(*) n FROM reservas WHERE unidade_id=? AND status='Aguardando visto' AND data>=?", [un, hoje]));
    add('info', '{n} pedido(s) de espaço aguardando o responsável pelo espaço', 'reservas', await n("SELECT COUNT(*) n FROM reservas WHERE unidade_id=? AND status='Solicitada' AND data>=?", [un, hoje]));
  }
  if (pode(req.u, 'estoque')) add('warning', '{n} solicitação(ões) de material pendente(s)', 'estoque/solicitacoes', await n("SELECT COUNT(*) n FROM solicitacoes WHERE unidade_id=? AND status='Pendente'", [un]));
  if (pode(req.u, 'funcionarios')) add('warning', '{n} pedido(s) de férias aguardando aprovação', 'funcionarios', await n(`SELECT COUNT(*) n FROM ferias v JOIN funcionario_unidade x ON x.funcionario_id=v.funcionario_id AND x.unidade_id=? WHERE v.situacao='Solicitada'`, [un]));
  if (pode(req.u, 'gprojetos')) {
    add('info', '{n} serviço(s) do Lab Maker para analisar a viabilidade', 'projetos', await n("SELECT COUNT(*) n FROM projetos WHERE unidade_id=? AND tipo='Serviço Lab Maker' AND status='Proposta' AND COALESCE(viabilidade,'A analisar')='A analisar'", [un]));
    add('warning', '{n} projeto(s) com etapa atrasada', 'projetos', await n(`SELECT COUNT(DISTINCT p.id) n FROM projeto_etapas e JOIN projetos p ON p.id=e.projeto_id WHERE p.unidade_id=? AND p.status IN ('Aprovado','Em andamento') AND e.status<>'Concluída' AND e.fim<?`, [un, hoje]));
  }
  add('warning', '{n} aula(s) dos últimos 60 dias ainda sem fechamento (Planejada)', 'aulas/agenda', kpis.sem_fechamento);
  add('danger', '{n} aula(s) dos próximos 14 dias sem docente', 'aulas/agenda', kpis.sem_docente);

  const meus = await escopo.idsEquipe(req.u);
  const cargas = (await carga(un, { semanas: 2 })).filter((d) => !meus || meus.has(d.id)).filter((d) => ['Sobrecarga', 'Acima da meta'].includes(d.situacao))
    .map((d) => ({ id: d.id, nome: d.nome, situacao: d.situacao, media_pct: d.media_pct })).sort((a, b) => (b.media_pct || 0) - (a.media_pct || 0)).slice(0, 8);

  const todos = pode(req.u, 'alertas') ? await listarAlertas(req.u, 'ativos', 60) : [];
  const importantes = todos.filter((a) => ['danger', 'warning'].includes(a.nivel)).slice(0, 10).map((a) => ({ id: a.id, nivel: a.nivel, titulo: a.titulo, texto: a.texto, rota: a.rota }));
  res.json({ hoje, kpis, turmas, pendencias: pend, carga: cargas, alertas: importantes, alertas_total: todos.length });
});

module.exports = { router };
