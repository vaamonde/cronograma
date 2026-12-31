// Alertas, aparência, grupos, uploads e consultas de CEP/CNPJ
const express = require('express');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const router = express.Router();
const escopo = require('../lib/escopo');
const { q, um, transacao } = require('../db');
const config = require('../config');
const { exigir, pode, auditar, exigirAdministrador, MODULOS } = require('../auth');
const { Erro, validar, cnpjValido, limparCnpj, urlValida } = require('../lib/validacao');

const br = (d) => d.split('-').reverse().join('/');

router.get('/painel', async (req, res) => {
  const u = req.u, un = u.unidade_id;
  const geral = '(unidade_id IS NULL OR unidade_id=?) AND turma_id IS NULL'; // dias sem aula de uma só turma ficam fora
  const alertas = [];
  const add = (nivel, texto, rota) => alertas.push({ nivel, texto, rota });
  const ano = new Date().getFullYear(), mes = new Date().getMonth() + 1;
  const proximos = await q(`SELECT data, tipo, descricao, periodos FROM feriados WHERE data >= CURDATE() AND ${geral} ORDER BY data LIMIT 8`, [un]);
  const n = async (sql, p) => (await um(sql, p)).n;

  if (pode(u, 'anos', 1) && mes >= 9 && !await um('SELECT id FROM anos_letivos WHERE ano=?', [ano + 1])) {
    add('warning', `O ano letivo de ${ano + 1} ainda não foi cadastrado (PTU).`, 'anos');
  }
  if (pode(u, 'anos', 1)) {
    // Meses com mais de 5 semanas (segunda a domingo) fogem do padrão de planejamento: avisa do mês atual até o fim do ano seguinte
    const { resumoAno } = require('../lib/calendario');
    const hojeAnoMes = ano * 12 + mes - 1;
    for (const a of [ano, ano + 1]) {
      for (const m of resumoAno(a, []).filter((x) => x.atipico && a * 12 + x.mes - 1 >= hojeAnoMes && a * 12 + x.mes - 1 <= hojeAnoMes + 8)) {
        add('info', `${m.nome}/${a} tem ${m.semanas} semanas: mês atípico, o planejamento fica fora do padrão.`, `anos/${a}`);
      }
    }
  }
  if (pode(u, 'feriados', 1)) {
    for (const a of [ano, ...(mes >= 9 ? [ano + 1] : [])]) {
      if (!await n(`SELECT COUNT(*) n FROM feriados WHERE YEAR(data)=? AND tipo='Feriado' AND ${geral}`, [a, un])) {
        add('warning', `Nenhum feriado lançado em ${a}.`, 'feriados');
      }
    }
    const parciais = await n(`SELECT COUNT(*) n FROM feriados WHERE tipo='Feriado' AND data>=CURDATE() AND ${geral}
      AND NOT (FIND_IN_SET('Manhã',periodos) AND FIND_IN_SET('Tarde',periodos) AND FIND_IN_SET('Noite',periodos))`, [un]);
    if (parciais) add('info', `${parciais} feriado(s) futuro(s) não bloqueiam todos os períodos. Confira.`, 'feriados');
  }
  if (pode(u, 'funcionarios', 1)) {
    const equipe = 'JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1';
    const pend = await q(`SELECT f.id, f.nome, v.inicio, v.fim FROM ferias v JOIN funcionarios f ON f.id=v.funcionario_id ${equipe} AND v.situacao='Solicitada' ORDER BY v.inicio LIMIT 10`, [un]);
    const meus = await escopo.idsEquipe(u);
    const meu = (x) => !meus || meus.has(x.id);
    pend.filter(meu).forEach((p) => add('danger', `Férias aguardando aprovação: ${p.nome} (${br(p.inicio)} a ${br(p.fim)}).`, `funcionarios/${p.id}`));
    const prox = await q(`SELECT f.id, f.nome, v.inicio, v.fim FROM ferias v JOIN funcionarios f ON f.id=v.funcionario_id ${equipe}
      AND v.situacao='Aprovada' AND v.fim>=CURDATE() AND v.inicio<=CURDATE()+INTERVAL 30 DAY ORDER BY v.inicio LIMIT 10`, [un]);
    prox.filter(meu).forEach((p) => add('info', `Férias de ${p.nome}: ${br(p.inicio)} a ${br(p.fim)}.`, `funcionarios/${p.id}`));
    const div = await q(`SELECT f.id, f.nome, f.ch_semanal, COALESCE(SUM(j.horas),0) soma FROM funcionarios f
      LEFT JOIN funcionario_jornada j ON j.funcionario_id=f.id ${equipe} AND f.perfil='Docente'
      GROUP BY f.id HAVING f.ch_semanal IS NULL OR ABS(soma - f.ch_semanal) > 0.01 ORDER BY f.nome LIMIT 10`, [un]);
    const longos = await q(`SELECT f.id, f.nome, COUNT(*) dias FROM funcionarios f JOIN funcionario_jornada j ON j.funcionario_id=f.id ${equipe} GROUP BY f.id HAVING dias>5 ORDER BY f.nome LIMIT 10`, [un]);
    longos.filter(meu).forEach((d) => add('warning', `${d.nome}: escala com ${d.dias} dias trabalhados; a regra 5x2 permite no máximo 5.`, `funcionarios/${d.id}`));
    div.filter(meu).forEach((d) => add('warning', d.ch_semanal === null ? `${d.nome}: carga horária semanal não informada.`
      : `${d.nome}: jornada diária soma ${d.soma}h, mas a carga semanal é ${d.ch_semanal}h.`, `funcionarios/${d.id}`));
  }
  if (pode(u, 'cursos', 1)) {
    const cursos = require('./cursos');
    const eC0 = escopo.cursos(u, 'c');
    const okC = eC0.sql ? new Set((await q(`SELECT c.id FROM cursos c WHERE c.unidade_id=?${eC0.sql}`, [un, ...eC0.params])).map((x) => x.id)) : null;
    (await cursos.pendencias(un)).filter((p) => !okC || okC.has(p.curso.id)).forEach((p) => add('warning', `Curso ${p.curso.acronimo} (${p.curso.versao}): ${p.qtd} pendência(s) na estrutura curricular.`, `cursos/${p.curso.id}`));
  }
  const escE = escopo.equipe(u, 'f'), escC = escopo.cursos(u, 'c'), escT = escopo.turmas(u, 't', 'c'), escA = escopo.porTurma(u, 'turma_id');
  const totais = {
    'Docentes ativos': await n(`SELECT COUNT(*) n FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id WHERE x.unidade_id=? AND f.ativo=1 AND f.perfil='Docente'${escE.sql}`, [un, ...escE.params]),
    'Cursos em oferta': await n(`SELECT COUNT(*) n FROM cursos c WHERE c.unidade_id=? AND c.situacao<>'Encerrado'${escC.sql}`, [un, ...escC.params]),
    'Salas e laboratórios': await n('SELECT COUNT(*) n FROM salas WHERE unidade_id=? AND ativo=1', [un]),
    'Lugares para alunos': await n('SELECT CAST(COALESCE(SUM(capacidade_alunos),0) AS SIGNED) n FROM salas WHERE unidade_id=? AND ativo=1', [un]),
    'Dias sem aula no ano': await n(`SELECT COUNT(DISTINCT data) n FROM feriados WHERE YEAR(data)=? AND ${geral}`, [ano, un]),
  };
  // Blocos conforme o perfil e as permissões de quem está vendo
  const blocos = [];
  if (pode(u, 'turmas', 1)) {
    const turmas = await q(`SELECT t.id, t.codigo, t.periodo, t.qtd_alunos_inicio, t.data_inicio, c.acronimo,
      (SELECT COUNT(*) FROM alunos WHERE turma_id=t.id AND situacao='Ativo') ativos,
      (SELECT COUNT(*) FROM alunos WHERE turma_id=t.id AND situacao IN ('Desistente','Cancelado','Transferido','Trancado')) saidas,
      (SELECT COUNT(*) FROM alunos WHERE turma_id=t.id AND situacao<>'Fila de espera') matriculados
      FROM turmas t JOIN cursos c ON c.id=t.curso_id WHERE t.unidade_id=? AND t.situacao<>'Encerrada'${escT.sql} ORDER BY t.codigo LIMIT 30`, [un, ...escT.params]);
    totais['Turmas ativas'] = turmas.length;
    if (pode(u, 'alunos', 1)) {
      totais['Alunos ativos'] = turmas.reduce((s, t) => s + Number(t.ativos), 0);
      blocos.push({ titulo: 'Turmas em andamento', icone: 'collection', itens: turmas.map((t) => {
        const base = t.qtd_alunos_inicio || t.matriculados;
        const evasao = base ? Math.round((t.saidas / base) * 100) : 0;
        return { texto: `${t.codigo} (${t.periodo}): ${t.ativos} ativo(s)${base ? ` de ${base}` : ''}${t.saidas ? ` · evasão ${evasao}%` : ''}`, rota: `alunos/${t.id}`, nivel: evasao >= 20 ? 'warning' : 'light' };
      }) });
      const semEmail = await n(`SELECT COUNT(*) n FROM alunos WHERE unidade_id=? AND situacao='Ativo' AND (email_senac IS NULL OR email_senac='')${escA.sql}`, [un, ...escA.params]);
      if (semEmail) add('warning', `${semEmail} aluno(s) ativo(s) sem e-mail @senacsp.edu.br.`, 'alunos');
      const semInicio = turmas.filter((t) => !t.qtd_alunos_inicio).length;
      if (semInicio && pode(u, 'turmas', 2)) add('info', `${semInicio} turma(s) sem a quantidade de alunos no início do curso (base do cálculo de evasão).`, 'turmas');
    }
    // Docente: o que é dele
    const minhas = await q(`SELECT t.id, t.codigo, COUNT(*) aulas, SUM(p.planejada IS NULL OR p.planejada='') sem_plano
      FROM plano_aulas p JOIN turmas t ON t.id=p.turma_id WHERE p.docente_id=? AND t.unidade_id=? AND t.situacao<>'Encerrada' GROUP BY t.id ORDER BY t.codigo`, [u.id, un]);
    if (minhas.length) blocos.unshift({ titulo: 'Minhas turmas e aulas', icone: 'person-workspace', itens: minhas.map((m) => ({
      texto: `${m.codigo}: ${m.aulas} aula(s) atribuída(s)${Number(m.sem_plano) ? `, ${m.sem_plano} sem planejamento` : ''}`, rota: `turmas/${m.id}`, nivel: Number(m.sem_plano) ? 'warning' : 'light' })) });
  }
  res.json({ totais, alertas, proximos, blocos, perfil: u.perfil });
});

