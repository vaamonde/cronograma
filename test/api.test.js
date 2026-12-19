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
      assert.strictEqual((await admin('GET', '/api/anos/2030/resumo')).d.meses[6].uteis.Noite, 20);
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
  } finally {
    srv.close();
    await pool.end();
  }
});
