// Reservas de espaços: pedido do solicitante, aprovação do responsável pelo espaço e visto da coordenação.
// Espaços "Mediante solicitação" (Átrio, biblioteca, Lab Maker aberto...) não recebem aulas fixas: entram aqui.
const router = require('express').Router();
const { q, um, transacao } = require('../db');
const { exigir, auditar, pode } = require('../auth');
const { Erro, dataValida } = require('../lib/validacao');
const { hojeLocal } = require('../lib/data');
const ESC = require('../lib/escala');
const { horariosDaUnidade } = require('./horarios');

const STATUS = ['Solicitada', 'Aguardando visto', 'Aprovada', 'Recusada', 'Realizada', 'Cancelada'];
const ATIVAS = ['Solicitada', 'Aguardando visto', 'Aprovada'];
const hm = (t) => String(t || '').slice(0, 5);
const inteiro = (v) => (Number(v) > 0 ? Math.trunc(Number(v)) : null);
const texto = (v, max, rotulo, obrig = false) => {
  const s = String(v ?? '').replace(/\r\n/g, '\n').trim();
  if (obrig && !s) throw new Erro(`Informe ${rotulo}.`);
  if (s.length > max) throw new Erro(`${rotulo[0].toUpperCase()}${rotulo.slice(1)} passa de ${max} caracteres.`);
  return s || null;
};
const sobrepoe = (a, b) => a.ini < b.fim && b.ini < a.fim;

const ehAdmin = (u) => u.perfil === 'Administrador';
const ehResponsavel = (u, sala) => sala.responsavel_id === u.id || ehAdmin(u);

// Quais botões a pessoa enxerga no pedido (o servidor confere de novo a cada ação)
function acoesDe(r, sala, u) {
  const coord = pode(u, 'reservas', 3);
  const resp = ehResponsavel(u, sala);
  const a = [];
  if (r.status === 'Solicitada' && (resp || (!sala.responsavel_id && coord))) a.push('aprovar');
  if (r.status === 'Aguardando visto' && coord) a.push('visto');
  if (['Solicitada', 'Aguardando visto'].includes(r.status) && (resp || coord)) a.push('recusar');
  if (r.status === 'Aprovada' && coord) a.push('recusar');
  if (ATIVAS.includes(r.status) && (r.solicitante_id === u.id || coord)) a.push('cancelar');
  if (r.status === 'Aprovada' && r.data <= hojeLocal() && (r.solicitante_id === u.id || resp || coord)) a.push('realizada');
  if (r.status === 'Solicitada' && r.solicitante_id === u.id) a.push('editar');
  return a;
}

async function salaDe(id, u, run = q) {
  const s = (await run('SELECT * FROM salas WHERE id=? AND unidade_id=?', [inteiro(id) || 0, u.unidade_id]))[0];
  if (!s) throw new Erro('Espaço não encontrado.', 404);
  return s;
}