// ----- Aparência da tela de login -----
const unidadeAlvo = (req) => {
  const id = Number(req.params.unidade);
  if (!id || (id !== req.u.unidade_id && !req.u.todas_unidades)) throw new Erro('Sem acesso a esta unidade.', 403);
  return id;
};
const cor = (rotulo, v) => {
  if (!/^#[0-9a-fA-F]{6}$/.test(v || '')) throw new Erro(`${rotulo}: cor inválida.`);
  return v;
};
router.put('/aparencia/:unidade', async (req, res) => {
  exigir(req.u, 'aparencia', 2);
  const id = unidadeAlvo(req), b = req.body || {};
  const d = validar([
    { nome: 'titulo', rotulo: 'Título', max: 80 }, { nome: 'subtitulo', rotulo: 'Subtítulo' },
    { nome: 'mensagem', rotulo: 'Mensagem', max: 600 },
  ], b);
  d.cor_primaria = cor('Cor principal', b.cor_primaria);
  d.cor_fundo = cor('Cor de fundo', b.cor_fundo);
  d.tema_padrao = ['claro', 'escuro', 'auto', 'horario'].includes(b.tema_padrao) ? b.tema_padrao : 'claro';
  const links = (Array.isArray(b.links) ? b.links : []).slice(0, 12)
    .map((l) => ({ titulo: String(l.titulo || '').trim().slice(0, 80), url: String(l.url || '').trim() }))
    .filter((l) => l.titulo || l.url);
  if (links.some((l) => !l.titulo || !urlValida(l.url) || l.url.length > 500)) throw new Erro('Cada link precisa de título e endereço http(s).');
  await transacao(async (tq) => {
    await tq('INSERT INTO unidade_aparencia SET ? ON DUPLICATE KEY UPDATE ?', [{ unidade_id: id, ...d }, d]);
    await tq('DELETE FROM unidade_links WHERE unidade_id=?', [id]);
    if (links.length) await tq('INSERT INTO unidade_links (unidade_id, titulo, url, ordem) VALUES ?', [links.map((l, i) => [id, l.titulo, l.url, i])]);
  });
  await auditar(req, 'alterar', 'aparencia', id);
  res.json({ ok: true });
});

// ----- Uploads (somente PNG, JPEG e WEBP, conferidos pelo conteúdo) -----
const imagem = express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '3mb' });
async function gravar(pasta, corpo) {
  if (!Buffer.isBuffer(corpo) || corpo.length < 12) throw new Erro('Envie uma imagem PNG, JPG ou WEBP de até 3 MB.');
  const ext = corpo.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ? 'png'
    : corpo.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'jpg'
    : corpo.toString('latin1', 0, 4) === 'RIFF' && corpo.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : null;
  if (!ext) throw new Erro('Arquivo não é uma imagem válida.');
  const nome = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  await fs.mkdir(path.join(config.uploadDir, pasta), { recursive: true });
  await fs.writeFile(path.join(config.uploadDir, pasta, nome), corpo);
  return nome;
}
const apagar = (pasta, nome) => nome && fs.rm(path.join(config.uploadDir, pasta, nome), { force: true });

