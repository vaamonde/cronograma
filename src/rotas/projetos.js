// Projetos: Projeto Integrador (por turma), serviços/projetos externos do Lab Maker e projetos internos.
// Uma única entidade, com etapas (Gantt), equipe, orientações, materiais baixados do estoque, horas dos professores,
// anexos, apresentação reservada no Átrio e acervo pesquisável (só resumo e anexos).
const router = require('express').Router();
const express = require('express');
const { q, um, transacao } = require('../db');
const { exigir, pode, auditar } = require('../auth');
const { Erro, dataValida } = require('../lib/validacao');
const { hojeLocal } = require('../lib/data');
const { gravar, apagar } = require('../lib/arquivos');
const parametros = require('../lib/parametros');
const { criarReserva } = require('./reservas');
const estoque = require('./estoque');

const TIPOS = ['Projeto Integrador', 'Serviço Lab Maker', 'Interno'];
const STATUS = ['Proposta', 'Aprovado', 'Em andamento', 'Pausado', 'Concluído', 'Cancelado'];
const STATUS_ETAPA = ['Pendente', 'Em andamento', 'Concluída'];
const VIABILIDADE = ['A analisar', 'Viável', 'Inviável'];
const PAPEIS = ['Líder', 'Membro', 'Orientador', 'Professor', 'Apoio'];
const ETAPAS_PADRAO = ['Proposta', 'Planejamento', 'Execução', 'Apresentação'];
const ETAPAS_EXTERNO = ['Levantamento e escopo', 'Projeto', 'Execução', 'Entrega e aceite'];
const MB = 15 * 1024 * 1024;

const inteiro = (v) => (Number(v) > 0 ? Math.trunc(Number(v)) : null);
const texto = (v, max, rotulo, obrig = false) => {
  const s = String(v ?? '').replace(/\r\n/g, '\n').trim();
  if (obrig && !s) throw new Erro(`Informe ${rotulo}.`);
  if (s.length > max) throw new Erro(`${rotulo[0].toUpperCase()}${rotulo.slice(1)} passa de ${max} caracteres.`);
  return s || null;
};
const dia = (v, rotulo, obrig = false) => {
  if (v === undefined || v === null || v === '') { if (obrig) throw new Erro(`Informe ${rotulo}.`); return null; }
  if (!dataValida(String(v))) throw new Erro(`Data inválida em ${rotulo}.`);
  return String(v);
};
const pct = (v) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new Erro('O percentual vai de 0 a 100.');
  return n;
};
const dinheiro = (v, rotulo) => {
  const n = Number(String(v ?? 0).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 99999999) throw new Erro(`Valor inválido em ${rotulo}.`);
  return Math.round(n * 100) / 100;
};

async function projetoDe(id, u, run = q) {
  const p = (await run('SELECT * FROM projetos WHERE id=? AND unidade_id=?', [Number(id) || 0, u.unidade_id]))[0];
  if (!p) throw new Erro('Projeto não encontrado.', 404);
  return p;
}
// Nível 3 (coordenação) edita qualquer projeto; nível 2 só os seus (criador, orientador, líder ou equipe)
async function podeEditar(u, p) {
  if (pode(u, 'gprojetos', 3)) return true;
  if (!pode(u, 'gprojetos', 2)) return false;
  if (p.criado_por === u.id || p.orientador_id === u.id || p.lider_id === u.id) return true;
  return Boolean(await um('SELECT 1 x FROM projeto_membros WHERE projeto_id=? AND funcionario_id=?', [p.id, u.id]));
}
async function editavel(req) {
  exigir(req.u, 'gprojetos', 2);
  const p = await projetoDe(req.params.id, req.u);
  if (!await podeEditar(req.u, p)) throw new Erro('Só quem participa do projeto ou a coordenação pode alterá-lo.', 403);
  return p;
}
async function funcionarioOk(id, u) {
  if (!id) return null;
  if (!await um('SELECT f.id FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.id=?', [u.unidade_id, id])) throw new Erro('Professor inválido para esta unidade.');
  return id;
}

