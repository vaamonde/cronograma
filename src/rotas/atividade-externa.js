// Atividade externa: visita técnica, feira, evento fora da unidade. Dados extras do dia de aula,
// docentes acompanhantes e autorização dos alunos menores de idade.
const router = require('express').Router();
const { q, um, transacao } = require('../db');
const { exigir, auditar, pode } = require('../auth');
const { Erro } = require('../lib/validacao');

const TIPO = 'Atividade externa';
// Toda atividade externa entra na carga horária do curso: num conteúdo, numa UC ou no Projeto Integrador.
// 'Curso' e 'Complementar' só existem em registros antigos (hoje contam como carga do curso, sem UC).
const COMPUTA = ['Conteúdo', 'UC', 'Projeto Integrador', 'Curso', 'Complementar'];
const COM_UC = ['UC', 'Projeto Integrador'];
const SITUACOES = ['Pendente', 'Autorizado', 'Não autorizado'];
const inteiro = (v) => (Number(v) > 0 ? Math.trunc(Number(v)) : null);
const txt = (v, max, rotulo) => {
  const s = String(v ?? '').trim();
  if (s.length > max) throw new Erro(`${rotulo[0].toUpperCase()}${rotulo.slice(1)} passa de ${max} caracteres.`);
  return s || null;
};

/** Valida o bloco "externa" enviado junto com a aula. Devolve null se não veio. */
async function normalizar(externa, u, run = q) {
  if (externa === undefined || externa === null) return null;
  if (typeof externa !== 'object') throw new Erro('Dados da atividade externa inválidos.');
  const computa = COMPUTA.includes(externa.computa) ? externa.computa : 'Conteúdo';
  const e = { computa, local: txt(externa.local, 160, 'o local'), transporte: txt(externa.transporte, 120, 'o transporte'), observacoes: txt(externa.observacoes, 500, 'a observação'), parceiro_id: inteiro(externa.parceiro_id), custo: null };
  if (externa.custo !== undefined && externa.custo !== null && externa.custo !== '') {
    const c = Number(String(externa.custo).replace(',', '.'));
    if (!Number.isFinite(c) || c < 0 || c > 9999999) throw new Erro('Custo inválido.');
    e.custo = Math.round(c * 100) / 100;
  }
  if (e.parceiro_id && !(await run('SELECT id FROM parceiros WHERE id=? AND unidade_id=?', [e.parceiro_id, u.unidade_id]))[0]) throw new Erro('Parceiro inválido para esta unidade.');
  if (externa.acompanhantes !== undefined) {
    const ids = [...new Set((Array.isArray(externa.acompanhantes) ? externa.acompanhantes : []).map(inteiro).filter(Boolean))];
    if (ids.length > 30) throw new Erro('Acompanhantes demais.');
    if (ids.length) {
      const ok = await run(`SELECT f.id FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1 AND f.id IN (?)`, [u.unidade_id, ids]);
      if (ok.length !== ids.length) throw new Erro('Acompanhante inválido para esta unidade.');
    }
    e.acompanhantes = ids;
  }
  return e;
}

/** Regras de contagem: as horas sempre contam no curso (conteúdo, UC ou Projeto Integrador). */
function aplicarComputa(d, computa, uc = null) {
  d.conta_dia = 1;
  if (computa === 'Conteúdo') { d.uc_id = null; if (!d.conteudo_id) throw new Error('Escolha o conteúdo em que as horas da atividade externa contam.'); }
  else if (COM_UC.includes(computa)) {
    d.conteudo_id = null; d.uc_id = Number(uc) > 0 ? Math.trunc(Number(uc)) : null;
    if (!d.uc_id) throw new Error(computa === 'UC' ? 'Escolha a UC em que as horas da atividade externa contam.' : 'Escolha a UC do Projeto Integrador em que as horas contam.');
  } else { d.conteudo_id = null; d.uc_id = null; } // registros antigos: carga do curso
}