router.post('/aparencia/:unidade/:qual', imagem, async (req, res) => {
  exigir(req.u, 'aparencia', 2);
  const id = unidadeAlvo(req), col = req.params.qual;
  if (!['logo', 'fundo'].includes(col)) throw new Erro('Imagem desconhecida.', 404);
  const antes = await um('SELECT logo, fundo FROM unidade_aparencia WHERE unidade_id=?', [id]);
  const nome = await gravar('publico', req.body);
  await q('INSERT INTO unidade_aparencia (unidade_id, ??) VALUES (?,?) ON DUPLICATE KEY UPDATE ??=?', [col, id, nome, col, nome]);
  await apagar('publico', antes?.[col]);
  res.json({ arquivo: nome });
});
router.delete('/aparencia/:unidade/:qual', async (req, res) => {
  exigir(req.u, 'aparencia', 2);
  const id = unidadeAlvo(req), col = req.params.qual;
  if (!['logo', 'fundo'].includes(col)) throw new Erro('Imagem desconhecida.', 404);
  const antes = await um('SELECT logo, fundo FROM unidade_aparencia WHERE unidade_id=?', [id]);
  await q('UPDATE unidade_aparencia SET ??=NULL WHERE unidade_id=?', [col, id]);
  await apagar('publico', antes?.[col]);
  res.json({ ok: true });
});
router.post('/funcionarios/:id/foto', imagem, async (req, res) => {
  const id = Number(req.params.id);
  const f = await um(`SELECT id, foto, todas_unidades FROM funcionarios f WHERE id=? AND (?=1 OR id=? OR EXISTS
    (SELECT 1 FROM funcionario_unidade x WHERE x.funcionario_id=f.id AND x.unidade_id=?))`, [id, req.u.todas_unidades, req.u.id, req.u.unidade_id]);
  if (!f) throw new Erro('Funcionário não encontrado.', 404);
  if (id !== req.u.id) {
    exigir(req.u, 'funcionarios', 2);
    if (f.todas_unidades && !req.u.todas_unidades) throw new Erro('Sem permissão.', 403);
  }
  const nome = await gravar('fotos', req.body);
  await q('UPDATE funcionarios SET foto=? WHERE id=?', [nome, id]);
  await apagar('fotos', f.foto);
  res.json({ arquivo: nome });
});