async function dadosProjeto(body, u, atual = null) {
  const tipo = atual?.tipo || body.tipo;
  if (!TIPOS.includes(tipo)) throw new Erro('Escolha o tipo do projeto.');
  const status = body.status ?? atual?.status ?? 'Proposta';
  if (!STATUS.includes(status)) throw new Erro('Situação inválida.');
  const d = {
    tipo, status,
    titulo: texto(body.titulo, 200, 'o título', true),
    resumo: texto(body.resumo, 8000, 'o resumo'),
    tecnologias: texto(body.tecnologias, 300, 'as tecnologias'),
    turma_id: inteiro(body.turma_id), uc_id: inteiro(body.uc_id),
    modalidade: ['Individual', 'Grupo'].includes(body.modalidade) ? body.modalidade : null,
    orientador_id: await funcionarioOk(inteiro(body.orientador_id), u),
    lider_id: await funcionarioOk(inteiro(body.lider_id), u),
    data_inicio: dia(body.data_inicio, 'início'), data_fim: dia(body.data_fim, 'término'),
    percentual: body.percentual === undefined ? (atual?.percentual ?? 0) : pct(body.percentual),
    solicitante: texto(body.solicitante, 160, 'o solicitante'), solicitante_contato: texto(body.solicitante_contato, 160, 'o contato'),
    parceiro_id: inteiro(body.parceiro_id),
    escopo: texto(body.escopo, 8000, 'o escopo'),
    viabilidade: VIABILIDADE.includes(body.viabilidade) ? body.viabilidade : (tipo === 'Serviço Lab Maker' ? 'A analisar' : null),
    viabilidade_obs: texto(body.viabilidade_obs, 500, 'a observação de viabilidade'),
    entrega_prevista: dia(body.entrega_prevista, 'entrega prevista'),
    outros_custos: dinheiro(body.outros_custos, 'outros custos'),
  };
  if (d.data_inicio && d.data_fim && d.data_fim < d.data_inicio) throw new Erro('O término não pode ser antes do início.');
  if (tipo === 'Serviço Lab Maker' && !d.solicitante) throw new Erro('Informe o solicitante do serviço.');
  if (d.turma_id && !await um('SELECT id FROM turmas WHERE id=? AND unidade_id=?', [d.turma_id, u.unidade_id])) throw new Erro('Turma inválida.');
  if (d.uc_id && !await um('SELECT u.id FROM ucs u JOIN cursos c ON c.id=u.curso_id WHERE u.id=? AND c.unidade_id=?', [d.uc_id, u.unidade_id])) throw new Erro('Unidade curricular inválida.');
  if (d.parceiro_id && !await um('SELECT id FROM parceiros WHERE id=? AND unidade_id=?', [d.parceiro_id, u.unidade_id])) throw new Erro('Parceiro inválido.');
  if (tipo === 'Projeto Integrador' && !d.turma_id) throw new Erro('O Projeto Integrador precisa de uma turma.');
  if (status === 'Concluído') d.percentual = 100;
  return d;
}

const SQL_LISTA = `SELECT p.id, p.tipo, p.titulo, p.status, p.percentual, p.turma_id, t.codigo turma, p.data_inicio, p.data_fim, p.entrega_prevista, p.viabilidade,
    p.solicitante, p.tecnologias, p.modalidade, o.nome orientador, l.nome lider, p.reserva_id,
    (SELECT COUNT(*) FROM projeto_membros m WHERE m.projeto_id=p.id AND m.aluno_id IS NOT NULL) alunos
  FROM projetos p LEFT JOIN turmas t ON t.id=p.turma_id LEFT JOIN funcionarios o ON o.id=p.orientador_id LEFT JOIN funcionarios l ON l.id=p.lider_id`;

router.get('/gestao-projetos/opcoes', async (req, res) => {
  exigir(req.u, 'gprojetos');
  const un = req.u.unidade_id;
  res.json({
    tipos: TIPOS, status: STATUS, status_etapa: STATUS_ETAPA, viabilidade: VIABILIDADE, papeis: PAPEIS,
    turmas: await q("SELECT id, codigo, curso_id FROM turmas WHERE unidade_id=? ORDER BY (situacao='Encerrada'), codigo", [un]),
    ucs: await q('SELECT u.id, u.nome, u.curso_id FROM ucs u JOIN cursos c ON c.id=u.curso_id WHERE c.unidade_id=? ORDER BY u.nome', [un]),
    cursos: await q('SELECT id, nome FROM cursos WHERE unidade_id=? ORDER BY nome', [un]),
    professores: await q("SELECT f.id, f.nome FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1 AND f.perfil IN ('Docente','Coordenador') ORDER BY f.nome", [un]),
    parceiros: await q('SELECT id, nome FROM parceiros WHERE unidade_id=? AND ativo=1 ORDER BY nome', [un]),
    nivel: req.u.permissoes.gprojetos || 0,
    valor_hora: Number((await parametros.todos(un)).projeto_valor_hora || 0),
  });
});

router.get('/gestao-projetos/alunos', async (req, res) => {
  exigir(req.u, 'gprojetos');
  const t = inteiro(req.query.turma_id);
  if (!t) return res.json([]);
  res.json(await q("SELECT id, COALESCE(nome_social, nome) nome FROM alunos WHERE unidade_id=? AND turma_id=? AND situacao='Ativo' ORDER BY nome", [req.u.unidade_id, t]));
});
router.get('/gestao-projetos', async (req, res) => {
  exigir(req.u, 'gprojetos');
  const cond = ['p.unidade_id=?']; const par = [req.u.unidade_id];
  if (TIPOS.includes(req.query.tipo)) { cond.push('p.tipo=?'); par.push(req.query.tipo); }
  if (STATUS.includes(req.query.status)) { cond.push('p.status=?'); par.push(req.query.status); }
  if (req.query.ativos === '1') cond.push("p.status NOT IN ('Concluído','Cancelado')");
  if (inteiro(req.query.turma_id)) { cond.push('p.turma_id=?'); par.push(inteiro(req.query.turma_id)); }
  if (req.query.meus === '1') {
    cond.push('(p.criado_por=? OR p.orientador_id=? OR p.lider_id=? OR EXISTS (SELECT 1 FROM projeto_membros m WHERE m.projeto_id=p.id AND m.funcionario_id=?))');
    par.push(req.u.id, req.u.id, req.u.id, req.u.id);
  }
  res.json(await q(`${SQL_LISTA} WHERE ${cond.join(' AND ')} ORDER BY FIELD(p.status,'Em andamento','Aprovado','Proposta','Pausado','Concluído','Cancelado'), p.data_fim IS NULL, p.data_fim, p.id DESC LIMIT 500`, par));
});

