// Cria as tabelas e os dados iniciais (pode ser executado novamente sem apagar nada)
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');
const config = require('../src/config');
const { pool, q, um } = require('../src/db');
const { gerarHash, MODULOS } = require('../src/auth');
const { PADROES } = require('../src/lib/listas-padrao');

const GRUPOS = {
  Administrador: ['Acesso total', Object.fromEntries(Object.keys(MODULOS).map((m) => [m, 3]))],
  'Coordenação': ['Planejamento e equipe', { anos: 2, unidades: 1, feriados: 3, funcionarios: 2, salas: 3, documentos: 3, aparencia: 2 }],
  Docente: ['Consulta de calendário e salas', { anos: 1, feriados: 1, salas: 1 }],
  'Secretaria e Apoio': ['Apoio administrativo', { anos: 1, feriados: 2, funcionarios: 1, salas: 2, documentos: 2 }],
  'Recepção': ['Consulta', { feriados: 1, salas: 1 }],
};
const DOCS = [
  ['Primeiros passos', 'Ordem de cadastro', '1. Unidades (a primeira é pedida no primeiro acesso)\n2. Ano letivo\n3. Feriados, emendas, férias e reuniões\n4. Salas e laboratórios\n5. Docentes e equipe (com jornada, unidades e acesso)\n6. Cursos (saídas intermediárias, UCs, conteúdos e indicadores)\n\nConfira os alertas no Painel.'],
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

  // v1.3: colunas novas em tabelas que já existiam (bancos da 1.0 a 1.2) e listas personalizáveis
  const coluna = async (tabela, nome, definicao) => {
    if (!await um('SELECT 1 x FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?', [tabela, nome])) {
      await q(`ALTER TABLE ?? ADD COLUMN ?? ${definicao}`, [tabela, nome]);
    }
  };
  await coluna('unidades', 'gerente_nome', 'VARCHAR(120)'); await coluna('unidades', 'gerente_email', 'VARCHAR(160)');
  await coluna('funcionarios', 'linkedin', 'VARCHAR(500)'); await coluna('funcionarios', 'instagram', 'VARCHAR(500)'); await coluna('funcionarios', 'escolaridade', 'VARCHAR(255)');
  await coluna('preferencias', 'menu_layout', 'TEXT NULL');
  await coluna('funcionarios', 'coordenador_id', 'INT NULL');
  await coluna('funcionarios', 'login_em', 'DATETIME NULL'); await coluna('funcionarios', 'login_anterior', 'DATETIME NULL');
  await coluna('aulas', 'uc_id', 'INT NULL AFTER conteudo_id');
  await coluna('alunos', 'condicoes', 'VARCHAR(500) NULL');
  await coluna('preferencias', 'alerta_email', 'TINYINT(1) NOT NULL DEFAULT 0');
  await q("ALTER TABLE atividades_externas MODIFY computa VARCHAR(20) NOT NULL DEFAULT 'Conteúdo'");
  await coluna('feriados', 'aplica_a', "VARCHAR(10) NOT NULL DEFAULT 'Todas'");
  await coluna('turmas', 'dia_ead', 'VARCHAR(10) NULL');
  await coluna('ucs', 'apos_ucs', "VARCHAR(100) NOT NULL DEFAULT ''");
  await coluna('ucs', 'concomitante_ucs', "VARCHAR(100) NOT NULL DEFAULT ''");
  await coluna('feriados', 'hora_ini', 'TIME NULL');
  await coluna('feriados', 'hora_fim', 'TIME NULL');
  await coluna('materiais', 'preco_medio', 'DECIMAL(12,2) NULL'); await coluna('locais_estoque', 'chave_em', 'VARCHAR(120) NULL'); await coluna('locais_estoque', 'baixa_por_contagem', 'TINYINT(1) NOT NULL DEFAULT 0');
  await coluna('cursos', 'area', 'VARCHAR(60) NULL'); await coluna('alertas', 'curso_id', 'INT NULL'); await coluna('alertas', 'pessoa_id', 'INT NULL');
  await coluna('turmas', 'id_ss', 'VARCHAR(30)'); await coluna('turmas', 'qtd_alunos_inicio', 'INT');
  await coluna('salas', 'externo_local', 'VARCHAR(120)'); await coluna('salas', 'externo_contato', 'VARCHAR(120)'); await coluna('salas', 'externo_endereco', 'VARCHAR(200)');
  if (!await um("SELECT 1 x FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='feriados' AND column_name='turma_id'")) {
    await q('ALTER TABLE feriados ADD COLUMN turma_id INT NULL, ADD INDEX (turma_id), ADD CONSTRAINT fk_feriados_turma FOREIGN KEY (turma_id) REFERENCES turmas(id) ON DELETE CASCADE');
  }
  if (!await um("SELECT nome FROM migracoes WHERE nome='listas-1.3'")) {
    // ENUMs viram texto para a unidade poder criar novos tipos, perfis e situações
    await q('ALTER TABLE feriados MODIFY tipo VARCHAR(60) NOT NULL');
    await q('ALTER TABLE funcionarios MODIFY perfil VARCHAR(60) NOT NULL');
    await q('ALTER TABLE salas MODIFY tipo VARCHAR(60) NOT NULL');
    await q('ALTER TABLE cursos MODIFY tipo VARCHAR(60) NOT NULL, MODIFY situacao VARCHAR(60) NOT NULL DEFAULT \'Em cadastro\'');
    await q('ALTER TABLE turmas MODIFY situacao VARCHAR(60) NOT NULL DEFAULT \'Planejada\'');
    await q("INSERT INTO migracoes (nome) VALUES ('listas-1.3')");
  }
  // listas novas entram a cada versão, sem mexer nas que a unidade já personalizou
  for (const [chave, p] of Object.entries(PADROES)) {
    if (!await um('SELECT id FROM listas_opcoes WHERE chave=? LIMIT 1', [chave])) {
      await q('INSERT INTO listas_opcoes (chave, valor, ordem, unidade_id) VALUES ?', [p.itens.map((v, i) => [chave, v, i, null])]);
    }
  }

  if (!await um('SELECT id FROM grupos LIMIT 1')) {
    for (const [nome, [descricao, perms]] of Object.entries(GRUPOS)) {
      const { insertId } = await q('INSERT INTO grupos SET ?', [{ nome, descricao }]);
      await q('INSERT INTO grupo_permissoes VALUES ?', [Object.entries(perms).map(([m, n]) => [insertId, m, n])]);
    }
  }
  // v1.1: novos módulos entram nos grupos padrão uma única vez (não desfaz ajustes feitos depois)
  if (!await um("SELECT nome FROM migracoes WHERE nome='perm-cursos-1.1'")) {
    const NOVOS = { Administrador: 3, 'Coordenação': 3, Docente: 1, 'Secretaria e Apoio': 1 };
    for (const [grupo, nivel] of Object.entries(NOVOS)) {
      const g = await um('SELECT id FROM grupos WHERE nome=?', [grupo]);
      if (!g) continue;
      const mods = ['cursos', 'ucs', 'conteudos', 'indicadores'].map((m) => [g.id, m, nivel]);
      await q('INSERT IGNORE INTO grupo_permissoes VALUES ?', [mods]);
    }
    await q("INSERT INTO migracoes (nome) VALUES ('perm-cursos-1.1')");
  }
  // v2.4: reservas de espaços e parceiros nos grupos padrão (uma única vez)
  if (!await um("SELECT nome FROM migracoes WHERE nome='perm-reservas-2.4'")) {
    const NIV = { Administrador: [3, 3], 'Coordenação': [3, 3], Docente: [2, 1], 'Secretaria e Apoio': [2, 2], 'Recepção': [1, 1] };
    for (const [grupo, n] of Object.entries(NIV)) {
      const g = await um('SELECT id FROM grupos WHERE nome=?', [grupo]);
      if (g) await q('INSERT IGNORE INTO grupo_permissoes VALUES ?', [['reservas', 'parceiros'].map((m, i) => [g.id, m, n[i]])]);
    }
    await q("INSERT INTO migracoes (nome) VALUES ('perm-reservas-2.4')");
  }
  // v2.6: projetos (PI e Lab Maker) nos grupos padrão (uma única vez)
  if (!await um("SELECT nome FROM migracoes WHERE nome='perm-gprojetos-2.6'")) {
    const NIV = { Administrador: 3, 'Coordenação': 3, Docente: 2, 'Secretaria e Apoio': 1 };
    for (const [grupo, n] of Object.entries(NIV)) {
      const g = await um('SELECT id FROM grupos WHERE nome=?', [grupo]);
      if (g) await q('INSERT IGNORE INTO grupo_permissoes VALUES ?', [[[g.id, 'gprojetos', n]]]);
    }
    await q("INSERT INTO migracoes (nome) VALUES ('perm-gprojetos-2.6')");
  }
  // v2.8: Quadro de Avisos (coordenação publica e gerencia; apoio publica; os demais leem)
  if (!await um("SELECT nome FROM migracoes WHERE nome='perm-avisos-2.8'")) {
    const NIV = { Administrador: 3, 'Coordenação': 3, Docente: 1, 'Secretaria e Apoio': 2, 'Recepção': 1 };
    for (const [grupo, n] of Object.entries(NIV)) {
      const g = await um('SELECT id FROM grupos WHERE nome=?', [grupo]);
      if (g) await q('INSERT IGNORE INTO grupo_permissoes VALUES ?', [[[g.id, 'avisos', n]]]);
    }
    await q("INSERT INTO migracoes (nome) VALUES ('perm-avisos-2.8')");
  }
  // v2.10: Banco de horas dos docentes (somente coordenação e administração)
  if (!await um("SELECT nome FROM migracoes WHERE nome='perm-bancohoras-2.10'")) {
    for (const grupo of ['Administrador', 'Coordenação']) {
      const g = await um('SELECT id FROM grupos WHERE nome=?', [grupo]);
      if (g) await q('INSERT IGNORE INTO grupo_permissoes VALUES ?', [[[g.id, 'bancohoras', 3]]]);
    }
    await q("INSERT INTO migracoes (nome) VALUES ('perm-bancohoras-2.10')");
  }
  // v2.10.1: o docente vê e lança só o próprio banco de horas (nível 1); a coordenação confere e corrige todos
  if (!await um("SELECT nome FROM migracoes WHERE nome='perm-bancohoras-docente-2.10.1'")) {
    const g = await um("SELECT id FROM grupos WHERE nome='Docente'");
    if (g) await q('INSERT IGNORE INTO grupo_permissoes VALUES ?', [[[g.id, 'bancohoras', 1]]]);
    await q("INSERT INTO migracoes (nome) VALUES ('perm-bancohoras-docente-2.10.1')");
  }
  // v2.10.2: novos tipos de dia sem aula (Dia Abonado e Dispensa da unidade) nas listas já personalizadas
  if (!await um("SELECT nome FROM migracoes WHERE nome='tipos-feriado-2.10.2'")) {
    if (await um("SELECT id FROM listas_opcoes WHERE chave='tipo_feriado' LIMIT 1")) {
      for (const v of ['Dia Abonado', 'Dispensa da unidade']) {
        if (!await um("SELECT id FROM listas_opcoes WHERE chave='tipo_feriado' AND valor=? AND unidade_id IS NULL", [v])) {
          await q("INSERT INTO listas_opcoes (chave, valor, ordem, unidade_id) VALUES ('tipo_feriado', ?, 90, NULL)", [v]);
        }
      }
    }
    await q("INSERT INTO migracoes (nome) VALUES ('tipos-feriado-2.10.2')");
  }
  // v2.10.6: histórico de áreas (rodízio) começa com as áreas que cada pessoa já tem
  if (!await um("SELECT nome FROM migracoes WHERE nome='areas-hist-2.10.6'")) {
    await q('INSERT INTO funcionario_areas_hist (funcionario_id, area, desde) SELECT funcionario_id, area, CURDATE() FROM funcionario_areas');
    await q("INSERT INTO migracoes (nome) VALUES ('areas-hist-2.10.6')");
  }
  if (!await um('SELECT id FROM documentos LIMIT 1')) {
    await q('INSERT INTO documentos (categoria, titulo, conteudo) VALUES ?', [DOCS]);
  }
  // v1.2: novos módulos nos grupos padrão (uma única vez) e modelos de feedback iniciais
  if (!await um("SELECT nome FROM migracoes WHERE nome='perm-turmas-1.2'")) {
    // [turmas, planos, projetos, feedbacks, afinidades]; Docente edita o que é seu (planos e afinidades nível 2)
    const NIVEIS = { Administrador: [3, 3, 3, 3, 3], 'Coordenação': [3, 3, 3, 3, 3], Docente: [1, 2, 2, 2, 2], 'Secretaria e Apoio': [2, 1, 1, 1, 1] };
    for (const [grupo, n] of Object.entries(NIVEIS)) {
      const g = await um('SELECT id FROM grupos WHERE nome=?', [grupo]);
      if (!g) continue;
      const mods = ['turmas', 'planos', 'projetos', 'feedbacks', 'afinidades'].map((m, i) => [g.id, m, n[i]]);
      await q('INSERT IGNORE INTO grupo_permissoes VALUES ?', [mods]);
    }
    if (!await um('SELECT id FROM feedbacks LIMIT 1')) {
      const MODELOS = [
        ['Avaliativo', 'Resultado da UC com base nos indicadores', 'Com base nos indicadores de desempenho desta UC, seu resultado foi classificado como [nível de desempenho]. Você demonstrou [pontos fortes], mas também apresentou limitações em [pontos fracos]. A avaliação considerou sua participação, entrega de atividades, domínio dos conteúdos e aplicação prática. Recomendamos revisar [conteúdo ou estratégia] para consolidar o aprendizado e garantir melhor desempenho nas próximas unidades.'],
        ['Construtivo', 'Bom entendimento com pontos a aprimorar', 'Você demonstrou um bom entendimento dos conceitos de [conteúdo da UC], especialmente ao aplicar [exemplo de aplicação]. No entanto, observamos que há espaço para aprimorar sua abordagem em [indicador específico], principalmente ao lidar com [situação prática]. Para avançar, sugerimos revisar [recurso didático] e praticar com [estratégia de aprendizagem], o que pode fortalecer sua trajetória rumo aos objetivos de aprendizagem desta UC.'],
        ['Formativo', 'Evolução ao longo da unidade', 'Ao longo desta unidade, você demonstrou evolução significativa em [indicador ou habilidade], especialmente ao aplicar [estratégia de aprendizagem]. Ainda que alguns pontos, como [conteúdo específico], exijam mais atenção, seu progresso é evidente. Continue utilizando os recursos disponíveis e participando ativamente das atividades, pois isso contribui diretamente para o alcance dos objetivos de aprendizagem.'],
        ['Negativo', 'Dificuldades na assimilação', 'Durante esta UC, percebemos dificuldades na assimilação de [conteúdo ou indicador], o que impactou seu desempenho em [atividade ou avaliação]. É importante retomar os conceitos abordados em [recurso didático] e buscar apoio com o professor para esclarecer dúvidas. Acreditamos no seu potencial e estamos disponíveis para ajudá-lo a superar esses desafios e retomar sua trajetória de forma positiva.'],
      ];
      for (const [tipo, titulo, descricao] of MODELOS) await q('INSERT INTO feedbacks (unidade_id, tipo, titulo, descricao) VALUES (NULL,?,?,?)', [tipo, titulo, descricao]);
    }
    await q("INSERT INTO migracoes (nome) VALUES ('perm-turmas-1.2')");
  }
  // v1.3: listas, alunos e informações restritas nos grupos padrão (uma única vez)
  if (!await um("SELECT nome FROM migracoes WHERE nome='perm-alunos-1.3'")) {
    // [listas, alunos, alunos_restrito]
    const NIVEIS = { Administrador: [3, 3, 2], 'Coordenação': [3, 3, 2], Docente: [0, 2, 0], 'Secretaria e Apoio': [0, 2, 0], 'Recepção': [0, 1, 0] };
    for (const [grupo, n] of Object.entries(NIVEIS)) {
      const g = await um('SELECT id FROM grupos WHERE nome=?', [grupo]);
      if (!g) continue;
      const mods = ['listas', 'alunos', 'alunos_restrito'].map((m, i) => [g.id, m, n[i]]).filter((x) => x[2] > 0);
      if (mods.length) await q('INSERT IGNORE INTO grupo_permissoes VALUES ?', [mods]);
    }
    await q("INSERT INTO migracoes (nome) VALUES ('perm-alunos-1.3')");
  }
  // v1.5: relatórios, alertas, mensagens e chat liberados para todos os grupos (uma única vez)
  if (!await um("SELECT nome FROM migracoes WHERE nome='perm-comunicacao-1.5'")) {
    for (const g of await q('SELECT id, nome FROM grupos')) {
      const moderador = ['Administrador', 'Coordenação'].includes(g.nome) ? 3 : 1;
      for (const [m, n] of [['relatorios', 1], ['alertas', 1], ['mensagens', 1], ['chat', moderador]]) await q('INSERT IGNORE INTO grupo_permissoes VALUES (?,?,?)', [g.id, m, n]);
    }
    await q("INSERT INTO migracoes (nome) VALUES ('perm-comunicacao-1.5')");
  }
  // v1.6: logs, inventário e estoque; áreas Almoxarifado e Manutenção (uma única vez)
  await coluna('alertas', 'modulo', "VARCHAR(20) NOT NULL DEFAULT 'aulas'");
  if (!await um("SELECT nome FROM migracoes WHERE nome='perm-inventario-1.6'")) {
    const BASE = { anos: 1, feriados: 1, salas: 1, relatorios: 1, alertas: 1, mensagens: 1, chat: 1, logs: 1 };
    const NOVOS_GRUPOS = {
      'Almoxarifado': ['Estoque geral, solicitações e inventário', { ...BASE, inventario: 3, estoque: 3 }],
      'Manutenção': ['Chamados, manutenção e inventário de equipamentos', { ...BASE, inventario: 3, estoque: 2 }],
    };
    for (const [nome, [descricao, perms]] of Object.entries(NOVOS_GRUPOS)) {
      if (!await um('SELECT id FROM grupos WHERE nome=?', [nome])) {
        const { insertId } = await q('INSERT INTO grupos SET ?', [{ nome, descricao }]);
        await q('INSERT INTO grupo_permissoes VALUES ?', [Object.entries(perms).map(([m, n]) => [insertId, m, n])]);
      }
    }
    const NIVEIS = { Administrador: [3, 3, 3], 'Coordenação': [2, 2, 2], 'Secretaria e Apoio': [2, 2, 1] }; // inventario, estoque, logs
    for (const g of await q("SELECT id, nome FROM grupos WHERE nome NOT IN ('Almoxarifado','Manutenção')")) {
      const [inv, est, log] = NIVEIS[g.nome] || [1, 1, 1];
      for (const [m, n] of [['inventario', inv], ['estoque', est], ['logs', log]]) await q('INSERT IGNORE INTO grupo_permissoes VALUES (?,?,?)', [g.id, m, n]);
    }
    // histórico anterior da trilha de auditoria passa a aparecer no log
    await q(`INSERT INTO logs (quando, funcionario_id, usuario_nome, unidade_id, acao, funcao, entidade, registro_id, descricao, ip)
      SELECT a.quando, a.funcionario_id, f.nome, a.unidade_id, CASE a.acao WHEN 'incluir' THEN 'criar' WHEN 'entrar' THEN 'acesso' ELSE a.acao END, 'Histórico anterior à versão 1.6', a.entidade, a.registro_id,
        CONCAT(a.acao, ' em ', a.entidade), a.ip FROM auditoria a LEFT JOIN funcionarios f ON f.id=a.funcionario_id`);
    await q("INSERT INTO migracoes (nome) VALUES ('perm-inventario-1.6')");
  }
  // v1.7: colunas novas (perc. 70/30, formação MEC, andar da sala, observação da TV, chamada, tema padrão)
  await coluna('funcionarios', 'perc_sala', 'TINYINT NOT NULL DEFAULT 70'); await coluna('funcionarios', 'formacao_docencia', 'VARCHAR(255)');
  await coluna('aulas', 'chamada_em', 'DATETIME NULL'); await coluna('aulas', 'obs_tv', 'VARCHAR(120) NULL');
  await coluna('salas', 'andar', 'VARCHAR(30) NULL');
  await coluna('sessoes', 'ultimo_uso', 'DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP');
  await coluna('equipamentos', 'foto', 'VARCHAR(60) NULL'); await coluna('materiais', 'foto', 'VARCHAR(60) NULL'); await coluna('materiais', 'link_referencia', 'VARCHAR(500) NULL');
  await coluna('estoque_mov', 'solicitacao_id', 'INT NULL'); await coluna('estoque_mov', 'estornado', 'TINYINT(1) NOT NULL DEFAULT 0'); await coluna('estoque_mov', 'estorno_de', 'BIGINT NULL');
  await coluna('solicitacoes', 'editado_em', 'DATETIME NULL');
  await coluna('unidade_aparencia', 'tema_padrao', "VARCHAR(10) NOT NULL DEFAULT 'claro'");
  await coluna('plano_aulas', 'horas', 'DECIMAL(3,1) NULL'); await coluna('plano_aulas', 'dia_uc', 'INT NULL'); await coluna('plano_aulas', 'aula_n', 'INT NULL');
  // v2.10.16: dupla docência (segundo docente e tema transversal na aula e no plano)
  for (const tb of ['aulas', 'plano_aulas']) { await coluna(tb, 'docente2_id', 'INT NULL'); await coluna(tb, 'tema_dupla', 'VARCHAR(120) NULL'); }
  for (const tb of ['aulas', 'plano_aulas']) {
    if (!await um("SELECT 1 x FROM information_schema.table_constraints WHERE table_schema=DATABASE() AND table_name=? AND constraint_name=?", [tb, `fk_${tb}_docente2`])) await q(`ALTER TABLE ${tb} ADD CONSTRAINT fk_${tb}_docente2 FOREIGN KEY (docente2_id) REFERENCES funcionarios(id) ON DELETE SET NULL`);
  }
  // v2.10.17: docente principal (turma livre e UC do curso técnico), sala padrão, cobertura de aula
  await coluna('turmas', 'docente_principal_id', 'INT NULL');
  await coluna('turmas', 'sala_id', 'INT NULL');
  await coluna('plano_aulas', 'sala_id', 'INT NULL');
  await coluna('aulas', 'docente_previsto_id', 'INT NULL');
  await coluna('aulas', 'motivo_cobertura', 'VARCHAR(200) NULL');
  await q(`CREATE TABLE IF NOT EXISTS turma_uc_docentes (
    turma_id INT NOT NULL, uc_id INT NOT NULL, docente_id INT NULL,
    PRIMARY KEY (turma_id, uc_id),
    CONSTRAINT fk_tud_turma FOREIGN KEY (turma_id) REFERENCES turmas(id) ON DELETE CASCADE,
    CONSTRAINT fk_tud_uc FOREIGN KEY (uc_id) REFERENCES ucs(id) ON DELETE CASCADE,
    CONSTRAINT fk_tud_docente FOREIGN KEY (docente_id) REFERENCES funcionarios(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  // uma linha por docente da aula (principal e dupla): carga 70/30, agenda e relatórios do docente contam a aula para os dois
  await q("CREATE OR REPLACE VIEW aulas_docente AS SELECT a.*, a.docente_id doc_id, 'Principal' papel FROM aulas a WHERE a.docente_id IS NOT NULL UNION ALL SELECT a.*, a.docente2_id, 'Dupla' FROM aulas a WHERE a.docente2_id IS NOT NULL");
  // v2.10.14: numera as aulas do conteúdo (trechos do mesmo dia/aula de referência compartilham o nº); só linhas ainda sem número
  {
    const { numerarAulas } = require('../src/lib/distribuicao');
    const lin = await q(`SELECT p.id, p.turma_id, p.conteudo_id, COALESCE(p.horas, t.horas_dia) horas, c.horas_dia_diurno ref FROM plano_aulas p
      JOIN turmas t ON t.id=p.turma_id JOIN cursos c ON c.id=t.curso_id WHERE p.turma_id IN (SELECT turma_id FROM plano_aulas WHERE aula_n IS NULL) ORDER BY p.turma_id, p.conteudo_id, p.numero`);
    let i = 0;
    while (i < lin.length) {
      let j = i; while (j < lin.length && lin[j].turma_id === lin[i].turma_id && lin[j].conteudo_id === lin[i].conteudo_id) j++;
      const grupo = lin.slice(i, j).map((x, n) => ({ id: x.id, numero: n + 1, horas: Number(x.horas) }));
      numerarAulas(grupo, Number(lin[i].ref) || Number(lin[i].horas));
      for (const g of grupo) await q('UPDATE plano_aulas SET aula_n=? WHERE id=?', [g.aula_n, g.id]);
      i = j;
    }
  }
  await coluna('salas', 'modo_uso', "VARCHAR(30) NOT NULL DEFAULT 'Aula fixa'"); await coluna('salas', 'responsavel_id', 'INT NULL');
  await coluna('cursos', 'livre', 'TINYINT(1) NOT NULL DEFAULT 0'); await coluna('ucs', 'origem_uc_id', 'INT NULL');
  if (!await um("SELECT nome FROM migracoes WHERE nome='perm-etapa08-1.7'")) {
    // relatórios: coordenação cria painéis de TV (nível 3); chamada usa o módulo Aulas já existente
    for (const g of await q("SELECT id FROM grupos WHERE nome IN ('Administrador','Coordenação')")) await q("UPDATE grupo_permissoes SET nivel=3 WHERE grupo_id=? AND modulo='relatorios'", [g.id]);
    await q("INSERT INTO migracoes (nome) VALUES ('perm-etapa08-1.7')");
  }
  // v1.4: módulo Aulas nos grupos padrão (uma única vez)
  if (!await um("SELECT nome FROM migracoes WHERE nome='perm-aulas-1.4'")) {
    const NIVEIS = { Administrador: 3, 'Coordenação': 3, Docente: 2, 'Secretaria e Apoio': 1, 'Recepção': 1 };
    for (const [grupo, n] of Object.entries(NIVEIS)) {
      const g = await um('SELECT id FROM grupos WHERE nome=?', [grupo]);
      if (g) await q('INSERT IGNORE INTO grupo_permissoes VALUES (?,?,?)', [g.id, 'aulas', n]);
    }
    await q("INSERT INTO migracoes (nome) VALUES ('perm-aulas-1.4')");
  }
  const DOC_ESCALA = 'Na ficha do docente preencha entrada e saída de cada dia: são cinco dias de trabalho e dois de descanso, e os horários podem mudar de um dia para o outro. Regras: no máximo 5 dias por semana; pelo menos 11 horas entre a saída de um dia e a entrada do dia seguinte (CLT); cada período completo conta 4 horas de trabalho (a noite tem 3,5 h em sala, mas vale 4 h), então manhã e tarde (08:00 às 17:30) ou tarde e noite (13:30 às 22:30) somam 8 h e um período soma 4 h, já incluindo 1 hora de almoço ou janta; a escala precisa caber no horário de funcionamento da unidade. A agenda avisa quando uma aula cai fora dos horários do docente naquele dia.';
  const NOVOS_DOCS = [
    ['Cursos', 'Como cadastrar um curso (PO/PC)', 'Abra Cursos e UCs > Novo. Preencha identificação, carga horária total (presencial + EAD), quantidades previstas de UCs, Projetos Integradores e saídas intermediárias, e as regras de cálculo.\n\nDepois cadastre, nesta ordem: Saídas intermediárias, UCs, Conteúdos/competências e Indicadores. A tela do curso mostra conferências (soma das UCs x carga do curso, saídas x PC, conteúdos x UC).'],
    ['Cursos', 'Dias de aula, faltas e arredondamento', 'Dias = carga horária ÷ horas por dia (4h manhã/tarde, 3,5h noite, configurável no curso e depois na turma), sempre arredondado para cima para não ficar abaixo do que foi vendido.\n\nFaltas: pelo MEC o aluno reprova na UC ao passar de 25% da carga. O sistema mostra quantas horas e dias ele pode faltar. Projeto Integrador não controla frequência.\n\nArredondamento "Por conteúdo" fecha cada conteúdo em dias inteiros (pode sobrar carga, principalmente à noite); "Por UC" soma tudo e arredonda uma vez. A tolerância de excesso gera alerta quando sobra mais horas que o permitido.'],
    ['Cursos', 'Importar PO/PC com apoio de IA', 'Em Cursos e UCs > Importar PO/PC: copie o prompt, cole na IA com o texto do PO/PC, confira o JSON gerado e use Prévia (não grava) antes de Importar. Importar de novo o mesmo curso/versão atualiza sem apagar. Revise sempre: a IA pode errar números e textos.'],
  ];
  NOVOS_DOCS.push(
    ['Turmas', 'Turmas e Plano Coletivo (PCTD)', 'Cadastre a turma (curso, período, horas por dia, dias de aula). Na turma, o Plano Coletivo lista cada aula de cada conteúdo: gere as aulas (quantidade = carga do conteúdo ÷ horas por dia, arredondado para cima), escolha o docente de cada conteúdo e lance Aula planejada, Aula executada, Recursos e Observações. Se a executada foi igual à planejada, use Copiar planejado. O sistema confere se as aulas fecham a carga horária da UC.'],
    ['Turmas', 'Afinidades dos docentes', 'Cada docente marca seu nível (Básico, Intermediário ou Avançado) em cada conteúdo. Nada é proibido: ao escolher o docente de um conteúdo sem afinidade, o sistema só avisa a coordenação e o docente. A coordenação enxerga onde faltam docentes aptos.'],
    ['Turmas', 'Projeto Integrador e modelos de Feedback', 'O Projeto Integrador (problematização, desenvolvimento e síntese) fica ligado à UC de projeto do curso e vale para todas as turmas; se quiser, crie uma versão só para uma turma. Os modelos de feedback têm trechos [entre colchetes] para o docente completar; use Copiar.'],
  );
  NOVOS_DOCS.push(
    ['Cadastros', 'Listas personalizáveis', 'Em Listas Personalizadas a coordenação cria novos tipos de feriado, perfis da equipe, níveis de escolaridade, tipos e situações de curso e de turma, tipos de sala, sexo/gênero e situações do aluno. Azul: da unidade; cinza: padrão do sistema. Um item em uso não pode ser removido.'],
    ['Alunos', 'Alunos da turma (carômetro)', 'Os alunos não acessam o sistema: é uma consulta para docentes, coordenação e apoio. Cadastre pela turma ou use "Colar chamada do SS" (ID-SS, nome, nascimento, e-mail). Alunos nunca são apagados na rotina: mude a Situação (Desistente, Cancelado, Transferido, Trancado...) para manter o volume da turma. Quando um desistente sai no início, cadastre o próximo da Fila de espera e mude a situação dele para Ativo.'],
    ['Alunos', 'Situação por UC, QP e evasão', 'Aluno regular entra ativo em todas as UCs. Para QP (qualificação profissional, só algumas UCs), marque QP e escolha em "Situação por UC" apenas as UCs que ele cursa. Ao mudar a situação para desistente, informe a partir de qual UC; o histórico fica registrado. A evasão da turma = saídas ÷ alunos no início do curso (campo da turma). O campo "Outras informações" é visível só para a coordenação.'],
    ['Turmas', 'Término previsto da turma', 'O término é sempre uma previsão: o sistema conta os dias de aula do curso a partir do início, pulando feriados, emendas e dias sem aula (da unidade ou só daquela turma). Cada novo dia sem aula lançado empurra a data.'],
  );
  NOVOS_DOCS.push(
    ['Relatórios', 'Relatórios de gestão da unidade', 'Em Relatórios, o grupo "Gestão da unidade" traz 10 relatórios, todos com filtros, cartões-resumo, impressão/PDF e CSV: (1) Carga horária planejada, lançada e executada por UC e conteúdo, com o saldo que falta lançar; (2) Frequência por aluno com risco de reprovação por faltas (inclui faltas seguidas); (3) Ocupação de salas e laboratórios por período, com horas livres; (4) Uso de equipamentos: reservas, chamados e saídas temporárias; (5) Projetos: andamento, horas por professor e custo do Lab Maker; (6) Atividades externas do ano, com acompanhantes e autorizações; (7) Evasão e conclusão com os motivos; (8) Cobertura de afinidades: conteúdos sem docente apto ou com um só; (9) Leituras dos avisos; (10) Agenda semanal do docente no formato 70/30. Cada um respeita a permissão do módulo (alunos, projetos, avisos); o docente comum vê só a própria agenda.'],
    ['Comunicação', 'Avisos no Painel', 'Os avisos que estão no ar aparecem no topo do Painel (os não lidos e importantes primeiro, até 3). Clique em "Li e estou ciente" ali mesmo ou em "Ver todos" para abrir o Quadro de Avisos. Se não houver aviso no ar, o bloco não aparece.']
  );
  NOVOS_DOCS.push(
    ['Equipe', 'Banco de Horas: como funciona', 'Menu Pessoas > Banco de Horas, só para a coordenação. Controla as horas positivas e negativas de cada docente (outras pessoas podem ser incluídas no painel). O saldo estimado de hoje é o último saldo oficial do RH (Intranet, sempre de meses atrás) mais tudo o que foi lançado depois do fechamento dele. Passo a passo: (1) em Escala do RH cadastre os pontos de cada dia: dia completo 13:30-17:30 e 18:30-22:26 (7h56), só noite 18:30-22:26 (3h56). O RH calcula a noite até 22:26 e não 22:30; (2) em Saldos do RH registre o último saldo oficial; (3) lance os dias do mês (digitando ou importando a Justificativa de Ponto). Regras do cálculo, conferidas contra a Justificativa de Ponto do RH: a marcação até 5 minutos do horário da escala vale o horário da escala (a soma dos desvios do dia não pode passar de 10 minutos, senão vale o horário real); crédito acima de 30 minutos no dia e débito acima de 15 minutos precisam de justificativa; o indicado é fazer 20 a 25 minutos a mais por dia; com saldo negativo pode-se fazer até 1h30 a mais por dia (o sistema avisa se passar); em dia de 4 h com horas extras use "Descontar 15 min de intervalo". Todos os limites ficam em Configurações > Banco de horas.'],
    ['Equipe', 'Banco de Horas: lançar o mês, ocorrências, trocas e emendas', 'Aba Mês: clique no dia para lançar. Tipos: Trabalho; Hora extra acordada (cobertura de outro docente: informe com quem combinou e o motivo); Necessidade da unidade; Troca de horário (informe o outro dia: as horas se anulam entre os dois dias e o mês mostra se sobrou diferença); Compensação autorizada (folga); Falta e Falta justificada (viram débito a compensar); Atestado médico, Férias e Feriado (abonados, sem débito); Ocorrência natural (chuva, enchente, greve: anote o dia e compense depois). Para vários dias seguidos (atestado com afastamento) use Ocorrência em período. Emendas de feriado cadastradas em Feriados e Emendas entram sozinhas como débito da carga do dia (16 h para quem emenda segunda e sexta de 8 h). Importar ponto: abra a Justificativa de Ponto (PDF), copie todo o texto (Ctrl+A, Ctrl+C), cole em Importar ponto e veja a prévia; o sistema calcula cada dia pela escala do RH e compara com o saldo do RH. Dias em amarelo (marcação ímpar ou diferença) precisam de revisão e não entram nas cartas até serem corrigidos. A Justificativa de Ponto não considera trocas de escala nem necessidades da unidade: por isso o saldo daqui prevalece sobre a linha de total do PDF.'],
    ['Equipe', 'Banco de Horas: saldos do RH, cartas e compensações', 'Saldos do RH: registre o saldo oficial da Intranet com o mês de fechamento. A coluna Diferença compara a variação do RH com o que foi lançado no mês e mostra o que não confere. Cartas: gera a carta de crédito (dias com mais de 30 min a mais), de débito (mais de 15 min a menos) ou de compensação, no modelo do RH, com os dias marcados para você assinar e entregar. Compensações: o docente com saldo positivo pede folga, o docente com saldo negativo pode pedir horas a mais. O sistema mostra as aulas do docente naquele dia: autorize só depois de remanejar as aulas. Ao autorizar uma folga ela é lançada no dia e desconta do saldo. Alertas (só da coordenação): saldo negativo ou positivo acima do limite, dias sem justificativa, pedido de compensação e compensação autorizada com aulas no mesmo dia.']
  );
  NOVOS_DOCS.push(
    ['Equipe', 'Banco de Horas: quem vê e quem lança', 'Cada docente acessa só o próprio banco de horas (menu Pessoas > Banco de Horas) e faz tudo nele: cadastra a escala do RH, registra o saldo oficial, lança os dias, importa a Justificativa de Ponto, gera as cartas e pede compensações. A coordenação e a administração veem todos os docentes, conferem e corrigem o que for preciso. No fim do mês a coordenação clica em "Marcar como conferido" na aba Mês; se o docente alterar algum dia depois, a conferência é reaberta e o painel volta a mostrar "a conferir". A decisão dos pedidos de compensação (autorizar, recusar) e os alertas do banco de horas são só da coordenação. Para mudar quem acessa, use Grupos e Permissões, módulo Banco de Horas: nível 1 = só o próprio banco de horas, nível 3 = todos.'],
    ['Equipe', 'Banco de Horas: feriados, recesso, dia abonado e dispensa', 'Para o docente valem só estes dias da unidade: Feriado e Dia Abonado (abonados: não geram débito; o Dia Abonado é dado pelo Gerente Geral a todos), e Recesso, Emenda e Dispensa da unidade (sem aula, mas as horas ficam a pagar: viram débito a compensar). Ponto facultativo, como o Carnaval, cadastre como Recesso. Quarta-feira de Cinzas: cadastre Recesso só no período Manhã (vai até as 14h): o sistema desconta só a parte da sua escala até as 14h. Férias dos cursos, Sem Aula e Reunião valem só para as turmas e não mexem no seu banco; suas férias vêm do pedido de férias aprovado. Falta de energia ou outra dispensa: lance o dia como Dispensa da unidade e justifique; compense depois. Em Feriados, o campo "Vale para os cursos" marca um evento só para turmas técnicas ou só para cursos livres (não muda o banco de horas).'],
    ['Equipe', 'Banco de Horas: escolher mês e ano', 'Na aba Mês escolha o mês e o ano nas caixas de seleção (as setas andam mês a mês e "Mês atual" volta para hoje). Na aba Cartas escolha o mês antes de gerar a carta. Assim você analisa relatórios e justificativas de qualquer período.'],
    ['Relatórios', 'Relatório: Horas a compensar', 'Em Relatórios > Gestão da unidade, escolha o mês (e, na coordenação, o docente). Mostra as horas de recesso, dispensa da unidade e emenda que ficam a pagar, o saldo do mês, o saldo estimado e o dia a dia. O docente vê só o seu. Ao cadastrar Recesso, Emenda ou Dispensa em Feriados, o sistema avisa que as horas ficam a pagar. Imprima ou baixe em CSV para a conferência.'],
    ['Estoque', 'Estoque: preço médio e custo dos materiais', 'Em Materiais, o campo Preço médio (R$ por unidade) serve só para ter noção do custo: a lista mostra o valor em estoque e o Painel do Estoque o valor total. Em Relatórios > Gestão da unidade, "Custo estimado dos materiais usados" soma saídas e descartes do período vezes o preço médio, por material e por turma (informe a turma ao dar saída). Materiais sem preço aparecem destacados.'],
    ['Estoque', 'Estoque: local com chave e contagem geral', 'Em Locais, informe onde retirar a chave (ex.: Apoio Técnico) e ligue "Uso livre, baixa por contagem geral" para locais onde o docente retira sem anotar. Quando fizer a contagem, clique em Contar na lista de Locais, informe só o que contou e registre: o sistema ajusta o saldo e deixa a diferença registrada como "Contagem geral". Locais sem contagem há mais de 60 dias ficam em amarelo.'],
    ['Inventário', 'Chamados para a Manutenção: nova tela', 'Em Chamados, Novo chamado traz título, prioridade, detalhes, sala ou laboratório e equipamento (com filtro por sala, modelo ou patrimônio). A lista mostra o chamado, onde está, prioridade, situação e quem abriu em colunas mais curtas, que se ajustam ao zoom e ao celular.'],
    ['Configurações', 'Acesso por área (centro de custo)', 'Em Configurações > Parâmetros, grupo Acesso por área, ligue "escopo_por_area". Ligado, cada Coordenador e Docente vê só os cursos, turmas, docentes e apoios das suas áreas (e as turmas em que leciona). Gerentes, Secretaria, Almoxarifado, Manutenção, Apoio e Assistente Social continuam vendo tudo, pois atendem todas as áreas. Cursos sem área ficam visíveis a todos até serem classificados: informe a Área / centro de custo em cada curso.'],
    ['Equipe', 'Rodízio de áreas e histórico', 'A troca de área de coordenadores e apoios é feita pela Gerência ou administração (em Equipe, campo Áreas), conforme a decisão do RH ou do Gerente Geral. Quem sai de uma área perde o acesso a ela na hora; se voltar, recupera tudo o que aconteceu enquanto esteve fora, pois os dados ficam ligados à área. Cada troca é registrada no histórico de áreas (desde/até e quem alterou).'],
    ['Geral', 'Barra superior fixa, versão e relógio', 'A barra superior fica congelada ao rolar a tela, como o painel congelado do Excel. Ao lado de Cronograma aparecem a versão e um relógio com data e hora que atualiza a cada segundo, útil para monitorar em tela cheia (F11).'],
    ['Equipe', 'Bloqueio e desativação de usuários: alerta', 'Ao bloquear, desbloquear, desativar ou reativar um usuário, o sistema gera um alerta (por 30 dias) para os administradores e para o coordenador direto da pessoa, dizendo quem fez e quando. Usuários do grupo Administrador não podem ser excluídos e só o administrador geral os bloqueia ou desativa.'],
    ['Configurações', 'Grupos: quem faz parte e quantos usuários', 'Em Grupos e Permissões, a lista mostra a coluna Usuários (quantidade em cada grupo). Ao abrir um grupo para editar, aparece a relação de quem faz parte dele, com perfil, login e situação; clique no nome para abrir o cadastro.'],
    ['Geral', 'Última alteração em cada tela e último login', 'No canto superior direito de cada tela aparece "Última alteração": quem criou, alterou ou excluiu por último e quando (auditoria e LGPD; o histórico completo está em Logs de Auditoria). No menu do seu nome (depois de Chat) e abaixo da versão no menu lateral aparece o seu último login.'],
    ['Planejamento', 'Ano Letivo: colunas e quadro do mês', 'A tabela mostra Dias, Semanas, Seg-Sex, Sábados e os dias úteis de manhã (já somando os sábados de manhã), tarde e noite. Clique no nome do mês para ver como o cálculo foi feito: dias do mês, dias úteis por período descontados feriados, emendas, abonos, recessos e dispensas, e as horas.'],
    ['Planejamento', 'Feriados: vários dias de uma vez e horário parcial', 'Em Feriados e Emendas, marque as linhas (ou o quadrado do título para todas as visíveis) e use Alterar selecionados ou Excluir selecionados, útil quando um Período foi lançado sem querer. Para evento parcial, como a Quarta-feira de Cinzas, informe o horário em "até as" (ex.: 14:00): o banco de horas e o 70/30 descontam só a parte da escala dentro desse horário.'],
    ['Ensino', 'Curso com EAD: como lançar', '1) No curso, informe em cada UC "Dessas, EAD (h)" (a soma deve bater com o EAD do curso, ex.: Informática 1200 h = 960 presencial + 240 EAD). 2) Na turma, deixe em "Dias de aula presenciais" só os dias presenciais (ex.: Segunda a Quinta) e escolha o "Dia das aulas EAD" (ex.: Sexta). 3) O Plano Coletivo e os dias presenciais já consideram só as horas presenciais da UC. 4) Em Aulas e Agenda, use Lançar EAD: o sistema cria as aulas EAD de cada UC na sexta, a partir do início da UC, pulando feriados, emendas e Reunião Pedagógica (a aula vai para a sexta seguinte). Pode repetir: só cria o que falta. O assistente de turma nova também lança o EAD quando a turma tem dia de EAD.'],
    ['Ensino', 'EAD: reunião pedagógica, feriados e ajuste do calendário', 'Cadastre a Reunião Pedagógica em Feriados e Emendas (tipo Reunião, só o período da turma). Nesse dia todos trabalham e o aluno não tem aula; a aula EAD que cair nele é remanejada para a próxima sexta ao usar Ajustar ao calendário (as presenciais e as EAD são remanejadas separadamente, cada uma nos seus dias). Reunião não mexe no banco de horas do docente.'],
    ['Configurações', '70/30 e Banco de Horas com EAD', 'A aula EAD conta como hora de aula nos 70% do docente (ele conduz a aula a distância); para tirar o EAD dessa conta, ajuste o parâmetro "Aula EAD conta como hora de aula" em Configurações. Reunião Pedagógica lançada como aula nunca conta como aula: faz parte do planejamento. O Banco de Horas usa a escala do docente: o EAD na sexta é aula dentro do horário dele e só gera aviso se cair fora da escala.'],
    ['Ensino', 'Aulas EAD do curso: atividades por UC', 'Quando o curso ou alguma UC tem horas EAD ("Dessas, EAD (h)"), a tela do curso ganha a aba Aulas EAD, logo depois de Projeto Integrador (não aparece em curso sem EAD). Para cada UC com EAD, cadastre as atividades dos alunos: pesquisa, trabalho, projeto, estudo de caso, exercícios, avaliação etc., com carga horária, conteúdo relacionado, plataforma (ex.: Teams), produto de entrega, objetivo, orientações e critérios de avaliação. O selo da UC mostra as horas planejadas contra as horas EAD da UC. Ao lançar as aulas EAD da turma, a aula de número n recebe o título da atividade n. Atividades de uma turma valem no lugar das padrão do curso. Usa a mesma permissão do Projeto Integrador.'],
    ['Geral', 'Telas de cadastro padronizadas', 'Todos os formulários seguem a mesma grade: rótulo, campo e dica alinhados por linha, seções com título, rodapé com Salvar fixo e resumo de conferência (horas, cálculo) antes dos botões. Em Cursos e UCs, o formato de oferta acompanha as horas EAD (com EAD vira Híbrido) e a UC mostra a divisão presencial + EAD. No assistente de turma nova, o curso com EAD sugere a sexta como dia do EAD e as aulas EAD são lançadas junto.'],
    ['Ensino', 'Sequência das UCs (após e em concomitância)', 'Na UC, seção "Sequência das UCs (PO)": em "Desenvolver após as UCs" informe as UCs que precisam terminar antes desta começar (ex.: 1 ou 1, 2); em "Em concomitância com as UCs" informe as que correm junto, alternando os dias (ex.: 3). A mesma UC não pode estar nas duas listas. O Projeto Integrador deve declarar concomitância com as UCs que acompanha. Se nenhuma UC declarar sequência, vale a ordem numérica de sempre. O assistente de turma nova respeita a sequência ao lançar o curso inteiro (a agenda mostra o início e o fim de cada UC) e o Plano Coletivo e a lista de UCs exibem o texto, como "após UC 1 · junto com UC 3". Em lançamentos parciais ou UCs que já têm aulas, a ordem numérica é mantida. Inconsistências (UC inexistente, ciclo) aparecem como avisos na estrutura do curso.'],
    ['Cursos', 'Arredondamento Automático (manhã, tarde e noite no mesmo curso)', 'Em Regras de cálculo do curso, "Automático" (padrão dos cursos novos) usa Por conteúdo no turno em que todos os conteúdos fecham em dias inteiros (ex.: conteúdos de 4 h na manhã e tarde) e Por UC onde não fecham (4 h na noite de 3,5 h): as horas correm dentro da UC e só o último dia fica parcial. Exemplo: UC de 24 h com 6 conteúdos de 4 h = 6 dias de manhã e 7 dias à noite (24 h exatas, sem sobra de 18 h). Um único curso atende os três turnos, sem precisar de um curso de 4 h e outro de 3,5 h. No Plano Coletivo a UC mostra "7 dias de aula (12 trechos por conteúdo)": o trecho é a parte do conteúdo que cabe no dia, e um dia pode ter dois trechos. A chamada feita em um trecho vale para os outros trechos do mesmo dia que ainda estão sem chamada. Cursos já cadastrados continuam como estão até você trocar o arredondamento. A tela de UCs também mostra as colunas Após as UCs e Junto com as UCs.'],
    ['Aulas', 'Aula do conteúdo e dia de aula (noite de 3,5 h)', 'O Plano Coletivo tem uma aula por conteúdo e é igual em qualquer turno: um conteúdo de 4 h é "1/1 · 4 h" na manhã e na noite. À noite essa aula não cabe em um dia de 3,5 h e ocupa dois dias; a linha do Plano mostra "Agenda: 18/01 (3,5 h) + 19/01 (0,5 h)". O que você escreve em planejada, executada, recursos e observações, e o docente, valem para a aula inteira. Na Agenda (calendário e lista) cada dia é um cartão só: o dia com dois conteúdos mostra "FCP-FO-1-1 + FCP-FO-1-2"; clique para ver cada conteúdo, editar um deles, marcar o dia como executado ou fazer a chamada do dia. Arrastar o dia para outra data move todos os conteúdos dele. A Programação do Dia (TV) mostra uma linha por dia. Turmas criadas antes da versão 2.10.14 são numeradas automaticamente na atualização.'],
    ['Aulas', 'Aulas x dias de aula: como ler os números (noite de 3,5 h)', 'Aula é a aula do conteúdo, a mesma em qualquer turno (conteúdo de 4 h = 1 aula). Dia de aula é o dia no calendário. À noite, 10 aulas de 4 h ocupam 12 dias de 3,5 h; por isso o Resumo mostra "10 aulas lançadas em 12 dias de aula" e "Lançamentos" são os trechos gravados (20). No assistente de turma nova e no Lançar, a prévia diz "10 aulas planejadas (uma por conteúdo)" e "12 dias de aula". No Resumo por conteúdo, Início e Fim trazem o dia da semana e, quando o conteúdo usa só parte do dia, as horas daquele dia (o último dia de um conteúdo costuma ser o primeiro do seguinte). Avisos de sala e de lançamentos contam dias de aula.'],
    ['Aulas', 'Dupla docência (dois docentes na mesma aula)', 'Use quando dois docentes dão a mesma aula juntos, na mesma turma, horário e sala (ex.: especialista de infraestrutura com especialista psicossocial em Cyberbullying, Racismo ou Homofobia). Como usar: (1) No Plano Coletivo, abra a aula e escolha o "Segundo docente (dupla docência)" e, se quiser, o "Tema da dupla docência"; para o conteúdo inteiro use a tela do plano; (2) Na Agenda, edite a aula e preencha os mesmos campos; (3) Ao lançar as aulas da turma, a dupla do plano é copiada para a agenda. Regras: existe uma só aula (não gera conflito de turma nem de sala); a aula conta como dada para os DOIS docentes, inclusive no 70/30, na carga semanal, na agenda, na TV e nos relatórios; o segundo docente pode marcar a situação e fazer a chamada; os avisos de conflito, escala, contrato e férias valem para os dois; o segundo docente precisa ser diferente do principal e o principal precisa estar definido. O tema aparece na agenda e no Plano como "Dupla: tema". A dupla docência não depende da afinidade nem de o conteúdo ser da competência do segundo docente.'],
    ['Aulas', 'Docente principal, sala padrão e atualizar a agenda pelo Plano Coletivo', 'O docente e a sala de uma turma ficam no Plano Coletivo e as aulas já lançadas na agenda acompanham, sem mexer aula por aula. Docente principal: curso livre = em Turmas > Dados da turma, campo "Docente principal" (vale para todas as aulas; outro docente só cobre um dia). Curso técnico = no Plano Coletivo, no cabeçalho de cada UC, "Docente principal" (o docente que mais leciona na UC ou o responsável por ela; não é regra, é uma escolha). No Projeto Integrador o campo se chama "Docente responsável": é quem fecha a UC e a saída intermediária e recebe um aviso quando as aulas da UC terminam. Cada conteúdo pode ter outro docente (ex.: elétrica, eletrônica e hardware na mesma UC) e outra sala; a lista de docentes mostra primeiro quem tem afinidade (estrelas). O docente do conteúdo (antes "docente habilitado") saiu do cadastro do curso: o curso não depende de docente. Atualizar a agenda: ao trocar docente ou sala no Plano Coletivo, ou clicar em "Atualizar agenda pelo plano" / "Gerar plano e aulas na agenda", o sistema mostra quantas aulas já lançadas ficam diferentes do plano e você confirma. Pode limitar a "a partir de uma data" (útil quando um docente sai no meio do curso). Nunca mudam: aulas executadas, canceladas e com cobertura. Os conflitos (docente, sala, escala, contrato, férias) aparecem na prévia, não impedem, e cada troca fica no histórico da aula.'],
    ['Aulas', 'Cobertura: outro docente assume a aula ou o dia', 'Quando o docente não pode vir e outro assume a turma, abra a aula na Agenda e use "Cobrir aula" (ou "Cobrir o dia" na janela do dia): escolha quem lecionou e o motivo. Vale para a aula ou para todas do dia da turma no mesmo período. O planejamento não muda: o docente previsto fica guardado e a aula aparece com a marca "cobertura". Quem lecionou passa a valer para o 70/30, a carga semanal, a escala, o contrato, as férias, a chamada e o Banco de Horas; a atualização automática pelo plano não altera aulas com cobertura. Para desfazer, cubra de novo com o docente previsto. Trocar o docente direto no formulário da aula também é registrado como cobertura.']
  );
  NOVOS_DOCS.push(
    ['Aulas', 'Lançar e remanejar aulas', 'Em Aulas e Agenda escolha a turma. Use Lançar para criar as aulas por período (conteúdos na ordem, dias da semana, docente e sala) e confira a pré-visualização. Para mover uma aula, arraste no calendário ou use "Mover para". Para cancelar, informe o motivo e, se quiser, reponha a aula: as seguintes são remanejadas. Remanejar desloca várias aulas de uma vez e Ajustar ao calendário corrige aulas que caíram em feriado lançado depois. Tudo fica no histórico da aula.'],
    ['Aulas', 'Conflitos e avisos de aula', 'O sistema nunca impede o lançamento: ele avisa. Vermelho: docente ou sala já ocupados, turma com dois dias iguais, docente de férias. Amarelo: dia sem aula no calendário, fora da escala do docente (gera banco de horas) ou sala menor que a turma. Para manter uma aula em dia sem aula, confirme ao arrastar: ela fica como exceção do calendário.'],
    ['Aulas', 'Turma dividida (A/B), EAD e Palestra Informativa', 'Turma dividida em sala menor: lance as aulas com Grupo A e Grupo B (ordem alfabética, metade para cada); a contagem das aulas é separada por grupo. Aulas EAD informam horas e link e não ocupam sala nem docente presencial. A Palestra Informativa do início do curso não conta como dia do curso; se contar, marque "Conta como dia do curso".'],
  );
  NOVOS_DOCS.push(
    ['Inventário', 'Cadastro de equipamentos', 'Em Inventário cadastre cada equipamento com fabricante, modelo, série, patrimônio (tombo), CPU, RAM, discos, placas de vídeo e de rede, monitor e sistema operacional, o laboratório e a posição na sala (ex.: Mesa Centro, Fileira 2, 3º computador). Marque "protegido" nas máquinas educacionais que só a Manutenção/Almoxarifado pode mexer. Kits (morto, troubleshooting, instalação, iMac), impressoras, racks e kit Cisco entram da mesma forma, sem patrimônio quando não houver etiqueta.'],
    ['Inventário', 'Troca, saída temporária, baixa e chamados', 'Substituir: o equipamento antigo fica no histórico e o novo assume o lugar e a posição. Saída temporária: registre o motivo e o retorno previsto (projeto integrador, casa aberta...) e dê o retorno depois. Dar baixa preserva o histórico. Problemas: abra um chamado; o grupo Manutenção é avisado por mensagem interna e acompanha em Inventário > Chamados.'],
    ['Estoque', 'Materiais, locais e movimentações', 'Cadastre os locais (Almoxarifado geral: mediante solicitação; Almoxarifado da coordenação e laboratórios: livre) e os materiais com estoque mínimo. Registre Entrada, Saída, Transferência, Ajuste (contagem física), Descarte (com motivo) e Compra recebida. Não se controla o consumo por docente: o saldo é conferido e o que está abaixo do mínimo vai para a lista de compras.'],
    ['Estoque', 'Solicitações de uso e de compra', 'Para material ou ferramenta do almoxarifado geral, faça uma solicitação de uso; o Almoxarifado atende e a saída é registrada. Ferramentas voltam com "Devolver". Itens abaixo do mínimo aparecem em Estoque > Comprar, de onde sai a solicitação de compra; ao chegar, dê entrada com "Receber".'],
    ['Logs', 'Logs de auditoria e LGPD', 'Todo cadastro, alteração e exclusão fica registrado com usuário, data, hora e função. O log é somente leitura. Docente vê o próprio log; coordenação vê docentes e apoio; administrador vê tudo, pode marcar registros com observação ou alerta e encaminhar por mensagem interna. O sistema guarda os nomes dos campos alterados, não os valores. A consulta ao log também fica registrada.'],
    ['Relatórios', 'Relatórios, impressão e CSV', 'Em Relatórios escolha: Mensal (calendário do mês, visão Professor com conteúdo e visão Alunos/Pais só com a UC), Previsões das UCs (início e fim de cada UC em sequência, descontando feriados, emendas e férias; serve também para planejar uma nova turma), Aulas dadas por UC e por Conteúdo (o que já foi dado e o que falta) e Estatísticas (gráficos e filtros). "Dadas" são as aulas marcadas como Executadas: feche o período em Aulas e Agenda. Para gerar PDF use Imprimir / PDF e escolha "Salvar como PDF" no navegador; o CSV abre no Excel. Todos consultam; só docente e coordenação alteram os lançamentos.'],
    ['Relatórios', 'Painel e indicadores', 'O Painel mostra números e gráficos da unidade: aulas de hoje e da semana, aulas sem fechamento, conflitos, aulas sem docente ou sala, andamento das turmas, carga dos docentes e ocupação das salas. Clique nos indicadores para ir direto à tela do problema.'],
    ['Alertas', 'Alertas, sino e leitura', 'O sino ao lado do seu nome mostra alertas, mensagens e chat não lidos. O sistema verifica a cada 5 minutos: conflitos de docente, sala e turma, docente de férias ou fora da escala, aulas sem docente ou sala, UC atrasada, turma sem aulas lançadas, capacidade da sala e evasão. Marque como lido ou fixe os importantes; quando o problema é resolvido o alerta sai sozinho. A coordenação vê todos; o docente vê os que envolvem as suas aulas.'],
    ['Alertas', 'Mensagens internas e Chat', 'Mensagens é o correio interno entre colaboradores (por pessoa ou por grupo, só texto). Chat tem conversa geral, por grupo e direta, e atualiza sozinho. Alunos não têm acesso. Grupos criados depois precisam ter os módulos Relatórios, Alertas, Mensagens e Chat liberados em Grupos e Permissões.'],
  );
  NOVOS_DOCS.push(
    ['Aulas', 'Chamada e controle de faltas', 'Depois de marcar a aula como Executada, abra a aula e use "Chamada (faltas)". Todos começam presentes: marque só Falta ou Abonada (com observação, como atestado). O sistema soma as horas de falta de cada aluno por UC e compara com o limite de 25% da carga horária da UC. Amarelo: atenção (80% do limite). Vermelho: excedeu. Falta abonada não conta no limite. Em turma dividida, só os alunos do grupo da aula aparecem. Veja a matriz em Alunos > Faltas por UC ou em Relatórios > Faltas por aluno e UC. O docente só faz a chamada das próprias aulas.'],
    ['Docentes', 'Regra 70/30 e carga docente', 'Por padrão o docente passa 70% da carga semanal em sala e 30% em planejamento. A meta pode ser alterada no cadastro do docente (Meta de sala de aula). O relatório Carga docente 70/30 mostra, semana a semana, as horas de aula contra o esperado, descontando feriados, emendas, recesso e férias aprovadas. Acima de 100% é sobrecarga; fora da meta (±5 pontos) o sistema avisa somente o docente e a coordenação.'],
    ['Docentes', 'Certificações, treinamentos PDE e formação MEC', 'No perfil do docente registre treinamentos PDE, certificações (AWS, Google Cloud, Microsoft, Cisco, Furukawa...) e outros cursos, com data de vencimento. O sistema avisa 60 dias antes e quando vencer. O docente edita as próprias; a coordenação edita as de todos. Para cursos técnicos o MEC exige Licenciatura, Pedagogia ou Pós-graduação em Docência do Ensino Técnico (Pós em Docência do Ensino Superior não vale): informe em Formação para docência. A área / centro de custo é alterada somente pela coordenação (coordenador pode ter várias; docente, uma).'],
    ['Calendário', 'Calendário anual e Ano Letivo fixo', 'Calendário anual mostra o ano por mês, trimestre, semestre ou ano, com feriados, emendas, recesso e férias. O recesso fecha a unidade e entra na contagem dos dias úteis; as férias das turmas são informativas. O docente vê as próprias férias; a coordenação vê as da equipe. O sistema abre no ano corrente: use o botão de alfinete para fixar outro ano no seu perfil (vale também em Feriados).'],
    ['Relatórios', 'Programação do Dia e painéis de TV', 'Em Relatórios > Programação do Dia veja as aulas do dia por período, curso, andar, sala e observação (Em andamento, Curso planejado, encerrado, cancelado ou remanejado). Para as TVs, crie um painel (Relatórios nível 3): escolha o modo (Automático pelo horário, Manual ou Todos), os períodos, os segundos de troca de tela e as linhas por tela; copie o link e abra no navegador da TV, sem login. O link é secreto e a TV não mostra dados de alunos: se vazar, use Novo link.'],
    ['Cursos', 'PO e PC em PDF', 'Na tela do curso, abra "PO e PC em PDF" para enviar o Plano de Oferta e o Plano de Curso (PDF até 15 MB). Use Ver para ler na própria tela ou abra em outra aba. Enviar outro arquivo substitui o anterior.'],
    ['Inventário', 'Duplicar equipamento e foto', 'Na ficha do equipamento use Duplicar para criar vários iguais (ex.: 31 computadores do laboratório): o hardware é copiado e você informa só patrimônio, posição e nº de série, um por linha. Há um gerador de sequência (prefixo, começo, quantidade). Use Adicionar foto na ficha para facilitar o reconhecimento do equipamento (PNG, JPG ou WEBP até 6 MB).'],
    ['Estoque', 'Foto, link de compra, edição e estorno', 'Cada material pode ter foto e um link de referência da loja ou fornecedor (aparece na Lista de compras). Solicitação pendente ou aprovada pode ser editada ou cancelada. Se já foi atendida ou recebida por engano, use Estornar (volta a Pendente para corrigir) ou Cancelar (desfaz): o saldo é corrigido com lançamentos de estorno e o motivo é obrigatório. Movimentações avulsas lançadas por engano também têm o botão Estornar.'],
    ['Aparência', 'Tema claro/escuro, menu e ajuda nos campos', 'Clique no seu nome no topo: escolha tema Claro, Escuro, Automático (igual ao aparelho) ou Por horário, e esconda ou mostre o menu lateral. A unidade define o tema padrão em Aparência. O envelope abre as Mensagens e o balão abre o Chat, cada um com seu contador. O ícone (?) ao lado dos campos explica o preenchimento; o asterisco (*) marca o obrigatório.'],
  );
  NOVOS_DOCS.push(
    ['Aparência', 'Organizar o menu em grupos', 'No rodapé do menu clique em "Organizar menu". Use as setas para subir e descer, "Mover para" para trocar um item de grupo, "Novo grupo" para criar o seu e o lápis para renomear. Clique no título do grupo para recolher ou expandir (o sistema lembra). "Restaurar padrão" volta ao menu original. A organização é só sua: não muda o menu de outras pessoas.'],
    ['Calendário', 'Quadro-resumo do mês (Ano Letivo)', 'Em Ano Letivo clique no nome do mês. O quadro mostra como os números foram calculados: semanas de segunda a domingo (com o número da semana ISO), dias de semana e sábados, dias úteis por período (manhã, tarde, noite e sábado) já descontando Feriados e Emendas, e as horas de cada período. Os alertas avisam mês atípico (5 semanas), semana sem aula em algum período, dia parcial e aulas planejadas em dia bloqueado. Coordenação e apoio veem todas as aulas; o docente vê só as suas.'],
    ['Calendário', 'Calendário por período (manhã, tarde, noite)', 'No Calendário anual ligue "Mostrar os períodos". Cada dia ganha três barras (vermelha = período sem aula). Clique no dia para ver, por período, o horário e as horas normais, as turmas e os docentes, quem está dispensado e quem entra mais tarde (ex.: Quarta-Feira de Cinzas, quando a unidade abre às 14h). A coordenação vê tudo dos seus cursos e docentes; apoio e docente veem só o que é seu.'],
    ['Docentes', 'Coordenador direto e Apoios', 'Na ficha do docente, em "Coordenação e apoio", escolha o Coordenador direto e um ou mais Apoios (o padrão é um). Coordenador e apoios passam a ver a equipe deles, com os cursos de cada docente, e o botão "Minha equipe" da lista filtra só essas pessoas. A ficha do docente mostra os cursos que ele leciona. Enquanto nenhum vínculo for cadastrado, vale a regra por área.'],
    ['Sistema', 'Configurações da unidade', 'Em Configurações ficam os parâmetros que antes eram fixos: horas de aula por período, padrões para cursos novos (horas por dia, frequência mínima, tolerância, arredondamento) e as janelas dos alertas. Cada item mostra o padrão do sistema; só o que você alterar fica marcado como "alterado". "Restaurar padrões" desfaz tudo. Mudanças valem para os próximos cálculos e cadastros; cursos e turmas já salvos não são alterados. Quem tem permissão em Listas Personalizadas pode editar.'],
    ['Sistema', 'Versão e hora da atualização', 'A tela de login e o rodapé do menu mostram a versão e a data e hora da última atualização. A hora é gravada pelos scripts instalar.sh, atualizar.sh e recuperar.sh; fora deles, aparece só a data da versão.'],
  );
  NOVOS_DOCS.push(
    ['Aulas', 'Carga horária de 3,5 h: horas corridas na UC', 'Com aulas de 3,5 h (noite) a carga da UC raramente fecha em dias inteiros. Com o arredondamento "Por UC" (recomendado) as horas correm de um conteúdo para o outro: o fim de um conteúdo e o começo do próximo dividem o mesmo dia (duas aulas na mesma data, somando as horas do dia) e só o último dia da UC fica parcial. Exemplo: UC de 100 h em aulas de 3,5 h = 29 dias (28 de 3,5 h e um de 2 h), sem aula excedente. A aula parcial mostra as horas (ex.: 1h) no calendário e no Plano Coletivo. Com "Por conteúdo" cada conteúdo fecha em dias inteiros, como antes.'],
    ['Aulas', 'Conferir e corrigir a carga horária da turma', 'Em Aulas ou no Plano Coletivo da turma clique em "Carga horária". A conferência mostra, UC por UC e conteúdo por conteúdo, a carga prevista, os dias e as horas lançados e a diferença (Ok, Excedente, Incompleta). "Ver o que será feito" simula sem gravar; "Corrigir UCs marcadas" refaz as aulas planejadas pela regra do curso, respeitando calendário, feriados, docente e sala de cada conteúdo. UCs com aula executada não são alteradas automaticamente, e turmas com Grupo A/B exigem ajuste manual. UCs incompletas vêm desmarcadas: marque só se quiser completar o lançamento.'],
    ['Cursos', 'Curso livre e reaproveitamento de UC', 'Marque "Curso livre (modelo simplificado)" nos dados do curso: somem saídas intermediárias, Projeto Integrador, indicadores e competências, e as conferências deixam de cobrá-los. Na aba UCs use "Reaproveitar UC de outro curso" para copiar um módulo de um curso técnico: escolha a UC, marque os conteúdos que o curso livre usa (a carga da UC nova é a soma deles) e as afinidades dos docentes vêm junto. O curso de origem não muda.'],
  );
  NOVOS_DOCS.push(
    ['Espaços', 'Espaços por solicitação e reservas', 'Em Salas e laboratórios escolha o Modo de uso: Aula fixa (só recebe aulas), Mediante solicitação (Átrio, biblioteca, Lab Maker aberto) ou Aula e solicitação (os dois usos). Defina o Responsável pelo espaço. Em Reservas de Espaços qualquer docente ou apoio faz um pedido com data, horário, finalidade, participantes e equipamentos do Inventário. Fluxo: Solicitada, aprovada pelo responsável (Aguardando visto), visto da coordenação (Aprovada) e depois Realizada. Se o espaço não tem responsável o pedido vai direto ao visto. Quem é responsável e também coordenação aprova e dá o visto num clique. A recusa exige motivo. O pedido só pode ser alterado enquanto não aprovado (a alteração reinicia a aprovação).'],
    ['Espaços', 'Conflitos de reserva', 'O sistema confere, em cada pedido, aulas no mesmo espaço e horário (pelo horário da turma ou do período), outras reservas aprovadas (bloqueiam) ou pendentes (aviso) e o mesmo equipamento reservado em dois lugares ao mesmo tempo. Com conflito bloqueante a aprovação final é negada com a explicação. Pedidos aguardando aprovação ou visto geram alertas para o responsável e para a coordenação.'],
    ['Aulas', 'Atividade externa (visita, feira, evento)', 'Em Aulas, escolha o tipo do dia "Atividade externa" e preencha o bloco que aparece: parceiro (cadastro em Parceiros), local, transporte, custo, docentes acompanhantes e como contam as horas: Conteúdo (conta como aula do conteúdo escolhido), Curso (carga própria do curso, sem conteúdo) ou Complementar (não conta dia nem horas). Use a sala do tipo Externa: conflito de sala não se aplica, mas conflito de docente e de turma continua valendo, e o acompanhante com aula no mesmo dia e período gera aviso.'],
    ['Aulas', 'Autorização de menores na atividade externa', 'Ao abrir uma atividade externa já salva, o bloco lista os alunos da turma menores de 18 anos na data (pela data de nascimento do cadastro do aluno). Registre Autorizado, Não autorizado ou Pendente e salve. Atividades dos próximos 14 dias com menores sem autorização geram alerta. Só nome e idade aparecem nessa lista.'],
    ['Cadastros', 'Parceiros (empresas e instituições)', 'Em Parceiros cadastre empresas e instituições usadas em visitas, feiras e projetos: nome, tipo, documento, contato, telefone, e-mail e endereço. A permissão é própria (Parceiros) e a coordenação edita; docentes consultam.'],
  );
  NOVOS_DOCS.push(
    ['Projetos', 'Projeto Integrador por turma', 'Em Projetos clique em Novo projeto e escolha Projeto Integrador. Informe a turma, a modalidade (Individual ou Grupo), o orientador e, se quiser, uma ideia do Banco de ideias do docente (o aluno também pode propor uma ideia própria). O sistema cria as etapas padrão (Proposta, Planejamento, Execução e Apresentação): preencha as datas de cada uma e acompanhe no Gantt. Na aba Equipe adicione os alunos da turma (projeto individual aceita um aluno só). Em Orientações registre cada encontro e, se quiser, o percentual de evolução, que atualiza a barra do projeto. O Projeto Integrador curricular da UC (problematização, desenvolvimento e síntese) continua em Cursos e UCs; esta tela cuida da execução.'],
    ['Projetos', 'Apresentação no Átrio e acervo de projetos', 'Na aba Apresentação use Reservar o Átrio: o pedido segue o fluxo normal de Reservas (aprovação do responsável pelo espaço e visto da coordenação) e a turma já vai preenchida. Quando o projeto for marcado como Concluído ele entra no Acervo de PI, pesquisável por curso, ano ou tecnologia. O acervo guarda só o resumo e os anexos (PDF ou imagem de até 15 MB): não há campo de autorização de uso de imagem ou autoria. Escreva o resumo com cuidado, pois é o que as turmas futuras vão ler.'],
    ['Projetos', 'Serviço do Lab Maker (projeto externo)', 'Escolha o tipo Serviço Lab Maker e informe o solicitante e o escopo. A solicitação nasce como Proposta com viabilidade A analisar (a coordenação recebe um alerta): marque Viável ou Inviável e, se viável, aprove. Monte as etapas no Gantt, defina o líder e os professores com as horas alocadas, baixe os materiais do Estoque (a saída fica registrada no Estoque e pode ser devolvida) e lance as horas feitas. Na entrega registre o termo de aceite (nome de quem aceitou e data): sem ele o serviço não pode ser concluído. A aba Entrega e custo gera o relatório final de horas por professor, materiais e custo (valor da hora em Configurações, grupo Projetos, mais outros custos).'],
    ['Projetos', 'Horas de projeto e a regra 70/30', 'As horas dos professores em projetos entram na carga semanal: as horas lançadas contam na semana em que ocorreram e as horas alocadas ainda não lançadas são distribuídas nas semanas que faltam até o fim do projeto. Elas somam com as aulas no painel 70/30 e no alerta de carga, e ao lançar horas o sistema avisa quando a semana do professor passa de 100% da carga semanal. Lance as horas na aba Horas do projeto; a coordenação pode lançar por outro professor.'],
  );
  NOVOS_DOCS.push(
    ['Alunos', 'Faltas seguidas e alerta', 'Na aba "Faltas por UC" da turma a coluna Seguidas mostra quantos dias de aula, contados do mais recente para trás, o aluno faltou sem comparecer em nenhum. Só entram dias com chamada feita; falta abonada não conta nem interrompe a sequência. A partir do número definido em Configurações (padrão 3 dias) nasce um alerta para a coordenação e para o docente da turma; em vermelho quando chega ao dobro. O alerta some quando o aluno volta a frequentar. Aproveite para registrar a ocorrência do contato.'],
    ['Alunos', 'Ocorrências do aluno', 'Na ficha do aluno, em Ocorrências, registre data, tipo (lista personalizável Tipos de ocorrência) e descrição: contato com o aluno ou responsável, saúde, pedagógica, elogio. Cada registro guarda quem lançou e quando. Marque Restrita para o que só a coordenação pedagógica pode ver (quem tem acesso às informações restritas). Só quem registrou, ou a coordenação, altera ou exclui a ocorrência.'],
    ['Cursos', 'Resultado do curso livre: Concluiu / Não concluiu', 'Curso livre não tem indicadores: o resultado vem só da frequência do curso inteiro (mínimo definido no curso, padrão 75%). Na aba Faltas por UC da turma a coluna Resultado mostra Em andamento enquanto o curso não terminou, Não concluiu se o aluno passou do limite de faltas (25% da carga do curso) ou saiu da turma (desistente, cancelado, transferido, trancado) e Concluiu quando todas as horas foram ministradas e o aluno ficou dentro do limite. Faltas abonadas não contam.'],
    ['Sistema', 'Log sem batimento da sessão', 'O aviso periódico que mantém a sessão ativa deixou de ser registrado nos logs, que ficam só com o que as pessoas fazem.'],
  );
  NOVOS_DOCS.push(
    ['Segurança', 'Sessão, inatividade e logout', 'Por segurança a sessão termina por inatividade (padrão 30 minutos sem usar o sistema; o administrador pode ajustar com SESSAO_OCIOSA_MIN no .env, de 5 a 480 minutos) e, de qualquer forma, após SESSAO_HORAS (padrão 10 h) desde a entrada. Um minuto antes aparece o aviso "Sessão prestes a expirar": use Continuar conectado ou Sair agora. Fechar o navegador encerra a sessão (o cookie não é gravado), voltar a uma aba esquecida revalida o acesso, e sair em uma aba desconecta as demais. As atualizações automáticas de alertas, mensagens e chat não contam como atividade. Ao trocar a senha, todas as outras sessões são encerradas. Boa prática: use sempre Sair ao terminar, principalmente em computador compartilhado.'],
  );
  NOVOS_DOCS.push(
    ['Cadastros', 'Horários de funcionamento da unidade', 'Em Unidades, abra a unidade e use "Horários de funcionamento". Segunda a sexta: unidade aberta das 08:00 às 22:30, manhã 08:00-12:00, tarde 13:30-17:30 e noite 19:00-22:30. Sábado: aberta das 08:00 às 12:00, com manhã; a tarde fica desligada e pode ser ligada se voltar a ser ofertada (lembre de ampliar o horário em que a unidade fica aberta). Cada período pode ser ligado ou desligado. O sistema não deixa gravar períodos fora do funcionamento ou sobrepostos.'],
    ['Docentes', 'Escala 5x2 flexível', DOC_ESCALA],
    ['Docentes', 'Contratos CLT, PJ e PF', 'Na ficha do docente, em Contratos, registre cada vínculo. CLT não tem prazo. PJ (pessoa jurídica) e PF (pessoa física) têm início e término e, depois do término, uma carência (padrão 3 meses, ajustável por contrato) antes de um novo contrato PJ/PF; o profissional pode virar CLT sem carência. A turma deve começar e terminar dentro do contrato: se houver aulas fora do período, a agenda avisa e a coordenação recebe um alerta, e o fim do contrato também é avisado com 30 dias de antecedência. PJ e PF costumam atuar em cursos livres.'],
    ['Calendário', 'Calendário anual: semana, número da semana e período livre', 'O calendário mostra a semana de segunda a domingo, com o dia da semana abreviado (Seg, Ter, Qua...) e, à esquerda, o número da semana do ano (padrão ISO, o mesmo do Calendário 365). Além de Mês, Trimestre, Semestre e Ano, use a aba Período para escolher "de" um mês "até" outro; as setas deslocam o período pelo seu tamanho. No menu, Feriados e Emendas ficam logo depois de Ano Letivo e antes do Calendário anual.'],
    ['Turmas', 'Assistente "Turma nova"', 'Em Turmas e Plano Coletivo, clique em "Turma nova (assistente)". Escolha o curso, o período, a data de início e os dias de aula (o código da turma é sugerido, por exemplo TSC03 depois de TSC02). Com "Conferir antes" você vê, sem gravar nada, quantas aulas serão criadas, a data da primeira e da última aula e os conflitos de docente, sala, calendário e escala. Com "Criar turma, plano e aulas" o sistema cria a turma, gera o Plano Coletivo e lança as aulas na ordem das UCs, pulando feriados, recessos e emendas. Se o início pedido não for um dia de aula, a primeira aula vai para o próximo dia válido e o sistema avisa. Se algo falhar, nada é gravado.'],
    ['Turmas', 'Gerar plano e aulas de uma turma existente', 'Na turma (Plano Coletivo), use "Gerar plano e aulas na agenda" quando a turma foi cadastrada sem aulas. O sistema completa só o que falta, sem duplicar o que já existe, e também tem a opção "Conferir antes".'],
    ['Turmas', 'Copiar turma do ano anterior', 'Na turma de origem, clique em "Copiar turma", informe o novo código, a data de início e (se quiser) período, dias e sala. O sistema cria a turma nova com o mesmo curso, mantém a sequência de conteúdos usada pela turma antiga, copia o docente de cada conteúdo (somente os que ainda estão ativos na unidade) e as aulas planejadas e recursos, e lança as aulas com as datas do novo ano, respeitando o calendário e os feriados. A aula executada e as observações nunca são copiadas. Use "Conferir antes" para ver o resultado sem gravar.'],
    ['Turmas', 'Copiar plano de outra turma', 'Na turma, use "Copiar plano de outra turma" e escolha a turma de origem (do mesmo curso). O sistema copia o docente de cada conteúdo, a aula planejada e os recursos para o Plano Coletivo desta turma, sem mexer na agenda. O que já está preenchido na turma de destino não é sobrescrito, e a aula executada nunca é copiada. Use "Conferir antes" para ver o resultado sem gravar.'],
    ['Turmas', 'Conferências ao montar a turma', 'Ao criar, copiar ou importar turmas, o sistema avisa (sem bloquear) quando o docente de um conteúdo não tem afinidade registrada, quando a sala escolhida comporta menos alunos que a turma, quando a sala está inativa e quantos conteúdos ainda estão sem docente. Os conflitos de docente, sala, calendário e escala continuam aparecendo na Agenda.'],
    ['Turmas', 'Importar turmas por planilha CSV', 'Em Turmas, clique em "Importar CSV", baixe o modelo, preencha no Excel (salvar como CSV) e envie. Colunas obrigatórias: codigo, curso (sigla), periodo, data_inicio (dd/mm/aaaa) e dias (ex.: Seg-Sex ou Seg, Qua, Sex). Opcionais: id_ss, qtd_alunos, sala (sigla), codigo_oferta, hora_entrada, hora_saida. Marque se quer gerar o Plano Coletivo e lançar as aulas de cada turma. "Conferir antes" mostra os erros linha a linha; a importação é tudo ou nada (máximo 200 turmas).'],
    ['Aulas', 'Ajustar calendário de todas as turmas', 'Depois de lançar um feriado, recesso ou emenda, abra Aulas e use "Ajustar calendário de todas as turmas". O sistema mostra quais turmas têm aulas em dia sem aula e quantas; marque as turmas e confirme. As aulas voltam para os próximos dias válidos, empurrando as seguintes. Aulas executadas, canceladas e marcadas como exceção não mudam.'],
    ['Cursos', 'Recolher e expandir UCs', 'Em Cursos e UCs (abas Conteúdos/competências e Indicadores) e no Plano Coletivo da turma, clique no título da UC para recolher ou expandir. Use "Recolher todas" e "Expandir todas" para mudar tudo de uma vez. Em cursos com mais de 4 UCs elas começam recolhidas; a sua escolha fica lembrada enquanto o navegador estiver aberto.'],
    ['Feriados', 'Sugestão de feriados do ano', 'Em Feriados e Emendas, escolha o ano e clique em "Sugerir feriados". O sistema calcula os feriados nacionais, os móveis (Carnaval, Sexta-feira Santa, Corpus Christi, a partir da Páscoa), o estadual (9 de julho) e os municipais de São Paulo (25 de janeiro e Corpus Christi), além de pontos facultativos e emendas possíveis. Marque o que a unidade adota e clique em "Cadastrar selecionados": datas que já têm lançamento ficam bloqueadas, então é seguro repetir. Pontos facultativos e emendas começam desmarcados porque dependem de decisão da unidade. Confira sempre com o calendário oficial do ano, pois leis e decretos podem mudar a lista. O administrador geral pode fazer os feriados nacionais valerem para todas as unidades.'],
    ['Ano Letivo', 'Meses atípicos (mais de 5 semanas)', 'No Ano Letivo, meses que tocam mais de 5 semanas (de segunda a domingo), como maio de 2027, aparecem com a marca "Atípico" e no Painel. Nesses meses o planejamento fica fora do padrão: confira o cronograma das turmas.'],
  );
  NOVOS_DOCS.push(
    ['Sistema', 'Retenção e limpeza dos logs (LGPD)', 'Em Configurações > Retenção dos logs a unidade define por quantos anos guarda os registros de auditoria. O mínimo é 5 anos e o sistema não aceita menos. A contagem é por ano: com 5 anos e o ano atual 2031, só ficam elegíveis os logs anteriores a 01/01/2026. O cartão mostra o corte, quantos logs são elegíveis e a data do mais antigo. Antes de limpar, baixe o CSV (botão Baixar CSV). Para limpar, clique em Executar limpeza e confirme; as marcas de leitura dos logs apagados saem junto. A própria limpeza fica registrada. Se preferir, ative "Limpeza automática" para o sistema executar sozinho, uma vez por dia. Só o Administrador altera e executa.'],
    ['Sistema', 'E-mail (SMTP) e alertas por e-mail', 'Em Configurações > E-mail da unidade informe servidor SMTP, porta, segurança (Nenhuma, STARTTLS ou SSL/TLS), usuário, senha e remetente. A senha é guardada cifrada e nunca volta para a tela. Use "Enviar e-mail de teste" antes de ativar. Para receber o resumo dos alertas, ligue "Resumo automático" nos parâmetros e cada pessoa marca "Alertas por e-mail" em Meu perfil. O resumo traz só os alertas que a pessoa já veria no sino, no nível escolhido (só urgentes, ou urgentes e de atenção), sem repetir o mesmo alerta. "Enviar resumo agora" dispara na hora. A chave que cifra a senha fica no arquivo .chave-segredos (ou na variável CHAVE_SEGREDOS): faça backup junto com o .env.'],
    ['Painel', 'Painel do coordenador', 'No menu, Painel do coordenador reúne o que precisa de atenção: turmas em andamento, aulas sem docente ou sala, aulas sem fechamento, conflitos, carga dos docentes das próximas semanas e os alertas importantes. Aparece para quem coordena (permissão em Aulas nível 3).'],
    ['Aulas', 'Atividade externa na carga horária e aviso de feriado', 'Toda atividade externa entra na carga horária do curso e conta como dia de aula. Escolha o que ela computa: um Conteúdo, uma UC inteira ou o Projeto Integrador (a UC precisa ser de projeto). Sempre há um docente que acompanha: o do conteúdo ou da UC, ou outro que você informar. Ao cadastrar um feriado (também em lote e nas sugestões), o sistema avisa quantas aulas planejadas e quantas turmas foram afetadas e quais; ajuste em Aulas e Agenda.'],
  );
  NOVOS_DOCS.push(
    ['Comunicação', 'Quadro de Avisos', 'No menu Comunicação, o Quadro de Avisos traz os comunicados da coordenação e do apoio para toda a equipe: informações da instituição, das turmas e das aulas. Para publicar (coordenação e apoio), clique em Novo aviso: título, texto, imagem opcional, "Entra no ar em" e "Sai do ar em" (data e hora). Marque Importante para destacar e gerar alerta de atenção. Cada aviso no ar também chega como alerta no sino. Quem lê clica em "Li e estou ciente"; quem publicou vê, em Leituras, quem já leu e quem falta. Depois que o aviso sai do ar (por data ou por Encerrar agora) ele some para a equipe e fica só no Registro, visível a quem publicou e à coordenação, para conferir depois. Avisos nunca são apagados.'],
    ['Pessoas', 'Afinidades em lote', 'Em Afinidades, o botão "Aplicar em lote" marca o mesmo nível para vários docentes e várias UCs de uma vez: escolha os docentes, marque as UCs (ou use "da UC 1 até a UC 8") e o nível (Básico, Intermediário, Avançado ou Sem afinidade para remover). Com "Só onde ainda não há afinidade" o que já foi marcado não muda. Depois ajuste as exceções na matriz. O docente comum só aplica em lote para si mesmo.'],
    ['Cursos', 'Exportar o curso em JSON e excluir curso ou turma', 'Na tela do curso, "Exportar JSON" baixa o curso inteiro (saídas, UCs, conteúdos e indicadores) no mesmo formato da importação: guarde como cópia de segurança e restaure com Importar PO/PC (JSON) se o curso for excluído por engano. "Copiar para Outra Unidade" leva o curso para outra unidade. Para excluir uma turma não pode haver alunos nela; para excluir um curso não pode haver turmas. O sistema diz quais impedem. Se só terminou, mude a situação para Encerrada ou Encerrado em vez de excluir.'],
    ['Sistema', 'Novas listas: tipo de parceiro, condições do aluno, feedback e local de estoque', 'Em Listas Personalizadas há mais listas editáveis: Tipos de parceiro, Condições do aluno (marcadores extras, como Trabalhador ou Estrangeiro, escolhidos no cadastro do aluno), Tipos de modelo de feedback e Tipos de local de estoque. Itens em uso não podem ser removidos. Em Reservas de Espaços, a lista de equipamentos do Inventário agora tem busca, filtro por tipo e por espaço.'],
  );
  // v2.0.2: horas do dia = 4 h por período completo da jornada (manhã, tarde, noite): recalcula as escalas já gravadas (uma única vez)
  if (!await um("SELECT nome FROM migracoes WHERE nome='escala-periodos-2.0.2'")) {
    const ESC = require('../src/lib/escala');
    for (const f of await q('SELECT DISTINCT funcionario_id id FROM funcionario_escala')) {
      const un = await um('SELECT unidade_id FROM funcionario_unidade WHERE funcionario_id=? ORDER BY unidade_id LIMIT 1', [f.id]);
      const hor = ESC.mesclarHorarios(un ? await q('SELECT grupo, periodo, ativo, TIME_FORMAT(inicio, "%H:%i") inicio, TIME_FORMAT(fim, "%H:%i") fim FROM unidade_horarios WHERE unidade_id=?', [un.unidade_id]) : []);
      for (const e of await q('SELECT dia, TIME_FORMAT(entrada, "%H:%i") entrada, TIME_FORMAT(saida, "%H:%i") saida FROM funcionario_escala WHERE funcionario_id=?', [f.id])) {
        await q('UPDATE funcionario_jornada SET horas=? WHERE funcionario_id=? AND dia=?', [ESC.horasLiquidas(e.entrada, e.saida, ESC.janelasDoDia(hor, e.dia)), f.id, e.dia]);
      }
    }
    await q("UPDATE documentos SET conteudo=? WHERE titulo='Escala 5x2 flexível' AND conteudo LIKE '%desconta 1%'", [DOC_ESCALA]);
    await q("INSERT INTO migracoes (nome) VALUES ('escala-periodos-2.0.2')");
  }
  for (const d of NOVOS_DOCS) {
    if (!await um('SELECT id FROM documentos WHERE titulo=?', [d[1]])) await q('INSERT INTO documentos (categoria, titulo, conteudo) VALUES (?)', [d]);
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