// ----- Última alteração de cada tela (quem, quando): auditoria e LGPD -----
const TELAS_ENTIDADES = {
  anos: ['anos'], feriados: ['feriados'], calendario: ['feriados', 'anos'], unidades: ['unidades'], funcionarios: ['funcionarios', 'ferias', 'formacoes', 'contratos'],
  cursos: ['cursos', 'ucs', 'conteudos', 'indicadores', 'saidas', 'curso_%'], turmas: ['turmas', 'plano_aulas'], alunos: ['alunos', 'aluno_%'], aulas: ['aulas'], reservas: ['reservas'],
  parceiros: ['parceiros'], projetos: ['projetos', 'gprojetos', 'projeto_%'], inventario: ['equipamentos', 'chamados'], estoque: ['materiais', 'locais_estoque', 'estoque_mov', 'solicitacoes'],
  bancohoras: ['bh_%', 'bancohoras'], avisos: ['avisos'], afinidades: ['afinidades'], feedbacks: ['feedbacks'], salas: ['salas', 'sala_arquivo'], listas: ['lista:%'],
  configuracoes: ['parametros', 'smtp'], grupos: ['grupos'], aparencia: ['aparencia'],
};
router.get('/ultima-alteracao/:tela', async (req, res) => {
  const ents = TELAS_ENTIDADES[req.params.tela];
  if (!ents) return res.json(null);
  const r = await um(`SELECT a.quando, f.nome FROM auditoria a LEFT JOIN funcionarios f ON f.id=a.funcionario_id
    WHERE (a.unidade_id=? OR a.unidade_id IS NULL) AND a.acao NOT IN ('entrar','sair','consulta','outro','exportar') AND (${ents.map(() => 'a.entidade LIKE ?').join(' OR ')})
    ORDER BY a.id DESC LIMIT 1`, [req.u.unidade_id, ...ents]);
  res.json(r ? { nome: r.nome || 'Sistema', quando: String(r.quando).slice(0, 16) } : null);
});