// Conflitos do pedido: aulas no mesmo espaço e horário, outras reservas e os mesmos equipamentos
async function conflitosReserva(unidadeId, r, sala, equipIds, run = q) {
  const lista = [];
  const add = (nivel, tipo, textoC) => lista.push({ nivel, tipo, texto: textoC });
  const meu = { ini: ESC.minutos(hm(r.hora_inicio)), fim: ESC.minutos(hm(r.hora_fim)) };
  if (!sala.ativo) add('warning', 'sala', `O espaço ${sala.acronimo} está inativo.`);
  if (sala.capacidade_alunos && Number(r.participantes) > Number(sala.capacidade_alunos)) add('warning', 'capacidade', `${r.participantes} participantes para capacidade de ${sala.capacidade_alunos} em ${sala.acronimo}.`);

  const horarios = await horariosDaUnidade(unidadeId, run);
  const dia = new Date(`${r.data}T12:00:00Z`).getUTCDay();
  const aulas = await run(`SELECT a.periodo, a.modalidade, t.codigo, t.hora_entrada, t.hora_saida, c.acronimo curso
    FROM aulas a JOIN turmas t ON t.id=a.turma_id JOIN cursos c ON c.id=t.curso_id
    WHERE a.unidade_id=? AND a.sala_id=? AND a.data=? AND a.status<>'Cancelada' AND a.modalidade<>'EAD'`, [unidadeId, sala.id, r.data]);
  const vistos = new Set();
  for (const a of aulas) {
    let janela = { ini: ESC.minutos(hm(a.hora_entrada)), fim: ESC.minutos(hm(a.hora_saida)) };
    if (janela.ini === null || janela.fim === null) {
      const j = ESC.janelaPeriodo(horarios, dia, a.periodo);
      janela = j ? { ini: j.inicio, fim: j.fim } : { ini: 0, fim: 24 * 60 };
    }
    if (sobrepoe(meu, janela) && !vistos.has(a.codigo)) {
      vistos.add(a.codigo);
      add('danger', 'aula', `Aula da turma ${a.codigo} (${a.curso}) em ${sala.acronimo} das ${ESC.hhmm(janela.ini)} às ${ESC.hhmm(janela.fim)}.`);
    }
  }
  const outras = await run(`SELECT r.id, r.titulo, r.status, r.hora_inicio, r.hora_fim, r.sala_id, f.nome solicitante FROM reservas r LEFT JOIN funcionarios f ON f.id=r.solicitante_id
    WHERE r.unidade_id=? AND r.data=? AND r.status IN ('Solicitada','Aguardando visto','Aprovada') AND r.id<>?`, [unidadeId, r.data, r.id || 0]);
  const comEquip = new Map();
  if (equipIds.length && outras.length) {
    (await run('SELECT reserva_id, equipamento_id FROM reserva_equipamentos WHERE reserva_id IN (?) AND equipamento_id IN (?)', [outras.map((o) => o.id), equipIds]))
      .forEach((x) => { const s = comEquip.get(x.reserva_id) || []; s.push(x.equipamento_id); comEquip.set(x.reserva_id, s); });
  }
  for (const o of outras) {
    if (!sobrepoe(meu, { ini: ESC.minutos(hm(o.hora_inicio)), fim: ESC.minutos(hm(o.hora_fim)) })) continue;
    const nv = o.status === 'Aprovada' ? 'danger' : 'warning';
    const quem = `${o.solicitante || 'outra pessoa'}, ${hm(o.hora_inicio)} às ${hm(o.hora_fim)}`;
    if (o.sala_id === sala.id) add(nv, 'reserva', `${o.status === 'Aprovada' ? 'Já reservado' : 'Pedido concorrente'} neste espaço: "${o.titulo}" (${quem}).`);
    if (comEquip.has(o.id)) add(nv, 'equipamento', `Equipamento já pedido em "${o.titulo}" (${quem}).`);
  }
  return lista;
}

async function equipamentosDe(id, run = q) {
  return run(`SELECT e.id, e.tipo, e.patrimonio, e.modelo FROM reserva_equipamentos x JOIN equipamentos e ON e.id=x.equipamento_id WHERE x.reserva_id=? ORDER BY e.tipo, e.patrimonio`, [id]);
}
async function reservaDe(id, u, run = q) {
  const r = (await run(`SELECT r.*, s.acronimo sala, s.nome sala_nome, f.nome solicitante, t.codigo turma, ap.nome aprovador, vi.nome visto_por
    FROM reservas r JOIN salas s ON s.id=r.sala_id LEFT JOIN funcionarios f ON f.id=r.solicitante_id LEFT JOIN turmas t ON t.id=r.turma_id
    LEFT JOIN funcionarios ap ON ap.id=r.aprovador_id LEFT JOIN funcionarios vi ON vi.id=r.visto_id WHERE r.id=? AND r.unidade_id=?`, [inteiro(id) || 0, u.unidade_id]))[0];
  if (!r) throw new Erro('Reserva não encontrada.', 404);
  return r;
}
async function hist(run, reservaId, acao, usuario, detalhe) {
  await run('INSERT INTO reserva_hist SET ?', [{ reserva_id: reservaId, acao, usuario_id: usuario, detalhe: detalhe ? String(detalhe).slice(0, 255) : null }]);
}