// ---------- Acervo: só resumo e anexos, pesquisável por curso, tecnologia ou ano ----------
router.get('/gestao-projetos/acervo', async (req, res) => {
  exigir(req.u, 'gprojetos');
  const cond = ["p.unidade_id=?", "p.status='Concluído'", "p.tipo='Projeto Integrador'"]; const par = [req.u.unidade_id];
  if (inteiro(req.query.curso_id)) { cond.push('t.curso_id=?'); par.push(inteiro(req.query.curso_id)); }
  if (/^\d{4}$/.test(req.query.ano || '')) { cond.push('YEAR(COALESCE(p.data_fim, p.atualizado_em))=?'); par.push(Number(req.query.ano)); }
  const busca = String(req.query.q || '').trim().slice(0, 80);
  if (busca) {
    const like = `%${busca.replace(/[%_\\]/g, '\\$&')}%`;
    cond.push('(p.titulo LIKE ? OR p.tecnologias LIKE ? OR p.resumo LIKE ?)'); par.push(like, like, like);
  }
  res.json(await q(`SELECT p.id, p.titulo, p.resumo, p.tecnologias, p.modalidade, t.codigo turma, c.nome curso, YEAR(COALESCE(p.data_fim, p.atualizado_em)) ano,
      (SELECT COUNT(*) FROM projeto_arquivos a WHERE a.projeto_id=p.id) anexos
    FROM projetos p JOIN turmas t ON t.id=p.turma_id JOIN cursos c ON c.id=t.curso_id WHERE ${cond.join(' AND ')} ORDER BY ano DESC, p.titulo LIMIT 300`, par));
});

// ---------- Banco de ideias do docente ----------
router.get('/gestao-projetos/ideias', async (req, res) => {
  exigir(req.u, 'gprojetos');
  const cond = ['i.unidade_id=?']; const par = [req.u.unidade_id];
  if (req.query.todas !== '1') cond.push('i.ativo=1');
  if (inteiro(req.query.curso_id)) { cond.push('(i.curso_id=? OR i.curso_id IS NULL)'); par.push(inteiro(req.query.curso_id)); }
  res.json(await q(`SELECT i.id, i.titulo, i.descricao, i.tecnologias, i.curso_id, c.nome curso, i.docente_id, f.nome docente, i.ativo,
      (SELECT COUNT(*) FROM projetos p WHERE p.ideia_id=i.id) usos
    FROM projeto_ideias i LEFT JOIN cursos c ON c.id=i.curso_id LEFT JOIN funcionarios f ON f.id=i.docente_id WHERE ${cond.join(' AND ')} ORDER BY i.ativo DESC, i.titulo LIMIT 500`, par));
});
async function dadosIdeia(body, u) {
  const d = { titulo: texto(body.titulo, 200, 'o título da ideia', true), descricao: texto(body.descricao, 4000, 'a descrição'), tecnologias: texto(body.tecnologias, 300, 'as tecnologias'), curso_id: inteiro(body.curso_id) };
  if (d.curso_id && !await um('SELECT id FROM cursos WHERE id=? AND unidade_id=?', [d.curso_id, u.unidade_id])) throw new Erro('Curso inválido.');
  return d;
}
router.post('/gestao-projetos/ideias', async (req, res) => {
  exigir(req.u, 'gprojetos', 2);
  const d = await dadosIdeia(req.body || {}, req.u);
  const r = await q('INSERT INTO projeto_ideias SET ?', [{ ...d, unidade_id: req.u.unidade_id, docente_id: req.u.id }]);
  await auditar(req, 'incluir', 'projeto_ideias', r.insertId);
  res.status(201).json({ id: r.insertId });
});
async function ideiaDe(req) {
  exigir(req.u, 'gprojetos', 2);
  const i = await um('SELECT * FROM projeto_ideias WHERE id=? AND unidade_id=?', [Number(req.params.id) || 0, req.u.unidade_id]);
  if (!i) throw new Erro('Ideia não encontrada.', 404);
  if (i.docente_id !== req.u.id && !pode(req.u, 'gprojetos', 3)) throw new Erro('Só quem cadastrou a ideia ou a coordenação pode alterá-la.', 403);
  return i;
}
router.put('/gestao-projetos/ideias/:id', async (req, res) => {
  const i = await ideiaDe(req);
  const d = await dadosIdeia(req.body || {}, req.u);
  d.ativo = req.body?.ativo === false || req.body?.ativo === 0 ? 0 : 1;
  await q('UPDATE projeto_ideias SET ? WHERE id=?', [d, i.id]);
  await auditar(req, 'alterar', 'projeto_ideias', i.id);
  res.json({ ok: true });
});
router.delete('/gestao-projetos/ideias/:id', async (req, res) => {
  const i = await ideiaDe(req);
  await q('DELETE FROM projeto_ideias WHERE id=?', [i.id]);
  await auditar(req, 'excluir', 'projeto_ideias', i.id);
  res.json({ ok: true });
});