/** A UC precisa ser do curso da turma; no Projeto Integrador, deve ser uma UC de projeto. */
async function conferirUc(d, computa, turma, run = q) {
  if (!d.uc_id) return;
  const uc = (await run('SELECT id, tipo, nome FROM ucs WHERE id=? AND curso_id=?', [d.uc_id, turma.curso_id]))[0];
  if (!uc) throw new Erro('A UC escolhida não pertence ao curso desta turma.');
  if (computa === 'Projeto Integrador' && !/projeto/i.test(`${uc.tipo} ${uc.nome}`)) throw new Erro('Escolha a UC do Projeto Integrador (tipo ou nome com "Projeto").');
}

/** Quem acompanha: o docente da aula; se vazio, o docente do conteúdo/UC no plano da turma. */
async function docenteDe(d, turma, run = q) {
  if (d.docente_id) return d.docente_id;
  if (d.conteudo_id) {
    const r = (await run(`SELECT COALESCE((SELECT p.docente_id FROM plano_aulas p WHERE p.turma_id=? AND p.conteudo_id=k.id AND p.docente_id IS NOT NULL ORDER BY p.numero LIMIT 1), k.docente_id) docente_id FROM conteudos k WHERE k.id=?`, [turma.id, d.conteudo_id]))[0];
    if (r?.docente_id) return r.docente_id;
  }
  if (d.uc_id) {
    const r = (await run(`SELECT p.docente_id FROM plano_aulas p JOIN conteudos k ON k.id=p.conteudo_id WHERE p.turma_id=? AND k.uc_id=? AND p.docente_id IS NOT NULL
      GROUP BY p.docente_id ORDER BY COUNT(*) DESC LIMIT 1`, [turma.id, d.uc_id]))[0];
    if (r?.docente_id) return r.docente_id;
    const k = (await run('SELECT docente_id FROM conteudos WHERE uc_id=? AND docente_id IS NOT NULL GROUP BY docente_id ORDER BY COUNT(*) DESC LIMIT 1', [d.uc_id]))[0];
    if (k?.docente_id) return k.docente_id;
  }
  return null;
}

/** O docente responsável sempre consta entre os que acompanham. */
function incluirDocente(ext, docenteId) {
  if (!ext || !docenteId || ext.acompanhantes === undefined) return;
  if (!ext.acompanhantes.includes(docenteId)) ext.acompanhantes.push(docenteId);
}

/** Grava (ou remove) os dados extras da aula dentro da transação. */
async function gravar(run, aulaId, tipo, ext) {
  if (tipo !== TIPO) {
    await run('DELETE FROM atividades_externas WHERE aula_id=?', [aulaId]);
    await run('DELETE FROM aula_acompanhantes WHERE aula_id=?', [aulaId]);
    await run('DELETE FROM atividade_autorizacoes WHERE aula_id=?', [aulaId]);
    return;
  }
  const existe = (await run('SELECT aula_id FROM atividades_externas WHERE aula_id=?', [aulaId]))[0];
  if (!ext && existe) return;
  const { acompanhantes, ...dados } = ext || { computa: 'Conteúdo' };
  if (existe) await run('UPDATE atividades_externas SET ? WHERE aula_id=?', [dados, aulaId]);
  else await run('INSERT INTO atividades_externas SET ?', [{ aula_id: aulaId, ...dados }]);
  if (acompanhantes) {
    await run('DELETE FROM aula_acompanhantes WHERE aula_id=?', [aulaId]);
    if (acompanhantes.length) await run('INSERT INTO aula_acompanhantes VALUES ?', [acompanhantes.map((f) => [aulaId, f])]);
  }
}

async function aulaDe(id, u) {
  const a = (await q('SELECT a.*, t.codigo turma FROM aulas a JOIN turmas t ON t.id=a.turma_id WHERE a.id=? AND a.unidade_id=?', [inteiro(id) || 0, u.unidade_id]))[0];
  if (!a) throw new Erro('Aula não encontrada.', 404);
  await require('../lib/escopo').exigirTurma(u, { id: a.turma_id }, Erro);
  return a;
}