// ----- Grupos e permissões -----
router.get('/grupos', async (req, res) => {
  exigir(req.u, 'acessos');
  const grupos = await q('SELECT * FROM grupos ORDER BY nome');
  const perms = await q('SELECT * FROM grupo_permissoes');
  const porUnidade = req.u.todas_unidades ? '' : ' AND EXISTS (SELECT 1 FROM funcionario_unidade x WHERE x.funcionario_id=f.id AND x.unidade_id=?)';
  const membros = await q(`SELECT fg.grupo_id, f.id, f.nome, f.login, f.perfil, CASE WHEN f.ativo=0 THEN 'Desativado' WHEN f.bloqueado=1 THEN 'Bloqueado' ELSE 'Ativo' END situacao
    FROM funcionario_grupo fg JOIN funcionarios f ON f.id=fg.funcionario_id WHERE 1=1${porUnidade} ORDER BY f.nome`, req.u.todas_unidades ? [] : [req.u.unidade_id]);
  res.json(grupos.map((g) => ({ ...g, membros: membros.filter((m) => m.grupo_id === g.id).map(({ grupo_id, ...m }) => m), usuarios: membros.filter((m) => m.grupo_id === g.id).length, permissoes: Object.fromEntries(perms.filter((p) => p.grupo_id === g.id).map((p) => [p.modulo, p.nivel])) })));
});
// Grupos valem para todas as unidades: alteração só pelo administrador geral
async function salvarGrupo(req, id) {
  exigir(req.u, 'acessos', 2);
  if (!req.u.todas_unidades) throw new Erro('Somente o administrador geral altera grupos.', 403);
  const d = validar([{ nome: 'nome', rotulo: 'Nome', obrig: true, max: 60 }, { nome: 'descricao', rotulo: 'Descrição', max: 255 }], req.body);
  const perms = Object.keys(MODULOS).map((m) => [m, Number(req.body?.permissoes?.[m]) || 0]).filter(([, n]) => n >= 1 && n <= 3);
  const gid = await transacao(async (tq) => {
    let gid = id;
    if (gid) {
      const r = await tq('UPDATE grupos SET ? WHERE id=?', [d, gid]);
      if (!r.affectedRows) throw new Erro('Grupo não encontrado.', 404);
    } else gid = (await tq('INSERT INTO grupos SET ?', [d])).insertId;
    await tq('DELETE FROM grupo_permissoes WHERE grupo_id=?', [gid]);
    if (perms.length) await tq('INSERT INTO grupo_permissoes VALUES ?', [perms.map(([m, n]) => [gid, m, n])]);
    await exigirAdministrador(tq);
    return gid;
  });
  await auditar(req, id ? 'alterar' : 'incluir', 'grupos', gid);
  return { id: gid };
}
router.post('/grupos', async (req, res) => res.status(201).json(await salvarGrupo(req)));
router.put('/grupos/:id', async (req, res) => res.json(await salvarGrupo(req, Number(req.params.id))));
router.delete('/grupos/:id', async (req, res) => {
  exigir(req.u, 'acessos', 3);
  if (!req.u.todas_unidades) throw new Erro('Somente o administrador geral exclui grupos.', 403);
  const id = Number(req.params.id);
  if (await um('SELECT 1 x FROM funcionario_grupo WHERE grupo_id=? LIMIT 1', [id])) throw new Erro('Há usuários neste grupo.', 409);
  await q('DELETE FROM grupos WHERE id=?', [id]);
  await auditar(req, 'excluir', 'grupos', id);
  res.json({ ok: true });
});