async function dadosReserva(body, u, run = q) {
  const sala = await salaDe(body.sala_id, u, run);
  if (sala.modo_uso === 'Aula fixa') throw new Erro(`${sala.acronimo} é de aula fixa e não recebe pedidos de uso. Altere o modo de uso do espaço, se for o caso.`);
  if (!sala.ativo) throw new Erro('Este espaço está inativo.');
  const d = {
    sala_id: sala.id,
    titulo: texto(body.titulo, 160, 'o título do evento', true),
    finalidade: texto(body.finalidade, 500, 'a finalidade'),
    data: String(body.data || ''),
    hora_inicio: hm(body.hora_inicio), hora_fim: hm(body.hora_fim),
    participantes: body.participantes === '' || body.participantes == null ? null : Math.trunc(Number(body.participantes)),
    turma_id: inteiro(body.turma_id),
    recursos: texto(body.recursos, 500, 'os recursos'),
  };
  if (!dataValida(d.data)) throw new Erro('Informe uma data válida.');
  const ini = ESC.minutos(d.hora_inicio), fim = ESC.minutos(d.hora_fim);
  if (ini === null || fim === null) throw new Erro('Informe o horário de início e de fim.');
  if (fim <= ini) throw new Erro('O horário de fim precisa ser depois do início.');
  if (d.participantes !== null && !(d.participantes >= 0 && d.participantes <= 5000)) throw new Erro('Quantidade de participantes inválida.');
  if (d.turma_id && !(await run('SELECT id FROM turmas WHERE id=? AND unidade_id=?', [d.turma_id, u.unidade_id]))[0]) throw new Erro('Turma inválida para esta unidade.');
  const ids = [...new Set((Array.isArray(body.equipamentos) ? body.equipamentos : []).map(inteiro).filter(Boolean))];
  if (ids.length > 100) throw new Erro('Equipamentos demais em um único pedido.');
  if (ids.length) {
    const ok = await run('SELECT id FROM equipamentos WHERE unidade_id=? AND id IN (?)', [u.unidade_id, ids]);
    if (ok.length !== ids.length) throw new Erro('Algum equipamento é inválido para esta unidade.');
  }
  return { d, sala, equip: ids };
}

// ---------- consultas ----------
router.get('/reservas/espacos', async (req, res) => {
  exigir(req.u, 'reservas');
  res.json(await q(`SELECT s.id, s.acronimo, s.nome, s.tipo, s.modo_uso, s.capacidade_alunos, s.responsavel_id, f.nome responsavel
    FROM salas s LEFT JOIN funcionarios f ON f.id=s.responsavel_id WHERE s.unidade_id=? AND s.ativo=1 AND s.modo_uso<>'Aula fixa' ORDER BY s.acronimo`, [req.u.unidade_id]));
});
router.get('/reservas/equipamentos', async (req, res) => {
  exigir(req.u, 'reservas');
  res.json(await q(`SELECT e.id, e.tipo, e.patrimonio, e.modelo, e.sala_id, s.acronimo sala FROM equipamentos e LEFT JOIN salas s ON s.id=e.sala_id
    WHERE e.unidade_id=? AND e.situacao NOT LIKE 'Baix%' ORDER BY e.tipo, e.patrimonio LIMIT 1000`, [req.u.unidade_id]));
});