// ---------- Projeto ----------
async function etapasPadrao(tq, p) {
  const nomes = p.tipo === 'Serviço Lab Maker' ? ETAPAS_EXTERNO : p.tipo === 'Projeto Integrador' ? ETAPAS_PADRAO : [];
  if (!nomes.length) return;
  await tq('INSERT INTO projeto_etapas (projeto_id, ordem, nome) VALUES ?', [nomes.map((n, i) => [p.id, i + 1, n])]);
}
router.post('/gestao-projetos', async (req, res) => {
  exigir(req.u, 'gprojetos', 2);
  const b = req.body || {};
  const d = await dadosProjeto(b, req.u);
  if (d.tipo === 'Serviço Lab Maker' && !pode(req.u, 'gprojetos', 2)) throw new Erro('Sem permissão.', 403);
  let ideia = null;
  if (inteiro(b.ideia_id)) {
    ideia = await um('SELECT id FROM projeto_ideias WHERE id=? AND unidade_id=?', [inteiro(b.ideia_id), req.u.unidade_id]);
    if (!ideia) throw new Erro('Ideia inválida.');
  }
  const id = await transacao(async (tq) => {
    const r = await tq('INSERT INTO projetos SET ?', [{ ...d, unidade_id: req.u.unidade_id, ideia_id: ideia?.id || null, criado_por: req.u.id }]);
    await etapasPadrao(tq, { id: r.insertId, tipo: d.tipo });
    if (d.lider_id) await tq("INSERT IGNORE INTO projeto_membros (projeto_id, funcionario_id, papel) VALUES (?,?,'Líder')", [r.insertId, d.lider_id]);
    if (d.orientador_id && d.orientador_id !== d.lider_id) await tq("INSERT IGNORE INTO projeto_membros (projeto_id, funcionario_id, papel) VALUES (?,?,'Orientador')", [r.insertId, d.orientador_id]);
    return r.insertId;
  });
  await auditar(req, 'incluir', 'gprojetos', id);
  res.status(201).json({ id });
});

router.get('/gestao-projetos/:id', async (req, res) => {
  exigir(req.u, 'gprojetos');
  const p = await projetoDe(req.params.id, req.u);
  const [turma, ucs, membros, etapas, orient, materiais, horas, arquivos, reserva, ideia, parceiro] = await Promise.all([
    p.turma_id ? um('SELECT t.id, t.codigo, c.nome curso FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.id=?', [p.turma_id]) : null,
    p.uc_id ? um('SELECT id, nome FROM ucs WHERE id=?', [p.uc_id]) : null,
    q(`SELECT m.id, m.aluno_id, m.funcionario_id, m.papel, m.horas_alocadas, COALESCE(a.nome_social, a.nome, f.nome) nome,
        COALESCE((SELECT SUM(h.horas) FROM projeto_horas h WHERE h.projeto_id=m.projeto_id AND h.funcionario_id=m.funcionario_id),0) horas_feitas
      FROM projeto_membros m LEFT JOIN alunos a ON a.id=m.aluno_id LEFT JOIN funcionarios f ON f.id=m.funcionario_id WHERE m.projeto_id=? ORDER BY (m.funcionario_id IS NULL), m.papel, nome`, [p.id]),
    q('SELECT e.id, e.ordem, e.nome, e.inicio, e.fim, e.status, e.percentual, e.responsavel_id, f.nome responsavel, e.observacoes FROM projeto_etapas e LEFT JOIN funcionarios f ON f.id=e.responsavel_id WHERE e.projeto_id=? ORDER BY e.ordem, e.id', [p.id]),
    q('SELECT o.id, o.data, o.descricao, o.percentual, f.nome registrado_por FROM projeto_orientacoes o LEFT JOIN funcionarios f ON f.id=o.registrado_por WHERE o.projeto_id=? ORDER BY o.data DESC, o.id DESC', [p.id]),
    q(`SELECT x.id, x.quantidade, x.estornado, x.criado_em, m.nome material, m.unidade_medida, l.nome local FROM projeto_materiais x JOIN materiais m ON m.id=x.material_id JOIN locais_estoque l ON l.id=x.local_id WHERE x.projeto_id=? ORDER BY x.id DESC`, [p.id]),
    q('SELECT h.id, h.data, h.horas, h.descricao, h.funcionario_id, f.nome professor FROM projeto_horas h JOIN funcionarios f ON f.id=h.funcionario_id WHERE h.projeto_id=? ORDER BY h.data DESC, h.id DESC', [p.id]),
    q('SELECT id, nome_original, tamanho, criado_em FROM projeto_arquivos WHERE projeto_id=? ORDER BY id', [p.id]),
    p.reserva_id ? um('SELECT r.id, r.data, r.hora_inicio, r.hora_fim, r.status, s.acronimo sala FROM reservas r JOIN salas s ON s.id=r.sala_id WHERE r.id=?', [p.reserva_id]) : null,
    p.ideia_id ? um('SELECT id, titulo FROM projeto_ideias WHERE id=?', [p.ideia_id]) : null,
    p.parceiro_id ? um('SELECT id, nome FROM parceiros WHERE id=?', [p.parceiro_id]) : null,
  ]);
  res.json({ ...p, turma, uc: ucs, membros, etapas, orientacoes: orient, materiais, horas, arquivos, reserva, ideia, parceiro, pode_editar: await podeEditar(req.u, p) });
});