router.get('/aulas/:id/externa', async (req, res) => {
  exigir(req.u, 'aulas');
  const a = await aulaDe(req.params.id, req.u);
  if (a.tipo !== TIPO) return res.json({ externa: null });
  const e = (await q('SELECT x.*, p.nome parceiro FROM atividades_externas x LEFT JOIN parceiros p ON p.id=x.parceiro_id WHERE x.aula_id=?', [a.id]))[0] || { aula_id: a.id, computa: 'Conteúdo' };
  const acompanhantes = await q('SELECT f.id, f.nome FROM aula_acompanhantes x JOIN funcionarios f ON f.id=x.funcionario_id WHERE x.aula_id=? ORDER BY f.nome', [a.id]);
  let menores = [];
  if (pode(req.u, 'alunos')) { // só nome e idade: nada das informações restritas do aluno
    menores = (await q(`SELECT al.id aluno_id, COALESCE(NULLIF(al.nome_social,''), al.nome) nome, TIMESTAMPDIFF(YEAR, al.data_nascimento, ?) idade,
        COALESCE(x.situacao,'Pendente') situacao, x.observacao
      FROM alunos al LEFT JOIN atividade_autorizacoes x ON x.aluno_id=al.id AND x.aula_id=?
      WHERE al.turma_id=? AND al.situacao='Ativo' AND al.data_nascimento IS NOT NULL AND TIMESTAMPDIFF(YEAR, al.data_nascimento, ?) < 18 ORDER BY nome`, [a.data, a.id, a.turma_id, a.data]))
      .map((m) => ({ ...m, idade: Number(m.idade) }));
  }
  res.json({ externa: { ...e, uc_id: a.uc_id, custo: e.custo === null || e.custo === undefined ? null : Number(e.custo), acompanhantes }, menores });
});

// UCs do curso da turma, para escolher onde as horas da atividade externa contam
router.get('/turmas/:id/ucs-externa', async (req, res) => {
  exigir(req.u, 'aulas');
  const t = (await q('SELECT id, curso_id FROM turmas WHERE id=? AND unidade_id=?', [inteiro(req.params.id) || 0, req.u.unidade_id]))[0];
  if (!t) throw new Erro('Turma não encontrada.', 404);
  await require('../lib/escopo').exigirTurma(req.u, t, Erro);
  res.json(await q('SELECT id, numero, nome, tipo FROM ucs WHERE curso_id=? ORDER BY numero', [t.curso_id]));
});

router.put('/aulas/:id/autorizacoes', async (req, res) => {
  exigir(req.u, 'aulas', 2);
  exigir(req.u, 'alunos');
  const a = await aulaDe(req.params.id, req.u);
  if (a.tipo !== TIPO) throw new Erro('Esta aula não é uma atividade externa.');
  const lista = Array.isArray(req.body?.autorizacoes) ? req.body.autorizacoes : [req.body];
  if (lista.length > 200) throw new Erro('Itens demais.');
  await transacao(async (tq) => {
    for (const it of lista) {
      const alunoId = inteiro(it?.aluno_id);
      if (!SITUACOES.includes(it?.situacao)) throw new Erro('Situação da autorização inválida.');
      const al = alunoId && (await tq('SELECT id FROM alunos WHERE id=? AND turma_id=? AND unidade_id=?', [alunoId, a.turma_id, req.u.unidade_id]))[0];
      if (!al) throw new Erro('Aluno não pertence à turma desta atividade.');
      await tq(`INSERT INTO atividade_autorizacoes (aula_id, aluno_id, situacao, observacao) VALUES (?,?,?,?)
        ON DUPLICATE KEY UPDATE situacao=VALUES(situacao), observacao=VALUES(observacao)`, [a.id, alunoId, it.situacao, txt(it.observacao, 255, 'a observação')]);
    }
  });
  await auditar(req, 'alterar', 'atividade_autorizacoes', a.id);
  res.json({ ok: true });
});

const COMPUTA_DE = (externa) => (COMPUTA.includes(externa?.computa) ? externa.computa : 'Conteúdo');

module.exports = { router, normalizar, gravar, aplicarComputa, incluirDocente, conferirUc, docenteDe, COMPUTA_DE, TIPO };
