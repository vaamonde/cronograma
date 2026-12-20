// Testes da API. Exigem banco de testes VAZIO e TESTE_DB=1.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

test('API', { skip: process.env.TESTE_DB !== '1' && 'defina TESTE_DB=1' }, async (t) => {
  const raiz = path.join(__dirname, '..');
  execFileSync(process.execPath, ['scripts/init-db.js'], { cwd: raiz, env: process.env });
  const app = require('../src/app');
  const { pool, um } = require('../src/db');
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
      assert.deepStrictEqual(lote.d, { criados: 3, ignorados: 0 });
      assert.strictEqual((await admin('POST', '/api/feriados', { data: '2030-07-05', tipo: 'Feriado', descricao: 'x', periodos: ['Noite'] })).s, 409);
      assert.strictEqual((await admin('GET', '/api/anos/2030/resumo')).d.meses[6].uteis.Noite, 23); // recesso não entra: só feriados e emendas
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
      // gerar aulas: 30h, 14h e 40h em aulas de 3,5h = 9 + 4 + 12
      assert.strictEqual((await doc('POST', `/api/turmas/${tid}/plano/gerar`, {})).s, 403);
      assert.deepStrictEqual((await admin('POST', `/api/turmas/${tid}/plano/gerar`, {})).d, { criadas: 25 });
      assert.deepStrictEqual((await admin('POST', `/api/turmas/${tid}/plano/gerar`, {})).d, { criadas: 0 });
      let p = (await admin('GET', `/api/turmas/${tid}/plano`)).d;
      const conts = p.ucs.find((x) => x.numero === 1).conteudos;
      assert.deepStrictEqual(conts.map((k) => [k.previstas, k.aulas.length]), [[9, 9], [4, 4], [12, 12]]);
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
      assert.ok(p.avisos.some((a) => a.nivel === 'danger' && a.texto.includes('pede 12')));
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
  } finally {
    srv.close();
    await pool.end();
  }
});