router.put('/gestao-projetos/:id', async (req, res) => {
  const p = await editavel(req);
  const d = await dadosProjeto(req.body || {}, req.u, p);
  if (d.status === 'Concluído' && p.tipo === 'Serviço Lab Maker' && !p.aceite_em) throw new Erro('Registre o termo de aceite antes de concluir o serviço.', 409);
  if (d.tipo === 'Serviço Lab Maker' && d.status === 'Aprovado' && d.viabilidade === 'Inviável') throw new Erro('O serviço foi marcado como inviável: não pode ser aprovado.', 409);
  await transacao(async (tq) => {
    await tq('UPDATE projetos SET ? WHERE id=?', [d, p.id]);
    if (d.lider_id) await tq("INSERT IGNORE INTO projeto_membros (projeto_id, funcionario_id, papel) VALUES (?,?,'Líder')", [p.id, d.lider_id]);
    if (d.orientador_id) await tq("INSERT IGNORE INTO projeto_membros (projeto_id, funcionario_id, papel) VALUES (?,?,'Orientador')", [p.id, d.orientador_id]);
  });
  await auditar(req, 'alterar', 'gprojetos', p.id);
  res.json({ ok: true });
});
router.delete('/gestao-projetos/:id', async (req, res) => {
  exigir(req.u, 'gprojetos', 3);
  const p = await projetoDe(req.params.id, req.u);
  const mats = Number((await um('SELECT COUNT(*) n FROM projeto_materiais WHERE projeto_id=? AND estornado=0', [p.id])).n);
  if (mats) throw new Erro('Há material baixado do estoque neste projeto. Devolva os materiais antes de excluir (ou cancele o projeto).', 409);
  const arqs = await q('SELECT arquivo FROM projeto_arquivos WHERE projeto_id=?', [p.id]);
  await q('DELETE FROM projetos WHERE id=?', [p.id]);
  for (const a of arqs) await apagar('projetos', a.arquivo);
  await auditar(req, 'excluir', 'gprojetos', p.id);
  res.json({ ok: true });
});

// ---------- Etapas ----------
function dadosEtapa(b) {
  const nome = texto(b.nome, 160, 'o nome da etapa', true);
  const status = STATUS_ETAPA.includes(b.status) ? b.status : 'Pendente';
  const d = { nome, inicio: dia(b.inicio, 'início da etapa'), fim: dia(b.fim, 'fim da etapa'), status, percentual: b.percentual === undefined || b.percentual === '' ? 0 : pct(b.percentual), observacoes: texto(b.observacoes, 500, 'a observação') };
  if (d.inicio && d.fim && d.fim < d.inicio) throw new Erro('O fim da etapa não pode ser antes do início.');
  if (status === 'Concluída') d.percentual = 100;
  return d;
}
async function recalcular(tq, projetoId) {
  const e = await tq('SELECT percentual FROM projeto_etapas WHERE projeto_id=?', [projetoId]);
  if (!e.length) return;
  const media = Math.round(e.reduce((s, x) => s + x.percentual, 0) / e.length);
  await tq("UPDATE projetos SET percentual=? WHERE id=? AND status NOT IN ('Concluído','Cancelado')", [media, projetoId]);
}
router.post('/gestao-projetos/:id/etapas', async (req, res) => {
  const p = await editavel(req);
  const d = dadosEtapa(req.body || {});
  const resp = await funcionarioOk(inteiro(req.body?.responsavel_id), req.u);
  const id = await transacao(async (tq) => {
    const ordem = Number((await tq('SELECT COALESCE(MAX(ordem),0)+1 n FROM projeto_etapas WHERE projeto_id=?', [p.id]))[0].n);
    const r = await tq('INSERT INTO projeto_etapas SET ?', [{ ...d, projeto_id: p.id, ordem, responsavel_id: resp }]);
    await recalcular(tq, p.id);
    return r.insertId;
  });
  await auditar(req, 'incluir', 'projeto_etapas', id);
  res.status(201).json({ id });
});
async function etapaDe(req) {
  const p = await editavel(req);
  const e = await um('SELECT * FROM projeto_etapas WHERE id=? AND projeto_id=?', [Number(req.params.eid) || 0, p.id]);
  if (!e) throw new Erro('Etapa não encontrada.', 404);
  return { p, e };
}
router.put('/gestao-projetos/:id/etapas/:eid', async (req, res) => {
  const { p, e } = await etapaDe(req);
  const d = dadosEtapa(req.body || {});
  const resp = await funcionarioOk(inteiro(req.body?.responsavel_id), req.u);
  await transacao(async (tq) => {
    await tq('UPDATE projeto_etapas SET ? WHERE id=?', [{ ...d, responsavel_id: resp }, e.id]);
    await recalcular(tq, p.id);
  });
  await auditar(req, 'alterar', 'projeto_etapas', e.id);
  res.json({ ok: true });
});
router.delete('/gestao-projetos/:id/etapas/:eid', async (req, res) => {
  const { p, e } = await etapaDe(req);
  await transacao(async (tq) => { await tq('DELETE FROM projeto_etapas WHERE id=?', [e.id]); await recalcular(tq, p.id); });
  await auditar(req, 'excluir', 'projeto_etapas', e.id);
  res.json({ ok: true });
});
router.post('/gestao-projetos/:id/etapas/:eid/mover', async (req, res) => {
  const { p, e } = await etapaDe(req);
  const sobe = req.body?.direcao === 'subir';
  const vizinha = await um(`SELECT id, ordem FROM projeto_etapas WHERE projeto_id=? AND ordem ${sobe ? '<' : '>'} ? ORDER BY ordem ${sobe ? 'DESC' : 'ASC'} LIMIT 1`, [p.id, e.ordem]);
  if (vizinha) {
    await transacao(async (tq) => {
      await tq('UPDATE projeto_etapas SET ordem=? WHERE id=?', [vizinha.ordem, e.id]);
      await tq('UPDATE projeto_etapas SET ordem=? WHERE id=?', [e.ordem, vizinha.id]);
    });
  }
  res.json({ ok: true });
});