// ----- CEP e CNPJ (o servidor consulta; o navegador não acessa terceiros) -----
async function externo(url) {
  if (!config.consultasExternas) throw new Erro('Consultas externas desativadas; preencha manualmente.', 503);
  let r;
  try { r = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'cronograma-sistema-s/1.0' } }); }
  catch { throw new Erro('Serviço de consulta indisponível; preencha manualmente.', 502); }
  if (r.status === 404 || r.status === 400) throw new Erro('Não encontrado na base consultada.', 404);
  if (!r.ok) throw new Erro('Serviço de consulta indisponível; preencha manualmente.', 502);
  return r.json();
}
router.get('/cep/:cep', async (req, res) => {
  const cep = req.params.cep.replace(/\D/g, '');
  if (cep.length !== 8) throw new Erro('CEP deve ter 8 dígitos.');
  const d = await externo(`https://viacep.com.br/ws/${cep}/json/`);
  if (d.erro) throw new Erro('CEP não encontrado.', 404);
  res.json({ logradouro: d.logradouro, bairro: d.bairro, cidade: d.localidade, uf: d.uf });
});
router.get('/cnpj/:cnpj', async (req, res) => {
  const cnpj = limparCnpj(req.params.cnpj);
  if (!cnpjValido(cnpj)) throw new Erro('CNPJ inválido (dígito verificador não confere).');
  const d = await externo(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`);
  res.json({ razao_social: d.razao_social, situacao: d.descricao_situacao_cadastral, cep: d.cep, logradouro: d.logradouro,
    numero: d.numero, complemento: d.complemento, bairro: d.bairro, cidade: d.municipio, uf: d.uf });
});

module.exports = router;
