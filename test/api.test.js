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
  } finally {
    srv.close();
    await pool.end();
  }
});