// ---------- Equipe ----------
router.post('/gestao-projetos/:id/membros', async (req, res) => {
  const p = await editavel(req);
  const b = req.body || {};
  const papel = PAPEIS.includes(b.papel) ? b.papel : 'Membro';
  const aluno = inteiro(b.aluno_id), func = inteiro(b.funcionario_id);
  if (!aluno === !func) throw new Erro('Informe um aluno ou um professor.');
  const horas = b.horas_alocadas === '' || b.horas_alocadas == null ? null : Number(String(b.horas_alocadas).replace(',', '.'));
  if (horas !== null && !(horas >= 0 && horas <= 2000)) throw new Erro('Horas alocadas inválidas.');
  if (aluno) {
    if (!await um('SELECT id FROM alunos WHERE id=? AND unidade_id=?', [aluno, req.u.unidade_id])) throw new Erro('Aluno inválido.');
    if (p.modalidade === 'Individual' && Number((await um('SELECT COUNT(*) n FROM projeto_membros WHERE projeto_id=? AND aluno_id IS NOT NULL', [p.id])).n) >= 1) throw new Erro('Projeto individual: só um aluno. Mude a modalidade para Grupo.', 409);
    if (p.tipo === 'Projeto Integrador' && p.turma_id && await um('SELECT 1 x FROM alunos WHERE id=? AND turma_id<>?', [aluno, p.turma_id])) throw new Erro('O aluno não é desta turma.', 409);
  } else await funcionarioOk(func, req.u);
  try {
    const r = await q('INSERT INTO projeto_membros SET ?', [{ projeto_id: p.id, aluno_id: aluno, funcionario_id: func, papel, horas_alocadas: aluno ? null : horas }]);
    await auditar(req, 'incluir', 'projeto_membros', r.insertId);
    res.status(201).json({ id: r.insertId });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new Erro('Esta pessoa já está na equipe.', 409);
    throw e;
  }
});
router.put('/gestao-projetos/:id/membros/:mid', async (req, res) => {
  const p = await editavel(req);
  const m = await um('SELECT * FROM projeto_membros WHERE id=? AND projeto_id=?', [Number(req.params.mid) || 0, p.id]);
  if (!m) throw new Erro('Pessoa não encontrada na equipe.', 404);
  const papel = PAPEIS.includes(req.body?.papel) ? req.body.papel : m.papel;
  const horas = req.body?.horas_alocadas === '' || req.body?.horas_alocadas == null ? null : Number(String(req.body.horas_alocadas).replace(',', '.'));
  if (horas !== null && !(horas >= 0 && horas <= 2000)) throw new Erro('Horas alocadas inválidas.');
  await q('UPDATE projeto_membros SET papel=?, horas_alocadas=? WHERE id=?', [papel, m.funcionario_id ? horas : null, m.id]);
  res.json({ ok: true });
});
router.delete('/gestao-projetos/:id/membros/:mid', async (req, res) => {
  const p = await editavel(req);
  const r = await q('DELETE FROM projeto_membros WHERE id=? AND projeto_id=?', [Number(req.params.mid) || 0, p.id]);
  if (!r.affectedRows) throw new Erro('Pessoa não encontrada na equipe.', 404);
  await auditar(req, 'excluir', 'projeto_membros', req.params.mid);
  res.json({ ok: true });
});

// ---------- Orientações e evolução ----------
router.post('/gestao-projetos/:id/orientacoes', async (req, res) => {
  const p = await editavel(req);
  const b = req.body || {};
  const data = dia(b.data || hojeLocal(), 'data', true);
  const descricao = texto(b.descricao, 4000, 'o registro da orientação', true);
  const perc = b.percentual === undefined || b.percentual === '' || b.percentual === null ? null : pct(b.percentual);
  const id = await transacao(async (tq) => {
    const r = await tq('INSERT INTO projeto_orientacoes SET ?', [{ projeto_id: p.id, data, descricao, percentual: perc, registrado_por: req.u.id }]);
    if (perc !== null) await tq("UPDATE projetos SET percentual=? WHERE id=? AND status NOT IN ('Concluído','Cancelado')", [perc, p.id]);
    return r.insertId;
  });
  await auditar(req, 'incluir', 'projeto_orientacoes', id);
  res.status(201).json({ id });
});
router.delete('/gestao-projetos/:id/orientacoes/:oid', async (req, res) => {
  const p = await editavel(req);
  const r = await q('DELETE FROM projeto_orientacoes WHERE id=? AND projeto_id=?', [Number(req.params.oid) || 0, p.id]);
  if (!r.affectedRows) throw new Erro('Registro não encontrado.', 404);
  res.json({ ok: true });
});

