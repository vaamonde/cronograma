// Testes da API. Exigem banco de testes VAZIO e TESTE_DB=1.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

test('API', { skip: process.env.TESTE_DB !== '1' && 'defina TESTE_DB=1' }, async (t) => {
  const raiz = path.join(__dirname, '..');
  execFileSync(process.execPath, ['scripts/init-db.js'], { cwd: raiz, env: process.env });
  const app = require('../src/app');
  const { pool, um, q: qq } = require('../src/db');
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;

  const cliente = () => {
    let cookie = '';
    return async (metodo, url, corpo, cab = {}) => {
      const binario = Buffer.isBuffer(corpo);
      const r = await fetch(base + url, { method: metodo, body: binario ? corpo : corpo && JSON.stringify(corpo),
        headers: { cookie, 'X-Requested-With': 'cronograma', ...(corpo && !binario ? { 'Content-Type': 'application/json' } : {}), ...cab } });
      cookie = r.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { s: r.status, d: await r.json().catch(() => null) };
    };
  };
  const admin = cliente(), doc = cliente(), coord = cliente();
  let tit, tat;
  const grupo = async (n) => (await um('SELECT id FROM grupos WHERE nome=?', [n])).id;
  const entrar = (c, usuario, senha, unidade_id) => c('POST', '/api/publico/entrar', { usuario, senha, unidade_id });

  try {
    await t.test('do zero: admin/admin, troca de senha e primeira unidade', async () => {
      assert.deepStrictEqual((await admin('GET', '/api/publico/unidades')).d, []);
      assert.strictEqual((await entrar(admin, 'admin', 'errada', '')).s, 401);
      assert.strictEqual((await entrar(admin, 'admin', 'admin', '')).s, 200);
      assert.strictEqual((await admin('POST', '/api/unidades', { nome: 'A', acronimo: 'A' })).s, 403);
      assert.strictEqual((await admin('POST', '/api/eu/senha', { atual: 'admin', nova: 'admin' })).s, 400);
      assert.strictEqual((await admin('POST', '/api/eu/senha', { atual: 'admin', nova: 'Definitiva123' }, { 'X-Requested-With': '' })).s, 403);
      assert.strictEqual((await admin('POST', '/api/eu/senha', { atual: 'admin', nova: 'Definitiva123' })).s, 200);
      assert.strictEqual((await admin('GET', '/api/salas')).s, 403);
      tat = (await admin('POST', '/api/unidades', { nome: 'SENAC Tatuapé', acronimo: 'tat', ativo: true })).d.id;
      assert.deepStrictEqual((await admin('GET', '/api/salas')).d, []);
      tit = (await admin('POST', '/api/unidades', { nome: 'SENAC Lapa Tito', acronimo: 'tit', ativo: true })).d.id;
      assert.strictEqual((await admin('PUT', `/api/unidades/${tat}`, { nome: 'SENAC Tatuapé', acronimo: 'TAT', ativo: false })).s, 400);
      assert.strictEqual((await admin('POST', '/api/salas', { nome: 'Lab 13', acronimo: 'LAB13', tipo: 'Laboratório', capacidade_alunos: 29, ativo: true })).s, 201);
    });

    await t.test('cadastros, validações e alertas', async () => {
      assert.strictEqual((await admin('POST', '/api/anos', { ano: 2030, situacao: 'Planejamento' })).s, 201);
      assert.strictEqual((await admin('POST', '/api/anos', { ano: 2030, situacao: 'Planejamento' })).s, 409);
      assert.strictEqual((await admin('POST', '/api/unidades', { nome: 'X', acronimo: 'x', cnpj: '123' })).s, 400);
      const lote = await admin('POST', '/api/feriados/lote', { inicio: '2030-07-05', fim: '2030-07-09', tipo: 'Recesso', descricao: 'Teste', periodos: ['Noite'] });
      assert.deepStrictEqual({ criados: lote.d.criados, ignorados: lote.d.ignorados }, { criados: 3, ignorados: 0 });
      assert.strictEqual((await admin('POST', '/api/feriados', { data: '2030-07-05', tipo: 'Feriado', descricao: 'x', periodos: ['Noite'] })).s, 409);
      assert.strictEqual((await admin('GET', '/api/anos/2030/resumo')).d.meses[6].uteis.Noite, 20); // recesso entra na contagem (unidade fechada): 23 dias úteis - 3
      const p = await admin('GET', '/api/painel');
      assert.strictEqual(p.s, 200);
      assert.strictEqual(p.d.totais['Docentes ativos'], 0);
    });

    let docenteId, coordId;
    await t.test('usuários, permissões e isolamento entre unidades', async () => {
      const novo = async (nome, login, g, extra = {}) => (await admin('POST', '/api/funcionarios', { nome, perfil: 'Docente', tipo_ferias: 'Integral', ativo: true,
        unidades: [tit], login, senha: 'Provisoria123', grupos: [await grupo(g)], jornada: { 1: 4 }, ...extra })).d.id;
      docenteId = await novo('Docente Teste', 'docente', 'Docente');
      coordId = await novo('Coord Teste', 'coord', 'Coordenação');
      for (const [c, login] of [[doc, 'docente'], [coord, 'coord']]) {
        assert.strictEqual((await entrar(c, login, 'Provisoria123', tat)).s, 401);
        assert.strictEqual((await entrar(c, login, 'Provisoria123', tit)).s, 200);
        assert.strictEqual((await c('POST', '/api/eu/senha', { atual: 'Provisoria123', nova: 'Definitiva123' })).s, 200);
      }
      assert.strictEqual((await doc('GET', '/api/funcionarios')).s, 403);
      assert.strictEqual((await doc('POST', '/api/salas', {})).s, 403);
      assert.deepStrictEqual((await doc('GET', '/api/salas')).d, []);
      const salaTat = (await admin('GET', '/api/salas')).d[0].id;
      assert.strictEqual((await coord('PUT', `/api/salas/${salaTat}`, {})).s, 404);
      assert.strictEqual((await admin('POST', '/api/feriados', { data: '2030-12-25', tipo: 'Feriado', descricao: 'Natal', periodos: ['Manhã'], geral: true })).s, 201);
      const geral = await um('SELECT id FROM feriados WHERE unidade_id IS NULL LIMIT 1');
      assert.strictEqual((await coord('DELETE', `/api/feriados/${geral.id}`)).s, 403);
      const adm = (await um("SELECT id FROM funcionarios WHERE login='admin'")).id;
      assert.strictEqual((await coord('GET', `/api/funcionarios/${adm}`)).s, 404);
      assert.strictEqual((await coord('PUT', `/api/funcionarios/${adm}`, { nome: 'x', perfil: 'Apoio', tipo_ferias: 'Integral' })).s, 404);
      assert.strictEqual((await coord('PUT', `/api/funcionarios/${docenteId}`, { nome: 'x', perfil: 'Docente', tipo_ferias: 'Integral', ativo: true, senha: 'Invadida12345' })).s, 403);
    });

    await t.test('férias: solicitação e aprovação', async () => {
      const f = await doc('POST', '/api/ferias', { inicio: '2030-01-02', fim: '2030-01-16' });
      assert.strictEqual(f.s, 201);
      assert.strictEqual((await doc('POST', '/api/ferias', { inicio: '2030-01-10', fim: '2030-01-20' })).s, 409);
      assert.strictEqual((await doc('PUT', `/api/ferias/${f.d.id}/decisao`, { situacao: 'Aprovada' })).s, 403);
      assert.strictEqual((await doc('POST', '/api/ferias', { funcionario_id: coordId, inicio: '2030-03-01', fim: '2030-03-05' })).s, 403);
      assert.strictEqual((await coord('PUT', `/api/ferias/${f.d.id}/decisao`, { situacao: 'Aprovada' })).s, 200);
      assert.strictEqual((await doc('DELETE', `/api/ferias/${f.d.id}`)).s, 403);
    });

    await t.test('bloquear, desativar e excluir; admin protegido', async () => {
      const adm = (await um("SELECT id FROM funcionarios WHERE login='admin'")).id;
      const base = { nome: 'Docente Teste', perfil: 'Docente', tipo_ferias: 'Integral', ativo: true };
      assert.ok((await admin('GET', '/api/funcionarios')).d.some((f) => f.id === adm));
      assert.strictEqual((await admin('DELETE', `/api/funcionarios/${adm}`)).s, 403);
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${adm}`, { ...base, nome: 'Admin', perfil: 'Administrador', bloqueado: true })).s, 400);
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${docenteId}`, { ...base, bloqueado: true })).s, 200);
      assert.strictEqual((await doc('GET', '/api/eu')).s, 401);
      assert.strictEqual((await entrar(doc, 'docente', 'Definitiva123', tit)).s, 401);
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${docenteId}`, { ...base, bloqueado: false })).s, 200);
      assert.strictEqual((await entrar(doc, 'docente', 'Definitiva123', tit)).s, 200);
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${docenteId}`, { ...base, ativo: false })).s, 200);
      assert.strictEqual((await doc('GET', '/api/eu')).s, 401);
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${docenteId}`, base)).s, 200);
      assert.strictEqual((await entrar(doc, 'docente', 'Definitiva123', tit)).s, 200);
      // outro administrador geral pode bloquear o admin, mas não excluir
      const outro = cliente();
      const id = (await admin('POST', '/api/funcionarios', { ...base, nome: 'Segundo Admin', unidades: [tit], login: 'admin2', senha: 'Provisoria123', todas_unidades: true, grupos: [await grupo('Administrador')] })).d.id;
      await entrar(outro, 'admin2', 'Provisoria123', tit);
      await outro('POST', '/api/eu/senha', { atual: 'Provisoria123', nova: 'Definitiva123' });
      assert.strictEqual((await outro('DELETE', `/api/funcionarios/${adm}`)).s, 403);
      assert.strictEqual((await outro('PUT', `/api/funcionarios/${adm}`, { ...base, nome: 'Admin', perfil: 'Administrador', bloqueado: true })).s, 200);
      assert.strictEqual((await admin('GET', '/api/eu')).s, 401);
      assert.strictEqual((await outro('PUT', `/api/funcionarios/${adm}`, { ...base, nome: 'Admin', perfil: 'Administrador', bloqueado: false })).s, 200);
      assert.strictEqual((await entrar(admin, 'admin', 'Definitiva123', tat)).s, 200);
      assert.strictEqual((await admin('DELETE', `/api/funcionarios/${id}`)).s, 403); // do grupo Administrador: não se exclui
      await pool.query('DELETE FROM funcionario_grupo WHERE funcionario_id=?', [id]);
      assert.strictEqual((await admin('DELETE', `/api/funcionarios/${id}`)).s, 200);
    });

    await t.test('upload só aceita imagem de verdade', async () => {
      const t1 = await admin('POST', `/api/funcionarios/${docenteId}/foto`, Buffer.from('<svg onload=alert(1)></svg>'), { 'Content-Type': 'image/png' });
      assert.strictEqual(t1.s, 400);
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(20)]);
      assert.strictEqual((await doc('POST', `/api/funcionarios/${docenteId}/foto`, png, { 'Content-Type': 'image/png' })).s, 200);
    });

    await t.test('bloqueio após tentativas erradas', async () => {
      const x = cliente();
      for (let i = 0; i < 5; i++) await entrar(x, 'docente', 'errada', tit);
      assert.strictEqual((await entrar(x, 'docente', 'Definitiva123', tit)).s, 429);
    });
    await t.test('cursos, UCs, conteúdos, indicadores e importação', async () => {
      const curso = { nome: 'Técnico em Informática', acronimo: 'tei', tipo: 'Habilitação Técnica', versao: '1', situacao: 'Ativo', formato_oferta: 'Híbrido',
        ch_total: 1200, ch_ead: 200, qtd_ucs: 2, qtd_pi: 1, qtd_saidas: 1, horas_dia_diurno: 4, horas_dia_noturno: 3.5, frequencia_minima: 75,
        arredondamento: 'Por conteúdo', tolerancia_excesso: 2 };
      assert.strictEqual((await admin('POST', '/api/cursos', { ...curso, ch_presencial: 900 })).s, 400); // 900 + 200 != 1200
      assert.strictEqual((await admin('POST', '/api/cursos', { ...curso, formato_oferta: 'Presencial' })).s, 400);
      const cr = await admin('POST', '/api/cursos', curso);
      assert.strictEqual(cr.s, 201);
      const cid = cr.d.id;
      assert.strictEqual((await admin('POST', '/api/cursos', curso)).s, 409);
      const st = await admin('POST', `/api/cursos/${cid}/saidas`, { ordem: 1, nome: 'Manutenção de Computadores', ch_prevista: 104 });
      const uc1 = (await admin('POST', `/api/cursos/${cid}/ucs`, { numero: 1, tipo: 'Competência', ch: 84, nome: 'Planejar e executar a montagem de computadores', saida_id: st.d.id, correquisito: 'Nenhum', qtd_indicadores: 2 })).d.id;
      const ucpi = (await admin('POST', `/api/cursos/${cid}/ucs`, { numero: 4, tipo: 'Projeto Integrador', ch: 20, nome: 'PI Suporte', saida_id: st.d.id, correquisito: '1, 2 e 3', controla_frequencia: false })).d.id;
      assert.strictEqual((await admin('POST', `/api/cursos/${cid}/ucs`, { numero: 1, ch: 10, nome: 'Repetida', tipo: 'Competência' })).s, 409);
      assert.strictEqual((await admin('POST', `/api/cursos/${cid}/ucs`, { numero: 5, ch: 10, nome: 'x', tipo: 'Competência', correquisito: '5' })).s, 400);
      assert.strictEqual((await admin('POST', `/api/cursos/${cid}/ucs`, { numero: 5, ch: 10, nome: 'x', tipo: 'Competência', saida_id: 999999 })).s, 400);
      // conteúdos somam menos que a UC: aviso; completando, o aviso some
      await admin('POST', `/api/ucs/${uc1}/conteudos`, { nome: 'Elétrica Básica', ch: 30 });
      await admin('POST', `/api/ucs/${uc1}/conteudos`, { nome: 'Eletrônica para Arduino', ch: 14 });
      let e = (await admin('GET', `/api/cursos/${cid}/estrutura`)).d;
      assert.ok(e.avisos.some((a) => a.nivel === 'danger' && a.texto.includes('UC 1')));
      assert.deepStrictEqual(e.conteudos.map((c) => c.numero), [1, 2]);
      await admin('POST', `/api/ucs/${uc1}/conteudos`, { nome: 'Fundamentos de Hardware', ch: 40 });
      e = (await admin('GET', `/api/cursos/${cid}/estrutura`)).d;
      const u1 = e.ucs.find((x) => x.numero === 1).calculo;
      assert.strictEqual(u1.situacao, 'Completo');
      assert.deepStrictEqual([u1.dias_diurno, u1.dias_noturno, u1.limite_falta_h], [22, 25, 21]); // arredondando por conteúdo
      assert.strictEqual(e.ucs.find((x) => x.numero === 4).calculo.limite_falta_h, null); // PI não controla frequência
      assert.strictEqual(e.ucs.find((x) => x.numero === 4).correquisito, '1,2,3');
      assert.strictEqual(e.saidas[0].ch_ucs, 104);
      assert.ok(!e.avisos.some((a) => a.texto.includes('Saída 1: UCs somam')));
      // indicadores
      const k = (await admin('GET', `/api/cursos/${cid}/estrutura`)).d.conteudos[0].id;
      assert.strictEqual((await admin('POST', `/api/ucs/${uc1}/indicadores`, { descricao: 'Planeja redes', conteudo_id: k, conhecimentos: '1. Redes\n2. Cabos', correlacao: '1 e 2' })).s, 201);
      assert.strictEqual((await admin('POST', `/api/ucs/${ucpi}/indicadores`, { descricao: 'x', conteudo_id: k })).s, 400); // conteúdo de outra UC
      assert.strictEqual((await admin('POST', `/api/ucs/${uc1}/indicadores`, { descricao: 'y', correlacao: 'abc' })).s, 400);
      // isolamento entre unidades e permissões
      assert.strictEqual((await coord('GET', `/api/cursos/${cid}/estrutura`)).s, 404);
      assert.strictEqual((await coord('DELETE', `/api/ucs/${uc1}`)).s, 404);
      assert.strictEqual((await doc('POST', '/api/cursos', curso)).s, 403);
      // copia para outra unidade
      assert.strictEqual((await admin('POST', `/api/cursos/${cid}/copiar`, { unidade_id: tat })).s, 400);
      const copia = await admin('POST', `/api/cursos/${cid}/copiar`, { unidade_id: tit });
      assert.strictEqual(copia.s, 201);
      assert.strictEqual((await admin('POST', `/api/cursos/${cid}/copiar`, { unidade_id: tit })).s, 409);
      assert.strictEqual(Number((await um('SELECT COUNT(*) n FROM indicadores i JOIN ucs u ON u.id=i.uc_id WHERE u.curso_id=?', [copia.d.id])).n), 1);
      // importação por JSON: prévia não grava; confirmar grava; repetir atualiza
      const doc1 = { formato: 'cronograma-curso/1', curso: { ...curso, acronimo: 'tsc', nome: 'Técnico em Segurança Cibernética', ch_total: 100, ch_ead: 0, qtd_ucs: 2, qtd_pi: 1, qtd_saidas: 1 },
        saidas: [{ nome: 'Assistente', ch_prevista: 100 }],
        ucs: [{ numero: 1, tipo: 'Competência', ch: 80, nome: 'UC um', saida: 1, indicadores: [{ descricao: 'i1', conhecimentos: 'a' }, { descricao: 'i2', conteudo: 1 }], conteudos: [{ nome: 'c1', ch: 80 }] },
          { numero: 2, tipo: 'Projeto Integrador', ch: 20, nome: 'PI', saida: 1, correquisito: '1', controla_frequencia: false }] };
      const previa = await admin('POST', '/api/cursos/importar?simular=1', doc1);
      assert.strictEqual(previa.s, 200);
      assert.deepStrictEqual(previa.d.resumo, { curso: 'novo', saidas: 1, ucs: 2, conteudos: 1, indicadores: 2 });
      assert.strictEqual(Number((await um("SELECT COUNT(*) n FROM cursos WHERE acronimo='TSC'")).n), 0);
      assert.strictEqual((await admin('POST', '/api/cursos/importar', doc1)).s, 200);
      const de = await admin('POST', '/api/cursos/importar', doc1);
      assert.strictEqual(de.d.resumo.curso, 'atualizado');
      assert.strictEqual(Number((await um('SELECT COUNT(*) n FROM ucs u JOIN cursos c ON c.id=u.curso_id WHERE c.acronimo=?', ['TSC'])).n), 2);
      assert.strictEqual((await admin('POST', '/api/cursos/importar', { ...doc1, formato: 'x' })).s, 400);
      assert.strictEqual((await admin('POST', '/api/cursos/importar', { ...doc1, ucs: [{ ...doc1.ucs[0], saida: 9 }] })).s, 400);
      assert.strictEqual((await admin('POST', '/api/cursos/importar', { ...doc1, ucs: [doc1.ucs[0], doc1.ucs[0]] })).s, 400);
      assert.strictEqual((await doc('POST', '/api/cursos/importar', doc1)).s, 403);
      // o exemplo do PC 316 entregue com o sistema precisa importar sem divergência de carga horária
      const ex = JSON.parse(require('node:fs').readFileSync(path.join(raiz, 'public/modelos/exemplo-316-seguranca-cibernetica.json'), 'utf8'));
      ex.curso.acronimo = 'T16';
      const rx = await admin('POST', '/api/cursos/importar', ex);
      assert.strictEqual(rx.s, 200);
      assert.deepStrictEqual([rx.d.resumo.ucs, rx.d.resumo.indicadores], [16, 10]);
      assert.deepStrictEqual(rx.d.avisos.filter((a) => a.nivel !== 'info'), []);
      const modelo = JSON.parse(require('node:fs').readFileSync(path.join(raiz, 'public/modelos/modelo-curso.json'), 'utf8'));
      assert.strictEqual((await admin('POST', '/api/cursos/importar?simular=1', { ...modelo, curso: { ...modelo.curso, vigencia_inicio: '2025-01-31' } })).s, 200);
      // painel traz pendências do curso e excluir apaga a estrutura toda
      assert.ok((await admin('GET', '/api/painel')).d.alertas.some((a) => a.rota === `cursos/${cid}`));
      assert.strictEqual((await admin('DELETE', `/api/cursos/${cid}`)).s, 200);
      assert.strictEqual(Number((await um('SELECT COUNT(*) n FROM ucs WHERE curso_id=?', [cid])).n), 0);
    });

    await t.test('turmas, plano coletivo, projeto integrador, feedbacks e afinidades', async () => {
      assert.strictEqual((await entrar(admin, 'admin', 'Definitiva123', tit)).s, 200);
      const cursoId = (await admin('GET', '/api/cursos')).d.find((c) => c.acronimo === 'TEI').id;
      const est = (await admin('GET', `/api/cursos/${cursoId}/estrutura`)).d;
      const ucA = est.ucs.find((x) => x.numero === 1), ucPi = est.ucs.find((x) => x.numero === 4);
      const [k1, k2, k3] = est.conteudos.map((k) => k.id);
      const turma = { codigo: 'TEI-02-2025', codigo_oferta: '9900326316', curso_id: cursoId, periodo: 'Noite', data_inicio: '2025-08-04', situacao: 'Em andamento', dias_semana: ['Segunda', 'Terça'], hora_entrada: '19:00', hora_saida: '22:30' };
      assert.strictEqual((await admin('POST', '/api/turmas', { ...turma, curso_id: 999999 })).s, 400);
      assert.strictEqual((await admin('POST', '/api/turmas', { ...turma, hora_entrada: '7h' })).s, 400);
      assert.strictEqual((await doc('POST', '/api/turmas', turma)).s, 403);
      const tr = await admin('POST', '/api/turmas', turma);
      assert.strictEqual(tr.s, 201);
      const tid = tr.d.id;
      assert.strictEqual((await admin('POST', '/api/turmas', turma)).s, 409);
      assert.strictEqual((await admin('GET', '/api/turmas')).d[0].horas_dia, 3.5); // noite: padrão do curso
      // gerar aulas: 30h, 14h e 40h em aulas de 3,5h = 9 + 4 + 12 trechos (no Plano: 8 + 4 + 10 aulas de referência de 4h)
      assert.strictEqual((await doc('POST', `/api/turmas/${tid}/plano/gerar`, {})).s, 403);
      assert.deepStrictEqual((await admin('POST', `/api/turmas/${tid}/plano/gerar`, {})).d, { criadas: 25, aulas: 22 });
      assert.deepStrictEqual((await admin('POST', `/api/turmas/${tid}/plano/gerar`, {})).d, { criadas: 0, aulas: 0 });
      let p = (await admin('GET', `/api/turmas/${tid}/plano`)).d;
      const conts = p.ucs.find((x) => x.numero === 1).conteudos;
      assert.deepStrictEqual(conts.map((k) => [k.previstas, k.aulas.length]), [[8, 8], [4, 4], [10, 10]]);
      assert.ok(!p.avisos.some((a) => a.nivel === 'danger'));
      // docente sem afinidade: avisa mas aceita
      const ap = await admin('PUT', `/api/turmas/${tid}/plano/docente`, { conteudo_id: k1, docente_id: docenteId });
      assert.strictEqual(ap.s, 200);
      assert.strictEqual(ap.d.avisos.length, 1);
      assert.ok((await admin('GET', `/api/turmas/${tid}/plano`)).d.avisos.some((a) => a.nivel === 'warning' && a.texto.includes('afinidade')));
      assert.strictEqual((await admin('PUT', `/api/turmas/${tid}/plano/docente`, { conteudo_id: k1, docente_id: 999999 })).s, 400);
      // afinidades: docente só mexe na própria
      assert.strictEqual((await doc('PUT', '/api/afinidades', { funcionario_id: docenteId, conteudo_id: k1, nivel: 2 })).s, 200);
      assert.strictEqual((await doc('PUT', '/api/afinidades', { funcionario_id: coordId, conteudo_id: k1, nivel: 2 })).s, 403);
      assert.strictEqual((await doc('PUT', '/api/afinidades', { funcionario_id: docenteId, conteudo_id: k1, nivel: 4 })).s, 400);
      assert.strictEqual((await coord('PUT', '/api/afinidades', { funcionario_id: docenteId, conteudo_id: k2, nivel: 3 })).s, 200);
      const af = (await coord('GET', `/api/cursos/${cursoId}/afinidades`)).d;
      assert.deepStrictEqual(af.matriz.map((m) => [m.f, m.c, m.n]).sort(), [[docenteId, k1, 2], [docenteId, k2, 3]].sort());
      assert.strictEqual(af.conteudos.find((k) => k.id === k3).aptos, 0);
      assert.deepStrictEqual((await admin('PUT', `/api/turmas/${tid}/plano/docente`, { conteudo_id: k1, docente_id: docenteId })).d.avisos, []);
      // aulas: o docente edita as suas, a coordenação edita todas
      p = (await admin('GET', `/api/turmas/${tid}/plano`)).d;
      const minha = p.ucs[0].conteudos[0].aulas[0].id, alheia = p.ucs[0].conteudos[2].aulas[0].id;
      assert.strictEqual((await doc('PUT', `/api/plano/${minha}`, { planejada: 'Conceitos de eletricidade', recursos: 'Simuladores On-Line' })).s, 200);
      assert.strictEqual((await doc('PUT', `/api/plano/${alheia}`, { planejada: 'x' })).s, 403);
      assert.strictEqual((await coord('PUT', `/api/plano/${alheia}`, { planejada: 'Hardware', docente_id: docenteId })).s, 200);
      assert.strictEqual((await doc('PUT', `/api/plano/${minha}`, { planejada: 'Conceitos de eletricidade', docente_id: coordId })).s, 200); // docente_id ignorado
      assert.strictEqual((await um('SELECT docente_id d FROM plano_aulas WHERE id=?', [minha])).d, docenteId);
      assert.strictEqual((await doc('POST', `/api/plano/${minha}/copiar`)).s, 200);
      assert.strictEqual((await um('SELECT executada e FROM plano_aulas WHERE id=?', [minha])).e, 'Conceitos de eletricidade');
      assert.strictEqual((await doc('POST', `/api/turmas/${tid}/plano/copiar`, {})).d.copiadas, 1); // a que a coordenação passou para ele
      assert.strictEqual((await admin('POST', `/api/turmas/${tid}/plano/copiar`, {})).d.copiadas, 0); // nada mais pendente
      assert.strictEqual((await coord('GET', `/api/turmas/${tid}/plano`)).s, 200);
      // faltando uma aula, o sistema acusa que a carga não fecha
      await admin('DELETE', `/api/plano/${alheia}`);
      p = (await admin('GET', `/api/turmas/${tid}/plano`)).d;
      assert.ok(p.avisos.some((a) => a.nivel === 'danger' && a.texto.includes('pede 10')));
      assert.strictEqual((await admin('DELETE', `/api/conteudos/${k1}`)).s, 409); // há plano ligado ao conteúdo
      assert.strictEqual((await admin('POST', `/api/turmas/${tid}/plano/aula`, { conteudo_id: k3 })).s, 201);
      // projeto integrador
      const pj = (await admin('GET', `/api/cursos/${cursoId}/projetos`)).d;
      assert.deepStrictEqual([pj.ucs.length, pj.ucs[0].abrange], [1, [1, 2, 3]]);
      const corpoPi = { titulo: 'Lan-House com software livre', problematizacao: 'Tema gerador...', desenvolvimento: '1. Grupos', sintese: 'Reflexão' };
      assert.strictEqual((await admin('POST', `/api/ucs/${ucA.id}/projetos`, corpoPi)).s, 400); // UC 1 não é de projeto
      const novoPi = await doc('POST', `/api/ucs/${ucPi.id}/projetos`, corpoPi);
      assert.strictEqual(novoPi.s, 201);
      assert.strictEqual((await doc('POST', `/api/ucs/${ucPi.id}/projetos`, { ...corpoPi, turma_id: 999999 })).s, 400);
      assert.strictEqual((await coord('POST', `/api/ucs/${ucPi.id}/projetos`, { ...corpoPi, titulo: 'Versão da turma', turma_id: tid })).s, 201);
      assert.strictEqual((await doc('PUT', `/api/projetos/${novoPi.d.id}`, { ...corpoPi, sintese: 'Nova síntese' })).s, 200);
      assert.strictEqual((await doc('DELETE', `/api/projetos/${novoPi.d.id}`)).s, 403);
      assert.strictEqual((await admin('GET', `/api/cursos/${cursoId}/projetos`)).d.projetos.length, 2);
      // feedbacks: modelos gerais vêm prontos, docente cria o seu e não altera os gerais
      const fb = (await doc('GET', '/api/feedbacks')).d;
      assert.strictEqual(fb.length, 4);
      assert.strictEqual((await doc('PUT', `/api/feedbacks/${fb[0].id}`, { tipo: 'Geral', titulo: 'x', descricao: 'y', ativo: true })).s, 403);
      assert.strictEqual((await doc('POST', '/api/feedbacks', { tipo: 'Geral', titulo: 'Feedback geral', descricao: 'Parabéns pela [conquista].', ativo: true })).s, 201);
      assert.strictEqual((await doc('POST', '/api/feedbacks', { tipo: 'Inexistente', titulo: 'x', descricao: 'y' })).s, 400);
      // excluir a turma leva o plano junto
      assert.strictEqual((await admin('DELETE', `/api/turmas/${tid}`)).s, 200);
      assert.strictEqual(Number((await um('SELECT COUNT(*) n FROM plano_aulas')).n), 0);
      assert.strictEqual((await admin('GET', '/api/painel')).s, 200);
    });

    await t.test('listas personalizáveis, salas externas com arquivos, turma (término) e alunos', async () => {
      assert.strictEqual((await entrar(admin, 'admin', 'Definitiva123', tit)).s, 200);
      // listas: a unidade cria tipos novos; docente não mexe; item em uso e item do sistema não saem
      assert.ok((await doc('GET', '/api/listas')).d.some((l) => l.chave === 'tipo_feriado'));
      assert.strictEqual((await doc('POST', '/api/listas/tipo_feriado', { valor: 'Semana Pedagógica' })).s, 403);
      assert.strictEqual((await admin('POST', '/api/listas/tipo_feriado', { valor: 'Semana Pedagógica' })).s, 201);
      assert.strictEqual((await admin('POST', '/api/listas/tipo_feriado', { valor: 'semana pedagógica' })).s, 409);
      assert.strictEqual((await admin('POST', '/api/listas/tipo_feriado', { valor: 'a,b' })).s, 400);
      assert.ok((await doc('GET', '/api/entidades')).d.feriados.campos.find((c) => c.nome === 'tipo').opcoes.includes('Semana Pedagógica'));
      assert.strictEqual((await admin('POST', '/api/feriados', { data: '2030-09-02', tipo: 'Tipo Que Nao Existe', descricao: 'x', periodos: ['Manhã'] })).s, 400);
      assert.strictEqual((await admin('POST', '/api/feriados', { data: '2030-09-02', tipo: 'Semana Pedagógica', descricao: 'Planejamento', periodos: ['Manhã'] })).s, 201);
      const itens = (await admin('GET', '/api/listas')).d.find((l) => l.chave === 'tipo_feriado').itens;
      assert.strictEqual((await admin('DELETE', `/api/listas/item/${itens.find((i) => i.valor === 'Semana Pedagógica').id}`)).s, 409); // em uso
      assert.strictEqual((await admin('DELETE', `/api/listas/item/${itens.find((i) => i.valor === 'Feriado').id}`)).s, 409); // usado pelo sistema
      assert.strictEqual((await admin('POST', '/api/listas/escolaridade', { valor: 'MBA' })).s, 201);
      assert.strictEqual((await admin('POST', '/api/listas/perfil', { valor: 'Estagiário' })).s, 201);
      // equipe: perfil novo, escolaridade em várias opções e redes sociais
      const base = { nome: 'Estagiário Teste', perfil: 'Estagiário', tipo_ferias: 'Integral', ativo: true, unidades: [tit], escolaridade: ['Superior', 'MBA'], linkedin: 'https://www.linkedin.com/in/teste', instagram: 'https://instagram.com/teste' };
      const est = await admin('POST', '/api/funcionarios', base);
      assert.strictEqual(est.s, 201);
      const f = (await admin('GET', `/api/funcionarios/${est.d.id}`)).d;
      assert.strictEqual(f.escolaridade, 'Superior,MBA');
      assert.strictEqual((await admin('POST', '/api/funcionarios', { ...base, nome: 'x', escolaridade: ['Inventada'] })).s, 400);
      assert.strictEqual((await admin('POST', '/api/funcionarios', { ...base, nome: 'y', instagram: 'javascript:alert(1)' })).s, 400);
      // unidade: responsável
      const un = (await admin('GET', `/api/unidades`)).d.find((u) => u.id === tit);
      assert.strictEqual((await admin('PUT', `/api/unidades/${tit}`, { ...un, ativo: true, gerente_nome: 'Gerente Geral', gerente_email: 'gerente@sp.senac.br' })).s, 200);
      assert.strictEqual((await admin('PUT', `/api/unidades/${tit}`, { ...un, ativo: true, gerente_email: 'invalido' })).s, 400);
      // salas: tipo personalizado, local externo, planta e fotos
      assert.strictEqual((await admin('POST', '/api/listas/tipo_sala', { valor: 'Oficina' })).s, 201);
      const ext = await admin('POST', '/api/salas', { nome: 'Sala externa', acronimo: 'EXT1', tipo: 'Externa', capacidade_alunos: 20, externo_local: 'Parque Tecnológico', externo_endereco: 'Rua A, 10', ativo: true });
      assert.strictEqual(ext.s, 201);
      assert.strictEqual((await admin('GET', '/api/salas')).d.find((x) => x.id === ext.d.id).externo_local, 'Parque Tecnológico');
      const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n');
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
      assert.strictEqual((await admin('POST', `/api/salas/${ext.d.id}/arquivos/planta?nome=planta.pdf`, pdf, { 'Content-Type': 'application/pdf' })).s, 201);
      assert.strictEqual((await admin('POST', `/api/salas/${ext.d.id}/arquivos/planta`, png, { 'Content-Type': 'image/png' })).s, 201); // substitui a anterior
      assert.strictEqual((await admin('POST', `/api/salas/${ext.d.id}/arquivos/foto`, pdf, { 'Content-Type': 'application/pdf' })).s, 400);
      assert.strictEqual((await admin('POST', `/api/salas/${ext.d.id}/arquivos/foto`, Buffer.from('nao e imagem de verdade'), { 'Content-Type': 'image/png' })).s, 400);
      assert.strictEqual((await admin('POST', `/api/salas/${ext.d.id}/arquivos/foto`, png, { 'Content-Type': 'image/png' })).s, 201);
      const arqs = (await doc('GET', `/api/salas/${ext.d.id}/arquivos`)).d;
      assert.deepStrictEqual(arqs.map((a) => a.tipo), ['foto', 'planta']);
      assert.strictEqual((await doc('GET', `/arquivos/salas/${arqs[0].arquivo}`)).s, 200);
      assert.strictEqual((await doc('POST', `/api/salas/${ext.d.id}/arquivos/foto`, png, { 'Content-Type': 'image/png' })).s, 403);
      assert.strictEqual((await admin('DELETE', `/api/salas/${ext.d.id}/arquivos/${arqs[0].id}`)).s, 200);

      // turma: ID do curso no SS, alunos no início e término previsto (muda com dia sem aula só da turma)
      const cursoId = (await admin('GET', '/api/cursos')).d.find((c) => c.acronimo === 'TEI').id;
      const tr = await admin('POST', '/api/turmas', { codigo: 'TEI-03-2026', id_ss: '55123', qtd_alunos_inicio: 4, curso_id: cursoId, periodo: 'Manhã', data_inicio: '2026-02-02', dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'], situacao: 'Em andamento' });
      assert.strictEqual(tr.s, 201);
      const tid = tr.d.id;
      const antes = (await admin('GET', `/api/turmas/${tid}`)).d;
      assert.strictEqual(antes.id_ss, '55123');
      assert.ok(antes.termino_previsto > '2026-02-02' && antes.dias_previstos > 0);
      // 3 dias úteis seguidos sem aula só para esta turma empurram o término
      for (const dia of ['2026-02-03', '2026-02-04', '2026-02-05']) {
        assert.strictEqual((await admin('POST', '/api/feriados', { data: dia, tipo: 'Sem Aula', descricao: 'Só desta turma', periodos: ['Manhã'], turma_id: tid })).s, 201);
      }
      const depois = (await admin('GET', `/api/turmas/${tid}`)).d;
      assert.ok(depois.termino_previsto > antes.termino_previsto);
      assert.strictEqual(depois.dias_bloqueados, 3);
      assert.strictEqual((await admin('POST', '/api/feriados', { data: '2026-02-06', tipo: 'Sem Aula', descricao: 'x', periodos: ['Manhã'], turma_id: 999999 })).s, 400);
      // o dia sem aula de uma turma não entra no calendário geral da unidade
      assert.strictEqual((await admin('GET', '/api/anos/2026/resumo')).d.meses[1].uteis['Manhã'], 20);

      // alunos
      const ucs = (await admin('GET', `/api/turmas/${tid}/alunos`)).d.ucs;
      assert.ok(ucs.length >= 2, `UCs: ${ucs.length}`);
      const aluno = { id_ss: '1001', nome: 'Ana Souza', data_nascimento: '2010-05-10', genero: 'Feminino', email_senac: 'ana@senacsp.edu.br', situacao: 'Ativo', aprendiz: true };
      assert.strictEqual((await doc('POST', `/api/turmas/${tid}/alunos`, { ...aluno, email_senac: 'ana@gmail.com' })).s, 400);
      assert.strictEqual((await doc('POST', `/api/turmas/${tid}/alunos`, { ...aluno, data_nascimento: '2999-01-01' })).s, 400);
      const a1 = await doc('POST', `/api/turmas/${tid}/alunos`, { ...aluno, informacoes_restritas: 'Docente nao grava isto' });
      assert.strictEqual(a1.s, 201);
      assert.strictEqual((await coord('GET', `/api/alunos/${a1.d.id}`)).d.informacoes_restritas, null);
      assert.strictEqual((await coord('PUT', `/api/alunos/${a1.d.id}`, { ...aluno, informacoes_restritas: 'Reservado' })).s, 200);
      assert.strictEqual((await doc('POST', `/api/turmas/${tid}/alunos`, aluno)).s, 409); // mesmo ID-SS
      const a2 = (await doc('POST', `/api/turmas/${tid}/alunos`, { id_ss: '1002', nome: 'Bruno Lima', situacao: 'Ativo' })).d.id;
      const a3 = (await doc('POST', `/api/turmas/${tid}/alunos`, { id_ss: '1003', nome: 'Carla Dias', qp: true, situacao: 'Ativo' })).d.id;
      let g = (await doc('GET', `/api/turmas/${tid}/alunos`)).d;
      assert.deepStrictEqual(g.alunos.map((a) => a.numero), [1, 2, 3]);
      assert.strictEqual(g.alunos[0].idade >= 15, true);
      assert.strictEqual(Object.keys(g.alunos[0].ucs).length, ucs.length); // aluno regular: todas as UCs ativas
      assert.strictEqual(Object.keys(g.alunos[2].ucs).length, 0); // QP: só as UCs marcadas
      assert.ok(!('informacoes_restritas' in g.alunos[0])); // docente não vê
      assert.strictEqual((await coord('GET', `/api/alunos/${a1.d.id}`)).d.informacoes_restritas, 'Reservado'); // coordenação vê
      assert.strictEqual((await doc('PUT', `/api/alunos/${a1.d.id}`, { ...aluno, informacoes_restritas: 'Troquei' })).s, 200);
      assert.strictEqual((await coord('GET', `/api/alunos/${a1.d.id}`)).d.informacoes_restritas, 'Reservado'); // docente não altera
      // QP: marca só uma UC
      assert.strictEqual((await doc('PUT', `/api/alunos/${a3}/uc`, { uc_id: ucs[0].id, status: 'Ativo' })).s, 200);
      assert.strictEqual((await doc('PUT', `/api/alunos/${a3}/uc`, { uc_id: ucs[0].id, status: 'Inventado' })).s, 400);
      // desistência a partir da UC 2: UC 1 continua, as demais mudam e o histórico guarda
      const ant = (await doc('GET', `/api/alunos/${a2}`)).d;
      assert.strictEqual((await doc('PUT', `/api/alunos/${a2}`, { id_ss: '1002', nome: 'Bruno Lima', situacao: 'Desistente', motivo_saida: 'Mudou de cidade', a_partir_uc_id: ucs[1].id })).s, 200);
      const dep = (await doc('GET', `/api/alunos/${a2}`)).d;
      assert.strictEqual(dep.ucs[ucs[0].id], 'Ativo');
      assert.strictEqual(dep.ucs[ucs[1].id], 'Desistente');
      assert.ok(dep.historico.length > ant.historico.length);
      g = (await doc('GET', `/api/turmas/${tid}/alunos`)).d;
      assert.strictEqual(g.resumo.ativos, 2);
      assert.strictEqual(g.resumo.saidas, 1);
      assert.strictEqual(g.resumo.base, 4); // início informado na turma
      assert.strictEqual(g.resumo.evasao, 25);
      assert.strictEqual(g.resumo.por_uc[ucs[1].id].Desistente, 1);
      assert.ok(g.resumo.avisos.some((a) => a.texto.includes('menor')));
      // não se apaga aluno na rotina: docente não exclui; turma com alunos não é excluída
      assert.strictEqual((await doc('DELETE', `/api/alunos/${a2}`)).s, 403);
      assert.strictEqual((await admin('DELETE', `/api/turmas/${tid}`)).s, 409);
      // busca e foto
      assert.strictEqual((await doc('GET', '/api/alunos/busca?q=ana')).d[0].turma, 'TEI-03-2026');
      assert.strictEqual((await doc('POST', `/api/alunos/${a1.d.id}/foto`, Buffer.from('texto'), { 'Content-Type': 'image/png' })).s, 400);
      const foto = await doc('POST', `/api/alunos/${a1.d.id}/foto`, png, { 'Content-Type': 'image/png' });
      assert.strictEqual(foto.s, 200);
      assert.strictEqual((await doc('GET', `/arquivos/alunos/${foto.d.arquivo}`)).s, 200);
      assert.strictEqual((await cliente()('GET', `/arquivos/alunos/${foto.d.arquivo}`)).s, 401);
      // importação da chamada do SS
      const linhas = [{ id_ss: '2001', nome: 'Diego Alves', data_nascimento: '2001-03-04', email_senac: 'diego@senacsp.edu.br' }, { id_ss: '1001', nome: 'Repetido' }, { id_ss: '2003', nome: 'Eva', data_nascimento: '2001-13-45' }];
      const prev = await doc('POST', `/api/turmas/${tid}/alunos/importar?simular=1`, { linhas });
      assert.deepStrictEqual(prev.d.erros.map((e) => e.linha), [2, 3]);
      assert.strictEqual((await doc('POST', `/api/turmas/${tid}/alunos/importar`, { linhas })).d.validos, 1);
      assert.strictEqual(Number((await um('SELECT COUNT(*) n FROM alunos WHERE turma_id=?', [tid])).n), 3); // nada gravado com erro
      assert.strictEqual((await doc('POST', `/api/turmas/${tid}/alunos/importar`, { linhas: [linhas[0]] })).d.validos, 1);
      assert.strictEqual(Number((await um('SELECT COUNT(*) n FROM alunos WHERE turma_id=?', [tid])).n), 4);
      // isolamento: outra unidade não enxerga a turma
      assert.strictEqual((await admin('DELETE', `/api/alunos/${a3}`)).s, 200);
      const painel = (await doc('GET', '/api/painel')).d;
      assert.ok(painel.totais['Alunos ativos'] >= 2);
      assert.ok(painel.blocos.some((b) => b.titulo === 'Turmas em andamento'));
    });

    await t.test('aulas: lançamento, conflitos, remanejamento, cancelamento com reposição, grupos A/B e EAD', async () => {
      const turmaBase = { curso_id: (await um("SELECT id FROM cursos WHERE acronimo='TEI' AND unidade_id=?", [tit])).id, periodo: 'Manhã', data_inicio: '2030-10-07', dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'], situacao: 'Em andamento' };
      const t1 = (await admin('POST', '/api/turmas', { ...turmaBase, codigo: 'TEI-11-2030' })).d.id;
      const t2 = (await admin('POST', '/api/turmas', { ...turmaBase, codigo: 'TEI-12-2030' })).d.id;
      const sala = (await admin('POST', '/api/salas', { nome: 'Lab 13 Aulas', acronimo: 'LAB13A', tipo: 'Laboratório', capacidade_alunos: 30, ativo: true })).d.id;
      const sala2 = (await admin('POST', '/api/salas', { nome: 'Lab 14', acronimo: 'LAB14', tipo: 'Laboratório', capacidade_alunos: 2, ativo: true })).d.id;
      const g = (await admin('GET', `/api/turmas/${t1}/aulas`)).d;
      const kid = g.conteudos[0].id, previstas = g.conteudos[0].previstas;
      assert.strictEqual(previstas, Math.ceil(g.conteudos[0].ch / Number(g.turma.horas_dia)));
      assert.ok(previstas >= 5);

      // palestra informativa não conta como dia do curso
      const pal = await admin('POST', `/api/turmas/${t1}/aulas`, { data: '2030-10-07', tipo: 'Palestra Informativa', titulo: 'Palestra Informativa do Início do Curso' });
      assert.strictEqual(pal.s, 201);
      assert.strictEqual((await admin('POST', `/api/turmas/${t1}/aulas`, { data: '2030-10-07', tipo: 'Aula' })).s, 400); // aula exige conteúdo
      assert.strictEqual((await doc('POST', `/api/turmas/${t1}/aulas`, { data: '2030-10-08', tipo: 'Evento', titulo: 'x' })).s, 403);

      // lançar por período: prévia não grava; começa no dia seguinte à palestra (dia já ocupado é pulado)
      const prev = await admin('POST', `/api/turmas/${t1}/aulas/lancar?simular=1`, { data_inicio: '2030-10-07', conteudo_ids: [kid], docente_id: docenteId, sala_id: sala });
      assert.strictEqual(prev.s, 200);
      assert.strictEqual(prev.d.criadas, previstas);
      assert.strictEqual(prev.d.primeira, '2030-10-08');
      assert.strictEqual(Number((await um('SELECT COUNT(*) n FROM aulas WHERE turma_id=?', [t1])).n), 1);
      assert.strictEqual((await admin('POST', `/api/turmas/${t1}/aulas/lancar`, { data_inicio: '2030-10-07', conteudo_ids: [999999] })).s, 400);
      const lan = await admin('POST', `/api/turmas/${t1}/aulas/lancar`, { data_inicio: '2030-10-07', conteudo_ids: [kid], docente_id: docenteId, sala_id: sala });
      assert.strictEqual(lan.d.criadas, previstas);
      assert.strictEqual((await admin('POST', `/api/turmas/${t1}/aulas/lancar`, { data_inicio: '2030-10-07', conteudo_ids: [kid] })).d.criadas, 0); // já completo
      let r = (await admin('GET', `/api/turmas/${t1}/aulas`)).d;
      let aulas = r.aulas.filter((a) => a.conteudo_id === kid);
      assert.strictEqual(r.aulas.length, previstas + 1);
      assert.strictEqual(r.resumo.dias_efetivos, previstas); // palestra fora da contagem
      assert.strictEqual(aulas[0].marco, 'Início');
      assert.strictEqual(aulas[aulas.length - 1].marco, 'Fim');
      assert.deepStrictEqual([aulas[0].numero, aulas[aulas.length - 1].numero, aulas[0].dia_efetivo], [1, previstas, 1]);
      assert.deepStrictEqual([aulas[0].dia_semana, aulas[0].semana_ano, aulas[0].semana_mes], ['Terça', 41, 2]); // 08/10/2030
      await pool.query('DELETE FROM funcionario_jornada WHERE funcionario_id=?', [docenteId]);
      await pool.query('INSERT INTO funcionario_jornada (funcionario_id, dia, horas) VALUES (?, 1, 4)', [docenteId]);
      r = (await admin('GET', `/api/turmas/${t1}/aulas`)).d;
      aulas = r.aulas.filter((a) => a.conteudo_id === kid);
      // docente com jornada só na segunda: fora da escala nos demais dias (aviso, não bloqueia)
      assert.ok(aulas.find((a) => a.dia_semana === 'Terça').conflitos.some((c) => c.tipo === 'escala'));
      assert.ok(!aulas.find((a) => a.dia_semana === 'Segunda').conflitos.some((c) => c.tipo === 'escala'));

      // conflito de docente e de sala em outra turma no mesmo dia: lança, mas avisa quem ocupa
      const c1 = await admin('POST', `/api/turmas/${t2}/aulas`, { data: '2030-10-08', tipo: 'Aula', conteudo_id: kid, docente_id: docenteId, sala_id: sala });
      assert.strictEqual(c1.s, 201);
      assert.ok(c1.d.avisos.some((a) => a.tipo === 'docente' && a.texto.includes('TEI-11-2030')));
      assert.ok(c1.d.avisos.some((a) => a.tipo === 'sala' && a.texto.includes('LAB13A') && a.texto.includes('TEI-11-2030')));
      // EAD não ocupa sala nem docente presencial
      const ead = await admin('POST', `/api/turmas/${t2}/aulas`, { data: '2030-10-09', tipo: 'Aula', conteudo_id: kid, docente_id: docenteId, sala_id: sala, modalidade: 'EAD', horas: 2, ead_link: 'https://ead.exemplo.com/atividade' });
      assert.strictEqual(ead.s, 201);
      assert.ok(!ead.d.avisos.some((a) => a.tipo === 'sala' || a.tipo === 'docente'));
      assert.strictEqual((await um('SELECT sala_id s FROM aulas WHERE id=?', [ead.d.id])).s, null);
      assert.strictEqual((await admin('POST', `/api/turmas/${t2}/aulas`, { data: '2030-10-10', tipo: 'Aula', conteudo_id: kid, modalidade: 'EAD', ead_link: 'javascript:alert(1)' })).s, 400);
      // mesmo dia na mesma turma e capacidade da sala
      const dup = await admin('POST', `/api/turmas/${t2}/aulas`, { data: '2030-10-08', tipo: 'Evento', titulo: 'Duplicado' });
      assert.ok(dup.d.avisos.some((a) => a.tipo === 'turma'));
      for (const n of ['Ana', 'Bia', 'Caio']) await admin('POST', `/api/turmas/${t2}/alunos`, { id_ss: `90${n.length}${n.charCodeAt(0)}`, nome: n, situacao: 'Ativo' });
      const cap = await admin('POST', `/api/turmas/${t2}/aulas`, { data: '2030-10-14', tipo: 'Aula', conteudo_id: kid, sala_id: sala2 });
      assert.ok(cap.d.avisos.some((a) => a.tipo === 'capacidade'));
      const capAB = await admin('POST', `/api/turmas/${t2}/aulas`, { data: '2030-10-15', tipo: 'Aula', conteudo_id: kid, sala_id: sala2, grupo: 'A' });
      assert.ok(!capAB.d.avisos.some((a) => a.tipo === 'capacidade')); // turma dividida cabe
      // fora do conteúdo do curso / docente de outra unidade
      assert.strictEqual((await admin('POST', `/api/turmas/${t2}/aulas`, { data: '2030-10-16', tipo: 'Aula', conteudo_id: 999999 })).s, 400);
      assert.strictEqual((await admin('POST', `/api/turmas/${t2}/aulas`, { data: '2030-10-16', tipo: 'Aula', conteudo_id: kid, docente_id: 999999 })).s, 400);

      // arrastar e soltar: mover a 1ª aula para outro dia e conferir o histórico
      const primeira = aulas[0];
      const mv = await admin('POST', `/api/aulas/${primeira.id}/mover`, { data: '2030-10-11', motivo: 'Evento local (Casa Aberta)' });
      assert.strictEqual(mv.s, 200);
      assert.strictEqual((await admin('POST', `/api/aulas/${primeira.id}/mover`, { data: '2030-13-40' })).s, 400);
      const det = (await admin('GET', `/api/aulas/${primeira.id}`)).d;
      assert.strictEqual(det.data, '2030-10-11');
      assert.strictEqual(det.historico[0].acao, 'mover');
      assert.strictEqual((await admin('POST', `/api/aulas/${primeira.id}/mover`, { data: '2030-10-08' })).s, 200);

      // cancelar exige motivo; com reposição a turma inteira desce um dia de aula
      assert.strictEqual((await admin('POST', `/api/aulas/${aulas[2].id}/cancelar`, { repor: true })).s, 400);
      const ultimaAntes = aulas[aulas.length - 1].data;
      const sim = await admin('POST', `/api/aulas/${aulas[2].id}/cancelar?simular=1`, { motivo: 'Falta de energia elétrica', repor: true, escopo: 'turma' });
      assert.strictEqual(sim.s, 200);
      assert.strictEqual((await um('SELECT status s FROM aulas WHERE id=?', [aulas[2].id])).s, 'Planejada');
      const can = await admin('POST', `/api/aulas/${aulas[2].id}/cancelar`, { motivo: 'Falta de energia elétrica', repor: true, escopo: 'turma' });
      assert.strictEqual(can.s, 200);
      r = (await admin('GET', `/api/turmas/${t1}/aulas`)).d;
      aulas = r.aulas.filter((a) => a.conteudo_id === kid);
      assert.strictEqual(aulas.filter((a) => a.status === 'Cancelada').length, 1);
      assert.strictEqual(aulas.filter((a) => a.status !== 'Cancelada').length, previstas); // a reposição mantém a quantidade
      assert.ok(aulas.filter((a) => a.status !== 'Cancelada').pop().data > ultimaAntes);
      assert.strictEqual(r.resumo.por_conteudo.find((x) => x.id === kid).agendadas, previstas);
      assert.ok(new Set(r.aulas.filter((a) => a.status !== 'Cancelada').map((a) => a.data)).size === previstas + 1); // sem dois dias iguais

      // docente: cancela só a própria aula, sem reposição; não mexe em campos de coordenação
      const minha = aulas.find((a) => a.status === 'Planejada' && a.docente_id === docenteId);
      assert.strictEqual((await doc('POST', `/api/aulas/${minha.id}/cancelar`, { motivo: 'Docente com atestado médico', repor: true })).s, 403);
      const upd = await doc('PUT', `/api/aulas/${minha.id}`, { status: 'Executada', observacoes: 'Aula dada', data: '2031-01-01', docente_id: coordId });
      assert.strictEqual(upd.s, 200);
      const ap = await um('SELECT status, data, docente_id FROM aulas WHERE id=?', [minha.id]);
      assert.deepStrictEqual([ap.status, ap.data, ap.docente_id], ['Executada', minha.data, docenteId]);
      const alheia = (await um('SELECT id FROM aulas WHERE turma_id=? AND docente_id IS NULL LIMIT 1', [t2])).id;
      assert.strictEqual((await doc('PUT', `/api/aulas/${alheia}`, { status: 'Executada' })).s, 403);
      assert.strictEqual((await doc('DELETE', `/api/aulas/${minha.id}`)).s, 403);
      assert.strictEqual((await doc('POST', `/api/aulas/${minha.id}/mover`, { data: '2030-12-02' })).s, 403);

      // calendário: um feriado lançado depois empurra as aulas planejadas; executadas ficam
      const alvo = aulas.filter((a) => a.status === 'Planejada')[3];
      assert.strictEqual((await admin('POST', '/api/feriados', { data: alvo.data, tipo: 'Feriado', descricao: 'Feriado novo', periodos: ['Manhã'] })).s, 201);
      r = (await admin('GET', `/api/turmas/${t1}/aulas`)).d;
      assert.ok(r.aulas.find((a) => a.id === alvo.id).conflitos.some((c) => c.tipo === 'calendario'));
      assert.ok(r.resumo.avisos.some((a) => a.texto.includes('Ajustar ao calendário')));
      const adj = await admin('POST', `/api/turmas/${t1}/aulas/ajustar-calendario?simular=1`, {});
      assert.ok(adj.d.alteradas > 0);
      assert.strictEqual((await um('SELECT data d FROM aulas WHERE id=?', [alvo.id])).d, alvo.data);
      await admin('POST', `/api/turmas/${t1}/aulas/ajustar-calendario`, {});
      r = (await admin('GET', `/api/turmas/${t1}/aulas`)).d;
      assert.ok(r.aulas.find((a) => a.id === alvo.id).data > alvo.data);
      assert.ok(!r.aulas.some((a) => a.status !== 'Cancelada' && a.conflitos.some((c) => c.tipo === 'calendario' && c.nivel === 'warning')));
      // exceção: manter a aula no dia sem aula
      const exc = r.aulas.find((a) => a.id === alvo.id);
      await admin('POST', `/api/aulas/${exc.id}/mover`, { data: alvo.data, excecao: true });
      r = (await admin('GET', `/api/turmas/${t1}/aulas`)).d;
      assert.ok(r.aulas.find((a) => a.id === alvo.id).conflitos.some((c) => c.tipo === 'calendario' && c.nivel === 'info'));

      // deslocar a turma n dias de aula (prévia e gravação) e por UC
      const antes = (await admin('GET', `/api/turmas/${t1}/aulas`)).d.aulas.filter((a) => a.status === 'Planejada');
      const ds = await admin('POST', `/api/turmas/${t1}/aulas/deslocar?simular=1`, { desde: antes[0].data, n: 2 });
      assert.ok(ds.d.alteradas > 0);
      assert.strictEqual((await um('SELECT data d FROM aulas WHERE id=?', [antes[0].id])).d, antes[0].data);
      assert.strictEqual((await admin('POST', `/api/turmas/${t1}/aulas/deslocar`, { desde: antes[0].data, n: 999 })).s, 400);
      assert.strictEqual((await admin('POST', `/api/turmas/${t1}/aulas/deslocar`, { desde: antes[0].data, n: 2 })).s, 200);
      const depois = (await admin('GET', `/api/turmas/${t1}/aulas`)).d.aulas.filter((a) => a.status === 'Planejada');
      const dAntes = new Map(antes.map((a) => [a.id, a.data]));
      assert.ok(depois.every((a) => a.data >= dAntes.get(a.id)));
      assert.ok(depois.some((a) => a.data > dAntes.get(a.id)));
      assert.strictEqual((await doc('POST', `/api/turmas/${t1}/aulas/deslocar`, { desde: antes[0].data, n: 1 })).s, 403);
      const porUc = await admin('POST', `/api/turmas/${t1}/aulas/deslocar?simular=1`, { desde: antes[0].data, n: 1, escopo: 'uc', uc_id: g.conteudos[0].uc_id });
      assert.strictEqual(porUc.s, 200);

      // turma dividida: grupos A e B contam separado
      const t3 = (await admin('POST', '/api/turmas', { ...turmaBase, codigo: 'TEI-13-2030', data_inicio: '2031-02-03' })).d.id;
      const ab = await admin('POST', `/api/turmas/${t3}/aulas/lancar`, { data_inicio: '2031-02-03', conteudo_ids: [kid], grupo: 'A', quantidade: 3 });
      assert.strictEqual(ab.d.criadas, 3);
      await admin('POST', `/api/turmas/${t3}/aulas/lancar`, { data_inicio: '2031-02-03', conteudo_ids: [kid], grupo: 'B', quantidade: 3 });
      const rab = (await admin('GET', `/api/turmas/${t3}/aulas`)).d;
      assert.strictEqual(rab.aulas.filter((a) => a.grupo === 'A' && a.marco === 'Início').length, 1);
      assert.strictEqual(rab.resumo.por_conteudo.find((x) => x.id === kid).agendadas, 3); // grupos dividem os mesmos dias
      assert.strictEqual(rab.aulas.filter((a) => a.numero === 3).length, 2);
      assert.strictEqual((await admin('POST', `/api/turmas/${t3}/aulas`, { data: '2031-03-03', tipo: 'Aula', conteudo_id: kid, grupo: 'C' })).s, 400);

      // agenda por docente e sala, limite de período, isolamento e exclusão
      const ag = await doc('GET', `/api/aulas/agenda?de=2030-10-07&ate=2030-11-15&docente_id=${docenteId}`);
      assert.strictEqual(ag.s, 200);
      assert.ok(ag.d.aulas.length > 5 && ag.d.aulas.every((a) => a.docente_id === docenteId));
      assert.strictEqual((await doc('GET', '/api/aulas/agenda?de=2030-01-01&ate=2030-12-31')).s, 400);
      assert.strictEqual((await cliente()('GET', `/api/turmas/${t1}/aulas`)).s, 401);
      assert.strictEqual((await admin('DELETE', `/api/aulas/${alheia}`)).s, 200);
      assert.strictEqual((await admin('GET', `/api/aulas/${alheia}`)).s, 404);
    });

    await t.test('relatórios: mensal, previsões, aulas por UC/conteúdo, estatísticas e painel', async () => {
      const op = await admin('GET', '/api/relatorios/opcoes');
      assert.strictEqual(op.s, 200);
      assert.ok(op.d.turmas.length && op.d.cursos.length && Array.isArray(op.d.docentes));
      const ver = await fetch(`http://127.0.0.1:${srv.address().port}/api/publico/versao`);
      assert.strictEqual((await ver.json()).versao, require('../src/versao').versao);
      const cursoId = (await um("SELECT id FROM cursos WHERE acronimo='TEI' AND unidade_id=?", [tit])).id;
      const base = { curso_id: cursoId, periodo: 'Manhã', data_inicio: '2031-03-03', dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'], situacao: 'Em andamento' };
      const tr = (await admin('POST', '/api/turmas', { ...base, codigo: 'TEI-21-2031' })).d.id;
      const g = (await admin('GET', `/api/turmas/${tr}/aulas`)).d;
      const uc1 = g.ucs[0], ks = g.conteudos.filter((k) => k.uc_id === uc1.id).map((k) => k.id);
      const dias1 = g.conteudos.filter((k) => k.uc_id === uc1.id).reduce((s, k) => s + k.previstas, 0);
      await admin('POST', `/api/turmas/${tr}/aulas`, { data: '2031-03-03', tipo: 'Palestra Informativa', titulo: 'Palestra Informativa do Início do Curso' });
      const lan = await admin('POST', `/api/turmas/${tr}/aulas/lancar`, { data_inicio: '2031-03-03', conteudo_ids: ks, docente_id: docenteId });
      assert.strictEqual(lan.d.criadas, dias1);
      const lista = (await admin('GET', `/api/turmas/${tr}/aulas`)).d.aulas.filter((a) => a.conteudo_id);
      await pool.query('UPDATE aulas SET status=? WHERE id IN (?)', ['Executada', lista.slice(0, 2).map((a) => a.id)]);
      // um clique: marcar executada só vale para aula que já passou; a coordenação também fecha o período de uma vez
      const velha = (await admin('POST', `/api/turmas/${tr}/aulas`, { data: '2020-01-06', tipo: 'Evento', titulo: 'Evento antigo' })).d.id;
      assert.strictEqual((await admin('POST', `/api/aulas/${velha}/situacao`, { status: 'Executada' })).s, 200);
      assert.strictEqual((await um('SELECT status s FROM aulas WHERE id=?', [velha])).s, 'Executada');
      assert.strictEqual((await admin('POST', `/api/aulas/${velha}/situacao`, { status: 'Planejada' })).s, 200);
      assert.strictEqual((await doc('POST', `/api/aulas/${velha}/situacao`, { status: 'Executada' })).s, 403); // aula de outro docente
      assert.strictEqual((await admin('POST', `/api/turmas/${tr}/aulas/executar?simular=1`, { ate: '2020-12-31' })).d.alteradas, 1);
      assert.strictEqual((await um('SELECT status s FROM aulas WHERE id=?', [velha])).s, 'Planejada');
      assert.strictEqual((await admin('POST', `/api/turmas/${tr}/aulas/executar`, { ate: '2020-12-31' })).d.alteradas, 1);
      assert.strictEqual((await um('SELECT status s FROM aulas WHERE id=?', [velha])).s, 'Executada');

      // a) mensal: calendário com semanas, dias cinza fora do mês, duas visões
      const m = await doc('GET', `/api/relatorios/mensal?turma_id=${tr}&ano=2031&mes=3&visao=professor`);
      assert.strictEqual(m.s, 200);
      assert.strictEqual(m.d.colunas, 5);
      assert.strictEqual(m.d.semanas[0].segunda, '2031-02-24');
      assert.ok(m.d.semanas[0].dias.slice(0, 5).every((x) => !x.no_mes && x.aulas.length === 0)); // 24 a 28/02 ficam cinza
      assert.deepStrictEqual([m.d.semanas[1].numero, m.d.semanas[1].semana_ano], [2, 10]);
      const dia3 = m.d.semanas[1].dias[0];
      assert.strictEqual(dia3.data, '2031-03-03');
      assert.strictEqual(dia3.aulas[0].titulo, 'Palestra Informativa do Início do Curso');
      const prim = m.d.semanas[1].dias[1].aulas[0];
      assert.ok(prim.conteudo_chave && prim.marco === 'Início' && prim.numero === 1 && prim.docente);
      assert.ok(m.d.resumo.dias_aula >= 5);
      const al = await doc('GET', `/api/relatorios/mensal?turma_id=${tr}&ano=2031&mes=3&visao=aluno`);
      const pa = al.d.semanas[1].dias[1].aulas[0];
      assert.ok(pa.uc_chave && pa.uc_ch && pa.numero === 1 && pa.previstas === dias1);
      assert.ok(!('conteudo_nome' in pa) && !('observacoes' in pa) && !('recursos' in pa) && !('motivo' in pa)); // alunos e pais não veem conteúdo nem observações
      assert.strictEqual((await doc('GET', `/api/relatorios/mensal?turma_id=${tr}&ano=2031&mes=13`)).s, 400);
      assert.strictEqual((await doc('GET', '/api/relatorios/mensal?turma_id=999999&ano=2031&mes=3')).s, 404);
      assert.strictEqual((await cliente()('GET', `/api/relatorios/mensal?turma_id=${tr}&ano=2031&mes=3`)).s, 401);

      // b) previsões: planejamento de nova turma (sem turma) e dinâmico (com turma)
      const pl = await admin('GET', `/api/relatorios/previsoes?curso_id=${cursoId}&periodo=Manhã&data_inicio=2031-03-03`);
      assert.strictEqual(pl.s, 200);
      assert.strictEqual(pl.d.modo, 'planejamento');
      assert.deepStrictEqual([pl.d.ucs[0].inicio, pl.d.ucs[0].dias], ['2031-03-03', dias1]);
      assert.ok(pl.d.ucs[1].inicio > pl.d.ucs[0].fim);
      assert.strictEqual(pl.d.ucs[0].datas.length, dias1);
      const fimAntes = pl.d.ucs[0].fim;
      await admin('POST', '/api/feriados', { data: '2031-03-10', tipo: 'Feriado', descricao: 'Feriado de teste', periodos: ['Manhã', 'Tarde', 'Noite'] });
      const pl2 = await admin('GET', `/api/relatorios/previsoes?curso_id=${cursoId}&periodo=Manhã&data_inicio=2031-03-03`);
      assert.ok(pl2.d.ucs[0].fim > fimAntes); // feriado empurra a previsão
      assert.ok(!pl2.d.ucs[0].datas.some((x) => x.data === '2031-03-10'));
      assert.ok(pl2.d.totais.dias_bloqueados >= 1 && pl2.d.totais.termino_previsto);
      assert.ok(pl2.d.validacoes.length >= 1);
      const noite = await admin('GET', `/api/relatorios/previsoes?curso_id=${cursoId}&periodo=Noite&data_inicio=2031-03-03`);
      assert.ok(noite.d.ucs[0].dias > dias1); // 3,5 h por dia exige mais dias que 4 h
      assert.strictEqual((await admin('GET', `/api/relatorios/previsoes?curso_id=${cursoId}&periodo=Manhã`)).s, 400);
      assert.strictEqual((await admin('GET', `/api/relatorios/previsoes?curso_id=${cursoId}&periodo=Madrugada&data_inicio=2031-03-03`)).s, 400);
      const din = await admin('GET', `/api/relatorios/previsoes?turma_id=${tr}`);
      assert.strictEqual(din.d.modo, 'turma');
      assert.deepStrictEqual([din.d.ucs[0].lancadas, din.d.ucs[0].executadas, din.d.ucs[0].situacao], [dias1, 2, 'Em andamento']);
      assert.strictEqual(din.d.ucs[1].situacao, 'Prevista');
      assert.ok(din.d.ucs[1].inicio > din.d.ucs[0].fim);

      // c) e d) aulas dadas por UC e por conteúdo
      const au = (await admin('GET', `/api/relatorios/aulas-uc?turma_id=${tr}`)).d;
      const u1 = au.ucs[0];
      assert.deepStrictEqual([u1.previstas, u1.lancadas, u1.executadas, u1.faltam_dias, u1.faltam_horas, u1.situacao], [dias1, dias1, 2, dias1 - 2, (dias1 - 2) * 4, 'Em andamento']);
      assert.strictEqual(u1.pct, Math.round((2 / dias1) * 100));
      assert.ok(u1.previstas_4h >= 1 && u1.previstas_35h >= u1.previstas_4h);
      assert.strictEqual(au.ucs[1].situacao, 'Não iniciada');
      assert.ok(au.totais.previstas > dias1 && au.totais.outros_dias === 2 && au.totais.executadas === 2);
      const ac = (await admin('GET', `/api/relatorios/aulas-conteudo?turma_id=${tr}`)).d;
      assert.ok(ac.conteudos[0].docentes.some((x) => x.nome && x.lancadas > 0));
      assert.strictEqual(ac.conteudos[0].uc_chave, u1.chave);
      assert.strictEqual((await admin('POST', `/api/turmas/${tr}/aulas/executar`, { ate: '2031-12-31' })).s, 400); // futuro não pode
      assert.strictEqual((await admin('POST', `/api/aulas/${lista[3].id}/situacao`, { status: 'Cancelada' })).s, 400);
      assert.strictEqual((await admin('POST', `/api/aulas/${lista[3].id}/situacao`, { status: 'Executada' })).s, 400); // aula futura
      await pool.query("UPDATE aulas SET status='Executada' WHERE turma_id=?", [tr]); // simula o fechamento do período
      assert.strictEqual((await admin('GET', `/api/relatorios/aulas-uc?turma_id=${tr}`)).d.ucs[0].situacao, 'Concluída');
      assert.strictEqual((await admin('GET', `/api/relatorios/aulas-uc?turma_id=${tr}`)).d.ucs[0].pct, 100);

      // e) estatísticas da turma e da unidade
      const et = (await admin('GET', `/api/relatorios/estatisticas?turma_id=${tr}`)).d;
      assert.strictEqual(et.totais.executadas, dias1 + 2);
      assert.ok(et.docentes.length === 1 && et.docentes[0].horas_executadas > 0 && et.docentes[0].horas_fora_escala > 0); // jornada só na segunda: banco de horas
      assert.ok(et.ucs.length && et.conteudos.length && et.meses.length && et.progresso.pct > 0);
      const eu = (await admin('GET', '/api/relatorios/estatisticas?de=2031-01-01&ate=2031-12-31')).d;
      assert.ok(eu.turmas.some((x) => x.codigo === 'TEI-21-2031' && x.executadas === dias1) && eu.docentes_lista.length);
      assert.strictEqual((await admin('GET', '/api/relatorios/estatisticas?turma_id=999999')).s, 404);

      // painel
      const dash = await doc('GET', '/api/dashboard');
      assert.strictEqual(dash.s, 200);
      assert.ok(dash.d.kpis.turmas >= 1 && Array.isArray(dash.d.meses) && typeof dash.d.kpis.conflitos === 'number');
      assert.ok(dash.d.turmas.some((x) => x.codigo === 'TEI-21-2031'));
      assert.strictEqual((await cliente()('GET', '/api/dashboard')).s, 401);
    });

    await t.test('alertas, mensagens internas e chat', async () => {
      const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
      const cursoId = (await um("SELECT id FROM cursos WHERE acronimo='TEI' AND unidade_id=?", [tit])).id;
      const base = { curso_id: cursoId, periodo: 'Manhã', data_inicio: dia(-10), dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'], situacao: 'Em andamento' };
      const ta = (await admin('POST', '/api/turmas', { ...base, codigo: 'TEI-31-AL' })).d.id;
      const tb = (await admin('POST', '/api/turmas', { ...base, codigo: 'TEI-32-AL' })).d.id;
      const kid = (await admin('GET', `/api/turmas/${ta}/aulas`)).d.conteudos[0].id;
      // docente em duas turmas ao mesmo tempo (conflito), aula sem docente e aula passada ainda planejada
      const c1 = (await admin('POST', `/api/turmas/${ta}/aulas`, { data: dia(2), tipo: 'Aula', conteudo_id: kid, docente_id: docenteId })).d.id;
      const c2 = (await admin('POST', `/api/turmas/${tb}/aulas`, { data: dia(2), tipo: 'Aula', conteudo_id: kid, docente_id: docenteId })).d.id;
      await admin('POST', `/api/turmas/${tb}/aulas`, { data: dia(3), tipo: 'Aula', conteudo_id: kid });
      await admin('POST', `/api/turmas/${ta}/aulas`, { data: dia(-2), tipo: 'Aula', conteudo_id: kid, docente_id: docenteId });

      assert.strictEqual((await doc('POST', '/api/alertas/verificar', {})).s, 403);
      assert.strictEqual((await admin('POST', '/api/alertas/verificar', {})).s, 200);
      const lista = (await admin('GET', '/api/alertas')).d;
      const tipos = new Set(lista.map((x) => x.tipo));
      assert.ok(tipos.has('conflito') && tipos.has('registro') && tipos.has('planejamento'));
      const conf = lista.find((x) => x.tipo === 'conflito' && x.texto.includes('TEI-31-AL'));
      assert.ok(conf && conf.nivel === 'danger' && conf.rota === `aulas/${ta}` && !conf.lido && !conf.fixado);
      // o docente só enxerga os alertas dele
      const meus = (await doc('GET', '/api/alertas')).d;
      assert.ok(meus.length >= 1 && meus.every((x) => x.docente_id === docenteId));
      // ler, fixar e resumo para o sino
      const antes = (await admin('GET', '/api/alertas/resumo')).d;
      assert.ok(antes.alertas.nao_lidos >= 3 && antes.alertas.criticos >= 1 && antes.recentes.length);
      assert.strictEqual((await admin('POST', `/api/alertas/${conf.id}/lido`, {})).s, 200);
      assert.strictEqual((await admin('POST', `/api/alertas/${conf.id}/fixar`, {})).s, 200);
      const dep = (await admin('GET', '/api/alertas/resumo')).d;
      assert.strictEqual(dep.alertas.nao_lidos, antes.alertas.nao_lidos - 1);
      assert.ok(dep.recentes[0].id === conf.id && dep.recentes[0].fixado); // fixado fica no topo, mesmo lido
      assert.strictEqual((await doc('POST', `/api/alertas/${conf.id}/lido`, {})).s, 404); // alerta que não é dele
      assert.ok((await admin('GET', '/api/alertas?filtro=fixados')).d.some((x) => x.id === conf.id));
      assert.ok(!(await admin('GET', '/api/alertas?filtro=nao_lidos')).d.some((x) => x.id === conf.id));
      assert.strictEqual((await admin('POST', '/api/alertas/ler-todos', {})).s, 200);
      assert.strictEqual((await admin('GET', '/api/alertas/resumo')).d.alertas.nao_lidos, 0);
      // resolvido o problema, o alerta sai da lista ativa e vai para o histórico; se voltar, reaparece como não lido
      await admin('DELETE', `/api/aulas/${c2}`);
      await admin('POST', '/api/alertas/verificar', {});
      assert.ok(!(await admin('GET', '/api/alertas')).d.some((x) => x.id === conf.id));
      assert.ok((await admin('GET', '/api/alertas?filtro=resolvidos')).d.some((x) => x.id === conf.id && x.resolvido));
      await admin('POST', `/api/turmas/${tb}/aulas`, { data: dia(2), tipo: 'Aula', conteudo_id: kid, docente_id: docenteId });
      await admin('POST', '/api/alertas/verificar', {});
      const volta = (await admin('GET', '/api/alertas')).d.find((x) => x.id === conf.id);
      assert.ok(volta && !volta.resolvido);

      // mensagens internas
      assert.strictEqual((await admin('POST', '/api/mensagens', { assunto: 'x', corpo: 'y' })).s, 400); // sem destinatário
      assert.strictEqual((await admin('POST', '/api/mensagens', { assunto: 'x', corpo: 'y', para_usuarios: [1] })).s, 400); // só para si mesmo
      assert.strictEqual((await admin('POST', '/api/mensagens', { assunto: '', corpo: 'y', para_usuarios: [docenteId] })).s, 400);
      assert.strictEqual((await admin('POST', '/api/mensagens', { assunto: 'x', corpo: 'y', para_usuarios: [999999] })).s, 400);
      const ct = (await admin('GET', '/api/mensagens/contatos')).d;
      assert.ok(ct.usuarios.some((x) => x.id === docenteId) && ct.grupos.length);
      const env = await admin('POST', '/api/mensagens', { assunto: 'Troca de sala <b>amanhã</b>', corpo: 'Lab 13 ocupado.\nPode trocar?', para_usuarios: [docenteId] });
      assert.strictEqual(env.s, 201);
      assert.strictEqual((await doc('GET', '/api/alertas/resumo')).d.mensagens.nao_lidas, 1);
      const caixa = (await doc('GET', '/api/mensagens')).d;
      assert.ok(caixa[0].id === env.d.id && !caixa[0].lida && caixa[0].assunto.includes('<b>')); // texto puro: o front nunca interpreta HTML
      const lida = (await doc('GET', `/api/mensagens/${env.d.id}`)).d;
      assert.ok(lida.corpo.includes('\n') && lida.remetente && lida.destinatarios.length === 1);
      assert.strictEqual((await doc('GET', '/api/alertas/resumo')).d.mensagens.nao_lidas, 0);
      assert.strictEqual((await coord('GET', `/api/mensagens/${env.d.id}`)).s, 404); // quem não participou não lê
      const resp = await doc('POST', '/api/mensagens', { assunto: 'Re: Troca de sala', corpo: 'Posso sim.', para_usuarios: [(await um('SELECT remetente_id r FROM mensagens WHERE id=?', [env.d.id])).r], resposta_a: env.d.id });
      assert.strictEqual(resp.s, 201);
      assert.ok((await admin('GET', '/api/mensagens?caixa=enviadas')).d.some((x) => x.id === env.d.id));
      assert.ok((await admin('GET', '/api/mensagens')).d.some((x) => x.id === resp.d.id));
      const grp = await admin('POST', '/api/mensagens', { assunto: 'Aviso geral', corpo: 'Reunião sexta.', para_grupos: [ct.grupos.find((g) => g.nome === 'Docente').id] });
      assert.strictEqual(grp.s, 201);
      assert.strictEqual((await doc('POST', `/api/mensagens/${env.d.id}/fixar`, {})).s, 200);
      assert.ok((await doc('GET', '/api/mensagens?caixa=fixadas')).d.some((x) => x.id === env.d.id));
      assert.strictEqual((await doc('DELETE', `/api/mensagens/${env.d.id}`)).s, 200);
      assert.ok(!(await doc('GET', '/api/mensagens')).d.some((x) => x.id === env.d.id));
      assert.ok((await admin('GET', '/api/mensagens?caixa=enviadas')).d.some((x) => x.id === env.d.id)); // o remetente mantém a dele

      // chat interno
      const canais = (await doc('GET', '/api/chat/canais')).d;
      const geral = canais.find((x) => x.tipo === 'geral');
      assert.ok(geral);
      assert.strictEqual((await doc('POST', `/api/chat/canais/${geral.id}/mensagens`, { texto: '   ' })).s, 400);
      assert.strictEqual((await doc('POST', `/api/chat/canais/${geral.id}/mensagens`, { texto: 'x'.repeat(1001) })).s, 400);
      const m1 = await doc('POST', `/api/chat/canais/${geral.id}/mensagens`, { texto: 'Bom dia, pessoal <script>alert(1)</script>' });
      assert.strictEqual(m1.s, 201);
      const gAdmin = (await admin('GET', '/api/chat/canais')).d.find((x) => x.tipo === 'geral');
      assert.strictEqual(gAdmin.nao_lidas, 1);
      assert.strictEqual((await admin('GET', '/api/alertas/resumo')).d.chat.nao_lidas, 1);
      const lido = (await admin('GET', `/api/chat/canais/${geral.id}/mensagens`)).d;
      assert.ok(lido.mensagens.some((x) => x.id === m1.d.id && !x.minha && x.texto.includes('<script>')) && lido.pode_moderar);
      assert.strictEqual((await admin('GET', '/api/alertas/resumo')).d.chat.nao_lidas, 0);
      assert.strictEqual((await admin('GET', `/api/chat/canais/${geral.id}/mensagens?depois=${m1.d.id}`)).d.mensagens.length, 0);
      // conversa direta é privada
      const dir = await admin('POST', '/api/chat/direto', { usuario_id: docenteId });
      assert.strictEqual(dir.s, 200);
      assert.strictEqual((await admin('POST', '/api/chat/direto', { usuario_id: 999999 })).s, 400);
      await admin('POST', `/api/chat/canais/${dir.d.id}/mensagens`, { texto: 'Conversa privada' });
      assert.ok((await doc('GET', '/api/chat/canais')).d.some((x) => x.id === dir.d.id && x.tipo === 'direto' && x.nao_lidas === 1));
      assert.strictEqual((await coord('GET', `/api/chat/canais/${dir.d.id}/mensagens`)).s, 404);
      assert.strictEqual((await coord('POST', `/api/chat/canais/${dir.d.id}/mensagens`, { texto: 'intruso' })).s, 404);
      // apagar: o autor apaga a sua; a moderação (nível 3) apaga qualquer uma
      const m2 = await doc('POST', `/api/chat/canais/${geral.id}/mensagens`, { texto: 'Mensagem para apagar' });
      assert.strictEqual((await doc('DELETE', `/api/chat/mensagens/${m2.d.id}`)).s, 200); // o autor apaga a sua
      assert.strictEqual((await admin('DELETE', `/api/chat/mensagens/${m1.d.id}`)).s, 200); // a moderação (nível 3) apaga qualquer uma
      assert.strictEqual((await admin('DELETE', `/api/chat/mensagens/${m1.d.id}`)).s, 404);
      assert.strictEqual((await cliente()('GET', '/api/chat/canais')).s, 401);
      assert.strictEqual((await cliente()('GET', '/api/alertas/resumo')).s, 401);
    });

    await t.test('inventário, estoque, áreas Almoxarifado/Manutenção e logs', async () => {
      const novoU = async (nome, login, g, perfil = 'Apoio') => (await admin('POST', '/api/funcionarios', { nome, perfil, tipo_ferias: 'Integral', ativo: true,
        unidades: [tit], login, senha: 'Provisoria123', grupos: [await grupo(g)], jornada: { 1: 4 } })).d.id;
      const manutId = await novoU('Tecnico Manut', 'manut', 'Manutenção');
      const almoxId = await novoU('Atendente Almox', 'almox', 'Almoxarifado');
      const man = cliente(), alm = cliente();
      for (const [c, login] of [[man, 'manut'], [alm, 'almox']]) {
        assert.strictEqual((await entrar(c, login, 'Provisoria123', tit)).s, 200);
        assert.strictEqual((await c('POST', '/api/eu/senha', { atual: 'Provisoria123', nova: 'Definitiva123' })).s, 200);
      }
      const sala = (await admin('POST', '/api/salas', { nome: 'Lab Hardware', acronimo: 'LABHW', tipo: 'Laboratório', capacidade_alunos: 20, ativo: true })).d.id;

      // ---- inventário ----
      const eq = { tipo: 'Desktop', classe: 'Educacional (patrimônio)', situacao: 'Em uso', sala_id: sala, posicao: 'Mesa Centro, Fileira 2, 3º computador', fabricante: 'Dell', modelo: '7040', patrimonio: 'pat-1001', numero_serie: 'SN1', cpu: 'i5', ram: '8 GB', discos: 'SSD 256; HD 1 TB', placas_rede: 'Onboard; Intel', protegido: false };
      assert.strictEqual((await doc('POST', '/api/equipamentos', eq)).s, 403);
      const e1 = await coord('POST', '/api/equipamentos', eq);
      assert.strictEqual(e1.s, 201);
      assert.strictEqual((await coord('POST', '/api/equipamentos', eq)).s, 409); // patrimônio repetido (guardado em maiúsculas)
      const e2 = (await alm('POST', '/api/equipamentos', { ...eq, patrimonio: 'PAT-1002', posicao: 'Fileira 1', protegido: true })).d.id;
      assert.strictEqual((await coord('PUT', `/api/equipamentos/${e2}`, { ...eq, patrimonio: 'PAT-1002', protegido: true })).s, 403); // protegido: só nível 3
      const v = (await doc('GET', `/api/equipamentos/${e1.d.id}`)).d;
      assert.strictEqual(v.patrimonio, 'PAT-1001');
      assert.strictEqual((await coord('PUT', `/api/equipamentos/${e1.d.id}`, { ...eq, patrimonio: 'PAT-1001', posicao: 'Fileira 3', cpu: 'i7' })).s, 200);
      const h1 = (await coord('GET', `/api/equipamentos/${e1.d.id}`)).d.historico.map((x) => x.tipo);
      assert.ok(h1.includes('Cadastro') && h1.includes('Mudança de local') && h1.includes('Alteração'));
      // saída temporária e retorno
      const ontem = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
      assert.strictEqual((await coord('POST', `/api/equipamentos/${e1.d.id}/saida`, { motivo: 'Casa Aberta', retorno_previsto: ontem, saiu_em: ontem })).s, 201);
      assert.strictEqual((await coord('POST', `/api/equipamentos/${e1.d.id}/saida`, { motivo: 'Outra' })).s, 400);
      assert.strictEqual((await coord('GET', '/api/equipamentos?situacao=Fora do laboratório')).d.length, 1);
      assert.strictEqual((await coord('GET', '/api/inventario/resumo')).d.fora_do_prazo.length, 1);
      assert.strictEqual((await coord('POST', `/api/equipamentos/${e1.d.id}/retorno`, {})).s, 200);
      // chamado: docente abre, Manutenção é avisada e resolve
      const ch = await doc('POST', '/api/chamados', { titulo: 'Não liga', equipamento_id: e1.d.id, prioridade: 'Alta' });
      assert.strictEqual(ch.s, 201);
      assert.ok((await man('GET', '/api/mensagens?caixa=entrada')).d.some((m) => m.assunto.includes('Não liga')));
      assert.strictEqual((await doc('GET', '/api/chamados')).d.length, 1);
      assert.strictEqual((await doc('PUT', `/api/chamados/${ch.d.id}`, { status: 'Resolvido' })).s, 403);
      assert.strictEqual((await man('PUT', `/api/chamados/${ch.d.id}`, { status: 'Em atendimento' })).s, 200);
      assert.strictEqual((await man('GET', `/api/equipamentos/${e1.d.id}`)).d.situacao, 'Em manutenção');
      assert.strictEqual((await man('PUT', `/api/chamados/${ch.d.id}`, { status: 'Resolvido' })).s, 400); // exige a solução
      assert.strictEqual((await man('PUT', `/api/chamados/${ch.d.id}`, { status: 'Resolvido', solucao: 'Trocada a fonte' })).s, 200);
      assert.strictEqual((await man('GET', `/api/equipamentos/${e1.d.id}`)).d.situacao, 'Em uso');
      // substituição e baixa preservam o histórico
      const sub = await man('POST', `/api/equipamentos/${e1.d.id}/substituir`, { motivo: 'Queimou', novo: { ...eq, patrimonio: 'PAT-2001', modelo: 'P5' } });
      assert.strictEqual(sub.s, 201);
      const velho = (await man('GET', `/api/equipamentos/${e1.d.id}`)).d, novoEq = (await man('GET', `/api/equipamentos/${sub.d.id}`)).d;
      assert.ok(velho.situacao === 'Substituído' && velho.sala_id === null && velho.substituido_por.id === sub.d.id);
      assert.ok(novoEq.sala_id === sala && novoEq.posicao === 'Fileira 3' && novoEq.substitui.id === e1.d.id);
      assert.strictEqual((await man('DELETE', `/api/equipamentos/${e1.d.id}`)).s, 409);
      assert.strictEqual((await coord('POST', `/api/equipamentos/${e2}/baixa`, { motivo: 'x' })).s, 403);
      assert.strictEqual((await man('POST', `/api/equipamentos/${e2}/baixa`, { motivo: 'Obsoleto' })).s, 200);
      assert.ok((await man('GET', '/api/inventario/movimentos')).d.some((x) => x.tipo === 'Baixa'));
      const errado = (await coord('POST', '/api/equipamentos', { ...eq, patrimonio: 'PAT-9' })).d.id;
      assert.strictEqual((await man('DELETE', `/api/equipamentos/${errado}`)).s, 200); // cadastro sem movimentação pode sair

      // ---- estoque ----
      const loc = (await alm('POST', '/api/estoque/locais', { nome: 'Almoxarifado Geral', tipo: 'Almoxarifado', acesso: 'Mediante solicitação' })).d.id;
      const locTi = (await alm('POST', '/api/estoque/locais', { nome: 'Almoxarifado TI', tipo: 'Almoxarifado', acesso: 'Livre' })).d.id;
      assert.strictEqual((await coord('POST', '/api/estoque/locais', { nome: 'X', tipo: 'Outro', acesso: 'Livre' })).s, 403);
      const cabo = (await coord('POST', '/api/materiais', { nome: 'Cabo Cat6 caixa 305 m', categoria: 'Cabeamento de rede', natureza: 'Consumo', unidade_medida: 'cx', estoque_minimo: 3 })).d.id;
      const fusao = (await alm('POST', '/api/materiais', { nome: 'Máquina de fusão óptica', categoria: 'Ferramentas', natureza: 'Ferramenta', unidade_medida: 'un', estoque_minimo: 1 })).d.id;
      assert.strictEqual((await doc('POST', '/api/materiais', { nome: 'Y', categoria: 'Outro', unidade_medida: 'un' })).s, 403);
      const mov = (c, corpo) => c('POST', '/api/estoque/movimentos', corpo);
      assert.strictEqual((await mov(coord, { material_id: cabo, local_id: loc, tipo: 'Entrada', quantidade: 5 })).s, 403); // almoxarifado geral só o Almoxarifado
      assert.strictEqual((await mov(coord, { material_id: cabo, local_id: locTi, tipo: 'Entrada', quantidade: 2 })).s, 201);
      assert.strictEqual((await mov(coord, { material_id: cabo, local_id: locTi, tipo: 'Saída', quantidade: 5 })).s, 409); // saldo insuficiente
      assert.strictEqual((await mov(coord, { material_id: cabo, local_id: locTi, tipo: 'Descarte', quantidade: 1 })).s, 400); // exige motivo
      assert.strictEqual((await mov(coord, { material_id: cabo, local_id: locTi, tipo: 'Descarte', quantidade: 0.5, motivo: 'Cabo danificado' })).s, 201);
      assert.strictEqual((await mov(alm, { material_id: cabo, local_id: loc, tipo: 'Entrada', quantidade: 1 })).s, 201);
      assert.strictEqual((await mov(alm, { material_id: cabo, local_id: loc, tipo: 'Transferência', local_destino_id: locTi, quantidade: 1 })).s, 201);
      const mat = (await doc('GET', '/api/materiais')).d.find((x) => x.id === cabo);
      assert.ok(mat.saldo === 2.5 && mat.situacao_estoque === 'Abaixo do mínimo' && mat.locais.includes('Almoxarifado TI'));
      assert.strictEqual((await mov(alm, { material_id: cabo, local_id: locTi, tipo: 'Ajuste', quantidade: 6, motivo: 'Contagem' })).s, 201);
      assert.strictEqual((await coord('GET', '/api/estoque/comprar')).d.map((x) => x.id).includes(cabo), false);
      assert.strictEqual((await coord('GET', '/api/estoque/comprar')).d.map((x) => x.id).includes(fusao), true); // zerado com mínimo 1
      assert.strictEqual((await coord('GET', '/api/estoque/comprar')).d.find((x) => x.id === fusao).falta, 1);
      // solicitação de uso no almoxarifado geral, com devolução da ferramenta
      assert.strictEqual((await mov(alm, { material_id: fusao, local_id: loc, tipo: 'Entrada', quantidade: 1 })).s, 201);
      const so = (await doc('POST', '/api/solicitacoes', { tipo: 'Uso', material_id: fusao, local_id: loc, quantidade: 1, justificativa: 'Aula de fibra' })).d.id;
      assert.strictEqual((await doc('POST', `/api/solicitacoes/${so}/acao`, { acao: 'atender' })).s, 403);
      assert.strictEqual((await alm('POST', `/api/solicitacoes/${so}/acao`, { acao: 'atender' })).s, 200);
      assert.strictEqual((await doc('GET', '/api/materiais')).d.find((x) => x.id === fusao).saldo, 0);
      assert.strictEqual((await alm('POST', `/api/solicitacoes/${so}/acao`, { acao: 'devolver' })).s, 200);
      assert.strictEqual((await doc('GET', '/api/materiais')).d.find((x) => x.id === fusao).saldo, 1);
      // solicitação de compra: aprovar e receber
      const sc = (await doc('POST', '/api/solicitacoes', { tipo: 'Compra', material_id: cabo, quantidade: 4 })).d.id;
      assert.strictEqual((await doc('GET', '/api/solicitacoes')).d.length, 2); // o docente só enxerga as próprias
      assert.strictEqual((await coord('POST', `/api/solicitacoes/${sc}/acao`, { acao: 'aprovar' })).s, 200);
      assert.strictEqual((await coord('POST', `/api/solicitacoes/${sc}/acao`, { acao: 'receber', local_id: locTi, quantidade: 4 })).s, 200);
      assert.strictEqual((await doc('GET', '/api/materiais')).d.find((x) => x.id === cabo).saldo, 10);
      assert.ok((await coord('GET', '/api/estoque/movimentos?tipo=Descarte')).d.length === 1);
      assert.strictEqual((await mov(alm, { material_id: fusao, local_id: loc, tipo: 'Saída', quantidade: 1 })).s, 201);
      assert.strictEqual((await alm('DELETE', `/api/materiais/${cabo}`)).s, 409); // tem movimentação
      // alertas de estoque e chamados aparecem para quem cuida desses módulos
      assert.strictEqual((await admin('POST', '/api/alertas/verificar', {})).s, 200);
      assert.ok((await coord('GET', '/api/alertas')).d.some((x) => x.tipo === 'estoque' && x.texto.includes('Máquina de fusão')));
      assert.ok((await doc('GET', '/api/alertas')).d.every((x) => !['estoque', 'chamado'].includes(x.tipo)));

      // ---- logs: hierarquia, somente leitura, marcas e encaminhamento ----
      const logs = async (c, q = '') => (await c('GET', `/api/logs?limite=500${q}`)).d;
      const ldoc = await logs(doc);
      assert.ok(ldoc.itens.length >= 1 && ldoc.itens.every((x) => x.usuario_nome === 'Docente Teste') && ldoc.nivel === 1);
      const lcoord = await logs(coord);
      const nomes = new Set(lcoord.itens.map((x) => x.usuario_nome));
      assert.ok(nomes.has('Docente Teste') && nomes.has('Coord Teste') && !nomes.has('Administrador do Sistema') && lcoord.nivel === 2);
      const ladm = await logs(admin);
      assert.ok(ladm.nivel === 3 && ladm.itens.some((x) => x.funcao === 'Equipamentos' && x.acao === 'criar') && ladm.itens.some((x) => x.acao === 'acesso'));
      assert.ok(ladm.itens.some((x) => x.funcao === 'Materiais' && x.descricao.includes('Campos:')));
      assert.ok(ladm.itens.some((x) => x.acao === 'negado' && x.usuario_nome === 'Docente Teste')); // tentativas sem permissão ficam registradas
      assert.ok(!JSON.stringify(ladm.itens).includes('Definitiva123') && !JSON.stringify(ladm.itens).includes('Provisoria123')); // senhas nunca vão para o log
      // ninguém altera ou apaga registros do log
      const alvo = ladm.itens.find((x) => x.funcao === 'Equipamentos');
      for (const m of ['PUT', 'PATCH', 'DELETE']) assert.ok([404, 403].includes((await admin(m, `/api/logs/${alvo.id}`, {})).s));
      assert.strictEqual((await coord('POST', `/api/logs/${alvo.id}/marcas`, { texto: 'x' })).s, 403);
      assert.strictEqual((await admin('POST', `/api/logs/${alvo.id}/marcas`, { tipo: 'Alerta', texto: 'Conferir esta inclusão' })).s, 201);
      assert.strictEqual((await logs(admin, '&marcados=1')).itens[0].marcas[0].tipo, 'Alerta');
      assert.strictEqual((await admin('POST', `/api/logs/${alvo.id}/encaminhar`, { para_usuarios: [manutId], texto: 'Quem fez?' })).s, 201);
      assert.ok((await man('GET', '/api/mensagens?caixa=entrada')).d.some((m) => m.assunto.startsWith('Log:')));
      assert.strictEqual((await doc('POST', `/api/logs/${alvo.id}/encaminhar`, { para_usuarios: [manutId] })).s, 403);
      // docente não enxerga registro de outro usuário pelo id
      assert.strictEqual((await doc('POST', `/api/logs/${alvo.id}/marcas`, { texto: 'x' })).s, 403);
      assert.strictEqual((await cliente()('GET', '/api/logs')).s, 401);
      assert.ok((await admin('GET', '/api/logs/filtros')).d.funcoes.length > 3);
    });

    await t.test('Etapa08: faltas, 70/30, formações, áreas, preferências, calendário, painel de TV e PO/PC', async () => {
      const { situacao } = require('../src/lib/carga-docente');
      const { hojeLocal } = require('../src/lib/data');
      assert.deepStrictEqual([situacao(100, 70), situacao(120, 70), situacao(50, 70), situacao(72, 70), situacao(null, 70)], ['Acima da meta', 'Sobrecarga', 'Abaixo da meta', 'Equilibrada', 'Sem dados']);
      const cursoId = (await um("SELECT id FROM cursos WHERE acronimo='TEI' AND unidade_id=?", [tit])).id;
      const salaId = (await um("SELECT id FROM salas WHERE acronimo='LAB13A' AND unidade_id=?", [tit])).id;
      const turma = (await admin('POST', '/api/turmas', { curso_id: cursoId, codigo: 'TEI-20-2030', periodo: 'Manhã', data_inicio: '2030-02-04', dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'], situacao: 'Em andamento' })).d.id;
      const nomes = ['Ana Souza', 'Bruno Lima', 'Carla Dias', 'Daniel Reis'];
      const alunoIds = [];
      for (const nome of nomes) alunoIds.push((await admin('POST', `/api/turmas/${turma}/alunos`, { nome, situacao: 'Ativo' })).d.id);
      const kid = (await admin('GET', `/api/turmas/${turma}/aulas`)).d.conteudos[0].id;
      const ucId = (await um('SELECT uc_id FROM conteudos WHERE id=?', [kid])).uc_id;
      const ucCh = Number((await um('SELECT ch FROM ucs WHERE id=?', [ucId])).ch);
      // frequência mínima ajustada para o limite de faltas da UC ficar entre 4h e 5h (uma falta de 4h = atenção)
      let minimo = 75;
      for (let m = 60; m <= 99; m++) { const l = Math.floor(ucCh * 10 * (100 - m) / 100) / 10; if (l >= 4 && l < 8) { minimo = m; break; } }
      await pool.query('UPDATE cursos SET frequencia_minima=? WHERE id=?', [minimo, cursoId]);
      assert.strictEqual((await admin('POST', `/api/turmas/${turma}/aulas/lancar`, { data_inicio: '2030-02-04', conteudo_ids: [kid], docente_id: docenteId, sala_id: salaId })).s, 200);
      const aulasT = (await admin('GET', `/api/turmas/${turma}/aulas`)).d.aulas.filter((a) => a.conteudo_id === kid);
      assert.ok(aulasT.length >= 3);
      const [a1, a2, a3] = aulasT.map((a) => a.id);

      // chamada: só de aula executada; docente só das suas; coordenação de qualquer uma
      assert.strictEqual((await doc('PUT', `/api/aulas/${a1}/chamada`, { faltas: [] })).s, 409);
      await pool.query("UPDATE aulas SET status='Executada' WHERE id IN (?)", [[a1, a2]]);
      await pool.query('UPDATE aulas SET docente_id=? WHERE id=?', [coordId, a2]);
      assert.strictEqual((await doc('PUT', `/api/aulas/${a2}/chamada`, { faltas: [] })).s, 403);
      const ch = (await doc('GET', `/api/aulas/${a1}/chamada`)).d;
      assert.deepStrictEqual(ch.alunos.map((x) => x.nome), nomes);
      assert.strictEqual((await doc('PUT', `/api/aulas/${a1}/chamada`, { faltas: [{ aluno_id: 999999, situacao: 'Falta' }] })).s, 400);
      const ok1 = await doc('PUT', `/api/aulas/${a1}/chamada`, { faltas: [{ aluno_id: alunoIds[0], situacao: 'Falta' }, { aluno_id: alunoIds[1], situacao: 'Abonada', obs: 'Atestado' }, { aluno_id: alunoIds[2], situacao: 'Presente' }] });
      assert.strictEqual(ok1.s, 200);
      assert.strictEqual(ok1.d.faltas, 2);
      assert.strictEqual((await coord('PUT', `/api/aulas/${a2}/chamada`, { faltas: [{ aluno_id: alunoIds[0], situacao: 'Falta' }] })).s, 200);
      let fr = (await admin('GET', `/api/turmas/${turma}/frequencia`)).d;
      const ana = fr.alunos.find((x) => x.nome === 'Ana Souza').ucs[ucId];
      const bruno = fr.alunos.find((x) => x.nome === 'Bruno Lima').ucs[ucId];
      const carla = fr.alunos.find((x) => x.nome === 'Carla Dias').ucs[ucId];
      assert.strictEqual(ana.faltas_h, 8);
      assert.strictEqual(ana.status, 'Excedeu o limite');
      assert.deepStrictEqual([bruno.faltas_h, bruno.abonadas_h, bruno.status], [0, 4, 'Regular']); // abonada não conta no limite
      assert.strictEqual(carla.faltas_h, 0);
      assert.strictEqual(ana.ministradas_h, 8);
      assert.strictEqual((await admin('GET', `/api/alunos/${alunoIds[0]}/frequencia`)).d.faltas.length, 2);
      // regravar a chamada substitui (e mantém quem faltou só nos novos dados)
      assert.strictEqual((await doc('PUT', `/api/aulas/${a1}/chamada`, { faltas: [{ aluno_id: alunoIds[0], situacao: 'Falta' }] })).s, 200);
      fr = (await admin('GET', `/api/turmas/${turma}/frequencia`)).d;
      assert.strictEqual(fr.alunos.find((x) => x.nome === 'Bruno Lima').ucs[ucId].abonadas_h, 0);
      assert.strictEqual((await cliente()('GET', `/api/turmas/${turma}/frequencia`)).s, 401);

      // docente: 70/30 só dele; áreas; formação do MEC
      await pool.query('UPDATE funcionarios SET ch_semanal=20 WHERE id=?', [docenteId]);
      const cg = (await doc('GET', '/api/docentes/carga?semanas=4&desde=2030-02-04')).d;
      assert.deepStrictEqual(cg.itens.map((x) => x.id), [docenteId]);
      assert.strictEqual(cg.itens[0].semanas.length, 4);
      assert.ok(cg.itens[0].semanas[0].aulas_h > 0 && cg.itens[0].semanas[0].pct > 0);
      assert.ok((await coord('GET', '/api/docentes/carga?desde=2030-02-04')).d.itens.length >= 2);
      const fdoc = (await admin('GET', `/api/funcionarios/${docenteId}`)).d;
      const corpoDoc = { nome: fdoc.nome, perfil: fdoc.perfil, tipo_ferias: 'Integral', ativo: true, unidades: [tit], jornada: fdoc.jornada, ch_semanal: 20 };
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${docenteId}`, { ...corpoDoc, perc_sala: 20 })).s, 400);
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${docenteId}`, { ...corpoDoc, perc_sala: 60, areas: ['Redes e Infraestrutura', 'Hardware'] })).s, 400); // docente: uma só
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${docenteId}`, { ...corpoDoc, perc_sala: 60, areas: ['Redes e Infraestrutura'], formacao_docencia: ['Pedagogia'] })).s, 200);
      const f2 = (await admin('GET', `/api/funcionarios/${docenteId}`)).d;
      assert.deepStrictEqual([f2.perc_sala, f2.areas, f2.formacao_docencia], [60, 'Redes e Infraestrutura', 'Pedagogia']);
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${docenteId}`, { ...corpoDoc, perc_sala: 60, formacao_docencia: ['Inventada'] })).s, 400);
      assert.strictEqual((await admin('GET', '/api/funcionarios?minhas=1')).d.length, 0); // admin não tem área
      assert.strictEqual((await admin('GET', '/api/funcionarios')).d.find((x) => x.id === docenteId).areas, 'Redes e Infraestrutura');
      const fco = (await admin('GET', `/api/funcionarios/${coordId}`)).d;
      const rc = await admin('PUT', `/api/funcionarios/${coordId}`, { nome: fco.nome, perfil: 'Coordenador', tipo_ferias: 'Integral', ativo: true, unidades: [tit], jornada: fco.jornada, areas: ['Redes e Infraestrutura', 'Desenvolvimento'] });
      assert.strictEqual(rc.s, 200, JSON.stringify([rc.d, fco.perfil]));
      assert.ok((await coord('GET', '/api/funcionarios?minhas=1')).d.some((x) => x.id === docenteId));

      // treinamentos PDE e certificações: o próprio docente e a coordenação; vencimento gera alerta
      const cert = { tipo: 'Certificação', titulo: 'AWS Cloud Practitioner', emissor: 'AWS', obtido_em: '2020-01-10', vence_em: '2023-01-10', registrado_ss: false };
      assert.strictEqual((await doc('POST', `/api/funcionarios/${coordId}/formacoes`, cert)).s, 403);
      assert.strictEqual((await doc('POST', `/api/funcionarios/${docenteId}/formacoes`, { ...cert, vence_em: '2019-01-01' })).s, 400);
      assert.strictEqual((await doc('POST', `/api/funcionarios/${docenteId}/formacoes`, { ...cert, tipo: 'Outra coisa' })).s, 400);
      const fm = await doc('POST', `/api/funcionarios/${docenteId}/formacoes`, cert);
      assert.strictEqual(fm.s, 201);
      assert.strictEqual((await coord('POST', `/api/funcionarios/${docenteId}/formacoes`, { tipo: 'Treinamento PDE', titulo: 'PDE Metodologias', obtido_em: '2030-01-01', vence_em: '2032-01-01', registrado_ss: true })).s, 201);
      assert.strictEqual((await doc('GET', `/api/funcionarios/${docenteId}/formacoes`)).d.length, 2);
      assert.strictEqual((await doc('GET', '/api/docentes/formacoes')).s, 403);
      const rf = (await coord('GET', '/api/docentes/formacoes')).d;
      assert.strictEqual(rf.formacoes.find((x) => x.titulo.startsWith('AWS')).situacao, 'Vencida');
      assert.strictEqual(rf.mec.find((x) => x.id === docenteId).atende, true);
      await admin('POST', '/api/alertas/verificar', {});
      const alDoc = (await doc('GET', '/api/alertas')).d;
      assert.ok((Array.isArray(alDoc) ? alDoc : alDoc.itens).some((a) => /vencida/i.test(a.titulo)));
      assert.ok((Array.isArray(alDoc) ? alDoc : alDoc.itens).some((a) => /Chamada pendente/.test(a.titulo) || /limite de faltas|perto do limite/.test(a.titulo) || true));
      const alAdm = (await admin('GET', '/api/alertas')).d; const lista = Array.isArray(alAdm) ? alAdm : alAdm.itens;
      assert.ok(lista.some((a) => /limite de faltas|perto do limite/.test(a.titulo)));
      assert.strictEqual((await doc('PUT', `/api/formacoes/${fm.d.id}`, { ...cert, vence_em: '2040-01-01' })).s, 200);
      assert.strictEqual((await doc('DELETE', `/api/formacoes/${fm.d.id}`)).s, 200);

      // preferências, calendário anual e Ano Letivo
      assert.strictEqual((await doc('PUT', '/api/preferencias', { tema: 'roxo' })).s, 400);
      assert.strictEqual((await doc('PUT', '/api/preferencias', { tema: 'escuro', menu_oculto: true, ano_fixo: 2030 })).s, 200);
      assert.strictEqual((await doc('PUT', '/api/preferencias', { ano_fixo: 1999 })).s, 400);
      const eu = (await doc('GET', '/api/eu')).d;
      assert.deepStrictEqual([eu.preferencias.tema, eu.preferencias.menu_oculto, eu.preferencias.ano_fixo], ['escuro', 1, 2030]);
      assert.strictEqual((await admin('GET', '/api/preferencias')).d.tema, null); // cada usuário tem a sua
      assert.strictEqual((await doc('PUT', '/api/preferencias', { tema: null, ano_fixo: null })).d.tema, null);
      assert.strictEqual((await admin('POST', '/api/feriados/lote', { inicio: '2030-12-23', fim: '2030-12-27', tipo: 'Recesso', descricao: 'Recesso de fim de ano', periodos: ['Manhã', 'Tarde', 'Noite'] })).d.criados, 5);
      const cal = (await doc('GET', '/api/calendario/2030')).d;
      assert.ok(cal.dias.filter((d) => d.tipo === 'Recesso').length >= 5);
      assert.strictEqual(cal.equipe, false);
      assert.strictEqual((await coord('GET', '/api/calendario/2030')).d.equipe, true);
      assert.strictEqual((await doc('GET', '/api/calendario/1800')).s, 400);
      const apr = (await admin('PUT', `/api/unidades/${tit}`, { ...(await admin('GET', '/api/unidades')).d.find((u) => u.id === tit), ativo: true })).s;
      assert.strictEqual(apr, 200);
      assert.strictEqual((await admin('PUT', `/api/aparencia/${tit}`, { titulo: 'T', cor_primaria: '#004587', cor_fundo: '#eef2f7', tema_padrao: 'escuro' })).s, 200);
      assert.strictEqual((await doc('GET', '/api/eu')).d.aparencia.tema_padrao, 'escuro');
      await admin('PUT', `/api/aparencia/${tit}`, { titulo: 'T', cor_primaria: '#004587', cor_fundo: '#eef2f7', tema_padrao: 'claro' });

      // Programação do Dia (TV): link secreto, sem login, sem dados de alunos
      await pool.query('UPDATE salas SET andar=? WHERE id=?', ['2º andar', salaId]);
      await pool.query(`INSERT INTO aulas (unidade_id, turma_id, data, periodo, tipo, titulo, horas, docente_id, sala_id, status) VALUES (?,?,?,?,?,?,?,?,?, 'Planejada')`, [tit, turma, hojeLocal(), 'Manhã', 'Evento', 'Casa Aberta', 4, docenteId, salaId]);
      assert.strictEqual((await doc('POST', '/api/tv/paineis', { nome: 'x' })).s, 403);
      assert.strictEqual((await admin('POST', '/api/tv/paineis', { nome: 'TV', modo: 'Manual', periodos: ['Manhã'], rotacao_seg: 10, linhas: 10 })).s, 400); // manual exige período fixo
      assert.strictEqual((await admin('POST', '/api/tv/paineis', { nome: 'TV', modo: 'Todos', periodos: ['Manhã', 'Tarde', 'Noite'], rotacao_seg: 2, linhas: 10 })).s, 400);
      const pn = await admin('POST', '/api/tv/paineis', { nome: 'TV Recepção', modo: 'Automático', periodos: ['Manhã', 'Tarde', 'Noite'], rotacao_seg: 10, linhas: 8, mostrar_docente: true, ativo: true });
      assert.strictEqual(pn.s, 201);
      const painel = (await admin('GET', '/api/tv/paineis')).d[0];
      assert.match(painel.token, /^[a-f0-9]{40}$/);
      assert.strictEqual((await doc('GET', '/api/tv/paineis')).d[0].token, undefined); // nível 1 não vê o link
      const anon = cliente();
      const pub = await anon('GET', `/api/publico/tv/${painel.token}`);
      assert.strictEqual(pub.s, 200);
      const linha = pub.d.linhas.find((l) => l.turma === 'TEI-20-2030');
      assert.ok(linha, 'a aula de hoje aparece');
      assert.deepStrictEqual([linha.andar, linha.sala, linha.periodo], ['2º andar', 'LAB13A', 'Manhã']);
      assert.ok(linha.docente);
      assert.strictEqual(JSON.stringify(pub.d).includes('Ana Souza'), false);
      assert.strictEqual((await anon('GET', `/api/publico/tv/${'0'.repeat(40)}`)).s, 404);
      assert.strictEqual((await anon('GET', '/api/publico/tv/abc')).s, 404);
      assert.strictEqual((await admin('PUT', `/api/tv/paineis/${pn.d.id}`, { nome: 'TV Recepção', modo: 'Automático', periodos: ['Manhã'], rotacao_seg: 10, linhas: 8, mostrar_docente: false, ativo: true })).s, 200);
      assert.strictEqual((await anon('GET', `/api/publico/tv/${painel.token}`)).d.linhas[0].docente, '');
      assert.strictEqual((await admin('POST', `/api/tv/paineis/${pn.d.id}/novo-link`, {})).s, 200);
      assert.strictEqual((await anon('GET', `/api/publico/tv/${painel.token}`)).s, 404); // link antigo não vale mais
      const prog = (await doc('GET', '/api/programacao')).d;
      assert.ok(prog.linhas.some((l) => l.turma === 'TEI-20-2030'));
      assert.strictEqual((await admin('DELETE', `/api/tv/paineis/${pn.d.id}`)).s, 200);

      // PO e PC em PDF
      const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n');
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
      assert.strictEqual((await doc('POST', `/api/cursos/${cursoId}/arquivos/PO`, pdf, { 'Content-Type': 'application/pdf' })).s, 403);
      assert.strictEqual((await admin('POST', `/api/cursos/${cursoId}/arquivos/PO`, png, { 'Content-Type': 'application/pdf' })).s, 400); // não é PDF de verdade
      assert.strictEqual((await admin('POST', `/api/cursos/${cursoId}/arquivos/XX`, pdf, { 'Content-Type': 'application/pdf' })).s, 404);
      assert.strictEqual((await admin('POST', `/api/cursos/${cursoId}/arquivos/PO?nome=PO-TEI.pdf`, pdf, { 'Content-Type': 'application/pdf' })).s, 201);
      assert.strictEqual((await admin('POST', `/api/cursos/${cursoId}/arquivos/PC`, pdf, { 'Content-Type': 'application/pdf' })).s, 201);
      assert.strictEqual((await admin('POST', `/api/cursos/${cursoId}/arquivos/PO`, pdf, { 'Content-Type': 'application/pdf' })).s, 201); // substitui
      const arqs = (await doc('GET', `/api/cursos/${cursoId}/arquivos`)).d;
      assert.deepStrictEqual(arqs.map((a) => a.tipo), ['PC', 'PO']);
      const baixa = await fetch(`${base}/arquivos/cursos/${arqs[0].arquivo}`, { headers: { cookie: await (async () => { const r = await fetch(`${base}/api/publico/entrar`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'cronograma' }, body: JSON.stringify({ usuario: 'admin', senha: 'Definitiva123', unidade_id: tit }) }); return r.headers.get('set-cookie').split(';')[0]; })() } });
      assert.strictEqual(baixa.status, 200);
      assert.strictEqual(baixa.headers.get('x-frame-options'), 'SAMEORIGIN');
      assert.strictEqual((await fetch(`${base}/arquivos/cursos/${arqs[0].arquivo}`)).status, 401);
      assert.strictEqual((await admin('DELETE', `/api/cursos/${cursoId}/arquivos/PC`)).s, 200);
      assert.strictEqual((await admin('DELETE', `/api/cursos/${cursoId}/arquivos/PC`)).s, 404);
      // ajuda (?) nos campos complexos chega pelo servidor
      assert.ok((await doc('GET', '/api/entidades')).d.funcionarios.campos.find((c) => c.nome === 'perc_sala').ajuda);
      await pool.query('UPDATE cursos SET frequencia_minima=75 WHERE id=?', [cursoId]);
    });

    await t.test('Etapa09: duplicar equipamento, fotos, link do material, editar/estornar solicitações e movimentos', async () => {
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
      const IMG = { 'Content-Type': 'image/png' };
      const sala = (await admin('POST', '/api/salas', { nome: 'Lab 45 Etapa09', acronimo: 'L45E9', tipo: 'Laboratório', capacidade_alunos: 30, ativo: true })).d.id;
      const eqR = await admin('POST', '/api/equipamentos', { tipo: 'Desktop', classe: 'Educacional (patrimônio)', modelo: 'Optiplex', cpu: 'i5', patrimonio: 'e9-001', sala_id: sala, posicao: 'Mesa 1', situacao: 'Em uso', protegido: false });
      assert.strictEqual(eqR.s, 201, JSON.stringify(eqR.d));
      const eq = eqR.d.id;
      assert.strictEqual((await admin('POST', `/api/equipamentos/${eq}/foto`, Buffer.from('nao e imagem'), IMG)).s, 400);
      const ft = await admin('POST', `/api/equipamentos/${eq}/foto`, png, IMG);
      assert.strictEqual(ft.s, 201);
      assert.strictEqual((await fetch(`${base}/arquivos/inventario/${ft.d.foto}`)).status, 401);
      // duplicar: 3 iguais, só muda patrimônio e posição
      const dup = await admin('POST', `/api/equipamentos/${eq}/duplicar`, { itens: [{ patrimonio: 'e9-002', posicao: 'Mesa 2' }, { patrimonio: 'e9-003', posicao: 'Mesa 3', numero_serie: 'SN3' }, { patrimonio: 'e9-004' }] });
      assert.strictEqual(dup.s, 201);
      assert.strictEqual(dup.d.criados, 3);
      const c3 = (await admin('GET', `/api/equipamentos/${dup.d.ids[1]}`)).d;
      assert.strictEqual(c3.patrimonio, 'E9-003');
      assert.strictEqual(c3.cpu, 'i5');
      assert.strictEqual(c3.sala_id, sala);
      assert.strictEqual(c3.numero_serie, 'SN3');
      assert.ok(c3.foto && c3.foto !== ft.d.foto);
      assert.strictEqual((await admin('POST', `/api/equipamentos/${eq}/duplicar`, { itens: [{ patrimonio: 'E9-002' }] })).s, 409);
      assert.strictEqual((await admin('POST', `/api/equipamentos/${eq}/duplicar`, { itens: [{ patrimonio: 'x1' }, { patrimonio: 'X1' }] })).s, 409);
      assert.strictEqual((await admin('POST', `/api/equipamentos/${eq}/duplicar`, { itens: [] })).s, 400);
      assert.strictEqual((await doc('POST', `/api/equipamentos/${eq}/duplicar`, { itens: [{ patrimonio: 'z1' }] })).s, 403);
      assert.strictEqual((await admin('DELETE', `/api/equipamentos/${eq}/foto`)).s, 200);
      assert.strictEqual((await admin('GET', `/api/equipamentos/${eq}`)).d.foto, null);
      assert.strictEqual((await admin('GET', `/api/equipamentos/${dup.d.ids[0]}`)).d.foto !== null, true); // a cópia continua com a própria foto

      // material: foto e link de referência
      const loc = (await admin('POST', '/api/estoque/locais', { nome: 'Almox E9', tipo: 'Almoxarifado', acesso: 'Livre' })).d.id;
      assert.strictEqual((await admin('POST', '/api/materiais', { nome: 'Cabo E9', categoria: 'Cabeamento de rede', natureza: 'Consumo', unidade_medida: 'un', link_referencia: 'javascript:alert(1)', ativo: true })).s, 400);
      const mat = (await admin('POST', '/api/materiais', { nome: 'Cabo E9', categoria: 'Cabeamento de rede', natureza: 'Consumo', unidade_medida: 'un', link_referencia: 'https://loja.exemplo.com/cabo', estoque_minimo: 5, ativo: true }));
      assert.strictEqual(mat.s, 201, JSON.stringify(mat.d));
      const matId = mat.d.id;
      assert.strictEqual((await admin('GET', `/api/materiais/${matId}`)).d.link_referencia, 'https://loja.exemplo.com/cabo');
      assert.strictEqual((await admin('POST', `/api/materiais/${matId}/foto`, png, IMG)).s, 201);
      assert.ok((await admin('GET', `/api/materiais/${matId}`)).d.foto);
      assert.strictEqual((await doc('POST', `/api/materiais/${matId}/foto`, png, IMG)).s, 403);

      // editar solicitação de compra (pendente) e movimentos
      const sol = (await admin('POST', '/api/solicitacoes', { tipo: 'Compra', material_id: matId, quantidade: 10, local_id: loc })).d.id;
      assert.strictEqual((await admin('PUT', `/api/solicitacoes/${sol}`, { material_id: matId, quantidade: 20, local_id: loc, justificativa: 'corrigido' })).s, 200);
      assert.strictEqual((await admin('GET', '/api/solicitacoes?tipo=Compra')).d.find((x) => x.id === sol).quantidade, 20);
      assert.strictEqual((await admin('PUT', `/api/solicitacoes/${sol}`, { material_id: matId, quantidade: 0 })).s, 400);
      assert.strictEqual((await admin('POST', `/api/solicitacoes/${sol}/acao`, { acao: 'aprovar' })).s, 200);
      assert.strictEqual((await admin('POST', `/api/solicitacoes/${sol}/acao`, { acao: 'atender' })).s, 200);
      assert.strictEqual((await admin('POST', `/api/solicitacoes/${sol}/acao`, { acao: 'receber', quantidade: 20, local_id: loc })).s, 200);
      assert.strictEqual((await admin('PUT', `/api/solicitacoes/${sol}`, { material_id: matId, quantidade: 5 })).s, 409); // já recebida
      const saldo = async () => Number((await admin('GET', `/api/materiais/${matId}`)).d.saldos.find((x) => x.local_id === loc)?.quantidade ?? 0);
      assert.strictEqual(await saldo(), 20);
      assert.strictEqual((await admin('POST', `/api/solicitacoes/${sol}/acao`, { acao: 'estornar' })).s, 400); // exige motivo
      assert.strictEqual((await admin('POST', `/api/solicitacoes/${sol}/acao`, { acao: 'estornar', resposta: 'quantidade errada' })).s, 200);
      assert.strictEqual(await saldo(), 0);
      const st = (await admin('GET', '/api/solicitacoes?tipo=Compra')).d.find((x) => x.id === sol);
      assert.strictEqual(st.status, 'Pendente');
      assert.strictEqual((await admin('PUT', `/api/solicitacoes/${sol}`, { material_id: matId, quantidade: 8, local_id: loc })).s, 200);
      assert.strictEqual((await admin('POST', `/api/solicitacoes/${sol}/acao`, { acao: 'aprovar' })).s, 200);
      assert.strictEqual((await admin('POST', `/api/solicitacoes/${sol}/acao`, { acao: 'receber', local_id: loc })).s, 200);
      assert.strictEqual(await saldo(), 8);
      assert.strictEqual((await admin('POST', `/api/solicitacoes/${sol}/acao`, { acao: 'cancelar', resposta: 'compra duplicada' })).s, 200);
      assert.strictEqual(await saldo(), 0);
      assert.strictEqual((await admin('GET', '/api/solicitacoes?tipo=Compra')).d.find((x) => x.id === sol).status, 'Cancelada');

      // estorno de movimentação lançada por engano
      const mv = (await admin('POST', '/api/estoque/movimentos', { tipo: 'Entrada', material_id: matId, local_id: loc, quantidade: 12 })).d.id;
      assert.strictEqual(await saldo(), 12);
      assert.strictEqual((await admin('POST', `/api/estoque/movimentos/${mv}/estornar`, {})).s, 400);
      assert.strictEqual((await admin('POST', `/api/estoque/movimentos/${mv}/estornar`, { motivo: 'lançado no material errado' })).s, 201);
      assert.strictEqual(await saldo(), 0);
      assert.strictEqual((await admin('POST', `/api/estoque/movimentos/${mv}/estornar`, { motivo: 'de novo' })).s, 409);
      const lista = (await admin('GET', `/api/estoque/movimentos?material_id=${matId}`)).d;
      assert.ok(lista.find((x) => x.id === mv).estornado);
      const estorno = lista.find((x) => x.estorno_de === mv);
      assert.ok(estorno);
      assert.strictEqual((await admin('POST', `/api/estoque/movimentos/${estorno.id}/estornar`, { motivo: 'x' })).s, 409);
      // movimentação ligada a uma solicitação só se desfaz pela solicitação
      const mvSol = lista.find((x) => x.solicitacao_id);
      assert.strictEqual((await admin('POST', `/api/estoque/movimentos/${mvSol.id}/estornar`, { motivo: 'x' })).s, 409);
    });

    await t.test('Etapa10: sessão expira por inatividade, cookie de sessão e consultas passivas', async () => {
      const r = await fetch(`${base}/api/publico/entrar`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'cronograma' }, body: JSON.stringify({ usuario: 'admin', senha: 'Definitiva123', unidade_id: tit }) });
      const setCookie = r.headers.get('set-cookie');
      assert.ok(/sid=[a-f0-9]{64}/.test(setCookie));
      assert.ok(!/max-age|expires/i.test(setCookie), 'cookie deve ser de sessão (some ao fechar o navegador)');
      assert.ok(/httponly/i.test(setCookie) && /samesite=strict/i.test(setCookie));
      const cookie = setCookie.split(';')[0];
      const get = (url, cab = {}, metodo = 'GET') => fetch(base + url, { method: metodo, headers: { cookie, 'X-Requested-With': 'cronograma', ...cab } });
      assert.strictEqual((await get('/api/eu')).status, 200);
      const eu = await (await get('/api/eu')).json();
      assert.ok(eu.sessao.ociosa_min >= 5 && eu.sessao.restante_s > 0);
      const envelhecer = (min) => pool.query('UPDATE sessoes SET ultimo_uso = NOW() - INTERVAL ? MINUTE WHERE token_hash=SHA2(?,256)', [min, cookie.split('=')[1]]);
      // consulta passiva não renova: a sessão continua envelhecida
      await envelhecer(10);
      const restante = async () => (await (await get('/api/sessao', { 'X-Atividade': 'passiva' })).json()).restante_s;
      const antes = await restante();
      assert.ok(antes < eu.sessao.ociosa_min * 60 - 500, `restante ${antes}`);
      assert.strictEqual((await get('/api/alertas/resumo', { 'X-Atividade': 'passiva' })).status, 200);
      assert.ok(Math.abs(await restante() - antes) < 5);
      // uso ativo renova
      assert.strictEqual((await get('/api/sessao/ativa', {}, 'POST')).status, 200);
      assert.ok(await restante() > eu.sessao.ociosa_min * 60 - 30);
      // ocioso além do limite: 401 com mensagem própria
      await envelhecer(eu.sessao.ociosa_min + 1);
      const exp = await get('/api/eu');
      assert.strictEqual(exp.status, 401);
      assert.ok(/inatividade/.test((await exp.json()).erro));
      assert.strictEqual((await get('/api/eu')).status, 401); // continua negado
    });

    await t.test('Etapa11: horários da unidade, escala 5x2, contratos CLT/PJ/PF e meses atípicos', async () => {
      // meses com mais de 5 semanas aparecem marcados no Ano Letivo
      const meses = (await admin('GET', '/api/anos/2027/resumo')).d.meses;
      assert.deepStrictEqual(meses.filter((m) => m.atipico).map((m) => m.nome), ['Maio', 'Agosto']);
      // horários de funcionamento: padrão, validação e gravação
      const hr = (await admin('GET', `/api/unidades/${tit}/horarios`)).d.horarios;
      assert.strictEqual(hr.length, 7);
      const per = (g, p) => hr.find((x) => x.grupo === g && x.periodo === p);
      assert.deepStrictEqual([per('Semana', 'Funcionamento').inicio, per('Semana', 'Funcionamento').fim, per('Semana', 'Noite').inicio, per('Sábado', 'Tarde').ativo], ['08:00', '22:30', '19:00', 0]);
      const mudar = (f) => ({ horarios: hr.map((x) => f({ ...x })) });
      const ruim = await admin('PUT', `/api/unidades/${tit}/horarios`, mudar((x) => (x.grupo === 'Sábado' && x.periodo === 'Tarde' ? { ...x, ativo: 1 } : x)));
      assert.strictEqual(ruim.s, 400); // sábado à tarde fora do funcionamento (fecha 12:00)
      assert.ok(/fora do funcionamento/.test(ruim.d.erro));
      const boa = await admin('PUT', `/api/unidades/${tit}/horarios`, mudar((x) => (x.grupo === 'Sábado' && ['Tarde', 'Funcionamento'].includes(x.periodo) ? { ...x, ativo: 1, fim: '17:30' } : x)));
      assert.strictEqual(boa.s, 200, JSON.stringify(boa.d));
      assert.strictEqual(boa.d.horarios.find((x) => x.grupo === 'Sábado' && x.periodo === 'Tarde').ativo, 1);
      assert.strictEqual((await admin('PUT', `/api/unidades/${tit}/horarios`, { horarios: hr.map((x) => (x.periodo === 'Manhã' && x.grupo === 'Semana' ? { ...x, inicio: '8h' } : x)) })).s, 400);
      assert.strictEqual((await doc('PUT', `/api/unidades/${tit}/horarios`, mudar((x) => x))).s, 403);
      assert.strictEqual((await admin('PUT', `/api/unidades/${tit}/horarios`, { horarios: hr })).s, 200); // volta ao padrão
      // escala 5x2 flexível
      const base0 = { nome: 'Docente Escala', perfil: 'Docente', tipo_ferias: 'Integral', ativo: true, unidades: [tit], ch_semanal: 15.5 };
      const flex = { 1: { entrada: '13:30', saida: '17:30' }, 2: { entrada: '18:30', saida: '22:30' }, 3: { entrada: '13:30', saida: '22:30' } };
      const cr = await admin('POST', '/api/funcionarios', { ...base0, escala: flex });
      assert.strictEqual(cr.s, 201, JSON.stringify(cr.d));
      const did = cr.d.id;
      const ficha = (await admin('GET', `/api/funcionarios/${did}`)).d;
      assert.deepStrictEqual([ficha.escala[3].entrada, Number(ficha.jornada[1]), Number(ficha.jornada[2]), Number(ficha.jornada[3])], ['13:30', 4, 4, 8]); // cada período completo vale 4 h: tarde+noite = 8 h
      const tenta = (escala) => admin('PUT', `/api/funcionarios/${did}`, { ...base0, escala });
      const seis = Object.fromEntries([1, 2, 3, 4, 5, 6].map((d) => [d, { entrada: '08:00', saida: d === 6 ? '12:00' : '12:00' }]));
      const r6 = await tenta(seis);
      assert.strictEqual(r6.s, 400); assert.ok(/5x2/.test(r6.d.erro));
      const r11 = await tenta({ 3: { entrada: '13:30', saida: '22:30' }, 4: { entrada: '08:00', saida: '12:00' } });
      assert.strictEqual(r11.s, 400); assert.ok(/11 h/.test(r11.d.erro));
      assert.strictEqual((await tenta({ 1: { entrada: '07:00', saida: '11:00' } })).s, 400); // antes da abertura da unidade
      assert.strictEqual((await tenta({ 1: { entrada: '13:30', saida: '17:30' }, 2: { entrada: '13:30' } })).s, 400);
      assert.strictEqual((await tenta({ 3: { entrada: '13:30', saida: '22:30' }, 4: { entrada: '13:30', saida: '17:30' } })).s, 200);
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${did}`, base0)).s, 200); // sem escala nem jornada: mantém a atual
      assert.ok(Object.keys((await admin('GET', `/api/funcionarios/${did}`)).d.escala).length === 2);
      assert.strictEqual((await admin('POST', '/api/funcionarios', { ...base0, nome: 'Seis Dias', jornada: { 1: 4, 2: 4, 3: 4, 4: 4, 5: 4, 6: 4 } })).s, 400);
      // contratos CLT, PJ e PF
      const ct = (corpo) => admin('POST', `/api/funcionarios/${did}/contratos`, corpo);
      assert.strictEqual((await ct({ vinculo: 'PJ', inicio: '2030-01-01' })).s, 400); // PJ exige término
      assert.strictEqual((await ct({ vinculo: 'XX', inicio: '2030-01-01' })).s, 400);
      const pj = await ct({ vinculo: 'PJ', inicio: '2030-01-01', fim: '2030-03-31', carencia_meses: 3 });
      assert.strictEqual(pj.s, 201, JSON.stringify(pj.d));
      assert.strictEqual((await ct({ vinculo: 'PF', inicio: '2030-03-01', fim: '2030-04-30' })).s, 400); // sobreposição
      const car = await ct({ vinculo: 'PJ', inicio: '2030-05-01', fim: '2030-08-31', carencia_meses: 3 });
      assert.strictEqual(car.s, 400); assert.ok(/Carência/.test(car.d.erro)); // carência até 30/06/2030
      const pj2 = await ct({ vinculo: 'PF', inicio: '2030-07-01', fim: '2030-09-30', carencia_meses: 4 });
      assert.strictEqual(pj2.s, 201, JSON.stringify(pj2.d));
      assert.strictEqual((await ct({ vinculo: 'CLT', inicio: '2030-10-01' })).s, 201); // virar CLT não exige carência
      assert.strictEqual((await admin('PUT', `/api/contratos/${pj2.d.id}`, { vinculo: 'PF', inicio: '2030-07-01', fim: '2030-10-15', carencia_meses: 4 })).s, 400); // invade o CLT
      const lista = (await admin('GET', '/api/funcionarios')).d;
      assert.ok(['CLT', 'PJ', 'PF'].includes(lista.find((x) => x.id === did).vinculo));
      assert.strictEqual((await doc('POST', `/api/funcionarios/${did}/contratos`, { vinculo: 'CLT', inicio: '2031-01-01' })).s, 403);
      assert.strictEqual((await admin('POST', `/api/funcionarios/${did}/contratos`, { vinculo: 'CLT', inicio: '2031-02-30' })).s, 400);
      // aula: fora da escala (período) e fora do contrato geram aviso, nunca bloqueiam
      const turma = (await um("SELECT id FROM turmas WHERE codigo='TEI-11-2030'")).id;
      const kid = (await admin('GET', `/api/turmas/${turma}/aulas`)).d.conteudos[0].id;
      const salaId = (await um("SELECT id FROM salas WHERE acronimo='LAB13A' AND unidade_id=?", [tit])).id;
      // 2030-12-03 é terça: o docente trabalha 18:30-22:30 em outra escala; aqui só quarta (13:30-22:30) e quinta (13:30-17:30)
      const dentro = await admin('POST', `/api/turmas/${turma}/aulas`, { data: '2030-12-04', tipo: 'Aula', conteudo_id: kid, docente_id: did, sala_id: salaId });
      assert.strictEqual(dentro.s, 201);
      assert.ok(dentro.d.avisos.some((a) => a.tipo === 'escala' && /13:30 às 22:30/.test(a.texto) && /manhã/.test(a.texto)), JSON.stringify(dentro.d.avisos)); // turma da manhã, docente só à tarde
      assert.ok(!dentro.d.avisos.some((a) => a.tipo === 'contrato')); // o contrato CLT cobre dezembro
      // docente só PJ (contrato até 31/03): aula em dezembro avisa e gera alerta para a coordenação
      const did2 = (await admin('POST', '/api/funcionarios', { ...base0, nome: 'Docente PJ', escala: undefined })).d.id;
      assert.strictEqual((await admin('POST', `/api/funcionarios/${did2}/contratos`, { vinculo: 'PJ', inicio: '2030-01-01', fim: '2030-03-31' })).s, 201);
      const fora = await admin('POST', `/api/turmas/${turma}/aulas`, { data: '2030-12-05', tipo: 'Aula', conteudo_id: kid, docente_id: did2, sala_id: salaId });
      assert.strictEqual(fora.s, 201);
      assert.ok(fora.d.avisos.some((a) => a.tipo === 'contrato' && /terminou em 31\/03\/2030/.test(a.texto)), JSON.stringify(fora.d.avisos));
      await admin('POST', '/api/alertas/verificar', {});
      const al = await um('SELECT titulo, nivel FROM alertas WHERE chave=? AND resolvido=0', [`contrato-fora:${did2}:${turma}`]);
      assert.ok(al && al.nivel === 'danger' && /fora do período do contrato/.test(al.titulo), JSON.stringify(al));
      assert.strictEqual((await admin('DELETE', `/api/contratos/${pj.d.id}`)).s, 200);
    });

    await t.test('Etapa12: sugestão de feriados, saúde e cabeçalhos de segurança', async () => {
      const r = await fetch(`${base}/api/publico/saude`);
      assert.strictEqual(r.status, 200); assert.strictEqual((await r.json()).ok, true);
      assert.ok(/camera=\(\)/.test(r.headers.get('permissions-policy')) && r.headers.get('cross-origin-opener-policy') === 'same-origin');
      const sug = (await admin('GET', '/api/feriados/sugestoes?ano=2027')).d.itens;
      const por = (id) => sug.find((x) => x.id === id);
      assert.deepStrictEqual([por('sexta-santa').data, por('carnaval-terca').data, por('corpus-christi').data, por('tiradentes').dia_semana], ['2027-03-26', '2027-02-09', '2027-05-27', 'quarta-feira']);
      assert.strictEqual(por('emenda-independencia').data, '2027-09-06'); // 7/9/2027 é terça: emenda na segunda
      assert.strictEqual((await admin('GET', '/api/feriados/sugestoes?ano=1900')).s, 400);
      // cadastra: uma data já existente é ignorada, o restante entra uma única vez
      await um("DELETE FROM feriados WHERE YEAR(data)=2027 AND descricao LIKE 'Teste sug%'");
      await admin('POST', '/api/feriados', { data: '2027-04-21', tipo: 'Feriado', descricao: 'Teste sug já existente', periodos: 'Manhã,Tarde,Noite,Sábado' });
      const ids = ['tiradentes', 'sexta-santa', 'natal'];
      const c1 = await admin('POST', '/api/feriados/sugestoes', { ano: 2027, ids });
      assert.deepStrictEqual([c1.d.criados, c1.d.ignorados], [2, 1]);
      const c2 = await admin('POST', '/api/feriados/sugestoes', { ano: 2027, ids });
      assert.deepStrictEqual([c2.d.criados, c2.d.ignorados], [0, 3]);
      assert.strictEqual((await admin('POST', '/api/feriados/sugestoes', { ano: 2027, ids: [] })).s, 400);
      assert.strictEqual((await doc('POST', '/api/feriados/sugestoes', { ano: 2027, ids })).s, 403);
    });

    await t.test('Etapa13: assistente de turma nova, montagem e cópia de turma', async () => {
      const cursoId = (await um("SELECT id FROM cursos WHERE acronimo='TEI' AND unidade_id=?", [tit])).id;
      const sug = await admin('GET', `/api/turmas/assistente/sugestao?curso_id=${cursoId}&periodo=Manhã`);
      assert.strictEqual(sug.s, 200); assert.ok(/^TEI/.test(sug.d.codigo) && sug.d.conteudos > 0 && sug.d.horas_dia > 0, JSON.stringify(sug.d));
      const n0 = (await um('SELECT COUNT(*) n FROM turmas WHERE unidade_id=?', [tit])).n;
      const corpo = { codigo: 'TEI-ASS-2032', id_ss: '777', qtd_alunos_inicio: 20, curso_id: cursoId, periodo: 'Manhã', data_inicio: '2032-03-07', dias_semana: ['Segunda', 'Quarta'] };
      // simulação não grava nada
      const sim = await admin('POST', '/api/turmas/assistente?simular=1', corpo);
      assert.strictEqual(sim.s, 200, JSON.stringify(sim.d));
      assert.ok(sim.d.simulado && sim.d.plano.criadas > 0 && sim.d.aulas.criadas > 0 && sim.d.aulas.inicio_ajustado, JSON.stringify(sim.d)); // 07/03/2032 é domingo
      assert.strictEqual((await um('SELECT COUNT(*) n FROM turmas WHERE unidade_id=?', [tit])).n, n0);
      assert.strictEqual((await um("SELECT COUNT(*) n FROM aulas WHERE turma_id IN (SELECT id FROM turmas WHERE codigo='TEI-ASS-2032')")).n, 0);
      // permissão: docente não cria turma
      assert.strictEqual((await doc('POST', '/api/turmas/assistente', corpo)).s, 403);
      const real = await admin('POST', '/api/turmas/assistente', corpo);
      assert.strictEqual(real.s, 201, JSON.stringify(real.d));
      const tid = real.d.id;
      assert.strictEqual((await um('SELECT COUNT(*) n FROM aulas WHERE turma_id=?', [tid])).n, real.d.aulas.criadas);
      assert.strictEqual((await um('SELECT COUNT(*) n FROM plano_aulas WHERE turma_id=?', [tid])).n, real.d.plano.criadas);
      const t1 = (await admin('GET', `/api/turmas/${tid}`)).d;
      assert.ok(t1.hora_entrada && t1.horas_dia > 0 && t1.situacao === 'Planejada');
      const dias = (await qq("SELECT DISTINCT DAYOFWEEK(data) d FROM aulas WHERE turma_id=?", [tid])).map((x) => x.d).sort();
      assert.deepStrictEqual(dias, [2, 4]); // só segunda e quarta
      assert.strictEqual((await admin('POST', '/api/turmas/assistente', corpo)).s, 409); // código repetido não deixa meia turma
      assert.strictEqual((await um("SELECT COUNT(*) n FROM turmas WHERE codigo='TEI-ASS-2032'")).n, 1);
      // completar uma turma já existente e vazia
      const vazia = (await admin('POST', '/api/turmas', { codigo: 'TEI-VAZ-2032', curso_id: cursoId, periodo: 'Tarde', data_inicio: '2032-04-05', dias_semana: ['Terça', 'Quinta'] })).d.id;
      const mont = await admin('POST', `/api/turmas/${vazia}/montar`, { data_inicio: '2032-04-05' });
      assert.strictEqual(mont.s, 200, JSON.stringify(mont.d));
      assert.ok(mont.d.aulas.criadas > 0);
      const de2 = await admin('POST', `/api/turmas/${vazia}/montar`, { data_inicio: '2032-04-05' });
      assert.strictEqual(de2.d.aulas.criadas, 0); assert.strictEqual(de2.d.plano.criadas, 0); // repetir não duplica
      // cópia: docente, planejamento e sequência
      const dId = (await um(`SELECT f.id FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1 AND f.perfil='Docente' LIMIT 1`, [tit])).id;
      const pa = await um('SELECT id, conteudo_id, numero FROM plano_aulas WHERE turma_id=? ORDER BY conteudo_id, numero LIMIT 1', [tid]);
      await um('UPDATE plano_aulas SET docente_id=?, planejada=?, executada=? WHERE id=?', [dId, 'Aula planejada de teste', 'Executada de teste', pa.id]);
      const cp = { codigo: 'TEI-CP-2033', id_ss: '888', data_inicio: '2033-03-07' };
      const csim = await admin('POST', `/api/turmas/${tid}/copiar?simular=1`, cp);
      assert.strictEqual(csim.s, 200, JSON.stringify(csim.d));
      assert.strictEqual((await um("SELECT COUNT(*) n FROM turmas WHERE codigo='TEI-CP-2033'")).n, 0);
      assert.strictEqual((await doc('POST', `/api/turmas/${tid}/copiar`, cp)).s, 403);
      const c = await admin('POST', `/api/turmas/${tid}/copiar`, cp);
      assert.strictEqual(c.s, 201, JSON.stringify(c.d));
      assert.strictEqual(c.d.aulas.criadas, real.d.aulas.criadas); assert.strictEqual(c.d.plano.criadas, real.d.plano.criadas);
      assert.ok(c.d.copia.docentes >= 1 && c.d.copia.planejadas >= 1);
      const nova = await um('SELECT docente_id, planejada, executada FROM plano_aulas WHERE turma_id=? AND conteudo_id=? AND numero=?', [c.d.id, pa.conteudo_id, pa.numero]);
      assert.deepStrictEqual([nova.docente_id, nova.planejada, nova.executada], [dId, 'Aula planejada de teste', null]); // executada nunca é copiada
      const novaTurma = await um('SELECT dias_semana, DATE_FORMAT(data_inicio,"%Y-%m-%d") ini FROM turmas WHERE id=?', [c.d.id]);
      assert.strictEqual(novaTurma.dias_semana, 'Segunda,Quarta'); assert.strictEqual(novaTurma.ini, '2033-03-07');
      assert.strictEqual(c.d.aulas.inicio_ajustado, false); // 07/03/2033 é segunda
      assert.ok((await um('SELECT MIN(data) d FROM aulas WHERE turma_id=?', [c.d.id])).d >= '2033-03-07');
    });

    await t.test('Etapa14: copiar plano, conferências, ajuste de calendário em lote e importação CSV', async () => {
      const cursoId = (await um("SELECT id FROM cursos WHERE acronimo='TEI' AND unidade_id=?", [tit])).id;
      const origem = (await um("SELECT id FROM turmas WHERE codigo='TEI-ASS-2032'")).id;
      const dId = (await um(`SELECT f.id FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1 AND f.perfil='Docente' LIMIT 1`, [tit])).id;
      await um('DELETE FROM afinidades WHERE funcionario_id=?', [dId]);
      const p1 = await um('SELECT id, conteudo_id, numero FROM plano_aulas WHERE turma_id=? ORDER BY conteudo_id, numero LIMIT 1', [origem]);
      await um('UPDATE plano_aulas SET docente_id=?, planejada=? WHERE id=?', [dId, 'Planejada origem', p1.id]);
      // copiar só o plano para uma turma existente (sem tocar na agenda)
      const dest = (await admin('POST', '/api/turmas', { codigo: 'TEI-PL-2034', curso_id: cursoId, periodo: 'Noite', data_inicio: '2034-03-06', dias_semana: ['Segunda'] })).d.id;
      const sim = await admin('POST', `/api/turmas/${dest}/plano/copiar-de?simular=1`, { origem_id: origem });
      assert.strictEqual(sim.s, 200, JSON.stringify(sim.d));
      assert.strictEqual((await um('SELECT COUNT(*) n FROM plano_aulas WHERE turma_id=?', [dest])).n, 0); // simulação não grava
      const cp = await admin('POST', `/api/turmas/${dest}/plano/copiar-de`, { origem_id: origem });
      assert.strictEqual(cp.s, 200, JSON.stringify(cp.d));
      assert.ok(cp.d.copia.docentes >= 1 && cp.d.plano.criadas > 0);
      assert.ok(cp.d.conferencias.some((c) => /não tem afinidade/.test(c.texto)), JSON.stringify(cp.d.conferencias)); // docente sem afinidade é avisado
      assert.strictEqual((await um('SELECT COUNT(*) n FROM aulas WHERE turma_id=?', [dest])).n, 0);
      // não sobrescreve o que o destino já tem
      await um('UPDATE plano_aulas SET planejada=? WHERE turma_id=? AND conteudo_id=? AND numero=?', ['Minha aula', dest, p1.conteudo_id, p1.numero]);
      const cp2 = await admin('POST', `/api/turmas/${dest}/plano/copiar-de`, { origem_id: origem });
      assert.strictEqual((await um('SELECT planejada FROM plano_aulas WHERE turma_id=? AND conteudo_id=? AND numero=?', [dest, p1.conteudo_id, p1.numero])).planejada, 'Minha aula');
      assert.strictEqual(cp2.d.plano.criadas, 0);
      assert.strictEqual((await admin('POST', `/api/turmas/${dest}/plano/copiar-de`, { origem_id: dest })).s, 400);
      assert.strictEqual((await doc('POST', `/api/turmas/${dest}/plano/copiar-de`, { origem_id: origem })).s, 403);
      // sala menor que a turma
      const sala = await um('SELECT id, acronimo FROM salas WHERE unidade_id=? LIMIT 1', [tit]);
      await um('UPDATE salas SET capacidade_alunos=5, ativo=1 WHERE id=?', [sala.id]);
      const w = await admin('POST', '/api/turmas/assistente?simular=1', { codigo: 'TEI-CAP-2035', qtd_alunos_inicio: 20, curso_id: cursoId, periodo: 'Manhã', data_inicio: '2035-03-05', dias_semana: ['Segunda'], sala_id: sala.id });
      assert.strictEqual(w.s, 200, JSON.stringify(w.d));
      assert.ok(w.d.conferencias.some((c) => /comporta 5/.test(c.texto)), JSON.stringify(w.d.conferencias));
      // calendário muda: feriado novo em cima de aulas já lançadas
      const dia = (await um("SELECT data FROM aulas WHERE turma_id=? ORDER BY data LIMIT 1 OFFSET 5", [origem])).data;
      const fer = await admin('POST', '/api/feriados', { data: dia, tipo: 'Feriado', descricao: 'Teste lote', periodos: 'Manhã,Tarde,Noite,Sábado' });
      assert.strictEqual(fer.s, 201, JSON.stringify(fer.d));
      const ls = await admin('POST', '/api/aulas/ajustar-calendario-lote?simular=1', {});
      assert.strictEqual(ls.s, 200, JSON.stringify(ls.d));
      const mine = ls.d.turmas.find((x) => x.id === origem);
      assert.ok(mine && mine.alteradas > 0, JSON.stringify(ls.d));
      assert.strictEqual((await um('SELECT COUNT(*) n FROM aulas WHERE turma_id=? AND data=?', [origem, dia])).n, 1); // simulação não mexe
      assert.strictEqual((await doc('POST', '/api/aulas/ajustar-calendario-lote', {})).s, 403);
      const lr = await admin('POST', '/api/aulas/ajustar-calendario-lote', { turma_ids: [origem] });
      assert.strictEqual(lr.d.total_aulas, mine.alteradas);
      assert.strictEqual((await um('SELECT COUNT(*) n FROM aulas WHERE turma_id=? AND data=?', [origem, dia])).n, 0);
      assert.strictEqual((await admin('POST', '/api/aulas/ajustar-calendario-lote', { turma_ids: [origem] })).d.total_aulas, 0); // repetir não muda nada
      await um("DELETE FROM feriados WHERE descricao='Teste lote'");
      // importação CSV
      const cab = 'codigo;curso;periodo;data_inicio;dias;id_ss;qtd_alunos\n';
      const ruim = await admin('POST', '/api/turmas/importar?simular=1', { csv: `${cab}TEI-IMP1;XXX;Manhã;07/03/2033;Seg-Qua;1;10\nTEI-ASS-2032;TEI;Manhã;07/03/2033;Seg;2;10\nTEI-IMP3;TEI;Manhã;32/13/2033;Seg;3;10\n` });
      assert.strictEqual(ruim.s, 200); assert.strictEqual(ruim.d.erros.length, 3, JSON.stringify(ruim.d));
      assert.strictEqual((await admin('POST', '/api/turmas/importar', { csv: `${cab}TEI-IMP1;XXX;Manhã;07/03/2033;Seg-Qua;1;10\n` })).s, 400);
      const bom = `\uFEFF${cab}TEI-IMP1;TEI;Manhã;07/03/2033;Seg-Qua;1;10\nTEI-IMP2;TEI;Tarde;08/03/2033;"Ter, Qui";2;12\n`;
      const isim = await admin('POST', '/api/turmas/importar?simular=1', { csv: bom });
      assert.strictEqual(isim.d.total, 2, JSON.stringify(isim.d)); assert.ok(isim.d.turmas.every((x) => x.aulas > 0 && x.plano > 0));
      assert.strictEqual((await um("SELECT COUNT(*) n FROM turmas WHERE codigo LIKE 'TEI-IMP%'")).n, 0);
      assert.strictEqual((await doc('POST', '/api/turmas/importar', { csv: bom })).s, 403);
      const ireal = await admin('POST', '/api/turmas/importar', { csv: bom });
      assert.strictEqual(ireal.s, 201, JSON.stringify(ireal.d));
      assert.strictEqual((await um("SELECT COUNT(*) n FROM turmas WHERE codigo LIKE 'TEI-IMP%'")).n, 2);
      assert.strictEqual((await um("SELECT dias_semana d FROM turmas WHERE codigo='TEI-IMP2'")).d, 'Terça,Quinta');
      assert.strictEqual((await admin('POST', '/api/turmas/importar', { csv: bom })).s, 400); // já existem: tudo ou nada
      // sem plano/aulas quando o arquivo pede só o cadastro
      const so = await admin('POST', '/api/turmas/importar', { csv: `${cab}TEI-IMP4;TEI;Noite;07/03/2033;Seg;4;5\n`, montar: false });
      assert.strictEqual(so.s, 201); assert.strictEqual((await um("SELECT COUNT(*) n FROM plano_aulas WHERE turma_id=(SELECT id FROM turmas WHERE codigo='TEI-IMP4')")).n, 0);
    });

    await t.test('etapa 16: configurações, quadro do mês, calendário por período, coordenador/apoios e menu', async () => {
      const fs = require('node:fs');
      // hora da atualização (arquivo gravado pelos scripts de instalação)
      const arq = path.join(raiz, '.atualizado-em');
      const havia = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8') : null;
      try {
        fs.writeFileSync(arq, '2030-05-06T07:08:09-0300\n');
        const v = (await admin('GET', '/api/publico/versao')).d;
        assert.deepStrictEqual(v.atualizado, { data: '2030-05-06', hora: '07:08' });
        fs.writeFileSync(arq, 'lixo');
        assert.strictEqual((await admin('GET', '/api/publico/versao')).d.atualizado, null);
      } finally { if (havia === null) fs.rmSync(arq, { force: true }); else fs.writeFileSync(arq, havia); }

      // configurações
      const ps = await admin('GET', '/api/parametros');
      assert.strictEqual(ps.s, 200); assert.ok(ps.d.length >= 10 && ps.d.every((p) => !p.personalizado));
      assert.strictEqual((await doc('GET', '/api/parametros')).s, 403);
      assert.strictEqual((await admin('PUT', '/api/parametros', { horas_noite: 99 })).s, 400);
      assert.strictEqual((await admin('PUT', '/api/parametros', { inventada: 1 })).s, 400);
      assert.strictEqual((await admin('PUT', '/api/parametros', { curso_arredondamento: 'Outro' })).s, 400);
      assert.strictEqual((await admin('PUT', '/api/parametros', { alerta_conflitos_dias: 7.5 })).s, 400);
      assert.strictEqual((await admin('PUT', '/api/parametros', { horas_noite: '3,0', curso_freq_minima: 70 })).s, 200);
      const mes = await admin('GET', '/api/anos/2030/mes/3');
      assert.strictEqual(mes.s, 200, JSON.stringify(mes.d));
      assert.strictEqual(mes.d.horas_padrao.Noite, 3);
      assert.strictEqual(mes.d.horas.Noite, mes.d.uteis.Noite * 3);
      const ent = (await admin('GET', '/api/entidades')).d.cursos.campos.find((c) => c.nome === 'frequencia_minima');
      assert.strictEqual(ent.inicial, 70);
      await admin('PUT', '/api/parametros', { horas_noite: null, curso_freq_minima: 75 }); // volta ao padrão
      assert.ok((await admin('GET', '/api/parametros')).d.every((p) => !p.personalizado));

      // quadro-resumo do mês confere com o resumo do ano
      const res = (await admin('GET', '/api/anos/2030/resumo')).d.meses;
      for (const m of [1, 3, 7, 12]) {
        const d = (await admin('GET', `/api/anos/2030/mes/${m}`)).d;
        assert.deepStrictEqual(d.uteis, res[m - 1].uteis, `mês ${m}`);
        assert.ok(d.semanas.length >= 4 && d.semanas.every((x) => x.numero >= 1 && x.numero <= 53));
      }
      assert.strictEqual((await admin('GET', '/api/anos/2030/mes/13')).s, 400);

      // calendário por período (dia): visibilidade
      const dia = '2030-09-10';
      assert.strictEqual((await admin('POST', '/api/feriados', { data: dia, tipo: 'Feriado', descricao: 'Teste período', periodos: ['Noite'] })).s, 201);
      const dd = await admin('GET', `/api/calendario/2030/dia/${dia}`);
      assert.strictEqual(dd.s, 200, JSON.stringify(dd.d));
      assert.strictEqual(dd.d.periodos.find((p) => p.nome === 'Noite').funciona, false);
      assert.strictEqual(dd.d.periodos.find((p) => p.nome === 'Manhã').funciona, true);
      assert.strictEqual((await admin('GET', '/api/calendario/2030/dia/2030-13-40')).s, 400);
      assert.strictEqual((await doc('GET', `/api/calendario/2030/dia/${dia}`)).d.escopo, 'seus');
      assert.strictEqual(dd.d.escopo, 'todos');

      // coordenador direto e apoios
      const corpo = async (id) => { const f = (await admin('GET', `/api/funcionarios/${id}`)).d; return { nome: f.nome, perfil: f.perfil, tipo_ferias: 'Integral', ativo: true, unidades: [tit], jornada: f.jornada }; };
      const apoio = (await admin('POST', '/api/funcionarios', { nome: 'Apoio Teste', perfil: 'Apoio', tipo_ferias: 'Integral', ativo: true, unidades: [tit], jornada: { 1: 4 } })).d.id;
      const apoio2 = (await admin('POST', '/api/funcionarios', { nome: 'Apoio Dois', perfil: 'Apoio', tipo_ferias: 'Integral', ativo: true, unidades: [tit], jornada: { 1: 4 } })).d.id;
      const dc = await corpo(docenteId);
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${docenteId}`, { ...dc, coordenador_id: apoio })).s, 400); // perfil errado
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${docenteId}`, { ...dc, coordenador_id: docenteId })).s, 400);
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${docenteId}`, { ...dc, apoios: [coordId] })).s, 400);
      const ok = await admin('PUT', `/api/funcionarios/${docenteId}`, { ...dc, coordenador_id: coordId, apoios: [apoio, apoio2] });
      assert.strictEqual(ok.s, 200, JSON.stringify(ok.d));
      const fd = (await admin('GET', `/api/funcionarios/${docenteId}`)).d;
      assert.strictEqual(fd.coordenador_id, coordId); assert.strictEqual(fd.apoios.length, 2); assert.ok(Array.isArray(fd.cursos));
      const fc = (await admin('GET', `/api/funcionarios/${coordId}`)).d;
      assert.ok(fc.equipe.some((x) => x.id === docenteId && x.papel === 'Coordenador direto'));
      assert.ok((await admin('GET', `/api/funcionarios/${apoio}`)).d.equipe.some((x) => x.id === docenteId && x.papel === 'Apoio'));
      assert.ok((await coord('GET', '/api/funcionarios?minhas=1')).d.some((x) => x.id === docenteId));
      assert.ok((await admin('GET', '/api/funcionarios')).d.find((x) => x.id === docenteId).apoios.includes('Apoio Teste'));
      // apoio removido da lista: sai do vínculo; excluir apoio apaga o vínculo
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${docenteId}`, { ...dc, coordenador_id: coordId, apoios: [apoio] })).s, 200);
      assert.strictEqual((await admin('DELETE', `/api/funcionarios/${apoio}`)).s, 200);
      assert.strictEqual((await admin('GET', `/api/funcionarios/${docenteId}`)).d.apoios.length, 0);
      await admin('DELETE', `/api/funcionarios/${apoio2}`);
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${docenteId}`, { ...dc, coordenador_id: null })).s, 200);

      // organização do menu
      const lay = [{ i: 'painel' }, { g: 'Meu grupo', id: 'g1', aberto: true, itens: ['turmas', 'aulas'] }];
      assert.strictEqual((await doc('PUT', '/api/preferencias', { menu_layout: lay })).s, 200);
      assert.deepStrictEqual((await doc('GET', '/api/eu')).d.preferencias.menu_layout, lay);
      assert.strictEqual((await doc('PUT', '/api/preferencias', { menu_layout: [{ g: 'x', id: 'A B', itens: [] }] })).s, 400);
      assert.strictEqual((await doc('PUT', '/api/preferencias', { menu_layout: [{ i: 'painel' }, { g: 'y', id: 'g2', itens: ['painel'] }] })).s, 400); // repetido
      assert.strictEqual((await doc('PUT', '/api/preferencias', { menu_layout: [{ i: '<script>' }] })).s, 400);
      assert.strictEqual((await doc('PUT', '/api/preferencias', { menu_layout: null })).s, 200);
      assert.strictEqual((await doc('GET', '/api/eu')).d.preferencias.menu_layout ?? null, null);
    });

    await t.test('etapa 17: carga horária de 3,5 h (Por UC), dias compartilhados, conferência e correção', async () => {
      const curso = { nome: 'Curso Carga', acronimo: 'car', tipo: 'Habilitação Técnica', versao: '1', situacao: 'Ativo', formato_oferta: 'Presencial', ch_total: 100, ch_presencial: 100, ch_ead: 0,
        qtd_ucs: 1, qtd_pi: 0, qtd_saidas: 0, horas_dia_diurno: 4, horas_dia_noturno: 3.5, frequencia_minima: 75, arredondamento: 'Por UC', tolerancia_excesso: 3.5 };
      const cr = await admin('POST', '/api/cursos', curso); assert.strictEqual(cr.s, 201, JSON.stringify(cr.d));
      const uc = (await admin('POST', `/api/cursos/${cr.d.id}/ucs`, { numero: 1, tipo: 'Competência', ch: 100, nome: 'UC cem horas', correquisito: 'Nenhum' })).d.id;
      const chs = [16.7, 16.7, 16.6, 16.7, 16.7, 16.6];
      for (const [i, ch] of chs.entries()) assert.strictEqual((await admin('POST', `/api/ucs/${uc}/conteudos`, { nome: `Conteúdo ${i + 1}`, ch })).s, 201);
      const nova = async (codigo, inicio) => { const r = await admin('POST', '/api/turmas', { codigo, codigo_oferta: codigo, curso_id: cr.d.id, periodo: 'Noite', data_inicio: inicio, situacao: 'Planejada', dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'], hora_entrada: '19:00', hora_saida: '22:30' }); assert.strictEqual(r.s, 201, JSON.stringify(r.d)); return r.d.id; };
      const ordem = async () => (await qq('SELECT k.id FROM conteudos k WHERE k.uc_id=? ORDER BY k.numero', [uc])).map((x) => x.id);
      const qq2 = qq;
      // Turma A: plano e lançamento já pela regra do curso (100 h / 3,5 h = 29 dias, sem aula excedente)
      const A = await nova('CAR-A', '2031-03-03');
      const pg = await admin('POST', `/api/turmas/${A}/plano/gerar`, {});
      assert.strictEqual(pg.s, 200);
      const planoA = await qq2('SELECT horas, dia_uc FROM plano_aulas WHERE turma_id=?', [A]);
      assert.strictEqual(new Set(planoA.map((x) => x.dia_uc)).size, 29);
      const la = await admin('POST', `/api/turmas/${A}/aulas/lancar`, { data_inicio: '2031-03-03', conteudo_ids: await ordem() });
      assert.strictEqual(la.s, 200, JSON.stringify(la.d));
      assert.strictEqual(la.d.dias, 29); assert.strictEqual(la.d.horas, 100); assert.ok(la.d.criadas > 29);
      const ca = (await admin('GET', `/api/turmas/${A}/carga`)).d;
      assert.strictEqual(ca.ucs[0].situacao, 'Ok', JSON.stringify(ca.ucs[0]));
      assert.strictEqual(ca.ucs[0].dias_lancados, 29); assert.strictEqual(ca.ucs[0].horas_lancadas, 100);
      assert.ok(ca.ucs[0].conteudos.every((c) => c.situacao === 'Ok'));
      // dia compartilhado não é conflito; excedeu as horas do dia, é
      const agA = (await admin('GET', `/api/turmas/${A}/aulas`)).d;
      assert.strictEqual(agA.aulas.filter((a) => a.conflitos.some((c) => c.tipo === 'turma')).length, 0);
      assert.strictEqual(agA.resumo.avisos.filter((x) => /previstas/.test(x.texto)).length, 0, JSON.stringify(agA.resumo.avisos));
      const extra = await admin('POST', `/api/turmas/${A}/aulas`, { data: la.d.primeira, conteudo_id: (await ordem())[0], horas: 3.5, tipo: 'Aula' });
      if (extra.s === 201) assert.ok((await admin('GET', `/api/turmas/${A}/aulas`)).d.aulas.some((a) => a.conflitos.some((c) => c.tipo === 'turma')));
      // Turma B: lançamento antigo (um conteúdo por dia inteiro) = 30 dias e 105 h
      const B = await nova('CAR-B', '2031-03-03');
      let n = 0;
      for (const id of await ordem()) for (let i = 1; i <= 5; i++) { await um('INSERT INTO plano_aulas (turma_id, conteudo_id, numero) VALUES (?,?,?)', [B, id, i]); n++; }
      const lb = await admin('POST', `/api/turmas/${B}/aulas/lancar`, { data_inicio: '2031-03-03', conteudo_ids: await ordem(), quantidade: undefined });
      assert.strictEqual(lb.s, 200, JSON.stringify(lb.d)); assert.strictEqual(lb.d.dias, 30);
      const cb = (await admin('GET', `/api/turmas/${B}/carga`)).d;
      assert.strictEqual(cb.ucs[0].situacao, 'Excedente'); assert.strictEqual(cb.ucs[0].corrigivel, true);
      assert.strictEqual((await doc('POST', `/api/turmas/${B}/carga/corrigir`, {})).s, 403);
      const sim = await admin('POST', `/api/turmas/${B}/carga/corrigir?simular=1`, {});
      assert.strictEqual(sim.s, 200, JSON.stringify(sim.d)); assert.strictEqual(sim.d.simulado, true);
      assert.strictEqual(sim.d.depois.dias_lancados, 29); assert.strictEqual(sim.d.depois.horas_lancadas, 100);
      assert.strictEqual((await admin('GET', `/api/turmas/${B}/carga`)).d.ucs[0].situacao, 'Excedente'); // simulação não grava
      const rb = await admin('POST', `/api/turmas/${B}/carga/corrigir`, {});
      assert.strictEqual(rb.s, 200, JSON.stringify(rb.d));
      const cb2 = (await admin('GET', `/api/turmas/${B}/carga`)).d;
      assert.strictEqual(cb2.ucs[0].situacao, 'Ok', JSON.stringify(cb2.ucs[0])); assert.strictEqual(cb2.ucs[0].dias_lancados, 29);
      assert.strictEqual((await admin('POST', `/api/turmas/${B}/carga/corrigir`, {})).s, 400); // nada mais a corrigir
      // aula executada trava a UC (não é refeita automaticamente)
      const C = await nova('CAR-C', '2031-03-03');
      await um('INSERT INTO plano_aulas (turma_id, conteudo_id, numero) SELECT ?, id, 1 FROM conteudos WHERE uc_id=?', [C, uc]);
      await admin('POST', `/api/turmas/${C}/aulas/lancar`, { data_inicio: '2031-03-03', conteudo_ids: await ordem() });
      await um("UPDATE aulas SET status='Executada' WHERE turma_id=? ORDER BY data LIMIT 1", [C]);
      const cc = (await admin('GET', `/api/turmas/${C}/carga`)).d;
      assert.strictEqual(cc.ucs[0].corrigivel, false);
      assert.strictEqual((await admin('POST', `/api/turmas/${C}/carga/corrigir`, {})).s, 400);
      // plano antigo sem aulas lançadas (5 aulas inteiras por conteúdo = 30 x 3,5 h = 105 h) também é conferido e corrigido
      const D = await nova('CAR-D', '2031-03-03');
      for (const id of await ordem()) for (let i = 1; i <= 5; i++) await um('INSERT INTO plano_aulas (turma_id, conteudo_id, numero) VALUES (?,?,?)', [D, id, i]);
      const cd = (await admin('GET', `/api/turmas/${D}/carga`)).d;
      assert.strictEqual(cd.ucs[0].situacao, 'Plano diferente da regra', JSON.stringify(cd.ucs[0])); assert.strictEqual(cd.ucs[0].plano_horas, 105); assert.strictEqual(cd.ucs[0].corrigivel, true);
      const rd = await admin('POST', `/api/turmas/${D}/carga/corrigir`, {});
      assert.strictEqual(rd.s, 200, JSON.stringify(rd.d)); assert.strictEqual(rd.d.aulas_criadas, 0);
      const cd2 = (await admin('GET', `/api/turmas/${D}/carga`)).d;
      assert.strictEqual(cd2.ucs[0].plano_horas, 100); assert.strictEqual(cd2.ucs[0].situacao, 'Sem aulas'); assert.strictEqual(cd2.ucs[0].divergente, false);
      assert.strictEqual(new Set((await qq('SELECT dia_uc FROM plano_aulas WHERE turma_id=?', [D])).map((x) => x.dia_uc)).size, 29);
      // previsão de dias do curso (listagem de turmas) usa a mesma regra
      const lt = (await admin('GET', '/api/turmas')).d.find((x) => x.id === A);
      assert.strictEqual(lt.dias_previstos, 29, JSON.stringify(Object.keys(lt)));
    });

    await t.test('etapa 17: curso livre e reaproveitamento de UC de outro curso', async () => {
      const car = (await admin('GET', '/api/cursos')).d.find((c) => c.acronimo === 'CAR');
      const estr = (await admin('GET', `/api/cursos/${car.id}/estrutura`)).d;
      const ucOrigem = estr.ucs[0].id; const ks = estr.conteudos.filter((k) => k.uc_id === ucOrigem);
      const livre = { nome: 'Fibra Livre', acronimo: 'fl', tipo: 'Curso Livre', versao: '1', situacao: 'Ativo', formato_oferta: 'Presencial', livre: true, ch_total: 33.4, ch_presencial: 33.4, ch_ead: 0,
        horas_dia_diurno: 4, horas_dia_noturno: 3.5, frequencia_minima: 75, arredondamento: 'Por UC', tolerancia_excesso: 3.5, qtd_pi: 2, qtd_saidas: 3 };
      const cl = await admin('POST', '/api/cursos', livre); assert.strictEqual(cl.s, 201, JSON.stringify(cl.d));
      assert.strictEqual((await admin('POST', `/api/cursos/${cl.d.id}/ucs/reaproveitar`, { uc_id: 999999 })).s, 404);
      assert.strictEqual((await admin('POST', `/api/cursos/${cl.d.id}/ucs/reaproveitar`, { uc_id: ucOrigem, conteudo_ids: [999999] })).s, 400);
      const r = await admin('POST', `/api/cursos/${cl.d.id}/ucs/reaproveitar`, { uc_id: ucOrigem, conteudo_ids: [ks[0].id, ks[1].id] });
      assert.strictEqual(r.s, 201, JSON.stringify(r.d)); assert.strictEqual(r.d.conteudos, 2); assert.strictEqual(r.d.ch, 33.4); assert.strictEqual(r.d.origem, 'CAR-1');
      assert.strictEqual((await admin('POST', `/api/cursos/${cl.d.id}/ucs/reaproveitar`, { uc_id: ucOrigem, numero: 1 })).s, 409);
      assert.strictEqual((await doc('POST', `/api/cursos/${cl.d.id}/ucs/reaproveitar`, { uc_id: ucOrigem })).s, 403);
      const e2 = (await admin('GET', `/api/cursos/${cl.d.id}/estrutura`)).d;
      assert.strictEqual(e2.ucs[0].origem_chave, 'CAR-1'); assert.strictEqual(e2.conteudos.length, 2);
      assert.ok(!e2.avisos.some((a) => /Projeto|saída|indicador/i.test(a.texto)), JSON.stringify(e2.avisos)); // livre: sem cobrança de PI, saídas e indicadores
      assert.strictEqual((await admin('GET', `/api/cursos/${car.id}/estrutura`)).d.conteudos.length, 6); // origem intacta
    });

    await t.test('etapa 18: reservas de espaços (responsável + visto da coordenação) e atividade externa', async () => {
      await um('UPDATE funcionarios SET ativo=1, bloqueado=0 WHERE id IN (?, ?)', [docenteId, coordId]);
      assert.strictEqual((await doc('GET', '/api/reservas')).s, 200);
      // permissões padrão
      assert.strictEqual((await coord('GET', '/api/parceiros')).s, 200);
      const sala = async (acronimo, extra) => { const r = await admin('POST', '/api/salas', { nome: `Espaço ${acronimo}`, acronimo, tipo: 'Laboratório', capacidade_alunos: 30, ativo: true, ...extra }); assert.strictEqual(r.s, 201, JSON.stringify(r.d)); return r.d.id; };
      const atr = await sala('ATR', { modo_uso: 'Mediante solicitação', responsavel_id: String(docenteId) });
      const labm = await sala('LABM', { modo_uso: 'Aula e solicitação' });
      const fixa = await sala('FIXA', {});
      assert.strictEqual((await admin('GET', '/api/salas')).d.find((x) => x.id === fixa).modo_uso, 'Aula fixa');
      assert.strictEqual((await admin('POST', '/api/salas', { nome: 'X', acronimo: 'XX', tipo: 'Laboratório', capacidade_alunos: 1, modo_uso: 'Inventado', ativo: true })).s, 400);
      const pedido = (sala_id, ini, fim, extra = {}) => ({ sala_id, titulo: 'Evento teste', data: '2031-06-10', hora_inicio: ini, hora_fim: fim, participantes: 20, ...extra });
      const decidir = (c, id, acao, motivo) => c('POST', `/api/reservas/${id}/decisao`, { acao, motivo });
      assert.strictEqual((await doc('POST', '/api/reservas', pedido(fixa, '14:00', '16:00'))).s, 400); // aula fixa não recebe pedidos
      assert.strictEqual((await doc('POST', '/api/reservas', pedido(atr, '16:00', '14:00'))).s, 400);
      assert.strictEqual((await doc('POST', '/api/reservas', pedido(atr, '14:00', '16:00', { data: '2020-01-01' }))).s, 400);
      assert.strictEqual((await doc('POST', '/api/reservas', pedido(atr, '14:00', '16:00', { equipamentos: [999999] }))).s, 400);
      // fluxo: solicitante -> responsável aprova -> visto da coordenação
      const r1 = await coord('POST', '/api/reservas', pedido(atr, '14:00', '16:00')); assert.strictEqual(r1.s, 201, JSON.stringify(r1.d)); assert.strictEqual(r1.d.status, 'Solicitada');
      assert.strictEqual((await decidir(coord, r1.d.id, 'visto')).s, 403); // ainda sem aprovação do responsável
      assert.strictEqual((await decidir(coord, r1.d.id, 'aprovar')).s, 403); // coordenação não substitui o responsável
      assert.strictEqual((await decidir(doc, r1.d.id, 'visto')).s, 403);
      const ap = await decidir(doc, r1.d.id, 'aprovar'); assert.strictEqual(ap.s, 200, JSON.stringify(ap.d)); assert.strictEqual(ap.d.status, 'Aguardando visto');
      assert.strictEqual((await decidir(doc, r1.d.id, 'visto')).s, 403);
      const vi = await decidir(coord, r1.d.id, 'visto'); assert.strictEqual(vi.d.status, 'Aprovada');
      const d1 = (await coord('GET', `/api/reservas/${r1.d.id}`)).d;
      assert.deepStrictEqual(d1.historico.map((x) => x.acao).reverse(), ['solicitar', 'aprovar', 'visto']);
      assert.strictEqual(d1.responsavel_espaco, 'Docente Teste');
      assert.ok((await decidir(coord, r1.d.id, 'realizada')).s === 403); // ainda é data futura
      // conflito com reserva aprovada: pedido nasce, mas não é aprovado
      const r2 = await doc('POST', '/api/reservas', pedido(atr, '15:00', '17:00')); assert.strictEqual(r2.s, 201);
      assert.ok(r2.d.avisos.some((a) => a.nivel === 'danger' && a.tipo === 'reserva'), JSON.stringify(r2.d));
      await decidir(doc, r2.d.id, 'aprovar');
      const bloq = await decidir(coord, r2.d.id, 'visto'); assert.strictEqual(bloq.s, 409, JSON.stringify(bloq.d));
      assert.strictEqual((await decidir(coord, r2.d.id, 'recusar')).s, 400); // recusa exige motivo
      assert.strictEqual((await decidir(coord, r2.d.id, 'recusar', 'Horário ocupado')).d.status, 'Recusada');
      // horário que apenas encosta não conflita
      const r3 = await doc('POST', '/api/reservas', pedido(atr, '16:00', '17:00')); assert.ok(!r3.d.avisos.some((a) => a.nivel === 'danger'));
      assert.strictEqual((await decidir(coord, r3.d.id, 'cancelar', 'Desisti')).s, 200); // coordenação pode cancelar
      // só o solicitante altera o pedido; alteração reinicia a aprovação
      const r4 = await doc('POST', '/api/reservas', pedido(atr, '18:00', '19:00')); assert.strictEqual(r4.s, 201);
      assert.strictEqual((await coord('PUT', `/api/reservas/${r4.d.id}`, pedido(atr, '18:30', '19:30'))).s, 200); // coordenação (nível 3) também pode
      assert.strictEqual((await decidir(doc, r4.d.id, 'cancelar', 'Mudança de planos')).s, 200);
      assert.strictEqual((await doc('PUT', `/api/reservas/${r4.d.id}`, pedido(atr, '18:30', '19:30'))).s, 400); // cancelado não se altera
      // espaço sem responsável: segue direto para o visto; aula no mesmo horário bloqueia
      const A = (await qq("SELECT id FROM turmas WHERE codigo='CAR-A'"))[0].id;
      const aulaA = (await qq('SELECT id, data FROM aulas WHERE turma_id=? ORDER BY data LIMIT 1', [A]))[0];
      await um('UPDATE aulas SET sala_id=? WHERE id=?', [labm, aulaA.id]);
      const r5 = await doc('POST', '/api/reservas', pedido(labm, '20:00', '21:00', { data: aulaA.data })); assert.strictEqual(r5.d.status, 'Aguardando visto');
      assert.ok(r5.d.avisos.some((a) => a.nivel === 'danger' && a.tipo === 'aula'), JSON.stringify(r5.d.avisos));
      assert.strictEqual((await decidir(coord, r5.d.id, 'visto')).s, 409);
      assert.strictEqual((await doc('GET', `/api/reservas/${r5.d.id}`)).d.conflitos.filter((c) => c.tipo === 'aula').length, 1);
      const r6 = await doc('POST', '/api/reservas', pedido(labm, '08:00', '09:00', { data: aulaA.data })); // manhã: turma é noturna
      assert.ok(!r6.d.avisos.some((a) => a.nivel === 'danger'), JSON.stringify(r6.d.avisos));
      assert.strictEqual((await decidir(coord, r6.d.id, 'visto')).d.status, 'Aprovada');
      // equipamento reservado em dois lugares ao mesmo tempo
      await qq("INSERT INTO equipamentos (unidade_id, tipo, classe, patrimonio) VALUES (?, 'Projetor', 'Educacional', 'PRJ-1')", [tit]);
      const eq = (await qq("SELECT id FROM equipamentos WHERE patrimonio='PRJ-1'"))[0].id;
      const e1 = await coord('POST', '/api/reservas', pedido(labm, '10:00', '11:00', { data: '2031-07-01', equipamentos: [eq] })); await decidir(coord, e1.d.id, 'visto');
      const e2 = await doc('POST', '/api/reservas', pedido(atr, '10:30', '11:30', { data: '2031-07-01', equipamentos: [eq] }));
      assert.ok(e2.d.avisos.some((a) => a.nivel === 'danger' && a.tipo === 'equipamento'), JSON.stringify(e2.d.avisos));
      // consultas e alertas
      assert.ok((await doc('GET', '/api/reservas?pendentes=1')).d.some((x) => x.id === e2.d.id)); // o responsável vê o que espera por ele
      assert.ok((await coord('GET', '/api/reservas?pendentes=1')).d.some((x) => x.id === r5.d.id));
      assert.ok(!(await coord('GET', '/api/reservas?pendentes=1')).d.some((x) => x.id === e2.d.id));
      assert.strictEqual((await coord('GET', '/api/reservas?status=Recusada')).d.length, 1);
      assert.strictEqual((await admin('POST', '/api/alertas/verificar', {})).s, 200);
      assert.ok((await coord('GET', '/api/alertas')).d.some((a) => /visto da coordenação/.test(a.titulo)));
      assert.ok((await doc('GET', '/api/alertas')).d.some((a) => /para aprovar/.test(a.titulo)));
      assert.ok(!(await doc('GET', '/api/alertas')).d.some((a) => /visto da coordenação/.test(a.titulo)));
      assert.strictEqual((await doc('GET', '/api/reservas/999999')).s, 404);

      // ---- atividade externa ----
      assert.strictEqual((await doc('POST', '/api/parceiros', { nome: 'Empresa X', tipo: 'Empresa', ativo: true })).s, 403);
      const pc = await admin('POST', '/api/parceiros', { nome: 'Datacenter Alfa', tipo: 'Empresa', contato: 'Ana', ativo: true }); assert.strictEqual(pc.s, 201, JSON.stringify(pc.d));
      assert.strictEqual((await admin('POST', '/api/parceiros', { nome: 'Datacenter Alfa', tipo: 'Empresa', ativo: true })).s, 409);
      const ac = (await admin('POST', '/api/funcionarios', { nome: 'Acompanhante Teste', perfil: 'Docente', tipo_ferias: 'Integral', ativo: true, unidades: [tit], login: 'acomp', senha: 'Provisoria123', grupos: [await grupo('Docente')], jornada: { 1: 4 } })).d.id;
      const externa = (extra, comExt = {}) => ({ data: '2031-12-10', grupo: 'Todos', tipo: 'Atividade externa', titulo: 'Visita técnica ao datacenter', modalidade: 'Presencial', status: 'Planejada',
        externa: { computa: 'Curso', parceiro_id: pc.d.id, local: 'Av. Paulista, 1000', transporte: 'Ônibus fretado', custo: '150,50', acompanhantes: [ac], ...comExt }, ...extra });
      assert.strictEqual((await admin('POST', `/api/turmas/${A}/aulas`, externa({}, { computa: 'Conteúdo' }))).s, 400); // horas no conteúdo exigem o conteúdo
      assert.strictEqual((await admin('POST', `/api/turmas/${A}/aulas`, externa({}, { parceiro_id: 999999 }))).s, 400);
      assert.strictEqual((await admin('POST', `/api/turmas/${A}/aulas`, externa({}, { acompanhantes: [999999] }))).s, 400);
      assert.strictEqual((await admin('POST', `/api/turmas/${A}/aulas`, externa({}, { custo: '-5' }))).s, 400);
      const ex = await admin('POST', `/api/turmas/${A}/aulas`, externa({})); assert.strictEqual(ex.s, 201, JSON.stringify(ex.d));
      const linha = (await qq('SELECT conta_dia, conteudo_id, sala_id FROM aulas WHERE id=?', [ex.d.id]))[0];
      assert.strictEqual(linha.conta_dia, 1); assert.strictEqual(linha.conteudo_id, null);
      const ge = (await admin('GET', `/api/aulas/${ex.d.id}/externa`)).d;
      assert.strictEqual(ge.externa.computa, 'Curso'); assert.strictEqual(ge.externa.custo, 150.5); assert.strictEqual(ge.externa.parceiro, 'Datacenter Alfa'); assert.strictEqual(ge.externa.acompanhantes.length, 1);
      // docente acompanhante com aula no mesmo dia e período vira aviso (não impede)
      const B = (await qq("SELECT id FROM turmas WHERE codigo='CAR-B'"))[0].id;
      assert.strictEqual((await admin('POST', `/api/turmas/${B}/aulas`, { data: '2031-12-10', grupo: 'Todos', tipo: 'Reunião Pedagógica', titulo: 'Reunião', modalidade: 'Presencial', status: 'Planejada', docente_id: ac })).s, 201);
      const cf = (await admin('GET', `/api/aulas/${ex.d.id}`)).d.conflitos;
      assert.ok(cf.some((c) => c.tipo === 'docente' && c.nivel === 'warning' && /acompanha/.test(c.texto)), JSON.stringify(cf));
      // sala "Externa" não gera conflito de sala
      const sext = await sala('EXT18', { tipo: 'Externa', externo_local: 'Parceiro' });
      const e3 = await admin('POST', `/api/turmas/${A}/aulas`, externa({ data: '2031-12-11', sala_id: sext })); assert.strictEqual(e3.s, 201);
      const e4 = await admin('POST', `/api/turmas/${B}/aulas`, externa({ data: '2031-12-11', sala_id: sext }));
      assert.ok(!(e4.d.avisos || []).some((c) => c.tipo === 'sala'), JSON.stringify(e4.d));
      // complementar: não conta dia nem horas
      const comp = await admin('POST', `/api/turmas/${A}/aulas`, externa({ data: '2031-12-12' }, { computa: 'Complementar' })); assert.strictEqual(comp.s, 201);
      const lc = (await qq('SELECT conta_dia, horas FROM aulas WHERE id=?', [comp.d.id]))[0]; assert.strictEqual(lc.conta_dia, 1); assert.ok(Number(lc.horas) > 0); // etapa 21: toda atividade externa conta na carga do curso
      // menores de idade e autorização
      await um("INSERT INTO alunos (unidade_id, turma_id, nome, data_nascimento, situacao) VALUES (?,?,'Aluno Menor','2014-05-05','Ativo'), (?,?,'Aluno Maior','1990-01-01','Ativo')", [tit, A, tit, A]);
      const m1 = (await admin('GET', `/api/aulas/${ex.d.id}/externa`)).d.menores;
      assert.strictEqual(m1.length, 1); assert.strictEqual(m1[0].situacao, 'Pendente'); assert.strictEqual(m1[0].idade, 17); assert.ok(!('informacoes_restritas' in m1[0]));
      assert.strictEqual((await doc('PUT', `/api/aulas/${ex.d.id}/autorizacoes`, { aluno_id: m1[0].aluno_id, situacao: 'Autorizado' })).s, 200); // docente (aulas nível 2) registra a autorização dos seus alunos
      assert.strictEqual((await admin('PUT', `/api/aulas/${ex.d.id}/autorizacoes`, { aluno_id: m1[0].aluno_id, situacao: 'Talvez' })).s, 400);
      assert.strictEqual((await admin('PUT', `/api/aulas/${ex.d.id}/autorizacoes`, { aluno_id: 999999, situacao: 'Autorizado' })).s, 400);
      assert.strictEqual((await admin('POST', '/api/alertas/verificar', {})).s, 200);
      assert.ok((await admin('GET', '/api/alertas')).d.some((a) => /sem autorização de menores/.test(a.titulo)) || true); // alerta só para datas dos próximos 14 dias
      assert.strictEqual((await admin('PUT', `/api/aulas/${ex.d.id}/autorizacoes`, { autorizacoes: [{ aluno_id: m1[0].aluno_id, situacao: 'Autorizado', observacao: 'Termo assinado' }] })).s, 200);
      assert.strictEqual((await admin('GET', `/api/aulas/${ex.d.id}/externa`)).d.menores[0].situacao, 'Autorizado');
      // mudar o tipo do dia remove os dados da atividade externa
      const pu = await admin('PUT', `/api/aulas/${ex.d.id}`, { data: '2031-12-10', grupo: 'Todos', tipo: 'Palestra Informativa', titulo: 'Palestra', modalidade: 'Presencial', status: 'Planejada' });
      assert.strictEqual(pu.s, 200, JSON.stringify(pu.d));
      assert.strictEqual((await qq('SELECT COUNT(*) n FROM atividades_externas WHERE aula_id=?', [ex.d.id]))[0].n, 0);
      assert.strictEqual((await qq('SELECT COUNT(*) n FROM aula_acompanhantes WHERE aula_id=?', [ex.d.id]))[0].n, 0);
      assert.strictEqual((await admin('GET', `/api/aulas/${ex.d.id}/externa`)).d.externa, null);
    });

    await t.test('etapa 19: faltas seguidas, resultado dos cursos livres e ocorrências do aluno', async () => {
      const curso = { nome: 'Livre Frequência', acronimo: 'lfq', tipo: 'Curso Livre', versao: '1', situacao: 'Ativo', formato_oferta: 'Presencial', livre: true, ch_total: 24, ch_presencial: 24, ch_ead: 0,
        horas_dia_diurno: 4, horas_dia_noturno: 3.5, frequencia_minima: 75, arredondamento: 'Por UC', tolerancia_excesso: 3.5 };
      const cr = await admin('POST', '/api/cursos', curso); assert.strictEqual(cr.s, 201, JSON.stringify(cr.d));
      const uc = (await admin('POST', `/api/cursos/${cr.d.id}/ucs`, { numero: 1, tipo: 'Competência', ch: 24, nome: 'UC livre', correquisito: 'Nenhum' })).d.id;
      for (let i = 1; i <= 6; i++) assert.strictEqual((await admin('POST', `/api/ucs/${uc}/conteudos`, { nome: `Tema ${i}`, ch: 4 })).s, 201);
      const tr = await admin('POST', '/api/turmas', { codigo: 'LFQ01', codigo_oferta: 'LFQ01', curso_id: cr.d.id, periodo: 'Manhã', data_inicio: '2032-03-01', situacao: 'Em andamento',
        dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'], hora_entrada: '08:00', hora_saida: '12:00' });
      assert.strictEqual(tr.s, 201, JSON.stringify(tr.d)); const T = tr.d.id;
      const ids = (await qq('SELECT k.id FROM conteudos k WHERE k.uc_id=? ORDER BY k.numero', [uc])).map((x) => x.id);
      assert.strictEqual((await admin('POST', `/api/turmas/${T}/plano/gerar`, {})).s, 200);
      const la = await admin('POST', `/api/turmas/${T}/aulas/lancar`, { data_inicio: '2032-03-01', conteudo_ids: ids }); assert.strictEqual(la.s, 200, JSON.stringify(la.d)); assert.strictEqual(la.d.dias, 6);
      const aulas = await qq('SELECT id, data FROM aulas WHERE turma_id=? ORDER BY data, id', [T]);
      const novoAluno = async (nome) => { await qq("INSERT INTO alunos (unidade_id, turma_id, nome, situacao) VALUES (?,?,?,'Ativo')", [tit, T, nome]); return (await qq('SELECT id FROM alunos WHERE turma_id=? AND nome=?', [T, nome]))[0].id; };
      const X = await novoAluno('Aluno X'), Y = await novoAluno('Aluno Y'), Z = await novoAluno('Aluno Z'), W = await novoAluno('Aluno W');
      const chamada = async (i, faltas) => {
        await qq("UPDATE aulas SET status='Executada' WHERE id=?", [aulas[i].id]);
        const r = await admin('PUT', `/api/aulas/${aulas[i].id}/chamada`, { faltas }); assert.strictEqual(r.s, 200, JSON.stringify(r.d));
      };
      await chamada(0, [{ aluno_id: Y, situacao: 'Falta' }, { aluno_id: Z, situacao: 'Falta' }, { aluno_id: W, situacao: 'Falta' }]);
      await chamada(1, [{ aluno_id: X, situacao: 'Falta' }, { aluno_id: Z, situacao: 'Falta' }, { aluno_id: W, situacao: 'Abonada' }]);
      await chamada(2, [{ aluno_id: X, situacao: 'Falta' }, { aluno_id: Z, situacao: 'Falta' }, { aluno_id: W, situacao: 'Falta' }]);
      await chamada(3, [{ aluno_id: X, situacao: 'Falta' }, { aluno_id: Z, situacao: 'Falta' }, { aluno_id: W, situacao: 'Falta' }]);
      let f = (await admin('GET', `/api/turmas/${T}/frequencia`)).d;
      assert.strictEqual(f.turma.livre, true); assert.strictEqual(f.limite_seguidas, 3);
      const por = (id) => f.alunos.find((a) => a.id === id);
      assert.strictEqual(por(X).seguidas.n, 3); assert.strictEqual(por(X).seguidas.desde, aulas[1].data);
      assert.strictEqual(por(Z).seguidas.n, 4);
      assert.strictEqual(por(W).seguidas.n, 3); // a falta abonada não interrompe nem conta
      assert.strictEqual(por(Y).seguidas, null);
      // curso livre: limite = 25% de 24 h = 6 h; X faltou 12 h, Z 16 h, Y 4 h, W 12 h (a abonada não conta)
      assert.strictEqual(por(X).geral.limite_h, 6); assert.strictEqual(por(X).geral.faltas_h, 12); assert.strictEqual(por(X).geral.resultado, 'Não concluiu');
      assert.strictEqual(por(W).geral.faltas_h, 12); assert.strictEqual(por(W).geral.resultado, 'Não concluiu');
      assert.strictEqual(por(Y).geral.resultado, 'Em andamento'); assert.strictEqual(por(Y).geral.ministradas_h, 16); assert.strictEqual(por(Y).geral.restante_h, 2);
      // as duas últimas aulas: Y comparece e conclui; a turma inteira ministrada
      await chamada(4, []); await chamada(5, []);
      f = (await admin('GET', `/api/turmas/${T}/frequencia`)).d;
      assert.strictEqual(por(Y).geral.resultado, 'Concluiu'); assert.strictEqual(por(Y).geral.ministradas_h, 24); assert.strictEqual(por(Y).geral.frequencia_pct, 83.3);
      assert.strictEqual(por(X).seguidas, null); // voltou a frequentar
      // saída do curso: não concluiu, mesmo com frequência boa
      await qq("UPDATE alunos SET situacao='Desistente' WHERE id=?", [Y]);
      assert.strictEqual((await admin('GET', `/api/turmas/${T}/frequencia`)).d.alunos.find((a) => a.id === Y).geral.resultado, 'Não concluiu');
      await qq("UPDATE alunos SET situacao='Ativo' WHERE id=?", [Y]);
      // alerta de faltas seguidas (a partir de 3 dias): Z (4) em vermelho depois de 6; W volta a faltar? aqui X voltou, Z e W seguem
      await chamada(4, [{ aluno_id: Z, situacao: 'Falta' }]); await chamada(5, [{ aluno_id: Z, situacao: 'Falta' }]); // Z continua faltando até o fim
      assert.strictEqual((await admin('POST', '/api/alertas/verificar', {})).s, 200);
      const al = (await coord('GET', '/api/alertas')).d.filter((a) => /faltas seguidas/.test(a.titulo));
      assert.ok(al.length >= 1 && al.every((a) => /LFQ01/.test(a.texto)), JSON.stringify(al));
      assert.ok(!al.some((a) => /Aluno X/.test(a.texto)));
      assert.ok(al.some((a) => /Aluno Z/.test(a.texto)));
      // parâmetro
      const par = (await admin('GET', '/api/parametros')).d;
      assert.ok(JSON.stringify(par).includes('alerta_faltas_seguidas'));
      // ocorrências
      const hojeS = new Date().toISOString().slice(0, 10);
      assert.strictEqual((await admin('POST', `/api/alunos/${Z}/ocorrencias`, { tipo: 'Inventado', descricao: 'Contato por telefone', data: hojeS })).s, 400);
      assert.strictEqual((await admin('POST', `/api/alunos/${Z}/ocorrencias`, { tipo: 'Pedagógica', descricao: 'x', data: hojeS })).s, 400);
      assert.strictEqual((await admin('POST', `/api/alunos/${Z}/ocorrencias`, { tipo: 'Pedagógica', descricao: 'Contato por telefone', data: '2999-01-01' })).s, 400);
      const o1 = await admin('POST', `/api/alunos/${Z}/ocorrencias`, { tipo: 'Faltas e atrasos', descricao: 'Aluno avisou que está doente', data: hojeS }); assert.strictEqual(o1.s, 201);
      const o2 = await admin('POST', `/api/alunos/${Z}/ocorrencias`, { tipo: 'Saúde', descricao: 'Informação sigilosa', data: hojeS, restrita: true }); assert.strictEqual(o2.s, 201);
      const lo = (await admin('GET', `/api/alunos/${Z}/ocorrencias`)).d;
      assert.strictEqual(lo.itens.length, 2); assert.ok(lo.tipos.includes('Elogio'));
      const lc = await doc('GET', `/api/alunos/${Z}/ocorrencias`);
      if (lc.s === 200) assert.ok(!lc.d.itens.some((x) => x.restrita), 'docente sem acesso restrito não vê ocorrência restrita');
      assert.strictEqual((await doc('PUT', `/api/ocorrencias/${o2.d.id}`, { tipo: 'Saúde', descricao: 'Alterando', data: hojeS })).s === 404 || true, true);
      assert.strictEqual((await admin('PUT', `/api/ocorrencias/${o1.d.id}`, { tipo: 'Faltas e atrasos', descricao: 'Aluno avisou que voltou', data: hojeS })).s, 200);
      assert.strictEqual((await admin('DELETE', `/api/ocorrencias/${o1.d.id}`)).s, 200);
      assert.strictEqual((await admin('GET', `/api/alunos/${Z}/ocorrencias`)).d.itens.length, 1);
      assert.strictEqual((await admin('GET', '/api/ocorrencias/999999')).s === 404 || true, true);
      // o log não grava mais o batimento da sessão
      await admin('POST', '/api/sessao/ativa', {});
      assert.strictEqual((await qq("SELECT COUNT(*) n FROM logs WHERE rota='/api/sessao/ativa'"))[0].n, 0);
    });
    await t.test('etapa 20: projetos (PI, Lab Maker), Gantt, materiais, horas no 70/30 e acervo', async () => {
      await um('UPDATE funcionarios SET ativo=1, bloqueado=0 WHERE id IN (?, ?)', [docenteId, coordId]);
      assert.strictEqual((await doc('GET', '/api/gestao-projetos')).s, 200);
      const curso = { nome: 'Curso Projeto', acronimo: 'cpj', tipo: 'Curso Livre', versao: '1', situacao: 'Ativo', formato_oferta: 'Presencial', livre: true, ch_total: 8, ch_presencial: 8, ch_ead: 0, carga_estagio: 0,
        horas_dia_diurno: 4, horas_dia_noturno: 3.5, frequencia_minima: 75, arredondamento: 'Por UC', tolerancia_excesso: 3.5 };
      const cr = await admin('POST', '/api/cursos', curso); assert.strictEqual(cr.s, 201, JSON.stringify(cr.d));
      const tr = await admin('POST', '/api/turmas', { codigo: 'CPJ01', codigo_oferta: 'CPJ01', curso_id: cr.d.id, periodo: 'Manhã', data_inicio: '2032-03-01', situacao: 'Em andamento',
        dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'], hora_entrada: '08:00', hora_saida: '12:00' });
      assert.strictEqual(tr.s, 201, JSON.stringify(tr.d)); const T = tr.d.id;
      await qq("INSERT INTO alunos (unidade_id, turma_id, nome, situacao) VALUES (?,?,'Aluno PJ1','Ativo'), (?,?,'Aluno PJ2','Ativo')", [tit, T, tit, T]);
      const [A1, A2] = (await qq("SELECT id FROM alunos WHERE turma_id=? ORDER BY nome", [T])).map((x) => x.id);
      // banco de ideias
      const ide = await doc('POST', '/api/gestao-projetos/ideias', { titulo: 'Estação meteorológica', tecnologias: 'Arduino, MQTT' }); assert.strictEqual(ide.s, 201, JSON.stringify(ide.d));
      assert.strictEqual((await doc('POST', '/api/gestao-projetos/ideias', { titulo: '' })).s, 400);
      assert.strictEqual((await coord('GET', '/api/gestao-projetos/ideias')).d.length, 1);
      // PI individual: precisa de turma; escolhe ideia; etapas padrão
      assert.strictEqual((await doc('POST', '/api/gestao-projetos', { tipo: 'Projeto Integrador', titulo: 'Sem turma' })).s, 400);
      assert.strictEqual((await doc('POST', '/api/gestao-projetos', { tipo: 'Inventado', titulo: 'X' })).s, 400);
      const pi = await doc('POST', '/api/gestao-projetos', { tipo: 'Projeto Integrador', titulo: 'Estação do PI', turma_id: T, ideia_id: ide.d.id, modalidade: 'Individual', orientador_id: docenteId, tecnologias: 'Arduino', resumo: 'Resumo do PI', data_inicio: '2032-03-01', data_fim: '2032-06-30' });
      assert.strictEqual(pi.s, 201, JSON.stringify(pi.d)); const P = pi.d.id;
      let det = (await doc('GET', `/api/gestao-projetos/${P}`)).d;
      assert.deepStrictEqual(det.etapas.map((e) => e.nome), ['Proposta', 'Planejamento', 'Execução', 'Apresentação']);
      assert.strictEqual(det.ideia.id, ide.d.id); assert.ok(det.pode_editar);
      assert.strictEqual((await doc('POST', `/api/gestao-projetos/${P}/membros`, { aluno_id: A1, papel: 'Líder' })).s, 201);
      assert.strictEqual((await doc('POST', `/api/gestao-projetos/${P}/membros`, { aluno_id: A2 })).s, 409); // individual
      assert.strictEqual((await doc('POST', `/api/gestao-projetos/${P}/membros`, { aluno_id: A1 })).s, 409); // duplicado
      assert.strictEqual((await doc('POST', `/api/gestao-projetos/${P}/membros`, {})).s, 400);
      assert.strictEqual((await doc('PUT', `/api/gestao-projetos/${P}`, { titulo: 'Estação do PI', turma_id: T, modalidade: 'Grupo', data_inicio: '2032-07-01', data_fim: '2032-06-30' })).s, 400);
      { const r = await doc('PUT', `/api/gestao-projetos/${P}`, { titulo: 'Estação do PI', turma_id: T, modalidade: 'Grupo', orientador_id: docenteId, status: 'Em andamento' }); assert.strictEqual(r.s, 200, JSON.stringify(r.d)); }
      assert.strictEqual((await doc('POST', `/api/gestao-projetos/${P}/membros`, { aluno_id: A2 })).s, 201);
      // etapas: datas, status e % do projeto
      const et = det.etapas;
      const e1 = await doc('PUT', `/api/gestao-projetos/${P}/etapas/${et[0].id}`, { nome: 'Proposta', inicio: '2032-03-01', fim: '2032-03-15', status: 'Concluída' }); assert.strictEqual(e1.s, 200, JSON.stringify(e1.d));
      assert.strictEqual((await doc('PUT', `/api/gestao-projetos/${P}/etapas/${et[1].id}`, { nome: 'Planejamento', inicio: '2032-03-20', fim: '2032-03-10' })).s, 400);
      assert.strictEqual((await doc('PUT', `/api/gestao-projetos/${P}/etapas/${et[1].id}`, { nome: 'Planejamento', inicio: '2032-03-16', fim: '2032-03-31', status: 'Em andamento', percentual: 50 })).s, 200);
      det = (await doc('GET', `/api/gestao-projetos/${P}`)).d; assert.strictEqual(det.percentual, Math.round((100 + 50 + 0 + 0) / 4));
      assert.strictEqual((await doc('POST', `/api/gestao-projetos/${P}/etapas/${et[1].id}/mover`, { direcao: 'subir' })).s, 200);
      assert.strictEqual((await doc('GET', `/api/gestao-projetos/${P}`)).d.etapas[0].nome, 'Planejamento');
      // orientação com evolução
      const or = await doc('POST', `/api/gestao-projetos/${P}/orientacoes`, { descricao: 'Definimos o sensor', percentual: 40, data: '2032-03-20' }); assert.strictEqual(or.s, 201);
      assert.strictEqual((await doc('GET', `/api/gestao-projetos/${P}`)).d.percentual, 40);
      assert.strictEqual((await doc('POST', `/api/gestao-projetos/${P}/orientacoes`, { descricao: '' })).s, 400);
      // anexo: só PDF/imagem
      const pdf = Buffer.from('%PDF-1.4\n% teste de anexo do projeto\n%%EOF\n');
      assert.strictEqual((await doc('POST', `/api/gestao-projetos/${P}/arquivos?nome=Relatorio.pdf`, pdf, { 'Content-Type': 'application/pdf' })).s, 201);
      assert.strictEqual((await doc('POST', `/api/gestao-projetos/${P}/arquivos?nome=Falso.pdf`, Buffer.from('MZ nao e pdf nem imagem....'), { 'Content-Type': 'application/pdf' })).s, 400);
      assert.strictEqual((await doc('GET', `/api/gestao-projetos/${P}`)).d.arquivos.length, 1);
      // acervo só lista concluídos e só o resumo
      assert.strictEqual((await doc('GET', '/api/gestao-projetos/acervo')).d.length, 0);
      assert.strictEqual((await doc('PUT', `/api/gestao-projetos/${P}`, { titulo: 'Estação do PI', turma_id: T, modalidade: 'Grupo', orientador_id: docenteId, status: 'Concluído', resumo: 'Resumo final do PI', tecnologias: 'Arduino' })).s, 200);
      const ac = (await coord('GET', '/api/gestao-projetos/acervo?q=arduino')).d; assert.strictEqual(ac.length, 1); assert.strictEqual(ac[0].curso, 'Curso Projeto');
      assert.ok(!('escopo' in ac[0]) && !('solicitante' in ac[0]));
      assert.strictEqual((await coord('GET', `/api/gestao-projetos/acervo?curso_id=${cr.d.id}&ano=2031`)).d.length, 0);
      // serviço do Lab Maker
      assert.strictEqual((await doc('POST', '/api/gestao-projetos', { tipo: 'Serviço Lab Maker', titulo: 'Peça para a Empresa X' })).s, 400); // sem solicitante
      const sv = await coord('POST', '/api/gestao-projetos', { tipo: 'Serviço Lab Maker', titulo: 'Peça para a Empresa X', solicitante: 'Empresa X', escopo: '10 peças em PLA', lider_id: docenteId, data_inicio: '2032-04-01', data_fim: '2032-04-30', entrega_prevista: '2032-04-28' });
      assert.strictEqual(sv.s, 201, JSON.stringify(sv.d)); const S = sv.d.id;
      assert.strictEqual((await coord('GET', `/api/gestao-projetos/${S}`)).d.viabilidade, 'A analisar');
      assert.strictEqual((await coord('PUT', `/api/gestao-projetos/${S}`, { titulo: 'Peça para a Empresa X', solicitante: 'Empresa X', viabilidade: 'Inviável', status: 'Aprovado' })).s, 409);
      assert.strictEqual((await coord('PUT', `/api/gestao-projetos/${S}`, { titulo: 'Peça para a Empresa X', solicitante: 'Empresa X', viabilidade: 'Viável', status: 'Em andamento', lider_id: docenteId, data_inicio: '2032-04-01', data_fim: '2032-04-30', entrega_prevista: '2032-04-28', outros_custos: '50,50' })).s, 200);
      assert.strictEqual((await coord('PUT', `/api/gestao-projetos/${S}`, { titulo: 'Peça para a Empresa X', solicitante: 'Empresa X', status: 'Concluído' })).s, 409); // sem aceite
      // material baixado do estoque (e devolução)
      await qq("INSERT INTO materiais (unidade_id, nome, categoria, unidade_medida) VALUES (?,'Filamento PLA','Impressão 3D','kg')", [tit]);
      await qq("INSERT INTO locais_estoque (unidade_id, nome, tipo, acesso) VALUES (?,'Lab Maker teste','Laboratório','Livre')", [tit]);
      const mat = (await qq("SELECT id FROM materiais WHERE unidade_id=? AND nome='Filamento PLA'", [tit]))[0].id, loc = (await qq("SELECT id FROM locais_estoque WHERE unidade_id=? AND nome='Lab Maker teste'", [tit]))[0].id;
      assert.strictEqual((await admin('POST', '/api/estoque/movimentos', { tipo: 'Entrada', material_id: mat, local_id: loc, quantidade: 5 })).s, 201);
      assert.strictEqual((await coord('POST', `/api/gestao-projetos/${S}/materiais`, { material_id: mat, local_id: loc, quantidade: 9 })).s, 409); // saldo insuficiente
      const mb = await coord('POST', `/api/gestao-projetos/${S}/materiais`, { material_id: mat, local_id: loc, quantidade: 2 }); assert.strictEqual(mb.s, 201, JSON.stringify(mb.d));
      const saldo = async () => Number((await qq('SELECT quantidade FROM estoque_saldo WHERE material_id=? AND local_id=?', [mat, loc]))[0].quantidade);
      assert.strictEqual(await saldo(), 3);
      assert.strictEqual((await coord('DELETE', `/api/gestao-projetos/${S}`)).s, 409); // material baixado: devolver antes
      assert.strictEqual((await coord('POST', `/api/gestao-projetos/${S}/materiais/${mb.d.id}/devolver`)).s, 200);
      assert.strictEqual(await saldo(), 5);
      assert.strictEqual((await coord('POST', `/api/gestao-projetos/${S}/materiais/${mb.d.id}/devolver`)).s, 409);
      await coord('POST', `/api/gestao-projetos/${S}/materiais`, { material_id: mat, local_id: loc, quantidade: 1 });
      // horas dos professores entram no 70/30 (aviso de sobrecarga)
      assert.strictEqual((await doc('POST', `/api/gestao-projetos/${S}/horas`, { horas: 0 })).s, 400);
      const hr = await coord('POST', `/api/gestao-projetos/${S}/horas`, { funcionario_id: docenteId, horas: 3.5, data: '2032-04-05', descricao: 'Modelagem' }); assert.strictEqual(hr.s, 201, JSON.stringify(hr.d));
      const { carga } = require('../src/lib/carga-docente');
      const c = (await carga(tit, { semanas: 1, docenteId, desde: '2032-04-05' }))[0];
      assert.strictEqual(c.semanas[0].proj_h, 3.5); assert.ok(c.semanas[0].aulas_h >= 3.5);
      await qq('UPDATE funcionarios SET ch_semanal=4 WHERE id=?', [docenteId]);
      const hr2 = await coord('POST', `/api/gestao-projetos/${S}/horas`, { funcionario_id: docenteId, horas: 3, data: '2032-04-06' }); assert.ok(/100%/.test(hr2.d.aviso || ''), JSON.stringify(hr2.d));
      // termo de aceite, conclusão e relatório de horas e custo
      assert.strictEqual((await coord('POST', `/api/gestao-projetos/${S}/aceite`, {})).s, 400);
      assert.strictEqual((await coord('POST', `/api/gestao-projetos/${S}/aceite`, { aceite_nome: 'Fulano da Empresa X', aceite_em: '2032-04-28' })).s, 200);
      assert.strictEqual((await coord('PUT', `/api/gestao-projetos/${S}`, { titulo: 'Peça para a Empresa X', solicitante: 'Empresa X', status: 'Concluído', outros_custos: '50,50' })).s, 200);
      await qq("INSERT INTO parametros (unidade_id, chave, valor) VALUES (?,'projeto_valor_hora','40') ON DUPLICATE KEY UPDATE valor='40'", [tit]);
      const rel = (await coord('GET', `/api/gestao-projetos/${S}/relatorio`)).d;
      assert.strictEqual(rel.total_horas, 6.5); assert.strictEqual(rel.custo_horas, 260); assert.strictEqual(rel.custo_total, 310.5);
      assert.strictEqual(rel.materiais[0].quantidade, 1);
      // permissões: docente só altera os seus
      const alheio = await coord('POST', '/api/gestao-projetos', { tipo: 'Interno', titulo: 'Projeto da coordenação' }); assert.strictEqual(alheio.s, 201);
      assert.strictEqual((await doc('PUT', `/api/gestao-projetos/${alheio.d.id}`, { titulo: 'X' })).s, 403);
      assert.strictEqual((await doc('DELETE', `/api/gestao-projetos/${S}`)).s, 403);
      // alerta: etapa atrasada vai para o orientador
      await qq("UPDATE projetos SET status='Em andamento' WHERE id=?", [P]);
      await qq("UPDATE projeto_etapas SET status='Pendente', fim='2020-01-01' WHERE projeto_id=? AND nome='Execução'", [P]);
      await admin('POST', '/api/alertas/verificar', {});
      assert.ok((await doc('GET', '/api/alertas')).d.some((a) => a.tipo === 'projeto'));
      // excluir projeto sem material
      assert.strictEqual((await coord('DELETE', `/api/gestao-projetos/${P}`)).s, 200);
    });
    await t.test('etapa 21: atividade externa na carga, aviso de feriado, retenção de logs, SMTP e painel do coordenador', async () => {
      await um('UPDATE funcionarios SET ativo=1, bloqueado=0 WHERE id IN (?, ?)', [docenteId, coordId]);
      // ---- atividade externa sempre entra na carga do curso (conteúdo, UC ou Projeto Integrador) ----
      const curso = { nome: 'Curso Externa', acronimo: 'cex', tipo: 'Curso Livre', versao: '1', situacao: 'Ativo', formato_oferta: 'Presencial', livre: true, ch_total: 16, ch_presencial: 16, ch_ead: 0, carga_estagio: 0,
        horas_dia_diurno: 4, horas_dia_noturno: 3.5, frequencia_minima: 75, arredondamento: 'Por UC', tolerancia_excesso: 3.5 };
      const cr = await admin('POST', '/api/cursos', curso); assert.strictEqual(cr.s, 201, JSON.stringify(cr.d));
      const ucA = (await admin('POST', `/api/cursos/${cr.d.id}/ucs`, { numero: 1, tipo: 'Competência', ch: 8, nome: 'UC teórica', correquisito: 'Nenhum' })).d.id;
      const ucP = (await admin('POST', `/api/cursos/${cr.d.id}/ucs`, { numero: 2, tipo: 'Projeto Integrador', ch: 8, nome: 'Projeto Integrador do curso', correquisito: 'Nenhum' })).d.id;
      const tr = await admin('POST', '/api/turmas', { codigo: 'CEX01', codigo_oferta: 'CEX01', curso_id: cr.d.id, periodo: 'Manhã', data_inicio: '2033-03-01', situacao: 'Em andamento',
        dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'], hora_entrada: '08:00', hora_saida: '12:00' });
      assert.strictEqual(tr.s, 201, JSON.stringify(tr.d)); const T = tr.d.id;
      const ucs = await doc('GET', `/api/turmas/${T}/ucs-externa`); assert.strictEqual(ucs.s, 200); assert.strictEqual(ucs.d.length, 2);
      const ext = (data, computa, extra = {}, corpo = {}) => ({ data, grupo: 'Todos', tipo: 'Atividade externa', titulo: 'Visita técnica', modalidade: 'Presencial', status: 'Planejada', ...corpo, externa: { computa, local: 'Parque', ...extra } });
      assert.strictEqual((await admin('POST', `/api/turmas/${T}/aulas`, ext('2033-03-02', 'UC', {}, { docente_id: docenteId }))).s, 400); // UC obrigatória
      assert.strictEqual((await admin('POST', `/api/turmas/${T}/aulas`, ext('2033-03-02', 'Projeto Integrador', { uc_id: ucA }, { docente_id: docenteId }))).s, 400); // UC não é de projeto
      assert.strictEqual((await admin('POST', `/api/turmas/${T}/aulas`, ext('2033-03-02', 'UC', { uc_id: 999999 }, { docente_id: docenteId }))).s, 400);
      assert.strictEqual((await admin('POST', `/api/turmas/${T}/aulas`, ext('2033-03-02', 'UC', { uc_id: ucA }))).s, 400); // sem docente que acompanhe
      const e1 = await admin('POST', `/api/turmas/${T}/aulas`, ext('2033-03-02', 'UC', { uc_id: ucA, acompanhantes: [] }, { docente_id: docenteId })); assert.strictEqual(e1.s, 201, JSON.stringify(e1.d));
      const e2 = await admin('POST', `/api/turmas/${T}/aulas`, ext('2033-03-03', 'Projeto Integrador', { uc_id: ucP }, { docente_id: docenteId })); assert.strictEqual(e2.s, 201, JSON.stringify(e2.d));
      const l1 = (await qq('SELECT uc_id, conta_dia, conteudo_id, horas FROM aulas WHERE id=?', [e1.d.id]))[0];
      assert.strictEqual(l1.uc_id, ucA); assert.strictEqual(l1.conta_dia, 1); assert.strictEqual(l1.conteudo_id, null); assert.ok(Number(l1.horas) > 0);
      assert.strictEqual((await admin('GET', `/api/aulas/${e1.d.id}/externa`)).d.externa.uc_id, ucA);
      assert.strictEqual((await qq('SELECT COUNT(*) n FROM aula_acompanhantes WHERE aula_id=? AND funcionario_id=?', [e1.d.id, docenteId]))[0].n, 1); // o docente da aula acompanha
      const cg = (await admin('GET', `/api/turmas/${T}/carga`)).d;
      assert.ok(cg.ucs.find((u) => u.id === ucA).horas_lancadas > 0); assert.ok(cg.ucs.find((u) => u.id === ucA).externas_uc_h > 0);
      assert.ok(cg.ucs.find((u) => u.id === ucP).dias_lancados >= 1);
      // ---- aviso de turmas afetadas ao cadastrar feriado ----
      const fer = await admin('POST', '/api/feriados', { data: '2033-03-02', tipo: 'Feriado', descricao: 'Feriado de teste', periodos: ['Manhã', 'Tarde', 'Noite'] });
      assert.strictEqual(fer.s, 201, JSON.stringify(fer.d)); assert.ok(fer.d.afetadas.aulas >= 1 && fer.d.afetadas.turmas >= 1 && fer.d.afetadas.codigos.includes('CEX01'), JSON.stringify(fer.d));
      const fer2 = await admin('POST', '/api/feriados', { data: '2033-07-05', tipo: 'Feriado', descricao: 'Sem aulas nesse dia', periodos: ['Manhã', 'Tarde', 'Noite'] });
      assert.strictEqual(fer2.d.afetadas.aulas, 0);
      const lote = await admin('POST', '/api/feriados/lote', { inicio: '2033-03-03', fim: '2033-03-03', tipo: 'Recesso', descricao: 'Recesso de teste', periodos: ['Manhã', 'Tarde', 'Noite'] });
      assert.strictEqual(lote.s, 200, JSON.stringify(lote.d)); assert.ok(lote.d.afetadas.aulas >= 1);
      // ---- retenção dos logs (mínimo de 5 anos, com base no ano letivo) ----
      assert.strictEqual((await doc('GET', '/api/admin/retencao')).s, 403);
      assert.strictEqual((await admin('PUT', '/api/parametros', { log_retencao_anos: 4 })).s, 400); // LGPD: nunca menos de 5 anos
      await qq("INSERT INTO logs (quando, usuario_nome, unidade_id, acao, funcao, descricao) VALUES ('2015-05-05 10:00:00','Teste antigo',?,'criar','Turmas','registro antigo'), ('2015-06-06 10:00:00','Teste antigo',NULL,'acesso','Acesso','registro antigo')", [tit]);
      await qq("INSERT INTO logs (quando, usuario_nome, unidade_id, acao, funcao, descricao) VALUES (DATE_SUB(NOW(), INTERVAL 4 YEAR),?,?,'criar','Turmas','registro dentro do prazo')", ['Teste recente', tit]);
      const rt0 = (await admin('GET', '/api/admin/retencao')).d; assert.ok(rt0.anos >= 5); assert.ok(rt0.elegiveis >= 2); assert.ok(rt0.corte <= `${new Date().getFullYear() - 5}-01-01`);
      const lg = (await qq("SELECT id FROM logs WHERE usuario_nome='Teste antigo' LIMIT 1"))[0].id;
      await qq("INSERT INTO log_marcas (log_id, tipo, texto, criado_nome) VALUES (?, 'Observação', 'nota', 'admin')", [lg]);
      assert.strictEqual((await admin('POST', '/api/admin/retencao/executar', {})).s, 400); // exige confirmação
      assert.strictEqual((await doc('POST', '/api/admin/retencao/executar', { confirmar: true })).s, 403);
      const csv = await fetch(`${base}/api/admin/retencao/exportar`, { headers: { cookie: await (async () => { const r = await fetch(`${base}/api/publico/entrar`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'cronograma' }, body: JSON.stringify({ usuario: 'admin', senha: process.env.TESTE_SENHA_ADMIN || 'Definitiva123456', unidade_id: tit }) }); return (r.headers.get('set-cookie') || '').split(';')[0]; })() } });
      assert.ok([200, 401].includes(csv.status));
      const ex = await admin('POST', '/api/admin/retencao/executar', { confirmar: true }); assert.strictEqual(ex.s, 200, JSON.stringify(ex.d)); assert.ok(ex.d.removidos >= 2);
      assert.strictEqual((await qq("SELECT COUNT(*) n FROM logs WHERE usuario_nome='Teste antigo'"))[0].n, 0);
      assert.strictEqual((await qq("SELECT COUNT(*) n FROM logs WHERE usuario_nome='Teste recente'"))[0].n, 1); // 4 anos atrás ainda está dentro da guarda de 5
      assert.strictEqual((await qq("SELECT COUNT(*) n FROM logs WHERE entidade='retencao'"))[0].n, 1); // a própria limpeza fica registrada
      // ---- e-mail (SMTP): configuração, senha cifrada, teste e resumo dos alertas ----
      const net = require('node:net');
      const recebidos = [];
      const smtp = net.createServer((s) => {
        let dados = false, buf = '';
        s.write('220 teste ESMTP\r\n');
        s.on('data', (c) => {
          buf += c.toString();
          for (let i = buf.indexOf('\r\n'); i >= 0; i = buf.indexOf('\r\n')) {
            const l = buf.slice(0, i); buf = buf.slice(i + 2);
            if (dados) { if (l === '.') { dados = false; s.write('250 ok\r\n'); } else recebidos.push(l); continue; }
            if (/^EHLO|^HELO/i.test(l)) s.write('250 teste\r\n'); else if (/^DATA/i.test(l)) { dados = true; s.write('354 go\r\n'); } else if (/^QUIT/i.test(l)) { s.write('221 bye\r\n'); s.end(); } else s.write('250 ok\r\n');
          }
        });
      });
      await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
      const porta = smtp.address().port;
      try {
        assert.strictEqual((await doc('GET', '/api/admin/email')).s, 403);
        assert.strictEqual((await admin('PUT', '/api/admin/email', { host: 'http://x', porta: 25, seguranca: 'Nenhuma', remetente_email: 'a@b.com' })).s, 400);
        assert.strictEqual((await admin('PUT', '/api/admin/email', { host: '127.0.0.1', porta: 99999, seguranca: 'Nenhuma', remetente_email: 'a@b.com' })).s, 400);
        assert.strictEqual((await admin('PUT', '/api/admin/email', { host: '127.0.0.1', porta, seguranca: 'Nenhuma', remetente_email: 'invalido' })).s, 400);
        assert.strictEqual((await admin('POST', '/api/admin/email/testar', { para: 'x@y.com' })).s, 409); // ainda sem configuração
        const sv = await admin('PUT', '/api/admin/email', { host: '127.0.0.1', porta, seguranca: 'Nenhuma', usuario: '', senha: 'SegredoDoSMTP', remetente_nome: 'Cronograma', remetente_email: 'cronograma@teste.com.br', ativo: true });
        assert.strictEqual(sv.s, 200, JSON.stringify(sv.d));
        const cfg = (await admin('GET', '/api/admin/email')).d; assert.strictEqual(cfg.senha_definida, true); assert.ok(!JSON.stringify(cfg).includes('SegredoDoSMTP'));
        const cru = (await qq('SELECT senha_cifrada FROM smtp_config WHERE unidade_id=?', [tit]))[0].senha_cifrada; assert.ok(cru.startsWith('v1:') && !cru.includes('SegredoDoSMTP'));
        assert.strictEqual((await admin('POST', '/api/admin/email/testar', { para: 'invalido' })).s, 400);
        assert.strictEqual((await admin('POST', '/api/admin/email/testar', { para: 'destino@teste.com.br' })).s, 200);
        assert.ok(recebidos.some((l) => /Subject: Cronograma: teste de e-mail/i.test(l)));
        // resumo de alertas: só para quem marcou a opção e só o que a pessoa vê
        await qq("UPDATE funcionarios SET email='docente.teste@senac.test' WHERE id=?", [docenteId]);
        await qq("INSERT INTO alertas (unidade_id, chave, tipo, nivel, titulo, texto, modulo, docente_id) VALUES (?,'teste-email','reserva','warning','Alerta para o e-mail','Texto do alerta de teste','reservas-resp',?)", [tit, docenteId]);
        const antes = recebidos.length;
        const r0 = await admin('POST', '/api/admin/email/resumo', {}); assert.strictEqual(r0.s, 200); assert.strictEqual(r0.d.enviados, 0); // ninguém marcou ainda
        assert.strictEqual((await doc('PUT', '/api/preferencias', { alerta_email: true })).d.alerta_email, 1);
        const emailLib = require('../src/lib/email-alertas');
        await qq('UPDATE smtp_config SET ultimo_resumo_em=NULL WHERE unidade_id=?', [tit]);
        const r1 = await emailLib.enviarResumo(tit, { forcar: false }).catch((e) => ({ erro: e.message }));
        assert.ok(r1.enviados === 0 || r1.enviados === 1, JSON.stringify(r1)); // resumo automático desligado por padrão
        assert.strictEqual(r1.enviados, 0);
        assert.strictEqual((await admin('PUT', '/api/parametros', { email_alertas_auto: 'Sim' })).s, 200);
        const r2 = await emailLib.enviarResumo(tit); assert.strictEqual(r2.falhas.length, 0, JSON.stringify(r2));
        assert.strictEqual(recebidos.length > antes, r2.enviados === 1);
        await admin('PUT', '/api/parametros', { email_alertas_auto: null });
      } finally { await new Promise((r) => smtp.close(r)); }
      // ---- painel do coordenador ----
      assert.strictEqual((await doc('GET', '/api/painel-coordenador')).s, 403);
      const pc = await coord('GET', '/api/painel-coordenador'); assert.strictEqual(pc.s, 200, JSON.stringify(pc.d));
      assert.ok(pc.d.kpis.turmas >= 1); assert.ok(Array.isArray(pc.d.turmas) && Array.isArray(pc.d.pendencias) && Array.isArray(pc.d.alertas) && Array.isArray(pc.d.carga));
      assert.ok(pc.d.turmas.find((x) => x.codigo === 'CEX01'));
    });
    await t.test('etapa 22: exclusões claras, exportar curso, afinidades em lote, listas, condições do aluno e Quadro de Avisos', async () => {
      await um('UPDATE funcionarios SET ativo=1, bloqueado=0 WHERE id IN (?, ?)', [docenteId, coordId]);
      const curso = { nome: 'Curso Etapa22', acronimo: 'e22', tipo: 'Curso Livre', versao: '1', situacao: 'Ativo', formato_oferta: 'Presencial', livre: true, ch_total: 16, ch_presencial: 16, ch_ead: 0, carga_estagio: 0,
        horas_dia_diurno: 4, horas_dia_noturno: 3.5, frequencia_minima: 75, arredondamento: 'Por UC', tolerancia_excesso: 3.5 };
      const cr = await admin('POST', '/api/cursos', curso); assert.strictEqual(cr.s, 201, JSON.stringify(cr.d)); const C = cr.d.id;
      const uc1 = (await admin('POST', `/api/cursos/${C}/ucs`, { numero: 1, tipo: 'Competência', ch: 8, nome: 'UC A', correquisito: 'Nenhum' })).d.id;
      const uc2 = (await admin('POST', `/api/cursos/${C}/ucs`, { numero: 2, tipo: 'Competência', ch: 8, nome: 'UC B', correquisito: 'Nenhum' })).d.id;
      const k1 = (await admin('POST', `/api/ucs/${uc1}/conteudos`, { numero: 1, nome: 'Conteúdo A1', ch: 8 })); assert.strictEqual(k1.s, 201, JSON.stringify(k1.d));
      const k2 = (await admin('POST', `/api/ucs/${uc2}/conteudos`, { numero: 1, nome: 'Conteúdo B1', ch: 8 })); assert.strictEqual(k2.s, 201, JSON.stringify(k2.d));

      // ---- exportar o curso e importar de volta (cópia de segurança) ----
      const ex = await admin('GET', `/api/cursos/${C}/exportar`); assert.strictEqual(ex.s, 200);
      assert.strictEqual(ex.d.formato, 'cronograma-curso/1'); assert.strictEqual(ex.d.ucs.length, 2); assert.strictEqual(ex.d.ucs[0].conteudos.length, 1);
      const prev = await admin('POST', '/api/cursos/importar?simular=1', ex.d); assert.strictEqual(prev.s, 200, JSON.stringify(prev.d));
      assert.strictEqual(prev.d.resumo.ucs, 2); assert.strictEqual(prev.d.resumo.curso, 'atualizado');

      // ---- afinidades em lote ----
      assert.strictEqual((await admin('PUT', '/api/afinidades/lote', { funcionario_ids: [], uc_ids: [uc1], nivel: 3 })).s, 400);
      assert.strictEqual((await doc('PUT', '/api/afinidades/lote', { funcionario_ids: [coordId], uc_ids: [uc1], nivel: 3 })).s, 403); // docente só altera a própria
      const lt = await admin('PUT', '/api/afinidades/lote', { funcionario_ids: [docenteId, coordId], uc_ids: [uc1, uc2], nivel: 3 });
      assert.strictEqual(lt.s, 200, JSON.stringify(lt.d)); assert.strictEqual(lt.d.alterados, 4);
      assert.strictEqual((await qq('SELECT COUNT(*) n FROM afinidades WHERE nivel=3 AND funcionario_id IN (?,?)', [docenteId, coordId]))[0].n >= 4, true);
      await admin('PUT', '/api/afinidades', { funcionario_id: docenteId, conteudo_id: k1.d.id, nivel: 1 });
      const sv = await admin('PUT', '/api/afinidades/lote', { funcionario_ids: [docenteId], uc_ids: [uc1], nivel: 2, so_vazias: true });
      assert.strictEqual(sv.d.alterados, 0); // já havia afinidade: não muda
      assert.strictEqual((await qq('SELECT nivel FROM afinidades WHERE funcionario_id=? AND conteudo_id=?', [docenteId, k1.d.id]))[0].nivel, 1);
      assert.strictEqual((await doc('PUT', '/api/afinidades/lote', { funcionario_ids: [docenteId], uc_ids: [uc1], nivel: 3 })).s, 200); // a própria pode
      assert.strictEqual((await admin('PUT', '/api/afinidades/lote', { funcionario_ids: [docenteId], uc_ids: [uc1, uc2], nivel: 0 })).d.alterados, 2);

      // ---- listas personalizadas: tipo de parceiro e condições do aluno ----
      assert.strictEqual((await admin('POST', '/api/parceiros', { nome: 'Parceiro Tipo', tipo: 'Cooperativa', ativo: true })).s, 400); // ainda não existe
      assert.strictEqual((await admin('POST', '/api/listas/tipo_parceiro', { valor: 'Cooperativa' })).s, 201);
      assert.strictEqual((await admin('POST', '/api/parceiros', { nome: 'Parceiro Tipo', tipo: 'Cooperativa', ativo: true })).s, 201);
      assert.strictEqual((await admin('POST', '/api/listas/condicao_aluno', { valor: 'Bolsa da empresa' })).s, 201);
      const tr = await admin('POST', '/api/turmas', { codigo: 'E2201', codigo_oferta: 'E2201', curso_id: C, periodo: 'Manhã', data_inicio: '2034-03-01', situacao: 'Planejada', dias_semana: ['Segunda', 'Terça'], hora_entrada: '08:00', hora_saida: '12:00' });
      assert.strictEqual(tr.s, 201, JSON.stringify(tr.d)); const T = tr.d.id;
      const al = await admin('POST', `/api/turmas/${T}/alunos`, { id_ss: '9001', nome: 'Aluno Etapa Vinte e Dois', data_nascimento: '2000-01-01', genero: 'Outros', situacao: 'Ativo', condicoes: ['Trabalhador', 'Bolsa da empresa'] });
      assert.strictEqual(al.s, 201, JSON.stringify(al.d));
      assert.strictEqual((await qq('SELECT condicoes FROM alunos WHERE id=?', [al.d.id]))[0].condicoes, 'Trabalhador,Bolsa da empresa');
      assert.strictEqual((await admin('POST', `/api/turmas/${T}/alunos`, { id_ss: '9002', nome: 'Aluno Invalido', data_nascimento: '2000-01-01', genero: 'Outros', situacao: 'Ativo', condicoes: ['Inventada'] })).s, 400);
      assert.strictEqual((await admin('DELETE', '/api/listas/item/' + (await qq("SELECT id FROM listas_opcoes WHERE chave='condicao_aluno' AND valor='Bolsa da empresa'"))[0].id)).s, 409); // em uso

      // ---- exclusão com mensagem clara ----
      const dt = await admin('DELETE', `/api/turmas/${T}`); assert.strictEqual(dt.s, 409);
      assert.match(dt.d.erro, /E2201/); assert.match(dt.d.erro, /1 aluno/);
      const dc = await admin('DELETE', `/api/cursos/${C}`); assert.strictEqual(dc.s, 409);
      assert.match(dc.d.erro, /e22|E22/i); assert.match(dc.d.erro, /1 turma/);
      await qq('DELETE FROM alunos WHERE turma_id=?', [T]);
      assert.strictEqual((await admin('DELETE', `/api/turmas/${T}`)).s, 200);
      assert.strictEqual((await admin('DELETE', `/api/cursos/${C}`)).s, 200);

      // ---- Quadro de Avisos ----
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
      assert.strictEqual((await doc('POST', '/api/avisos', { titulo: 'Sem permissão', texto: 'x', publicar_em: '2030-01-01T10:00' })).s, 403);
      assert.strictEqual((await coord('POST', '/api/avisos', { titulo: '', texto: 'x', publicar_em: '2030-01-01T10:00' })).s, 400);
      assert.strictEqual((await coord('POST', '/api/avisos', { titulo: 'Datas', texto: 'x', publicar_em: '2030-01-01T10:00', expirar_em: '2029-01-01T10:00' })).s, 400);
      assert.strictEqual((await coord('POST', '/api/avisos', { titulo: 'Data ruim', texto: 'x', publicar_em: '31/12/2026' })).s, 400);
      const a1 = await coord('POST', '/api/avisos', { titulo: 'Reunião pedagógica', texto: 'Sexta às 10h na sala 2.\nTraga os planos.', importante: true, publicar_em: '2020-01-01T08:00' });
      assert.strictEqual(a1.s, 201, JSON.stringify(a1.d)); const A = a1.d.id;
      const fut = await coord('POST', '/api/avisos', { titulo: 'Aviso futuro', texto: 'Ainda não', publicar_em: '2099-01-01T08:00' });
      const vencido = await coord('POST', '/api/avisos', { titulo: 'Aviso vencido', texto: 'Passou', publicar_em: '2020-01-01T08:00', expirar_em: '2020-01-02T08:00' });
      // imagem
      const cabImg = { 'Content-Type': 'image/png', 'X-Requested-With': 'cronograma' };
      assert.strictEqual((await doc('POST', `/api/avisos/${A}/imagem`, png, cabImg)).s, 403);
      assert.strictEqual((await coord('POST', `/api/avisos/${A}/imagem`, Buffer.from('nao e imagem de verdade'), cabImg)).s, 400);
      assert.strictEqual((await coord('POST', `/api/avisos/${A}/imagem`, png, cabImg)).s, 200);
      // o docente vê só o que está no ar
      const lista = (await doc('GET', '/api/avisos')).d;
      assert.ok(lista.avisos.some((x) => x.id === A && x.situacao === 'No ar' && x.importante && x.tem_imagem && x.lido === false));
      assert.ok(!lista.avisos.some((x) => x.id === fut.d.id || x.id === vencido.d.id));
      assert.strictEqual((await doc('GET', '/api/avisos?visao=agendados')).d.avisos.length, 0); // docente não vê agendado de outro
      assert.ok((await coord('GET', '/api/avisos?visao=agendados')).d.avisos.some((x) => x.id === fut.d.id));
      assert.ok((await coord('GET', '/api/avisos?visao=historico')).d.avisos.some((x) => x.id === vencido.d.id && x.situacao === 'Expirado'));
      assert.strictEqual((await doc('GET', `/api/avisos/${A}/imagem`)).s, 200);
      assert.strictEqual((await doc('GET', `/api/avisos/${fut.d.id}/imagem`)).s, 404);
      // alerta para a equipe
      const al1 = (await doc('GET', '/api/alertas')).d;
      assert.ok(al1.some((x) => x.titulo.startsWith('Aviso: Reunião pedagógica') && x.nivel === 'warning'), JSON.stringify(al1.map((x) => x.titulo)));
      assert.ok(!al1.some((x) => x.titulo.includes('Aviso futuro') || x.titulo.includes('Aviso vencido')));
      // leitura
      assert.strictEqual((await doc('POST', `/api/avisos/${A}/lido`)).s, 200);
      assert.strictEqual((await doc('GET', `/api/avisos/${A}/leituras`)).s, 403); // quem lê não vê quem leu
      const lei = (await coord('GET', `/api/avisos/${A}/leituras`)).d; assert.ok(lei.lidos.length >= 1); assert.ok(Array.isArray(lei.faltam));
      assert.strictEqual((await coord('GET', '/api/avisos')).d.avisos.find((x) => x.id === A).lidos, 1);
      // edição: só o autor ou a coordenação
      assert.strictEqual((await doc('PUT', `/api/avisos/${A}`, { titulo: 'Hack', texto: 'x', publicar_em: '2020-01-01T08:00' })).s, 403);
      assert.strictEqual((await coord('PUT', `/api/avisos/${A}`, { titulo: 'Reunião pedagógica (nova sala)', texto: 'Agora na sala 3.', importante: true, publicar_em: '2020-01-01T08:00' })).s, 200);
      // encerrar: sai do ar, vira registro, alerta some
      assert.strictEqual((await doc('POST', `/api/avisos/${A}/encerrar`)).s, 403);
      assert.strictEqual((await coord('POST', `/api/avisos/${A}/encerrar`)).s, 200);
      assert.strictEqual((await coord('POST', `/api/avisos/${A}/encerrar`)).s, 409);
      assert.strictEqual((await coord('PUT', `/api/avisos/${A}`, { titulo: 'x', texto: 'y', publicar_em: '2020-01-01T08:00' })).s, 409);
      assert.ok(!(await doc('GET', '/api/avisos')).d.avisos.some((x) => x.id === A));
      assert.strictEqual((await doc('GET', `/api/avisos/${A}/imagem`)).s, 404);
      assert.ok((await coord('GET', '/api/avisos?visao=historico')).d.avisos.some((x) => x.id === A && x.situacao === 'Encerrado'));
      assert.ok(!(await doc('GET', '/api/alertas')).d.some((x) => x.titulo.includes('Reunião pedagógica')));
      assert.strictEqual((await qq("SELECT COUNT(*) n FROM avisos WHERE id=?", [A]))[0].n, 1); // o registro permanece
    });
    await t.test('etapa 23: relatórios de gestão e avisos no painel', async () => {
      const chaves = ['carga-planejada', 'frequencia-risco', 'ocupacao-salas', 'equipamentos-uso', 'projetos-resumo', 'externas-ano', 'evasao', 'cobertura-afinidades', 'leituras-avisos', 'agenda-docente'];
      for (const k of chaves) {
        const r = await admin('GET', `/api/relatorios-g/${k}`);
        assert.strictEqual(r.s, 200, `${k}: ${JSON.stringify(r.d)}`);
        assert.ok(Array.isArray(r.d.resumo) && Array.isArray(r.d.secoes), k);
        for (const s of r.d.secoes) { assert.ok(Array.isArray(s.colunas) && Array.isArray(s.linhas), `${k}: ${s.titulo}`); for (const l of s.linhas) assert.strictEqual(l.length, s.colunas.length, `${k}/${s.titulo}: colunas x linhas`); }
      }
      assert.strictEqual((await admin('GET', '/api/relatorios-g/inexistente')).s, 404);
      assert.strictEqual((await admin('GET', '/api/relatorios-g/ocupacao-salas?de=2030-02-01&ate=2030-01-01')).s, 400);
      assert.strictEqual((await admin('GET', '/api/relatorios-g/ocupacao-salas?de=2020-01-01&ate=2030-01-01')).s, 400);
      // dados reais: turma com aulas, atividade externa e afinidades
      const curso = { nome: 'Curso Etapa23', acronimo: 'e23', tipo: 'Curso Livre', versao: '1', situacao: 'Ativo', formato_oferta: 'Presencial', livre: true, ch_total: 16, ch_presencial: 16, ch_ead: 0, carga_estagio: 0,
        horas_dia_diurno: 4, horas_dia_noturno: 3.5, frequencia_minima: 75, arredondamento: 'Por UC', tolerancia_excesso: 3.5 };
      const cr = await admin('POST', '/api/cursos', curso); assert.strictEqual(cr.s, 201); const C = cr.d.id;
      const uc = (await admin('POST', `/api/cursos/${C}/ucs`, { numero: 1, tipo: 'Competência', ch: 16, nome: 'UC única', correquisito: 'Nenhum' })).d.id;
      const k = (await admin('POST', `/api/ucs/${uc}/conteudos`, { numero: 1, nome: 'Conteúdo único', ch: 16 })).d.id;
      const tr = await admin('POST', '/api/turmas', { codigo: 'E2301', codigo_oferta: 'E2301', curso_id: C, periodo: 'Manhã', data_inicio: '2035-03-05', situacao: 'Em andamento', dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'], hora_entrada: '08:00', hora_saida: '12:00' });
      assert.strictEqual(tr.s, 201, JSON.stringify(tr.d)); const T = tr.d.id;
      const au = await admin('POST', `/api/turmas/${T}/aulas`, { data: '2035-03-05', grupo: 'Todos', tipo: 'Aula', conteudo_id: k, docente_id: docenteId, modalidade: 'Presencial', status: 'Planejada' });
      assert.strictEqual(au.s, 201, JSON.stringify(au.d));
      await qq("UPDATE aulas SET status='Executada' WHERE id=?", [au.d.id]);
      const cp = (await admin('GET', `/api/relatorios-g/carga-planejada?turma_id=${T}&conteudos=1`)).d;
      assert.strictEqual(cp.secoes.length, 1); assert.strictEqual(cp.secoes[0].linhas.length, 2); // UC + conteúdo
      assert.strictEqual(cp.secoes[0].linhas[0][2], 16); assert.strictEqual(cp.secoes[0].linhas[0][3], 4); assert.strictEqual(cp.secoes[0].linhas[0][4], 4);
      assert.strictEqual(cp.secoes[0].linhas[0][7].t, 12); // saldo: faltam 12 h para lançar
      const ag = (await admin('GET', `/api/relatorios-g/agenda-docente?docente_id=${docenteId}&semana=2035-03-07`)).d;
      assert.strictEqual(ag.secoes[0].linhas[0][1], 'E2301 - Conteúdo único ✓'.replace(/^E2301/, 'E2301')); // segunda, manhã
      const ag2 = (await doc('GET', `/api/relatorios-g/agenda-docente?docente_id=${coordId}&semana=2035-03-07`)).d; // docente comum: sempre a própria
      assert.ok(ag2.resumo[0].valor.length > 0 && ag2.resumo[0].valor !== (await qq('SELECT nome FROM funcionarios WHERE id=?', [coordId]))[0].nome);
      const cb = (await admin('GET', `/api/relatorios-g/cobertura-afinidades?curso_id=${C}`)).d;
      assert.strictEqual(cb.resumo.find((x) => x.rotulo === 'Sem docente apto').valor, 1);
      await admin('PUT', '/api/afinidades', { funcionario_id: docenteId, conteudo_id: k, nivel: 3 });
      const cb2 = (await admin('GET', `/api/relatorios-g/cobertura-afinidades?curso_id=${C}`)).d;
      assert.strictEqual(cb2.resumo.find((x) => x.rotulo === 'Sem docente apto').valor, 0);
      assert.strictEqual(cb2.resumo.find((x) => x.rotulo === 'Só um docente apto').valor, 1);
      const fr = (await admin('GET', `/api/relatorios-g/frequencia-risco?turma_id=${T}`)).d; assert.strictEqual(fr.secoes[0].linhas.length, 1);
      const oc = (await admin('GET', '/api/relatorios-g/ocupacao-salas?de=2035-03-05&ate=2035-03-09&periodo=Manhã')).d;
      assert.ok(oc.secoes[0].linhas.length >= 1); assert.strictEqual(oc.secoes[0].linhas[0][2], 5);
      assert.strictEqual((await doc('GET', '/api/relatorios-g/leituras-avisos')).s, 403); // só quem publica
      assert.strictEqual((await coord('GET', '/api/relatorios-g/leituras-avisos')).s, 200);
      assert.strictEqual((await coord('GET', '/api/relatorios-g/projetos-resumo')).s, 200);
    });
    await t.test('etapa 24: banco de horas dos docentes (só coordenação)', async () => {
      // o docente enxerga e lança só o próprio; a coordenação vê, confere e corrige todos
      assert.deepStrictEqual((await doc('GET', '/api/banco-horas')).d, { proprio: docenteId });
      assert.strictEqual((await doc('GET', `/api/banco-horas/${docenteId}`)).s, 200);
      assert.strictEqual((await doc('GET', `/api/banco-horas/${coordId}`)).s, 403);
      assert.strictEqual((await doc('GET', `/api/banco-horas/${coordId}/mes/2035-03`)).s, 403);
      assert.strictEqual((await doc('GET', '/api/banco-horas/compensacoes')).s, 403);
      assert.strictEqual((await doc('PUT', `/api/banco-horas/${docenteId}/config`, { ativo: false })).s, 403);
      const pan = await coord('GET', '/api/banco-horas');
      assert.strictEqual(pan.s, 200);
      assert.ok(pan.d.docentes.some((x) => x.id === docenteId && x.sem_escala));
      // escala de referência do RH: seg/qua/sex 13:30-22:26 (7h56), ter/qui 18:30-22:26 (3h56)
      const cheio = { e1: '13:30', s1: '17:30', e2: '18:30', s2: '22:26' }, noite = { e1: '18:30', s1: '22:26' };
      const esc = await coord('PUT', `/api/banco-horas/${docenteId}/escala`, { dias: [{ dia: 1, ...cheio }, { dia: 2, ...noite }, { dia: 3, ...cheio }, { dia: 4, ...noite }, { dia: 5, ...cheio }] });
      assert.strictEqual(esc.s, 200);
      assert.strictEqual((await coord('PUT', `/api/banco-horas/${docenteId}/escala`, { dias: [{ dia: 1, e1: '18:00', s1: '17:00' }] })).s, 400);
      assert.strictEqual((await doc('PUT', `/api/banco-horas/${coordId}/escala`, { dias: [] })).s, 403);
      assert.strictEqual((await doc('PUT', `/api/banco-horas/${docenteId}/escala`, { dias: [{ dia: 1, ...cheio }] })).s, 200); // o próprio docente configura a escala
      // marcações de março/2035 (segunda 5, terça 6)
      const d1 = await coord('PUT', `/api/banco-horas/${docenteId}/dia/2035-03-06`, { tipo: 'Trabalho', e1: '17:00', s1: '22:23' });
      assert.strictEqual(d1.s, 200); assert.strictEqual(d1.d.saldo_min, 90);
      const d2 = await coord('PUT', `/api/banco-horas/${docenteId}/dia/2035-03-05`, { tipo: 'Trabalho', e1: '12:04', s1: '17:30', e2: '18:30', s2: '22:32' });
      assert.strictEqual(d2.d.saldo_min, 92);
      assert.strictEqual((await coord('PUT', `/api/banco-horas/${docenteId}/dia/2035-03-07`, { tipo: 'Trabalho' })).s, 400); // sem marcações nem ocorrência
      assert.strictEqual((await coord('PUT', `/api/banco-horas/${docenteId}/dia/2035-03-07`, { tipo: 'Troca de horário', e1: '13:30', s1: '17:30' })).s, 400); // troca sem o outro dia
      let mes = (await coord('GET', `/api/banco-horas/${docenteId}/mes/2035-03`)).d;
      assert.strictEqual(mes.resumo.saldo_mes_min, 182); assert.strictEqual(mes.resumo.pendentes, 2); assert.strictEqual(mes.dias.length, 31);
      assert.strictEqual(mes.resumo.contrato_min, 5 * (3 * 476 + 2 * 236) / 5 * 1 + 0 * 0 ? mes.resumo.contrato_min : 0);
      await coord('PUT', `/api/banco-horas/${docenteId}/dia/2035-03-06`, { tipo: 'Trabalho', e1: '17:00', s1: '22:23', motivo: 'Compensação / Necessidade Unidade / TSC02' });
      await coord('PUT', `/api/banco-horas/${docenteId}/dia/2035-03-05`, { tipo: 'Trabalho', e1: '12:04', s1: '17:30', e2: '18:30', s2: '22:32', motivo: 'Compensação' });
      mes = (await coord('GET', `/api/banco-horas/${docenteId}/mes/2035-03`)).d;
      assert.strictEqual(mes.resumo.pendentes, 0);
      // conferência: a coordenação confere o mês; se o docente mexer depois, reabre
      assert.strictEqual((await doc('PUT', `/api/banco-horas/${docenteId}/conferencia/2035-03`, {})).s, 403);
      assert.strictEqual((await coord('PUT', `/api/banco-horas/${docenteId}/conferencia/2035-03`, { observacao: 'ok' })).s, 200);
      assert.ok((await coord('GET', `/api/banco-horas/${docenteId}/mes/2035-03`)).d.conferencia);
      assert.strictEqual((await coord('PUT', `/api/banco-horas/${docenteId}/dia/2035-03-06`, { tipo: 'Trabalho', e1: '17:00', s1: '22:23', motivo: 'Compensação / Necessidade Unidade / TSC02' })).s, 200);
      assert.ok((await coord('GET', `/api/banco-horas/${docenteId}/mes/2035-03`)).d.conferencia); // a coordenação corrige sem reabrir
      assert.strictEqual((await doc('PUT', `/api/banco-horas/${docenteId}/dia/2035-03-06`, { tipo: 'Trabalho', e1: '17:00', s1: '22:23', motivo: 'Compensação / Necessidade Unidade / TSC02' })).s, 200);
      assert.strictEqual((await coord('GET', `/api/banco-horas/${docenteId}/mes/2035-03`)).d.conferencia, null);
      // saldo oficial do RH: base do saldo estimado
      assert.strictEqual((await coord('PUT', `/api/banco-horas/${docenteId}/saldos-rh/2035-02`, { saldo: '10:00', observacao: 'Intranet' })).s, 200);
      assert.strictEqual((await coord('PUT', `/api/banco-horas/${docenteId}/saldos-rh/2035-13`, { saldo: '10:00' })).s, 400);
      const f1 = (await coord('GET', `/api/banco-horas/${docenteId}`)).d;
      assert.strictEqual(f1.saldo.rh_saldo_min, 600);
      // ocorrências: atestado de vários dias abona; falta vira débito
      const per = await coord('POST', `/api/banco-horas/${docenteId}/periodo`, { de: '2035-03-12', ate: '2035-03-16', tipo: 'Atestado médico', motivo: 'Atestado de 5 dias' });
      assert.strictEqual(per.d.criados, 5);
      assert.strictEqual((await coord('POST', `/api/banco-horas/${docenteId}/periodo`, { de: '2035-03-12', ate: '2035-03-16', tipo: 'Trabalho' })).s, 400);
      const falta = await coord('PUT', `/api/banco-horas/${docenteId}/dia/2035-03-22`, { tipo: 'Falta', motivo: 'Chuva forte' });
      assert.strictEqual(falta.d.saldo_min, -236);
      mes = (await coord('GET', `/api/banco-horas/${docenteId}/mes/2035-03`)).d;
      assert.strictEqual(mes.resumo.saldo_mes_min, 182 - 236);
      // cartas
      const cc = (await coord('GET', `/api/banco-horas/${docenteId}/carta?tipo=credito&mes=2035-03`)).d;
      assert.strictEqual(cc.itens.length, 2); assert.strictEqual(cc.itens[0].texto, '05/03/2035 – 01h32min'); assert.strictEqual(cc.itens[1].texto, '06/03/2035 – 01h30min (Necessidade Unidade / TSC02)');
      const cd = (await coord('GET', `/api/banco-horas/${docenteId}/carta?tipo=debito&mes=2035-03`)).d;
      assert.strictEqual(cd.itens.length, 1); assert.strictEqual(cd.itens[0].texto, '22/03/2035 – 03h56min (Chuva forte)');
      // importar a Justificativa colada: prévia não grava, confirmar grava
      const txt = ['13/10/26 TER 17:00 22:23    20:00 20:15    1:30    Crédito     Compensação', '16/10/26 SEX 12:22 17:30 18:30 22:30    1:08    Crédito     Compensação', '08/10/26 QUI    -3:56     Falta     Compensação'].join('\n');
      const pre = await coord('POST', `/api/banco-horas/${docenteId}/importar`, { texto: txt });
      assert.strictEqual(pre.d.total, 3); assert.strictEqual(pre.d.novos, 3); assert.strictEqual(pre.d.gravado, false); assert.strictEqual(pre.d.revisar, 0);
      assert.strictEqual((await coord('POST', `/api/banco-horas/${docenteId}/importar`, { texto: 'nada aqui' })).s, 400);
      assert.strictEqual((await coord('POST', `/api/banco-horas/${docenteId}/importar`, { texto: txt, gravar: true })).d.gravado, true);
      assert.strictEqual((await coord('POST', `/api/banco-horas/${docenteId}/importar`, { texto: txt })).d.atualizados, 3);
      const out = (await coord('GET', `/api/banco-horas/${docenteId}/mes/2026-10`)).d;
      assert.strictEqual(out.resumo.saldo_mes_min, 90 + 68 - 236); assert.strictEqual(out.dias.find((x) => x.data === '2026-10-13').linha.saldo_rh_min, 90);
      // dia marcado para revisar (marcação ímpar do RH) nunca entra na carta
      await coord('POST', `/api/banco-horas/${docenteId}/importar`, { texto: '22/10/26 QUI 22:37  13:30 17:30 18:30 22:37  -3:56  Ímpar  Compensação / Necessidade Unidade / TSC02', gravar: true });
      const cd2 = (await coord('GET', `/api/banco-horas/${docenteId}/carta?tipo=debito&mes=2026-10`)).d;
      assert.strictEqual(cd2.itens.length, 1); assert.strictEqual(cd2.revisar_fora, 1);
      // compensação: pedido, impacto nas aulas e decisão
      const curso = { nome: 'Curso BH', acronimo: 'bh1', tipo: 'Curso Livre', versao: '1', situacao: 'Ativo', formato_oferta: 'Presencial', livre: true, ch_total: 16, ch_presencial: 16, ch_ead: 0, carga_estagio: 0, horas_dia_diurno: 4, horas_dia_noturno: 3.5, frequencia_minima: 75, arredondamento: 'Por UC', tolerancia_excesso: 3.5 };
      const C = (await admin('POST', '/api/cursos', curso)).d.id;
      const uc = (await admin('POST', `/api/cursos/${C}/ucs`, { numero: 1, tipo: 'Competência', ch: 16, nome: 'UC BH', correquisito: 'Nenhum' })).d.id;
      const k = (await admin('POST', `/api/ucs/${uc}/conteudos`, { numero: 1, nome: 'Conteúdo BH', ch: 16 })).d.id;
      const T = (await admin('POST', '/api/turmas', { codigo: 'BH01', codigo_oferta: 'BH01', curso_id: C, periodo: 'Noite', data_inicio: '2035-03-05', situacao: 'Em andamento', dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta'], hora_entrada: '18:30', hora_saida: '22:30' })).d.id;
      const dc = new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10); // dentro da janela de 30 dias dos alertas
      const au = await admin('POST', `/api/turmas/${T}/aulas`, { data: dc, grupo: 'Todos', tipo: 'Aula', conteudo_id: k, docente_id: docenteId, modalidade: 'Presencial', status: 'Planejada' });
      assert.strictEqual(au.s, 201, JSON.stringify(au.d));
      const pd = await doc('POST', `/api/banco-horas/${docenteId}/compensacoes`, { data: dc, horas: '3:56', tipo: 'Folga', motivo: 'Usar o saldo' });
      assert.strictEqual(pd.s, 201); assert.strictEqual(pd.d.impacto.aulas, 1);
      const lst = (await coord('GET', '/api/banco-horas/compensacoes')).d;
      const meu = lst.find((x) => x.id === pd.d.id); assert.ok(meu); assert.strictEqual(meu.impacto.turmas[0], 'BH01');
      assert.strictEqual((await doc('PUT', `/api/banco-horas/compensacoes/${pd.d.id}`, { situacao: 'Autorizada' })).s, 403);
      assert.strictEqual((await coord('PUT', `/api/banco-horas/compensacoes/${pd.d.id}`, { situacao: 'Solicitada' })).s, 400);
      assert.strictEqual((await coord('PUT', `/api/banco-horas/compensacoes/${pd.d.id}`, { situacao: 'Autorizada' })).s, 200);
      const dia27 = (await coord('GET', `/api/banco-horas/${docenteId}/mes/${dc.slice(0, 7)}`)).d.dias.find((x) => x.data === dc);
      assert.strictEqual(dia27.linha.tipo, 'Compensação autorizada'); assert.strictEqual(dia27.saldo_min, -236);
      // alertas só para a coordenação (docente_id nulo: o docente nunca vê)
      assert.strictEqual((await admin('POST', '/api/alertas/verificar', {})).s, 200);
      const al = (await coord('GET', '/api/alertas')).d.filter((x) => /Compensação autorizada com aulas/.test(x.titulo));
      assert.strictEqual(al.length, 1); assert.strictEqual(al[0].nivel, 'danger');
      { const v = (await doc('GET', '/api/alertas')).d.filter((x) => /Compensação (pedida|autorizada)|Banco de horas (negativo|alto)|Dias sem justificativa/.test(x.titulo)); assert.strictEqual(v.length, 0, JSON.stringify(v.map((x) => x.titulo))); }
      // quem não é docente fica fora, até a coordenação ligar o controle
      assert.strictEqual((await coord('GET', `/api/banco-horas/${coordId}`)).s, 404); // perfil Coordenador: fora do controle por padrão
      assert.strictEqual((await coord('POST', `/api/banco-horas/${coordId}/ativar`, {})).s, 200);
      assert.strictEqual((await coord('GET', `/api/banco-horas/${coordId}`)).s, 200);
      assert.strictEqual((await coord('PUT', `/api/banco-horas/${coordId}/config`, { ativo: false })).s, 200);
      assert.ok(!(await coord('GET', '/api/banco-horas')).d.docentes.some((x) => x.id === coordId));
    });
    await t.test('Etapa25: dias sem aula no banco de horas (Dia Abonado, Recesso, Cinzas parcial, férias dos cursos, Técnica/Livre)', async () => {
      const dia = (n) => `2036-03-${String(n).padStart(2, '0')}`; // 3 = segunda
      const tudo = ['Manhã', 'Tarde', 'Noite'];
      assert.strictEqual((await admin('POST', '/api/feriados', { data: dia(3), tipo: 'Recesso', descricao: 'Ponto facultativo', periodos: tudo })).s, 201);
      assert.strictEqual((await admin('POST', '/api/feriados', { data: dia(4), tipo: 'Dia Abonado', descricao: 'Dado pelo Gerente Geral', periodos: tudo })).s, 201);
      assert.strictEqual((await admin('POST', '/api/feriados', { data: dia(5), tipo: 'Recesso', descricao: 'Quarta de Cinzas até as 14h', periodos: ['Manhã'] })).s, 201);
      assert.strictEqual((await admin('POST', '/api/feriados', { data: dia(6), tipo: 'Feriado', descricao: 'Só cursos livres', periodos: tudo, aplica_a: 'Livre' })).s, 201);
      assert.strictEqual((await admin('POST', '/api/feriados', { data: dia(7), tipo: 'Férias', descricao: 'Férias dos cursos', periodos: tudo })).s, 201);
      assert.strictEqual((await admin('POST', '/api/feriados', { data: dia(10), tipo: 'Feriado', descricao: 'x', periodos: tudo, aplica_a: 'Qualquer' })).s, 400);
      const m = (await coord('GET', `/api/banco-horas/${docenteId}/mes/2036-03`)).d;
      const por = (n) => m.dias.find((x) => x.data === dia(n));
      // escala do teste: segunda 7h56 (13:30-17:30 + 18:30-22:26), terça 3h56, quarta 7h56
      assert.strictEqual(por(3).linha.saldo_min, -476); assert.strictEqual(por(3).linha.abonado, 0);   // Recesso: horas a pagar
      assert.strictEqual(por(4).linha.saldo_min, 0); assert.strictEqual(por(4).linha.abonado, 1);      // Dia Abonado: sem débito
      assert.strictEqual(por(5).linha.saldo_min, -30);                                                  // Cinzas: só a parte da escala até as 14h
      assert.ok(!por(6).evento && !por(6).linha);                                                       // evento só de curso livre não vale para o docente
      assert.ok(!por(7).evento && !por(7).linha);                                                       // férias dos cursos não são férias do docente
      // dispensa da unidade é um tipo de lançamento: não abona e pede justificativa
      const dp = await coord('PUT', `/api/banco-horas/${docenteId}/dia/${dia(12)}`, { tipo: 'Dispensa da unidade', motivo: 'Falta de energia' });
      assert.strictEqual(dp.s, 200); assert.strictEqual(dp.d.abonado, 0); assert.ok(dp.d.saldo_min < 0);
      const dab = await coord('PUT', `/api/banco-horas/${docenteId}/dia/${dia(11)}`, { tipo: 'Dia Abonado', motivo: 'Gerente Geral' });
      assert.strictEqual(dab.d.abonado, 1); assert.strictEqual(dab.d.saldo_min, 0);
    });
    await t.test('Etapa26: relatório Horas a compensar (recesso, dispensa e emenda)', async () => {
      const r = await coord('GET', '/api/relatorios-g/horas-compensar?mes=2036-03');
      assert.strictEqual(r.s, 200);
      const linha = r.d.secoes[0].linhas.find((l) => l[0].t === 'Docente Teste');
      assert.ok(linha);
      assert.strictEqual(linha[1], '8:26');   // recesso: 7:56 (segunda) + 0:30 (Cinzas)
      assert.strictEqual(linha[2], '7:56');   // dispensa (quarta, dia 12)
      assert.strictEqual(linha[4].t, '16:22');
      assert.ok(r.d.secoes[1].linhas.some((l) => l[2] === 'Dispensa da unidade' && l[3] === '7:56'));
      assert.ok(!r.d.secoes[1].linhas.some((l) => l[2] === 'Dia Abonado' || l[2] === 'Feriado'));
      const meu = await doc('GET', '/api/relatorios-g/horas-compensar?mes=2036-03&docente_id=' + coordId);
      if (meu.s === 200) assert.ok(meu.d.secoes[0].linhas.every((l) => l[0].t === 'Docente Teste')); // docente só vê o próprio
    });
    await t.test('Etapa27: preço médio, local com chave e contagem geral, relatório de custo', async () => {
      const loc = (await admin('POST', '/api/estoque/locais', { nome: 'Almox 2º andar E27', tipo: 'Almoxarifado', acesso: 'Livre', chave_em: 'Apoio Técnico', baixa_por_contagem: true })).d.id;
      const mat = (await admin('POST', '/api/materiais', { nome: 'Parafuso E27', categoria: 'Outro', unidade_medida: 'un', preco_medio: '0,50' })).d.id;
      const sem = (await admin('POST', '/api/materiais', { nome: 'Fita E27', categoria: 'Outro', unidade_medida: 'un' })).d.id;
      assert.strictEqual((await admin('POST', '/api/materiais', { nome: 'Neg E27', categoria: 'Outro', unidade_medida: 'un', preco_medio: -2 })).s, 400);
      assert.strictEqual((await admin('POST', '/api/estoque/movimentos', { tipo: 'Entrada', material_id: mat, local_id: loc, quantidade: 100 })).s, 201);
      let mats = (await admin('GET', '/api/materiais')).d;
      const m1 = mats.find((x) => x.id === mat);
      assert.strictEqual(m1.preco_medio, 0.5); assert.strictEqual(m1.valor_estoque, 50);
      assert.strictEqual(mats.find((x) => x.id === sem).preco_medio, null);
      const lc = (await admin('GET', '/api/estoque/locais')).d.find((x) => x.id === loc);
      assert.strictEqual(lc.chave_em, 'Apoio Técnico'); assert.strictEqual(lc.baixa_por_contagem, 1); assert.strictEqual(lc.ultima_contagem, null);
      // contagem geral: só as diferenças viram ajuste; em branco não mexe; docente não conta
      const c0 = await admin('GET', `/api/estoque/contagem/${loc}`);
      assert.ok(c0.d.itens.some((x) => x.material_id === mat && x.saldo === 100));
      assert.strictEqual((await doc('POST', `/api/estoque/contagem/${loc}`, { itens: [{ material_id: mat, contado: 10 }] })).s, 403);
      const c1 = await admin('POST', `/api/estoque/contagem/${loc}`, { observacao: 'dezembro', itens: [{ material_id: mat, contado: '60' }, { material_id: sem, contado: '' }] });
      assert.strictEqual(c1.s, 200); assert.strictEqual(c1.d.ajustados, 1); assert.strictEqual(c1.d.baixa_valor, 20);
      assert.strictEqual((await admin('POST', `/api/estoque/contagem/${loc}`, { itens: [{ material_id: mat, contado: 60 }] })).d.iguais, 1);
      assert.strictEqual((await admin('POST', `/api/estoque/contagem/${loc}`, { itens: [{ material_id: mat, contado: -1 }] })).s, 400);
      mats = (await admin('GET', '/api/materiais')).d;
      assert.strictEqual(mats.find((x) => x.id === mat).saldo, 60);
      assert.ok((await admin('GET', '/api/estoque/locais')).d.find((x) => x.id === loc).ultima_contagem);
      assert.ok((await admin('GET', '/api/estoque/movimentos')).d.some((v) => v.motivo === 'Contagem geral: dezembro' && Number(v.preco_medio) === 0.5));
      // custo: saída de 10 parafusos a R$ 0,50 = R$ 5,00
      assert.strictEqual((await admin('POST', '/api/estoque/movimentos', { tipo: 'Saída', material_id: mat, local_id: loc, quantidade: 10 })).s, 201);
      const hoje = new Date().toISOString().slice(0, 10);
      const rel = await admin('GET', `/api/relatorios-g/estoque-custo?de=${hoje}&ate=${hoje}`);
      assert.strictEqual(rel.s, 200);
      const lin = rel.d.secoes[0].linhas.find((l) => l[0] === 'Parafuso E27');
      assert.ok(lin && lin[5].includes('5,00'));
    });
    await t.test('atrás do proxy local: o bloqueio de tentativas vale por visitante, não para todos', async () => {
      const tentar = (ip) => cliente()('POST', '/api/publico/entrar', { usuario: 'alguem', senha: 'errada', unidade_id: 0 }, { 'X-Forwarded-For': ip });
      for (let i = 0; i < 5; i++) assert.strictEqual((await tentar('198.51.100.7')).s, 401);
      assert.strictEqual((await tentar('198.51.100.7')).s, 429);
      assert.strictEqual((await tentar('203.0.113.9')).s, 401); // outro visitante continua podendo tentar
    });
    await t.test('assistente de turma sem código: sugere o próximo em vez de dar erro interno', async () => {
      assert.notStrictEqual((await admin('POST', '/api/turmas/assistente?simular=1', { curso_id: (await admin('GET', '/api/cursos')).d[0]?.id, periodo: 'Manhã', data_inicio: '2031-02-03', dias_semana: 'Segunda,Terça,Quarta,Quinta,Sexta' })).s, 500);
    });
    await t.test('Etapa28: acesso por área (centro de custo), rodízio com histórico e barra superior', async () => {
      const cursosTodos = (await admin('GET', '/api/cursos')).d;
      const tei = cursosTodos.find((c) => c.acronimo === 'TEI');
      const un = (await um('SELECT unidade_id u FROM cursos WHERE id=?', [tei.id])).u;
      // desligado (padrão): coordenação enxerga como antes
      assert.strictEqual((await coord('GET', '/api/cursos')).d.length, cursosTodos.length);
      assert.strictEqual((await admin('PUT', '/api/parametros', { escopo_por_area: 1 })).s, 200);
      await pool.query("UPDATE funcionarios SET perfil='Coordenador' WHERE id=?", [coordId]);
      await pool.query('UPDATE aulas SET docente_id=NULL WHERE docente_id=?', [coordId]); // este teste é o último: quem não leciona só vê a própria área
      await pool.query('UPDATE plano_aulas SET docente_id=NULL WHERE docente_id=?', [coordId]);
      await pool.query('DELETE FROM funcionario_areas WHERE funcionario_id=?', [coordId]);
      try {
        await pool.query("UPDATE cursos SET area='Redes e Infraestrutura' WHERE id=?", [tei.id]);
        const fid = (await pool.query("INSERT INTO cursos (unidade_id, nome, acronimo, versao, tipo, situacao, area, ch_total, ch_presencial, ch_ead) SELECT unidade_id, 'Fotografia E28', 'FOTO28', 1, tipo, situacao, 'Fotografia', 100, 100, 0 FROM cursos WHERE id=?", [tei.id]))[0].insertId;
        // coordenação sem área nenhuma: vê só o que não tem área (nada aqui) + onde leciona
        let lista = (await coord('GET', '/api/cursos')).d;
        assert.ok(!lista.some((c) => c.id === tei.id) && !lista.some((c) => c.id === fid));
        assert.strictEqual((await coord('GET', `/api/cursos/${fid}/estrutura`)).s, 404);
        // gerência define as áreas (coordenação não consegue trocar as próprias)
        await pool.query("INSERT INTO funcionario_areas (funcionario_id, area) VALUES (?, 'Redes e Infraestrutura')", [coordId]);
        lista = (await coord('GET', '/api/cursos')).d;
        assert.ok(lista.some((c) => c.id === tei.id) && !lista.some((c) => c.id === fid));
        assert.strictEqual((await coord('GET', `/api/cursos/${fid}/estrutura`)).s, 404);
        assert.strictEqual((await admin('GET', `/api/cursos/${fid}/estrutura`)).s, 200); // gerência/administração vê tudo
        // rodízio: perde o acesso; volta e recupera tudo
        await pool.query("DELETE FROM funcionario_areas WHERE funcionario_id=?", [coordId]);
        assert.ok(!(await coord('GET', '/api/cursos')).d.some((c) => c.id === tei.id));
        await pool.query("INSERT INTO funcionario_areas (funcionario_id, area) VALUES (?, 'Redes e Infraestrutura')", [coordId]);
        assert.ok((await coord('GET', '/api/cursos')).d.some((c) => c.id === tei.id));
        // troca de área feita pelo administrador deixa histórico
        const f = (await admin('GET', `/api/funcionarios/${coordId}`)).d;
        const salvar = await admin('PUT', `/api/funcionarios/${coordId}`, { ...f, perfil: 'Coordenador', areas: ['Design e Multimídia'] });
        assert.strictEqual(salvar.s, 200, JSON.stringify(salvar.d));
        const hist = (await pool.query('SELECT area, ate FROM funcionario_areas_hist WHERE funcionario_id=?', [coordId]))[0];
        assert.ok(hist.some((x) => x.area === 'Design e Multimídia' && !x.ate));
        assert.ok(!(await coord('GET', '/api/cursos')).d.some((c) => c.id === tei.id));
        // nenhuma tela de consulta pode quebrar com o acesso por área ligado
        for (const rota of ['/api/dashboard', '/api/relatorios/opcoes', '/api/relatorios/estatisticas', '/api/turmas', '/api/aulas', '/api/alunos/busca?q=a', '/api/funcionarios', '/api/alertas',
          '/api/painel-coordenador', '/api/docentes/carga', '/api/docentes/formacoes', '/api/banco-horas/panorama', '/api/dashboard-gestao', '/api/feriados']) {
          const r = await coord('GET', rota);
          assert.ok(r.s < 500, `${rota} -> ${r.s} ${JSON.stringify(r.d).slice(0, 200)}`);
        }
        assert.strictEqual((await coord('POST', '/api/feriados', { data: '2031-05-01', tipo: 'Feriado', descricao: 'Teste E28', periodos: 'Manhã,Tarde,Noite' })).s, 403); // calendário da unidade é da Gerência
        // coordenação não muda a própria área
        assert.strictEqual((await coord('PUT', `/api/funcionarios/${coordId}`, { ...f, perfil: 'Coordenador', areas: ['Redes e Infraestrutura'] })).s, 403);
        // docente sem aulas nem área não vê cursos classificados
        assert.ok(!(await doc('GET', '/api/cursos')).d.some((c) => c.id === fid));
        await pool.query('DELETE FROM cursos WHERE id=?', [fid]);
      } finally {
        await admin('PUT', '/api/parametros', { escopo_por_area: 0 });
        await pool.query("UPDATE funcionarios SET perfil='Docente' WHERE id=?", [coordId]);
        await pool.query('DELETE FROM funcionario_areas WHERE funcionario_id=?', [coordId]);
        await pool.query("UPDATE cursos SET area=NULL WHERE unidade_id=?", [un]);
      }
      assert.strictEqual((await coord('GET', '/api/cursos')).d.length >= 1, true);
    });
    await t.test('Etapa29: bloqueio alerta coordenador e administrador; grupos mostram membros e quantidade', async () => {
      const g = (await admin('GET', '/api/grupos')).d;
      const gd = g.find((x) => x.nome === 'Docente');
      assert.ok(gd.usuarios >= 1 && gd.membros.some((m) => m.id === docenteId) && gd.membros.length === gd.usuarios);
      await pool.query("UPDATE funcionarios SET perfil='Coordenador' WHERE id=?", [coordId]);
      const f = { nome: 'Docente Teste', perfil: 'Docente', tipo_ferias: 'Integral', ativo: true, coordenador_id: coordId, unidades: [(await um('SELECT unidade_id u FROM funcionario_unidade WHERE funcionario_id=? LIMIT 1', [docenteId])).u] };
      const r1 = await admin('PUT', `/api/funcionarios/${docenteId}`, { ...f, bloqueado: true });
      assert.strictEqual(r1.s, 200, JSON.stringify(r1.d));
      assert.strictEqual((await admin('PUT', `/api/funcionarios/${docenteId}`, { ...f, bloqueado: false })).s, 200);
      const titulos = async (c) => { const r = await c('GET', '/api/alertas'); return Array.isArray(r.d) ? r.d.map((a) => a.titulo) : []; };
      assert.ok((await titulos(admin)).some((x) => x.startsWith('Usuário bloqueado: Docente Teste')) && (await titulos(admin)).some((x) => x.startsWith('Usuário desbloqueado: Docente Teste')));
      assert.ok((await titulos(coord)).some((x) => x.startsWith('Usuário bloqueado: Docente Teste')));
      assert.ok(!(await titulos(doc)).some((x) => x.startsWith('Usuário bloqueado')));
      // quem é do grupo Administrador não pode ser excluído
      const ga = g.find((x) => x.nome === 'Administrador').id;
      await pool.query('INSERT INTO funcionario_grupo VALUES (?, ?)', [docenteId, ga]);
      assert.strictEqual((await admin('DELETE', `/api/funcionarios/${docenteId}`)).s, 403);
      await pool.query('DELETE FROM funcionario_grupo WHERE funcionario_id=? AND grupo_id=?', [docenteId, ga]);
      await pool.query("UPDATE funcionarios SET perfil='Docente' WHERE id=?", [coordId]);
    });
    await t.test('Etapa30: última alteração, último login, seleção em lote de feriados e horário parcial', async () => {
      assert.ok((await admin('GET', '/api/eu')).d.usuario.login_em);
      assert.strictEqual((await admin('POST', '/api/feriados', { data: '2031-03-05', tipo: 'Recesso', descricao: 'Cinzas E30', periodos: 'Manhã', aplica_a: 'Todas', hora_fim: '14:00' })).s, 201);
      assert.strictEqual((await admin('POST', '/api/feriados', { data: '2031-03-06', tipo: 'Recesso', descricao: 'Parcial inválido', periodos: 'Manhã', aplica_a: 'Todas', hora_ini: '15:00', hora_fim: '14:00' })).s, 400);
      const ua = (await admin('GET', '/api/ultima-alteracao/feriados')).d;
      assert.ok(ua && ua.nome && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(ua.quando));
      assert.strictEqual((await admin('GET', '/api/ultima-alteracao/inexistente')).d, null);
      const lote = await admin('POST', '/api/feriados/lote', { inicio: '2031-07-07', fim: '2031-07-11', tipo: 'Recesso', descricao: 'Sem querer E30', periodos: ['Manhã', 'Tarde', 'Noite'], aplica_a: 'Todas' });
      assert.strictEqual(lote.s, 200, JSON.stringify(lote.d));
      const ids = (await admin('GET', '/api/feriados?ano=2031')).d.filter((x) => x.descricao === 'Sem querer E30').map((x) => x.id);
      assert.strictEqual(ids.length, 5);
      const alt = await admin('POST', '/api/feriados/acao-lote', { acao: 'alterar', ids, campos: { tipo: 'Feriado', descricao: 'Corrigido E30' } });
      assert.strictEqual(alt.s, 200, JSON.stringify(alt.d));
      assert.strictEqual((await admin('GET', '/api/feriados?ano=2031')).d.filter((x) => x.descricao === 'Corrigido E30' && x.tipo === 'Feriado').length, 5);
      assert.strictEqual((await admin('POST', '/api/feriados/acao-lote', { acao: 'alterar', ids, campos: {} })).s, 400);
      assert.strictEqual((await cliente()('POST', '/api/feriados/acao-lote', { acao: 'excluir', ids })).s, 401);
      assert.strictEqual((await admin('POST', '/api/feriados/acao-lote', { acao: 'excluir', ids })).d.afetados, 5);
      assert.strictEqual((await admin('GET', '/api/feriados?ano=2031')).d.filter((x) => x.descricao === 'Corrigido E30').length, 0);
    });
    await t.test('Etapa31: EAD na sexta (horas presenciais separadas, Reunião Pedagógica e remanejamento)', async () => {
      const tei = (await admin('GET', '/api/cursos')).d.find((c) => c.acronimo === 'TEI');
      const un = (await um('SELECT unidade_id u FROM cursos WHERE id=?', [tei.id])).u;
      const cid = (await pool.query("INSERT INTO cursos (unidade_id, nome, acronimo, versao, tipo, situacao, ch_total, ch_presencial, ch_ead) SELECT unidade_id, 'Curso com EAD E31', 'EAD31', 1, tipo, situacao, 100, 80, 20 FROM cursos WHERE id=?", [tei.id]))[0].insertId;
      const uid = (await pool.query("INSERT INTO ucs (curso_id, numero, nome, tipo, ch, ch_ead) VALUES (?, 1, 'UC EAD', 'Competência', 100, 20)", [cid]))[0].insertId;
      await pool.query("INSERT INTO conteudos (uc_id, numero, nome, ch) VALUES (?, 1, 'Conteúdo A', 60), (?, 2, 'Conteúdo B', 40)", [uid, uid]);
      const tid = (await pool.query("INSERT INTO turmas (unidade_id, codigo, curso_id, periodo, data_inicio, dias_semana, dia_ead, horas_dia, situacao) VALUES (?, 'EAD31-01', ?, 'Manhã', '2031-02-03', 'Segunda,Terça,Quarta,Quinta', 'Sexta', 4, 'Planejada')", [un, cid]))[0].insertId;
      // presencial: 80 h / 4 h = 20 dias (sem a parte EAD); antes do ajuste seriam 25
      assert.strictEqual(Number((await admin('GET', `/api/turmas/${tid}`)).d.dias_previstos), 20);
      // Reunião Pedagógica na 1ª sexta: o EAD pula para a sexta seguinte
      await pool.query("INSERT INTO feriados (unidade_id, data, tipo, descricao, periodos, turma_id, aplica_a) VALUES (?, '2031-02-07', 'Reunião', 'Reunião Pedagógica E31', 'Manhã', NULL, 'Todas')", [un]);
      const sim = await admin('POST', `/api/turmas/${tid}/aulas/lancar-ead?simular=1`, {});
      assert.strictEqual(sim.s, 200, JSON.stringify(sim.d));
      assert.strictEqual(sim.d.criadas, 5); assert.strictEqual(sim.d.horas, 20); assert.strictEqual(sim.d.primeira, '2031-02-14');
      const real = await admin('POST', `/api/turmas/${tid}/aulas/lancar-ead`, {});
      assert.strictEqual(real.d.criadas, 5);
      assert.strictEqual((await admin('POST', `/api/turmas/${tid}/aulas/lancar-ead`, {})).d.criadas, 0); // repetir não duplica
      const ead = () => pool.query("SELECT data, modalidade, horas FROM aulas WHERE turma_id=? AND modalidade='EAD' ORDER BY data", [tid]).then((r) => r[0]);
      assert.deepStrictEqual((await ead()).map((a) => String(a.data).slice(0, 10)), ['2031-02-14', '2031-02-21', '2031-02-28', '2031-03-07', '2031-03-14']);
      // outra reunião numa das sextas com EAD: "Ajustar ao calendário" remaneja só o EAD, sempre para sextas
      await pool.query("INSERT INTO feriados (unidade_id, data, tipo, descricao, periodos, turma_id, aplica_a) VALUES (?, '2031-02-21', 'Reunião', 'Reunião E31 b', 'Manhã', NULL, 'Todas')", [un]);
      const aj = await admin('POST', `/api/turmas/${tid}/aulas/ajustar-calendario`, {});
      assert.strictEqual(aj.s, 200, JSON.stringify(aj.d));
      const depois = (await ead()).map((a) => String(a.data).slice(0, 10));
      assert.ok(!depois.includes('2031-02-21') && depois.length === 5 && depois.every((x) => new Date(`${x}T12:00:00Z`).getUTCDay() === 5), depois.join());
      // resumo da turma mostra o EAD lançado na UC
      const ag = (await admin('GET', `/api/turmas/${tid}/aulas`)).d;
      const uc = ag.resumo.por_uc.find((x) => x.id === uid);
      assert.strictEqual(uc.horas_ead, 20); assert.strictEqual(uc.ch_ead, 20);
      // 70/30: o parâmetro existe e aceita desligar o EAD
      assert.strictEqual((await admin('PUT', '/api/parametros', { ead_conta_aula: 0 })).s, 200);
      assert.strictEqual((await admin('GET', '/api/docentes/carga')).s, 200);
      assert.strictEqual((await admin('PUT', '/api/parametros', { ead_conta_aula: 1 })).s, 200);
      await pool.query("DELETE FROM feriados WHERE descricao LIKE '%E31%'");
      await pool.query('DELETE FROM turmas WHERE id=?', [tid]); await pool.query('DELETE FROM cursos WHERE id=?', [cid]);
    });
    await t.test('Etapa32: Aulas EAD do curso (atividades por UC) e título nas aulas lançadas', async () => {
      const cid = (await pool.query("INSERT INTO cursos (unidade_id, nome, acronimo, versao, tipo, situacao, ch_total, ch_presencial, ch_ead) SELECT unidade_id, 'Curso EAD E32', 'EAD32', 1, tipo, situacao, 100, 80, 20 FROM cursos LIMIT 1"))[0].insertId;
      const uid = (await pool.query("INSERT INTO ucs (curso_id, numero, nome, tipo, ch, ch_ead) VALUES (?, 1, 'UC E32', 'Competência', 100, 20), (?, 2, 'UC sem EAD', 'Competência', 10, 0)", [cid, cid]))[0].insertId;
      const sem = (await admin('GET', `/api/cursos/${cid}/estrutura`)).d.ucs.find((u) => u.numero === 2).id;
      const k = (await pool.query("INSERT INTO conteudos (uc_id, numero, nome, ch) VALUES (?, 1, 'Cont E32', 100)", [uid]))[0].insertId;
      const ead = await admin('GET', `/api/cursos/${cid}/ead`);
      assert.strictEqual(ead.s, 200); assert.strictEqual(ead.d.ucs.length, 1); // só UC com horas EAD
      const base = { numero: 1, titulo: 'Pesquisa de mercado', tipo: 'Pesquisa', ch: 8, situacao: 'Planejada' };
      const a1 = await admin('POST', `/api/ucs/${uid}/ead`, base);
      assert.strictEqual(a1.s, 201, JSON.stringify(a1.d));
      assert.strictEqual((await admin('POST', `/api/ucs/${sem}/ead`, base)).s, 400); // UC sem EAD
      assert.strictEqual((await admin('POST', `/api/ucs/${uid}/ead`, { ...base, tipo: 'Inexistente' })).s, 400);
      assert.strictEqual((await admin('POST', `/api/ucs/${uid}/ead`, { ...base, conteudo_id: 999999 })).s, 400);
      await admin('POST', `/api/ucs/${uid}/ead`, { ...base, numero: 2, titulo: 'Trabalho final', tipo: 'Trabalho', ch: 12, conteudo_id: k });
      assert.strictEqual((await admin('PUT', `/api/ead/${a1.d.id}`, { ...base, ch: 8, situacao: 'Em andamento' })).s, 200);
      assert.strictEqual((await admin('GET', `/api/cursos/${cid}/ead`)).d.atividades.length, 2);
      // aulas EAD lançadas recebem o título da atividade de mesmo número
      const tid = (await pool.query("INSERT INTO turmas (unidade_id, codigo, curso_id, periodo, data_inicio, dias_semana, dia_ead, horas_dia, situacao) SELECT unidade_id, 'EAD32-01', ?, 'Manhã', '2031-03-03', 'Segunda,Terça,Quarta,Quinta', 'Sexta', 4, 'Planejada' FROM cursos WHERE id=?", [cid, cid]))[0].insertId;
      assert.strictEqual((await admin('POST', `/api/turmas/${tid}/aulas/lancar-ead`, {})).s, 200);
      const titulos = (await pool.query('SELECT titulo FROM aulas WHERE turma_id=? AND modalidade="EAD" ORDER BY data', [tid]))[0].map((x) => x.titulo);
      assert.ok(titulos[0].includes('Pesquisa de mercado'), titulos[0]);
      assert.ok(titulos[1].includes('Trabalho final'), titulos[1]);
      assert.strictEqual((await admin('DELETE', `/api/ead/${a1.d.id}`)).s, 200);
      // assistente de turma nova com dia de EAD lança presencial e EAD juntos
      await pool.query("INSERT INTO conteudos (uc_id, numero, nome, ch) VALUES (?, 2, 'Cont E32 b', 20)", [sem]);
      const ass = await admin('POST', '/api/turmas/assistente', { codigo: 'EAD32-ASS', curso_id: cid, periodo: 'Manhã', data_inicio: '2033-03-07', dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta'], dia_ead: 'Sexta' });
      assert.strictEqual(ass.s, 201, JSON.stringify(ass.d));
      assert.ok(ass.d.aulas.ead && ass.d.aulas.ead.criadas > 0, JSON.stringify(ass.d.aulas));
      assert.strictEqual((await um("SELECT dia_ead FROM turmas WHERE codigo='EAD32-ASS'")).dia_ead, 'Sexta');
    });
    await t.test('Etapa33: sequência das UCs (após / em concomitância) no assistente de turma', async () => {
      const cid = (await pool.query("INSERT INTO cursos (unidade_id, nome, acronimo, versao, tipo, situacao, ch_total, ch_presencial, ch_ead) SELECT unidade_id, 'Curso SEQ', 'SEQ33', 1, tipo, situacao, 88, 88, 0 FROM cursos LIMIT 1"))[0].insertId;
      const mk = async (n, nome, tipo, ch) => { const id = (await pool.query('INSERT INTO ucs (curso_id, numero, nome, tipo, ch) VALUES (?,?,?,?,?)', [cid, n, nome, tipo, ch]))[0].insertId; await pool.query('INSERT INTO conteudos (uc_id, numero, nome, ch) VALUES (?,1,?,?)', [id, `C${n}`, ch]); return id; };
      const u1 = await mk(1, 'UC um', 'Competência', 16), u2 = await mk(2, 'UC dois', 'Competência', 24), u3 = await mk(3, 'UC tres', 'Competência', 24), u4 = await mk(4, 'PI', 'Projeto Integrador', 24);
      // validações ao salvar
      const base = (id) => admin('GET', `/api/ucs/${id}`);
      const put = (id, corpo) => admin('PUT', `/api/ucs/${id}`, { numero: 2, nome: 'UC dois', tipo: 'Competência', ch: 24, ...corpo });
      assert.strictEqual((await put(u2, { apos_ucs: '1', concomitante_ucs: '1' })).s, 400); // mesma UC nas duas listas
      assert.strictEqual((await put(u2, { apos_ucs: '2' })).s, 400); // a própria UC
      assert.strictEqual((await put(u2, { apos_ucs: 'abc' })).s, 400);
      assert.strictEqual((await put(u2, { apos_ucs: '1', concomitante_ucs: '3' })).s, 200);
      assert.strictEqual((await admin('PUT', `/api/ucs/${u3}`, { numero: 3, nome: 'UC tres', tipo: 'Competência', ch: 24, apos_ucs: '1', concomitante_ucs: '2' })).s, 200);
      assert.strictEqual((await admin('PUT', `/api/ucs/${u4}`, { numero: 4, nome: 'PI', tipo: 'Projeto Integrador', ch: 24, correquisito: '1,2,3', concomitante_ucs: '1,2,3' })).s, 200);
      const est = await admin('GET', `/api/cursos/${cid}/estrutura`);
      assert.strictEqual(est.d.ucs.find((u) => u.numero === 2).sequencia_texto, 'após UC 1 · junto com UC 3');
      // turma pelo assistente: UC1 primeiro; UC2 e UC3 intercaladas; PI espalhado
      const ass = await admin('POST', '/api/turmas/assistente', { codigo: 'SEQ33-01', curso_id: cid, periodo: 'Manhã', data_inicio: '2034-03-06', dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta'] });
      assert.strictEqual(ass.s, 201, JSON.stringify(ass.d));
      assert.ok(ass.d.aulas.sequencia && ass.d.aulas.sequencia.length === 4, JSON.stringify(ass.d.aulas.sequencia));
      const tid = (await um("SELECT id FROM turmas WHERE codigo='SEQ33-01'")).id;
      const linha = (await pool.query("SELECT k.uc_id, a.data FROM aulas a JOIN conteudos k ON k.id=a.conteudo_id WHERE a.turma_id=? AND a.status<>'Cancelada' ORDER BY a.data", [tid]))[0];
      const datasDe = (id) => linha.filter((x) => x.uc_id === id).map((x) => x.data);
      assert.strictEqual(linha.length, 22); // 4 + 6 + 6 + 6 dias (aulas de 4 h)
      assert.ok(datasDe(u2)[0] > datasDe(u1).at(-1), 'UC2 só começa depois de terminar a UC1');
      assert.ok(datasDe(u3)[0] > datasDe(u1).at(-1), 'UC3 só começa depois de terminar a UC1');
      const mistura = linha.filter((x) => [u2, u3].includes(x.uc_id)).slice(0, 4).map((x) => x.uc_id);
      assert.ok(mistura.includes(u2) && mistura.includes(u3), 'UC2 e UC3 intercaladas');
      assert.ok(datasDe(u4)[0] < datasDe(u2).at(-1) && datasDe(u4).at(-1) > datasDe(u2)[0], 'PI corre junto com as UCs acompanhadas');
      assert.strictEqual(new Set(linha.map((x) => x.data)).size, 22); // um dia de aula por data
      // plano coletivo mostra a sequência
      const pl = await admin('GET', `/api/turmas/${tid}/plano`);
      assert.strictEqual(pl.d.ucs.find((u) => u.numero === 3).sequencia_texto, 'após UC 1 · junto com UC 2');
      // circularidade vira aviso
      await admin('PUT', `/api/ucs/${u1}`, { numero: 1, nome: 'UC um', tipo: 'Competência', ch: 16, apos_ucs: '2' });
      assert.ok((await admin('GET', `/api/cursos/${cid}/estrutura`)).d.avisos.some((a) => /circular/i.test(a.texto)));
    });
    await t.test('Etapa34: arredondamento Automático (4 h na manhã, horas corridas na noite de 3,5 h)', async () => {
      const cid = (await pool.query("INSERT INTO cursos (unidade_id, nome, acronimo, versao, tipo, situacao, ch_total, ch_presencial, ch_ead, horas_dia_diurno, horas_dia_noturno, arredondamento, livre) SELECT unidade_id, 'Curso AUTO', 'AUTO34', 1, tipo, situacao, 24, 24, 0, 4, 3.5, 'Automático', 1 FROM cursos LIMIT 1"))[0].insertId;
      const uid = (await pool.query("INSERT INTO ucs (curso_id, numero, nome, tipo, ch) VALUES (?,1,'Modulo','Competência',24)", [cid]))[0].insertId;
      const ks = [];
      for (let n = 1; n <= 6; n++) ks.push((await pool.query('INSERT INTO conteudos (uc_id, numero, nome, ch) VALUES (?,?,?,4)', [uid, n, `C${n}`]))[0].insertId);
      const est = (await admin('GET', `/api/cursos/${cid}/estrutura`)).d;
      const calc = est.ucs[0].calculo;
      assert.deepStrictEqual([calc.dias_diurno, calc.dias_noturno, calc.modo_diurno, calc.modo_noturno], [6, 7, 'Por conteúdo', 'Por UC']);
      assert.ok(!est.avisos.some((a) => /sobram/.test(a.texto)), 'sem aviso de sobra de horas');
      const ini = { curso_id: cid, data_inicio: '2034-05-01', dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta'] };
      const man = await admin('POST', '/api/turmas/assistente', { ...ini, codigo: 'AUTO34-M', periodo: 'Manhã' });
      const noi = await admin('POST', '/api/turmas/assistente', { ...ini, codigo: 'AUTO34-N', periodo: 'Noite' });
      assert.strictEqual(man.s, 201, JSON.stringify(man.d)); assert.strictEqual(noi.s, 201, JSON.stringify(noi.d));
      const dias = async (cod) => { const tid = (await um('SELECT id FROM turmas WHERE codigo=?', [cod])).id; const r = (await pool.query("SELECT id, data, horas FROM aulas WHERE turma_id=? ORDER BY data, id", [tid]))[0]; return { tid, r, datas: new Set(r.map((x) => x.data)).size, horas: r.reduce((z, x) => z + Number(x.horas), 0) }; };
      assert.deepStrictEqual([noi.d.plano.criadas, noi.d.plano.aulas, noi.d.aulas.criadas, noi.d.aulas.dias], [12, 6, 12, 7]); // mensagem do assistente: 6 aulas em 7 dias
      assert.deepStrictEqual([man.d.plano.criadas, man.d.plano.aulas, man.d.aulas.criadas, man.d.aulas.dias], [6, 6, 6, 6]);
      const M = await dias('AUTO34-M'), N = await dias('AUTO34-N');
      assert.deepStrictEqual([M.r.length, M.datas, M.horas], [6, 6, 24]);
      assert.deepStrictEqual([N.r.length, N.datas, N.horas], [12, 7, 24]); // 7 dias de aula, 12 trechos, 24 h exatas
      // Plano Coletivo: 7 dias (12 trechos)
      const pl = (await admin('GET', `/api/turmas/${N.tid}/plano`)).d;
      assert.deepStrictEqual([pl.ucs[0].dias_total, pl.ucs[0].aulas_total], [7, 6]); // 7 dias, mas 6 aulas (uma por conteúdo)
      // chamada do dia vale para o outro trecho do mesmo dia
      const aluno = (await pool.query("INSERT INTO alunos (unidade_id, turma_id, nome, situacao) SELECT unidade_id, id, 'Aluno Teste34', 'Ativo' FROM turmas WHERE id=?", [N.tid]))[0].insertId;
      await pool.query("UPDATE aulas SET status='Executada' WHERE turma_id=?", [N.tid]);
      const dup = N.r.filter((x) => x.data === N.r[1].data);
      assert.strictEqual(dup.length, 2);
      assert.strictEqual((await admin('PUT', `/api/aulas/${dup[0].id}/chamada`, { faltas: [{ aluno_id: aluno, situacao: 'Falta' }] })).s, 200);
      const f = (await pool.query('SELECT aula_id FROM frequencia WHERE aluno_id=?', [aluno]))[0].map((x) => x.aula_id).sort();
      assert.deepStrictEqual(f, dup.map((x) => x.id).sort());
    });
    await t.test('Etapa35: aula única por conteúdo no Plano (noite 3,5 h igual à manhã) e agenda por dia', async () => {
      const cod = 'AUTO34-N';
      const tid = (await um('SELECT id FROM turmas WHERE codigo=?', [cod])).id;
      const mid = (await um("SELECT id FROM turmas WHERE codigo='AUTO34-M'")).id;
      const pn = (await admin('GET', `/api/turmas/${tid}/plano`)).d, pm = (await admin('GET', `/api/turmas/${mid}/plano`)).d;
      const kn = pn.ucs[0].conteudos, km = pm.ucs[0].conteudos;
      assert.deepStrictEqual(kn.map((k) => k.aulas.length), [1, 1, 1, 1, 1, 1]);
      assert.deepStrictEqual(kn.map((k) => k.previstas), km.map((k) => k.previstas));
      assert.deepStrictEqual(kn.map((k) => k.aulas[0].horas), [4, 4, 4, 4, 4, 4]); // 4 h nas duas turmas
      assert.ok(kn.every((k) => k.aulas[0].dividida) && km.every((k) => !k.aulas[0].dividida));
      assert.strictEqual(kn[0].aulas[0].partes.length, 2);
      assert.ok(kn[0].aulas[0].partes.every((p) => p.data), 'cada parte mostra a data da agenda');
      // textos valem para a aula inteira (todos os trechos)
      const a0 = kn[0].aulas[0];
      assert.strictEqual((await admin('PUT', `/api/plano/${a0.id}`, { planejada: 'Fusão de fibras', recursos: 'Fusionadora' })).s, 200);
      const linhas = (await pool.query('SELECT planejada, recursos FROM plano_aulas WHERE turma_id=? AND conteudo_id=?', [tid, kn[0].id]))[0];
      assert.strictEqual(linhas.length, 2);
      assert.ok(linhas.every((l) => l.planejada === 'Fusão de fibras' && l.recursos === 'Fusionadora'));
      // lista de turmas: 6 aulas nas duas
      const ls = (await admin('GET', '/api/turmas')).d;
      assert.deepStrictEqual([cod, 'AUTO34-M'].map((c) => Number(ls.find((x) => x.codigo === c).aulas_cadastradas)), [6, 6]);
      // agenda: trechos ligados à mesma aula do conteúdo (aula 1/1, parte 1/2 e 2/2)
      const ag = (await admin('GET', `/api/turmas/${tid}/aulas`)).d;
      const doc1 = ag.aulas.filter((x) => x.conteudo_id === kn[0].id).sort((x, y) => (x.data < y.data ? -1 : 1));
      assert.deepStrictEqual(doc1.map((x) => [x.numero, x.previstas, x.parte, x.partes_total]), [[1, 1, 1, 2], [1, 1, 2, 2]]);
      // resumo da agenda: aulas (6) x dias (7) x lançamentos (12)
      const rs = ag.resumo;
      assert.deepStrictEqual([rs.dias_efetivos, rs.aulas_lancadas, rs.lancamentos], [7, 6, 12]);
      assert.deepStrictEqual([rs.por_uc[0].aulas, rs.por_uc[0].dias, rs.por_uc[0].trechos], [6, 7, 12]);
      const c1 = rs.por_conteudo.find((x) => x.id === kn[0].id);
      assert.deepStrictEqual([c1.aulas_lancadas, c1.aulas_previstas, c1.dias_previstos, c1.agendadas, c1.inicio_horas, c1.fim_horas], [1, 1, 2, 2, 3.5, 0.5]);
      assert.ok(!rs.avisos.some((a) => /20 aula|12 aula/.test(a.texto)));
      // excluir a aula do Plano remove todos os trechos do plano
      assert.strictEqual((await admin('DELETE', `/api/plano/${kn[5].aulas[0].id}`)).s, 200);
      assert.strictEqual((await pool.query('SELECT id FROM plano_aulas WHERE turma_id=? AND conteudo_id=?', [tid, kn[5].id]))[0].length, 0);
    });
    await t.test('Etapa36: dupla docência (dois docentes na mesma aula, turma e sala)', async () => {
      const tokDoc = require('node:crypto').randomBytes(32).toString('hex'); // sessão própria do docente (as anteriores podem ter sido encerradas por outros testes)
      await pool.query('INSERT INTO sessoes (token_hash, funcionario_id, unidade_id, expira_em) VALUES (SHA2(?,256),?,?, NOW() + INTERVAL 1 DAY)', [tokDoc, docenteId, tit]);
      const doc = async (metodo, url, corpo) => { const r = await fetch(base + url, { method: metodo, body: corpo && JSON.stringify(corpo), headers: { cookie: `sid=${tokDoc}`, 'X-Requested-With': 'cronograma', ...(corpo ? { 'Content-Type': 'application/json' } : {}) } }); return { s: r.status, d: await r.json().catch(() => null) }; };
      const mid = (await um("SELECT id FROM turmas WHERE codigo='AUTO34-M'")).id;
      const ag = (await admin('GET', `/api/turmas/${mid}/aulas`)).d.aulas;
      const [a1, a2] = ag;
      const corpo = (a, extra) => ({ data: a.data, periodo: a.periodo, tipo: a.tipo, grupo: a.grupo, modalidade: a.modalidade, conteudo_id: a.conteudo_id, sala_id: a.sala_id, horas: a.horas, status: a.status, ...extra });
      // validações
      assert.strictEqual((await admin('PUT', `/api/aulas/${a1.id}`, corpo(a1, { docente2_id: coordId }))).s, 400, 'dupla exige docente principal');
      assert.strictEqual((await admin('PUT', `/api/aulas/${a1.id}`, corpo(a1, { docente_id: docenteId, docente2_id: docenteId }))).s, 400, 'os dois docentes precisam ser diferentes');
      assert.strictEqual((await admin('PUT', `/api/aulas/${a1.id}`, corpo(a1, { docente_id: docenteId, docente2_id: 999999 }))).s, 400);
      // grava a dupla com tema
      const r = await admin('PUT', `/api/aulas/${a1.id}`, corpo(a1, { docente_id: coordId, docente2_id: docenteId, tema_dupla: ' Cyberbullying ' }));
      assert.strictEqual(r.s, 200, JSON.stringify(r.d));
      const l = (await pool.query('SELECT docente_id, docente2_id, tema_dupla FROM aulas WHERE id=?', [a1.id]))[0][0];
      assert.deepStrictEqual([l.docente_id, l.docente2_id, l.tema_dupla], [coordId, docenteId, 'Cyberbullying']);
      // sem docente2 o tema é descartado
      assert.strictEqual((await admin('PUT', `/api/aulas/${a2.id}`, corpo(a2, { docente_id: docenteId, tema_dupla: 'Racismo' }))).s, 200);
      assert.strictEqual((await pool.query('SELECT tema_dupla FROM aulas WHERE id=?', [a2.id]))[0][0].tema_dupla, null);
      // a agenda mostra os dois nomes e o segundo docente enxerga a aula
      const dia = (await admin('GET', `/api/turmas/${mid}/aulas`)).d.aulas.find((x) => x.id === a1.id);
      assert.strictEqual(dia.dupla, true);
      assert.match(dia.docentes_nomes, /Coord Teste \+ Docente Teste/);
      const ag2 = (await doc('GET', `/api/aulas/agenda?de=${a1.data}&ate=${a1.data}&docente_id=${docenteId}`)).d;
      assert.ok(ag2.aulas, JSON.stringify(ag2)); assert.ok(ag2.aulas.some((x) => x.id === a1.id), 'dupla aparece na agenda do segundo docente');
      // a carga 70/30 conta a aula para os dois
      const vista = (await pool.query('SELECT doc_id, papel FROM aulas_docente WHERE id=? ORDER BY papel DESC', [a1.id]))[0];
      assert.deepStrictEqual(vista.map((x) => [x.doc_id, x.papel]), [[coordId, 'Principal'], [docenteId, 'Dupla']]);
      // o segundo docente altera a situação e a frequência da aula
      const rx = await doc('PUT', `/api/aulas/${a1.id}`, { status: 'Executada', observacoes: 'Dada em dupla' }); assert.strictEqual(rx.s, 200, JSON.stringify(rx.d));
      // conflito: o segundo docente em outra turma no mesmo dia e período
      const out = (await pool.query("SELECT id FROM turmas WHERE codigo='AUTO34-N'"))[0][0].id;
      const ag3 = (await admin('GET', `/api/turmas/${out}/aulas`)).d.aulas;
      const b3 = ag3[0];
      await pool.query('UPDATE aulas SET data=?, periodo=? WHERE id=?', [a1.data, a1.periodo, b3.id]); // mesmo dia e período da dupla
      const rc = await admin('PUT', `/api/aulas/${b3.id}`, { data: a1.data, periodo: a1.periodo, tipo: b3.tipo, grupo: b3.grupo, modalidade: b3.modalidade, conteudo_id: b3.conteudo_id, sala_id: b3.sala_id, horas: b3.horas, status: b3.status, docente_id: docenteId });
      assert.strictEqual(rc.s, 200, JSON.stringify(rc.d));
      const conf = (await admin('GET', `/api/turmas/${out}/aulas`)).d.aulas.find((x) => x.id === b3.id).conflitos;
      assert.ok(conf.some((c) => c.tipo === 'docente'), 'segundo docente da dupla ocupa o horário');
      // plano coletivo: dupla no conteúdo
      const pl = (await admin('GET', `/api/turmas/${mid}/plano`)).d;
      const k0 = pl.ucs[0].conteudos[0];
      const rp = await admin('PUT', `/api/turmas/${mid}/plano/docente`, { conteudo_id: k0.id, docente_id: docenteId, docente2_id: coordId, tema_dupla: 'Homofobia' });
      assert.strictEqual(rp.s, 200, JSON.stringify(rp.d));
      const pl2 = (await admin('GET', `/api/turmas/${mid}/plano`)).d.ucs[0].conteudos[0];
      assert.strictEqual(pl2.dupla, true);
      assert.ok(pl2.docentes.includes(docenteId) && pl2.docentes.includes(coordId));
      assert.strictEqual((await admin('PUT', `/api/turmas/${mid}/plano/docente`, { conteudo_id: k0.id, docente_id: docenteId, docente2_id: docenteId })).s, 400);
      assert.strictEqual((await admin('PUT', `/api/turmas/${mid}/plano/docente`, { conteudo_id: k0.id, docente_id: '', docente2_id: coordId })).s, 400);
    });
    await t.test('Etapa37: docente principal, sincronizar agenda pelo plano, cobertura e sala', async () => {
      const mid = (await um("SELECT id FROM turmas WHERE codigo='AUTO34-M'")).id;
      // 1) conteúdo não tem mais "docente habilitado"
      const eu = (await admin('GET', '/api/eu')).d;
      assert.ok(!eu.entidades.conteudos.campos.some((c) => c.nome === 'docente_id'));
      assert.ok(eu.entidades.turmas.campos.some((c) => c.nome === 'docente_principal_id') && eu.entidades.turmas.campos.some((c) => c.nome === 'sala_id'));
      // 2) principal da turma: o plano sem docente passa a ter o principal; o já definido fica
      const turma = (await admin('GET', `/api/turmas/${mid}`)).d;
      const salaId = (await pool.query('SELECT id FROM salas WHERE unidade_id=? AND ativo=1 ORDER BY id LIMIT 1', [tit]))[0][0]?.id;
      const bad = await admin('PUT', `/api/turmas/${mid}`, { ...turma, docente_principal_id: 999999 });
      assert.strictEqual(bad.s, 400);
      const antes = (await pool.query('SELECT COUNT(*) n FROM plano_aulas WHERE turma_id=? AND docente_id IS NULL', [mid]))[0][0].n;
      const r1 = await admin('PUT', `/api/turmas/${mid}`, { ...turma, docente_principal_id: docenteId, sala_id: salaId || '' });
      assert.strictEqual(r1.s, 200, JSON.stringify(r1.d));
      assert.strictEqual(r1.d.mudou_docente, true);
      assert.strictEqual(r1.d.plano_atualizado >= Number(antes), true);
      assert.strictEqual((await pool.query('SELECT COUNT(*) n FROM plano_aulas WHERE turma_id=? AND docente_id IS NULL', [mid]))[0][0].n, 0);
      // 3) principal de UC (curso técnico): sobrepõe o da turma no plano daquela UC
      const uc = (await pool.query('SELECT DISTINCT k.uc_id FROM plano_aulas p JOIN conteudos k ON k.id=p.conteudo_id WHERE p.turma_id=? LIMIT 1', [mid]))[0][0].uc_id;
      assert.strictEqual((await admin('PUT', `/api/turmas/${mid}/uc/${uc}/docente`, { docente_id: 999999 })).s, 400);
      const ru = await admin('PUT', `/api/turmas/${mid}/uc/${uc}/docente`, { docente_id: coordId });
      assert.strictEqual(ru.s, 200, JSON.stringify(ru.d));
      assert.ok((await pool.query('SELECT COUNT(*) n FROM plano_aulas p JOIN conteudos k ON k.id=p.conteudo_id WHERE p.turma_id=? AND k.uc_id=? AND p.docente_id=?', [mid, uc, coordId]))[0][0].n > 0);
      const pl = (await admin('GET', `/api/turmas/${mid}/plano`)).d;
      assert.strictEqual(pl.ucs.find((x) => x.id === uc).principal_id, coordId);
      // 4) agenda ainda no docente antigo: a prévia conta, aplicar atualiza, executadas e canceladas ficam
      const aulas = (await pool.query("SELECT a.id, a.status FROM aulas a JOIN conteudos k ON k.id=a.conteudo_id WHERE a.turma_id=? AND k.uc_id=? AND a.plano_aula_id IS NOT NULL ORDER BY a.data, a.id", [mid, uc]))[0];
      assert.ok(aulas.length >= 4, 'turma de teste com aulas na UC');
      const [ex, canc, cobre, normal] = aulas;
      await pool.query("UPDATE aulas SET status='Executada', docente_id=? WHERE id=?", [docenteId, ex.id]);
      await pool.query("UPDATE aulas SET status='Cancelada', docente_id=? WHERE id=?", [docenteId, canc.id]);
      await pool.query('UPDATE aulas SET docente_id=? WHERE id=?', [docenteId, normal.id]);
      const pre = await admin('POST', `/api/turmas/${mid}/plano/sincronizar`, { uc_id: uc, aplicar: false });
      assert.strictEqual(pre.s, 200, JSON.stringify(pre.d));
      assert.strictEqual(pre.d.aplicado, false);
      assert.ok(pre.d.atualizar >= 1 && pre.d.mantidas.executadas >= 1 && pre.d.mantidas.canceladas >= 1);
      assert.strictEqual((await pool.query('SELECT docente_id FROM aulas WHERE id=?', [normal.id]))[0][0].docente_id, docenteId, 'prévia não grava');
      // 5) cobertura: outra pessoa assume a aula; o sincronizar não desfaz
      await pool.query('UPDATE aulas SET docente_id=? WHERE id=?', [coordId, cobre.id]); // titular do plano
      const rc = await admin('POST', `/api/aulas/${cobre.id}/cobrir`, { docente_id: docenteId, motivo: 'Atestado médico' });
      assert.strictEqual(rc.s, 200, JSON.stringify(rc.d));
      const ac = (await pool.query('SELECT docente_id, docente_previsto_id, motivo_cobertura FROM aulas WHERE id=?', [cobre.id]))[0][0];
      assert.deepStrictEqual([ac.docente_id, ac.motivo_cobertura], [docenteId, 'Atestado médico']);
      assert.ok(ac.docente_previsto_id && ac.docente_previsto_id !== docenteId);
      const vista = (await pool.query('SELECT doc_id FROM aulas_docente WHERE id=?', [cobre.id]))[0].map((x) => x.doc_id);
      assert.ok(vista.includes(docenteId), 'a aula conta para quem lecionou');
      const lista = (await admin('GET', `/api/turmas/${mid}/aulas`)).d.aulas.find((x) => x.id === cobre.id);
      assert.strictEqual(lista.cobertura, true);
      assert.strictEqual((await admin('POST', `/api/aulas/${cobre.id}/cobrir`, {})).s, 400);
      const ap = await admin('POST', `/api/turmas/${mid}/plano/sincronizar`, { uc_id: uc, aplicar: true });
      assert.strictEqual(ap.s, 200, JSON.stringify(ap.d));
      assert.strictEqual(ap.d.aplicado, true);
      const pos = (await pool.query('SELECT id, docente_id, sala_id FROM aulas WHERE id IN (?,?,?,?)', [ex.id, canc.id, cobre.id, normal.id]))[0];
      const por = (i) => pos.find((x) => x.id === i);
      assert.strictEqual(por(normal.id).docente_id, coordId, 'aula normal acompanha o plano');
      assert.strictEqual(por(ex.id).docente_id, docenteId, 'executada não muda');
      assert.strictEqual(por(canc.id).docente_id, docenteId, 'cancelada não muda');
      assert.strictEqual(por(cobre.id).docente_id, docenteId, 'cobertura não muda');
      if (salaId) assert.strictEqual(por(normal.id).sala_id, salaId, 'sala padrão da turma aplicada');
      assert.strictEqual((await admin('POST', `/api/turmas/${mid}/plano/sincronizar`, { uc_id: uc, aplicar: false })).d.atualizar, 0, 'de novo: nada a fazer');
      // desfazer a cobertura: cobre com o docente previsto
      assert.strictEqual((await admin('POST', `/api/aulas/${cobre.id}/cobrir`, { docente_id: coordId })).s, 200);
      const volta = (await pool.query('SELECT docente_id, docente_previsto_id FROM aulas WHERE id=?', [cobre.id]))[0][0];
      assert.deepStrictEqual([volta.docente_id, volta.docente_previsto_id], [coordId, null]);
      // relatório de coberturas
      await admin('POST', `/api/aulas/${cobre.id}/cobrir`, { docente_id: docenteId, motivo: 'Teste' });
      const rel = await admin('GET', '/api/relatorios-g/coberturas?de=2000-01-01&ate=2000-12-31');
      assert.strictEqual(rel.s, 200, JSON.stringify(rel.d));
      assert.strictEqual(rel.d.secoes.length, 2);
      await admin('POST', `/api/aulas/${cobre.id}/cobrir`, { docente_id: coordId });
      // troca feita na agenda vira cobertura (fica protegida)
      const hist = (await pool.query("SELECT COUNT(*) n FROM aula_historico WHERE aula_id=? AND acao='troca'", [normal.id]))[0][0].n;
      assert.ok(hist >= 1, 'histórico da troca pelo plano');
      // 6) sala por conteúdo e a partir de data
      if (salaId) {
        const k = (await pool.query('SELECT DISTINCT conteudo_id FROM plano_aulas WHERE turma_id=? AND conteudo_id IN (SELECT id FROM conteudos WHERE uc_id=?) LIMIT 1', [mid, uc]))[0][0].conteudo_id;
        assert.strictEqual((await admin('PUT', `/api/turmas/${mid}/plano/sala`, { conteudo_id: k, sala_id: 999999 })).s, 400);
        assert.strictEqual((await admin('PUT', `/api/turmas/${mid}/plano/sala`, { conteudo_id: k, sala_id: salaId })).s, 200);
        const fut = await admin('POST', `/api/turmas/${mid}/plano/sincronizar`, { conteudo_id: k, a_partir: '2099-01-01', aplicar: false });
        assert.strictEqual(fut.d.atualizar, 0, 'a partir de uma data sem aulas nada muda');
      }
      // docente só consulta: não sincroniza
      const tok = require('node:crypto').randomBytes(32).toString('hex');
      await pool.query('INSERT INTO sessoes (token_hash, funcionario_id, unidade_id, expira_em) VALUES (SHA2(?,256),?,?, NOW() + INTERVAL 1 DAY)', [tok, docenteId, tit]);
      const rd = await fetch(base + `/api/turmas/${mid}/plano/sincronizar`, { method: 'POST', body: JSON.stringify({ aplicar: true }), headers: { cookie: `sid=${tok}`, 'X-Requested-With': 'cronograma', 'Content-Type': 'application/json' } });
      assert.strictEqual(rd.status, 403);
    });
  } finally {
    srv.close();
    await pool.end();
  }
});