router.get('/reservas', async (req, res) => {
  exigir(req.u, 'reservas');
  const w = ['r.unidade_id=?']; const p = [req.u.unidade_id];
  const { de, ate, status, sala_id: sala, minhas, pendentes } = req.query;
  if (de && dataValida(de)) { w.push('r.data>=?'); p.push(de); }
  if (ate && dataValida(ate)) { w.push('r.data<=?'); p.push(ate); }
  if (STATUS.includes(status)) { w.push('r.status=?'); p.push(status); }
  if (inteiro(sala)) { w.push('r.sala_id=?'); p.push(inteiro(sala)); }
  if (minhas === '1') { w.push('r.solicitante_id=?'); p.push(req.u.id); }
  if (pendentes === '1') { // o que espera por mim: aprovar como responsável ou dar o visto
    const partes = ["(r.status='Solicitada' AND (s.responsavel_id=?" + (pode(req.u, 'reservas', 3) ? ' OR s.responsavel_id IS NULL' : '') + '))'];
    p.push(req.u.id);
    if (pode(req.u, 'reservas', 3)) partes.push("r.status='Aguardando visto'");
    w.push(`(${partes.join(' OR ')})`);
  }
  const r = await q(`SELECT r.id, r.sala_id, r.solicitante_id, r.titulo, r.data, r.hora_inicio, r.hora_fim, r.participantes, r.status, r.motivo, s.acronimo sala, s.responsavel_id, f.nome solicitante, t.codigo turma
    FROM reservas r JOIN salas s ON s.id=r.sala_id LEFT JOIN funcionarios f ON f.id=r.solicitante_id LEFT JOIN turmas t ON t.id=r.turma_id
    WHERE ${w.join(' AND ')} ORDER BY r.data, r.hora_inicio LIMIT 500`, p);
  res.json(r.map((x) => ({ ...x, hora_inicio: hm(x.hora_inicio), hora_fim: hm(x.hora_fim), acoes: acoesDe(x, { responsavel_id: x.responsavel_id }, req.u) })));
});

router.get('/reservas/:id', async (req, res) => {
  exigir(req.u, 'reservas');
  const r = await reservaDe(req.params.id, req.u);
  const sala = await salaDe(r.sala_id, req.u);
  const equip = await equipamentosDe(r.id);
  const conflitos = ATIVAS.includes(r.status) ? await conflitosReserva(req.u.unidade_id, r, sala, equip.map((e) => e.id)) : [];
  const historico = await q('SELECT h.acao, h.detalhe, h.criado_em, f.nome usuario FROM reserva_hist h LEFT JOIN funcionarios f ON f.id=h.usuario_id WHERE h.reserva_id=? ORDER BY h.id DESC', [r.id]);
  const resp = sala.responsavel_id ? (await um('SELECT nome FROM funcionarios WHERE id=?', [sala.responsavel_id]))?.nome : null;
  res.json({ ...r, hora_inicio: hm(r.hora_inicio), hora_fim: hm(r.hora_fim), responsavel_espaco: resp, equipamentos: equip, conflitos, historico, acoes: acoesDe(r, sala, req.u) });
});

// ---------- pedido ----------
// Cria o pedido (usado pela tela de Reservas e pela apresentação de projetos)
async function criarReserva(u, corpo, extra = {}) {
  const { d, sala, equip } = await dadosReserva(corpo || {}, u);
  if (d.data < hojeLocal()) throw new Erro('Não é possível pedir uma data que já passou.');
  const status = sala.responsavel_id ? 'Solicitada' : 'Aguardando visto';
  const id = await transacao(async (tq) => {
    const r = await tq('INSERT INTO reservas SET ?', [{ ...d, ...extra, unidade_id: u.unidade_id, solicitante_id: u.id, status }]);
    if (equip.length) await tq('INSERT INTO reserva_equipamentos VALUES ?', [equip.map((e) => [r.insertId, e])]);
    await hist(tq, r.insertId, 'solicitar', u.id, status === 'Solicitada' ? null : 'Espaço sem responsável: segue direto para o visto da coordenação');
    return r.insertId;
  });
  const r = await reservaDe(id, u);
  return { id, status, avisos: await conflitosReserva(u.unidade_id, r, sala, equip) };
}
router.post('/reservas', async (req, res) => {
  exigir(req.u, 'reservas', 2);
  const r = await criarReserva(req.u, req.body);
  await auditar(req, 'incluir', 'reservas', r.id);
  res.status(201).json(r);
});