// ---------- Horas dos professores (entram no 70/30) ----------
router.post('/gestao-projetos/:id/horas', async (req, res) => {
  const p = await editavel(req);
  const b = req.body || {};
  const func = inteiro(b.funcionario_id) || req.u.id;
  await funcionarioOk(func, req.u);
  if (func !== req.u.id && !pode(req.u, 'gprojetos', 3)) throw new Erro('Só a coordenação lança horas de outro professor.', 403);
  const horas = Number(String(b.horas ?? '').replace(',', '.'));
  if (!(horas > 0 && horas <= 24)) throw new Erro('Informe as horas (de 0,5 a 24).');
  const data = dia(b.data || hojeLocal(), 'data', true);
  const r = await q('INSERT INTO projeto_horas SET ?', [{ projeto_id: p.id, funcionario_id: func, data, horas: Math.round(horas * 10) / 10, descricao: texto(b.descricao, 200, 'a descrição'), registrado_por: req.u.id }]);
  await auditar(req, 'incluir', 'projeto_horas', r.insertId);
  // aviso de sobrecarga nas semanas do lançamento
  let aviso = null;
  const { carga } = require('../lib/carga-docente');
  const c = (await carga(req.u.unidade_id, { semanas: 1, docenteId: func, desde: data }))[0];
  if (c?.semanas?.[0]?.situacao === 'Sobrecarga') aviso = `Atenção: com estas horas a semana de ${c.nome} passa de 100% da carga semanal.`;
  res.status(201).json({ id: r.insertId, aviso });
});
router.delete('/gestao-projetos/:id/horas/:hid', async (req, res) => {
  const p = await editavel(req);
  const h = await um('SELECT * FROM projeto_horas WHERE id=? AND projeto_id=?', [Number(req.params.hid) || 0, p.id]);
  if (!h) throw new Erro('Lançamento não encontrado.', 404);
  if (h.registrado_por !== req.u.id && !pode(req.u, 'gprojetos', 3)) throw new Erro('Só quem lançou ou a coordenação pode excluir.', 403);
  await q('DELETE FROM projeto_horas WHERE id=?', [h.id]);
  res.json({ ok: true });
});

// ---------- Materiais baixados do estoque ----------
router.post('/gestao-projetos/:id/materiais', async (req, res) => {
  const p = await editavel(req);
  exigir(req.u, 'estoque', 2);
  const qtd = Number(String(req.body?.quantidade ?? '').replace(',', '.'));
  if (!(qtd > 0 && qtd < 9999999)) throw new Erro('Informe uma quantidade maior que zero.');
  const id = await transacao(async (tq) => {
    const material = await estoque.materialDe(req.body?.material_id, req.u, tq);
    const local = await estoque.localDe(req.body?.local_id, req.u, tq);
    exigir(req.u, 'estoque', estoque.nivelLocal(local));
    const mov = await estoque.mover(tq, req.u, { material, local, tipo: 'Saída', qtd: Math.round(qtd * 100) / 100, motivo: `Projeto: ${p.titulo}`.slice(0, 300), turma: p.turma_id });
    const r = await tq('INSERT INTO projeto_materiais SET ?', [{ projeto_id: p.id, material_id: material.id, local_id: local.id, quantidade: Math.round(qtd * 100) / 100, mov_id: mov, registrado_por: req.u.id }]);
    return r.insertId;
  });
  await auditar(req, 'incluir', 'projeto_materiais', id);
  res.status(201).json({ id });
});
router.post('/gestao-projetos/:id/materiais/:xid/devolver', async (req, res) => {
  const p = await editavel(req);
  exigir(req.u, 'estoque', 2);
  await transacao(async (tq) => {
    const x = (await tq('SELECT * FROM projeto_materiais WHERE id=? AND projeto_id=? FOR UPDATE', [Number(req.params.xid) || 0, p.id]))[0];
    if (!x) throw new Erro('Lançamento não encontrado.', 404);
    if (x.estornado) throw new Erro('Este material já foi devolvido.', 409);
    const material = await estoque.materialDe(x.material_id, req.u, tq);
    const local = await estoque.localDe(x.local_id, req.u, tq);
    exigir(req.u, 'estoque', estoque.nivelLocal(local));
    await estoque.mover(tq, req.u, { material, local, tipo: 'Devolução', qtd: Number(x.quantidade), motivo: `Devolução do projeto: ${p.titulo}`.slice(0, 300), turma: p.turma_id });
    await tq('UPDATE projeto_materiais SET estornado=1 WHERE id=?', [x.id]);
  });
  await auditar(req, 'alterar', 'projeto_materiais', req.params.xid);
  res.json({ ok: true });
});

