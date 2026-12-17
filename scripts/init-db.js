// Cria as tabelas e os dados iniciais (pode ser executado novamente sem apagar nada)
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');
const config = require('../src/config');
const { pool, q, um } = require('../src/db');
const { gerarHash, MODULOS } = require('../src/auth');

const GRUPOS = {
  Administrador: ['Acesso total', Object.fromEntries(Object.keys(MODULOS).map((m) => [m, 3]))],
  'Coordenação': ['Planejamento e equipe', { anos: 2, unidades: 1, feriados: 3, funcionarios: 2, salas: 3, documentos: 3, aparencia: 2 }],
  Docente: ['Consulta de calendário e salas', { anos: 1, feriados: 1, salas: 1 }],
  'Secretaria e Apoio': ['Apoio administrativo', { anos: 1, feriados: 2, funcionarios: 1, salas: 2, documentos: 2 }],
  'Recepção': ['Consulta', { feriados: 1, salas: 1 }],
};
const DOCS = [
  ['Primeiros passos', 'Ordem de cadastro', '1. Unidades (a primeira é pedida no primeiro acesso)\n2. Ano letivo\n3. Feriados, emendas, férias e reuniões\n4. Salas e laboratórios\n5. Docentes e equipe (com jornada, unidades e acesso)\n\nConfira os alertas no Painel.'],
  ['Calendário', 'Como lançar férias ou recesso', 'Abra Feriados e Emendas > Período. Informe a data inicial, a final, o tipo, a descrição e os períodos sem aula. Fins de semana são ignorados (sábado entra se o período Sábado estiver marcado).'],
  ['Calendário', 'Como são calculados os dias úteis', 'Segunda a sexta, descontando os lançamentos da unidade em cada período (manhã, tarde, noite). Semanas são as semanas de segunda a domingo com dias no mês.'],
  ['Equipe', 'Férias dos docentes', 'O docente solicita em Meu perfil. A coordenação aprova em Docentes e Equipe (há um alerta no Painel).'],
  ['Acesso', 'Criar um usuário', 'Abra o cadastro do funcionário, preencha Login, Senha provisória e marque os grupos. No primeiro acesso ele define a própria senha.\n\nBloquear: impede o acesso e mantém a pessoa na equipe.\nDesativar (desligar Ativo): para quem saiu.\nExcluir: apaga o cadastro (o admin não pode ser excluído).'],
];

async function main() {
  const { database, ...semBanco } = config.db;
  let c;
  try {
    c = await mysql.createConnection({ ...config.db, multipleStatements: true });
  } catch (e) {
    if (e.code !== 'ER_BAD_DB_ERROR') throw e;
    // banco ainda não existe: tenta criar com o próprio usuário informado
    c = await mysql.createConnection({ ...semBanco, multipleStatements: true });
    await c.query('CREATE DATABASE ?? CHARACTER SET utf8mb4', [database]);
    await c.changeUser({ database });
  }
  const [antigo] = await c.query(`SELECT 1 FROM information_schema.tables t WHERE t.table_schema=DATABASE() AND t.table_name='funcionarios'
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema=DATABASE() AND c.table_name='funcionarios' AND c.column_name='sistema')`);
  if (antigo.length) {
    await c.end();
    throw new Error('O banco tem tabelas da versão anterior. Para começar do zero, informe um banco vazio.');
  }
  await c.query(fs.readFileSync(path.join(__dirname, '../db/schema.sql'), 'utf8'));
  await c.end();

  if (!await um('SELECT id FROM grupos LIMIT 1')) {
    for (const [nome, [descricao, perms]] of Object.entries(GRUPOS)) {
      const { insertId } = await q('INSERT INTO grupos SET ?', [{ nome, descricao }]);
      await q('INSERT INTO grupo_permissoes VALUES ?', [Object.entries(perms).map(([m, n]) => [insertId, m, n])]);
    }
  }
  if (!await um('SELECT id FROM documentos LIMIT 1')) {
    await q('INSERT INTO documentos (categoria, titulo, conteudo) VALUES ?', [DOCS]);
  }
  if (!await um('SELECT id FROM funcionarios WHERE sistema=1')) {
    // Senha inicial "admin": o sistema obriga a troca no primeiro acesso
    const { insertId } = await q('INSERT INTO funcionarios SET ?', [{ nome: 'Administrador do Sistema', perfil: 'Administrador', login: 'admin', senha_hash: await gerarHash('admin'), todas_unidades: 1, sistema: 1 }]);
    await q("INSERT INTO funcionario_grupo SELECT ?, id FROM grupos WHERE nome='Administrador'", [insertId]);
    console.log('Usuário inicial: admin   Senha: admin (troca obrigatória no primeiro acesso)');
  }
  console.log('Banco pronto.');
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => pool.end());