router.put('/reservas/:id', async (req, res) => {
  exigir(req.u, 'reservas', 2);
  const r = await reservaDe(req.params.id, req.u);
  if (r.solicitante_id !== req.u.id && !pode(req.u, 'reservas', 3)) throw new Erro('Só quem pediu altera o pedido.', 403);
  if (r.status !== 'Solicitada' && r.status !== 'Aguardando visto') throw new Erro('O pedido só pode ser alterado antes da aprovação. Cancele e faça um novo.');
  const { d, sala, equip } = await dadosReserva(req.body || {}, req.u);
  if (d.data < hojeLocal()) throw new Erro('Não é possível pedir uma data que já passou.');
  await transacao(async (tq) => {
    // alteração volta o pedido para o início do fluxo
    const status = sala.responsavel_id ? 'Solicitada' : 'Aguardando visto';
    await tq('UPDATE reservas SET ?, aprovador_id=NULL, aprovado_em=NULL, visto_id=NULL, visto_em=NULL, motivo=NULL WHERE id=?', [{ ...d, status }, r.id]);
    await tq('DELETE FROM reserva_equipamentos WHERE reserva_id=?', [r.id]);
    if (equip.length) await tq('INSERT INTO reserva_equipamentos VALUES ?', [equip.map((e) => [r.id, e])]);
    await hist(tq, r.id, 'alterar', req.u.id, 'Pedido alterado: a aprovação recomeça');
  });
  await auditar(req, 'alterar', 'reservas', r.id);
  res.json({ id: r.id, avisos: await conflitosReserva(req.u.unidade_id, { ...r, ...d, id: r.id }, sala, equip) });
});

// ---------- decisões ----------
router.post('/reservas/:id/decisao', async (req, res) => {
  exigir(req.u, 'reservas', 2);
  const acao = String(req.body?.acao || '');
  const motivo = texto(req.body?.motivo, 255, 'o motivo');
  const r = await reservaDe(req.params.id, req.u);
  const sala = await salaDe(r.sala_id, req.u);
  if (!acoesDe(r, sala, req.u).includes(acao)) throw new Erro('Esta ação não está disponível para você neste pedido.', 403);
  if (acao === 'recusar' && !motivo) throw new Erro('Informe o motivo da recusa.');
  const equip = (await equipamentosDe(r.id)).map((e) => e.id);
  const bloqueios = async () => {
    const c = (await conflitosReserva(req.u.unidade_id, r, sala, equip)).filter((x) => x.nivel === 'danger');
    if (c.length) throw new Erro(`Não é possível aprovar: ${c.map((x) => x.texto).join(' ')}`, 409);
  };
  const coord = pode(req.u, 'reservas', 3);
  await transacao(async (tq) => {
    if (acao === 'aprovar') {
      // responsável que também é coordenação aprova e dá o visto num clique só
      const direto = coord;
      if (direto) await bloqueios();
      await tq('UPDATE reservas SET status=?, aprovador_id=?, aprovado_em=NOW(), visto_id=?, visto_em=? WHERE id=?',
        [direto ? 'Aprovada' : 'Aguardando visto', req.u.id, direto ? req.u.id : null, direto ? new Date() : null, r.id]);
      await hist(tq, r.id, 'aprovar', req.u.id, direto ? 'Aprovada com visto da coordenação' : 'Aprovada pelo responsável: aguarda o visto da coordenação');
    } else if (acao === 'visto') {
      await bloqueios();
      await tq("UPDATE reservas SET status='Aprovada', visto_id=?, visto_em=NOW() WHERE id=?", [req.u.id, r.id]);
      await hist(tq, r.id, 'visto', req.u.id, 'Visto da coordenação');
    } else if (acao === 'recusar') {
      await tq("UPDATE reservas SET status='Recusada', motivo=? WHERE id=?", [motivo, r.id]);
      await hist(tq, r.id, 'recusar', req.u.id, motivo);
    } else if (acao === 'cancelar') {
      await tq("UPDATE reservas SET status='Cancelada', motivo=? WHERE id=?", [motivo, r.id]);
      await hist(tq, r.id, 'cancelar', req.u.id, motivo);
    } else if (acao === 'realizada') {
      await tq("UPDATE reservas SET status='Realizada' WHERE id=?", [r.id]);
      await hist(tq, r.id, 'realizada', req.u.id, null);
    } else throw new Erro('Ação inválida.');
  });
  await auditar(req, 'alterar', 'reservas', r.id);
  res.json({ ok: true, status: (await reservaDe(r.id, req.u)).status });
});

module.exports = { router, conflitosReserva, criarReserva, STATUS };