// ---------- Anexos (PDF ou imagem) ----------
const corpo = express.raw({ type: ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'], limit: MB });
router.post('/gestao-projetos/:id/arquivos', corpo, async (req, res) => {
  const p = await editavel(req);
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Erro('Envie um PDF ou imagem (PNG, JPG ou WEBP) de até 15 MB.');
  if (Number((await um('SELECT COUNT(*) n FROM projeto_arquivos WHERE projeto_id=?', [p.id])).n) >= 30) throw new Erro('Limite de 30 anexos por projeto.', 409);
  const arquivo = await gravar('projetos', req.body, { pdf: true });
  const nome = String(req.query.nome || '').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 160) || arquivo;
  const r = await q('INSERT INTO projeto_arquivos SET ?', [{ projeto_id: p.id, arquivo, nome_original: nome, tamanho: req.body.length, enviado_por: req.u.id }]);
  await auditar(req, 'enviar', 'projeto_arquivos', r.insertId);
  res.status(201).json({ id: r.insertId });
});
router.get('/gestao-projetos/:id/arquivos/:aid', async (req, res) => {
  exigir(req.u, 'gprojetos');
  const p = await projetoDe(req.params.id, req.u);
  const a = await um('SELECT arquivo, nome_original FROM projeto_arquivos WHERE id=? AND projeto_id=?', [Number(req.params.aid) || 0, p.id]);
  if (!a) throw new Erro('Anexo não encontrado.', 404);
  const path = require('node:path');
  const config = require('../config');
  const tipos = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
  res.set({ 'Content-Type': tipos[a.arquivo.split('.').pop()] || 'application/octet-stream', 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
  res.sendFile(path.join(path.resolve(config.uploadDir), 'projetos', path.basename(a.arquivo)));
});
router.delete('/gestao-projetos/:id/arquivos/:aid', async (req, res) => {
  const p = await editavel(req);
  const a = await um('SELECT * FROM projeto_arquivos WHERE id=? AND projeto_id=?', [Number(req.params.aid) || 0, p.id]);
  if (!a) throw new Erro('Anexo não encontrado.', 404);
  await q('DELETE FROM projeto_arquivos WHERE id=?', [a.id]);
  await apagar('projetos', a.arquivo);
  await auditar(req, 'excluir', 'projeto_arquivos', a.id);
  res.json({ ok: true });
});

// ---------- Apresentação reservada no Átrio (usa o fluxo de Reservas) ----------
router.post('/gestao-projetos/:id/reservar', async (req, res) => {
  const p = await editavel(req);
  exigir(req.u, 'reservas', 2);
  const b = req.body || {};
  const r = await criarReserva(req.u, {
    sala_id: b.sala_id, data: b.data, hora_inicio: b.hora_inicio, hora_fim: b.hora_fim, turma_id: p.turma_id,
    titulo: `Apresentação: ${p.titulo}`.slice(0, 160), finalidade: texto(b.finalidade, 500, 'a finalidade') || 'Apresentação do projeto', participantes: b.participantes, recursos: b.recursos,
  });
  await q('UPDATE projetos SET reserva_id=? WHERE id=?', [r.id, p.id]);
  await auditar(req, 'incluir', 'projeto_reserva', p.id);
  res.status(201).json(r);
});

// ---------- Serviço externo: viabilidade, entrega e termo de aceite ----------
router.post('/gestao-projetos/:id/aceite', async (req, res) => {
  const p = await editavel(req);
  if (p.tipo !== 'Serviço Lab Maker') throw new Erro('O termo de aceite é só para serviços externos.');
  const b = req.body || {};
  const nome = texto(b.aceite_nome, 160, 'o nome de quem aceitou', true);
  const em = dia(b.aceite_em || hojeLocal(), 'data do aceite', true);
  const entregue = dia(b.entregue_em || em, 'data da entrega', true);
  await q('UPDATE projetos SET aceite_nome=?, aceite_em=?, aceite_obs=?, entregue_em=? WHERE id=?', [nome, em, texto(b.aceite_obs, 500, 'a observação'), entregue, p.id]);
  await auditar(req, 'alterar', 'projeto_aceite', p.id);
  res.json({ ok: true });
});

// ---------- Relatório final de horas e custo ----------
router.get('/gestao-projetos/:id/relatorio', async (req, res) => {
  exigir(req.u, 'gprojetos');
  const p = await projetoDe(req.params.id, req.u);
  const valorHora = Number((await parametros.todos(req.u.unidade_id)).projeto_valor_hora || 0);
  const horas = await q(`SELECT f.id, f.nome, COALESCE(SUM(h.horas),0) feitas, MAX(m.horas_alocadas) alocadas FROM funcionarios f
    LEFT JOIN projeto_horas h ON h.funcionario_id=f.id AND h.projeto_id=? LEFT JOIN projeto_membros m ON m.funcionario_id=f.id AND m.projeto_id=?
    WHERE f.id IN (SELECT funcionario_id FROM projeto_horas WHERE projeto_id=? UNION SELECT funcionario_id FROM projeto_membros WHERE projeto_id=? AND funcionario_id IS NOT NULL) GROUP BY f.id, f.nome ORDER BY f.nome`, [p.id, p.id, p.id, p.id]);
  const materiais = await q(`SELECT m.nome, m.unidade_medida, SUM(x.quantidade) quantidade FROM projeto_materiais x JOIN materiais m ON m.id=x.material_id WHERE x.projeto_id=? AND x.estornado=0 GROUP BY m.id, m.nome, m.unidade_medida ORDER BY m.nome`, [p.id]);
  const total = Math.round(horas.reduce((s, h) => s + Number(h.feitas), 0) * 10) / 10;
  const custoHoras = Math.round(total * valorHora * 100) / 100;
  res.json({
    projeto: { id: p.id, titulo: p.titulo, tipo: p.tipo, status: p.status, solicitante: p.solicitante, data_inicio: p.data_inicio, data_fim: p.data_fim, entrega_prevista: p.entrega_prevista, entregue_em: p.entregue_em, aceite_nome: p.aceite_nome, aceite_em: p.aceite_em },
    professores: horas.map((h) => ({ ...h, feitas: Number(h.feitas), alocadas: h.alocadas === null ? null : Number(h.alocadas) })),
    materiais: materiais.map((m) => ({ ...m, quantidade: Number(m.quantidade) })),
    total_horas: total, valor_hora: valorHora, custo_horas: custoHoras, outros_custos: Number(p.outros_custos), custo_total: Math.round((custoHoras + Number(p.outros_custos)) * 100) / 100,
  });
});

module.exports = { router, STATUS, TIPOS };
