CREATE TABLE IF NOT EXISTS unidades (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nome VARCHAR(120) NOT NULL UNIQUE,
  acronimo VARCHAR(10) NOT NULL UNIQUE,
  razao_social VARCHAR(160), cnpj CHAR(14), inscricao_estadual VARCHAR(30),
  cep CHAR(8), logradouro VARCHAR(160), numero VARCHAR(20), complemento VARCHAR(80),
  bairro VARCHAR(80), cidade VARCHAR(80), uf CHAR(2), referencia VARCHAR(160),
  telefone VARCHAR(30), email VARCHAR(160), site VARCHAR(255),
  ativo TINYINT(1) NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS unidade_aparencia (
  unidade_id INT PRIMARY KEY,
  titulo VARCHAR(80), subtitulo VARCHAR(160), mensagem VARCHAR(600),
  cor_primaria CHAR(7) NOT NULL DEFAULT '#004587',
  cor_fundo CHAR(7) NOT NULL DEFAULT '#eef2f7',
  logo VARCHAR(80), fundo VARCHAR(80),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS unidade_links (
  id INT AUTO_INCREMENT PRIMARY KEY, unidade_id INT NOT NULL,
  titulo VARCHAR(80) NOT NULL, url VARCHAR(500) NOT NULL, ordem INT NOT NULL DEFAULT 0,
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS anos_letivos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ano INT NOT NULL UNIQUE,
  situacao ENUM('Planejamento','Em andamento','Encerrado') NOT NULL DEFAULT 'Planejamento',
  ptu TEXT
);

CREATE TABLE IF NOT EXISTS feriados (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NULL,
  data DATE NOT NULL,
  tipo VARCHAR(60) NOT NULL,
  descricao VARCHAR(160) NOT NULL,
  periodos SET('Manhã','Tarde','Noite','Sábado') NOT NULL,
  aplica_a VARCHAR(10) NOT NULL DEFAULT 'Todas',
  hora_ini TIME NULL, hora_fim TIME NULL,        -- opcional: sem aula/expediente só neste horário (ex.: Quarta de Cinzas até 14h)
  INDEX (data),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS funcionarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nome VARCHAR(160) NOT NULL,
  perfil VARCHAR(60) NOT NULL,
  matricula VARCHAR(30), area VARCHAR(120),
  email VARCHAR(160) UNIQUE, email_pessoal VARCHAR(160),
  telefone VARCHAR(30), celular VARCHAR(30),
  data_admissao DATE,
  ch_semanal DECIMAL(4,1),
  turnos SET('Manhã','Tarde','Noite','Sábado') NOT NULL DEFAULT '',
  tipo_ferias ENUM('Integral','Fracionada') NOT NULL DEFAULT 'Integral',
  observacoes TEXT,
  foto VARCHAR(80),
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  bloqueado TINYINT(1) NOT NULL DEFAULT 0,
  sistema TINYINT(1) NOT NULL DEFAULT 0, -- conta admin: não pode ser excluída
  login VARCHAR(60) UNIQUE,
  senha_hash VARCHAR(255),
  trocar_senha TINYINT(1) NOT NULL DEFAULT 1,
  todas_unidades TINYINT(1) NOT NULL DEFAULT 0,
  coordenador_id INT NULL,                     -- coordenador direto (funcionário com perfil Coordenador)
  login_em DATETIME NULL, login_anterior DATETIME NULL   -- entrada atual e a anterior no sistema (auditoria/LGPD)
);

CREATE TABLE IF NOT EXISTS funcionario_unidade (
  funcionario_id INT NOT NULL, unidade_id INT NOT NULL,
  PRIMARY KEY (funcionario_id, unidade_id),
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE,
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE RESTRICT
);

-- dia: 1=Segunda ... 6=Sábado
CREATE TABLE IF NOT EXISTS funcionario_jornada (
  funcionario_id INT NOT NULL, dia TINYINT NOT NULL, horas DECIMAL(4,2) NOT NULL,
  PRIMARY KEY (funcionario_id, dia),
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ferias (
  id INT AUTO_INCREMENT PRIMARY KEY,
  funcionario_id INT NOT NULL,
  inicio DATE NOT NULL, fim DATE NOT NULL,
  situacao ENUM('Solicitada','Aprovada','Reprovada') NOT NULL DEFAULT 'Solicitada',
  observacao VARCHAR(255),
  decidido_por INT, decidido_em DATETIME,
  INDEX (funcionario_id, inicio),
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS salas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  nome VARCHAR(120) NOT NULL,
  acronimo VARCHAR(20) NOT NULL,
  tipo VARCHAR(60) NOT NULL,
  localizacao VARCHAR(120),
  capacidade_alunos INT NOT NULL DEFAULT 0,
  capacidade_docentes INT NOT NULL DEFAULT 1,
  equipamentos VARCHAR(160), qtd_equipamentos INT,
  recursos VARCHAR(500), finalidade VARCHAR(160), observacoes TEXT,
  modo_uso VARCHAR(30) NOT NULL DEFAULT 'Aula fixa',   -- Aula fixa | Mediante solicitação | Aula e solicitação
  responsavel_id INT NULL,                             -- aprova as solicitações de uso do espaço
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE (unidade_id, acronimo),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS grupos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nome VARCHAR(60) NOT NULL UNIQUE,
  descricao VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS grupo_permissoes (
  grupo_id INT NOT NULL, modulo VARCHAR(30) NOT NULL,
  nivel TINYINT NOT NULL,  -- 1=ver 2=editar 3=excluir
  PRIMARY KEY (grupo_id, modulo),
  FOREIGN KEY (grupo_id) REFERENCES grupos(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS funcionario_grupo (
  funcionario_id INT NOT NULL, grupo_id INT NOT NULL,
  PRIMARY KEY (funcionario_id, grupo_id),
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE,
  FOREIGN KEY (grupo_id) REFERENCES grupos(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sessoes (
  token_hash CHAR(64) PRIMARY KEY,
  funcionario_id INT NOT NULL,
  unidade_id INT NULL, -- nulo somente antes da primeira unidade
  expira_em DATETIME NOT NULL,
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE,
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS documentos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NULL,
  categoria VARCHAR(60) NOT NULL,
  titulo VARCHAR(160) NOT NULL,
  conteudo TEXT,
  url VARCHAR(500),
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS auditoria (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  quando TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  funcionario_id INT, unidade_id INT,
  acao VARCHAR(30) NOT NULL, entidade VARCHAR(30) NOT NULL, registro_id INT,
  ip VARCHAR(45)
);

-- ===== Versão 1.1: Cursos, Unidades Curriculares, Conteúdos e Indicadores =====
CREATE TABLE IF NOT EXISTS migracoes (
  nome VARCHAR(60) PRIMARY KEY,
  feito_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Curso de uma unidade. O nome é o mesmo em todas as unidades; a chave de busca é o acrônimo.
CREATE TABLE IF NOT EXISTS cursos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  nome VARCHAR(160) NOT NULL,
  acronimo VARCHAR(20) NOT NULL,
  tipo VARCHAR(60) NOT NULL,
  versao VARCHAR(20) NOT NULL DEFAULT '1',
  situacao VARCHAR(60) NOT NULL DEFAULT 'Em cadastro',
  vigencia_inicio DATE,
  numero_plano VARCHAR(20), ficha_tecnica VARCHAR(20), resolucao VARCHAR(160), cbo VARCHAR(20),
  area VARCHAR(60) NULL,                        -- centro de custo/área (lista Áreas); define quem enxerga o curso quando o acesso por área está ligado
  area_negocio VARCHAR(80), subarea VARCHAR(80), eixo VARCHAR(80),
  formato_oferta VARCHAR(20), curso_experimental TINYINT(1) NOT NULL DEFAULT 0,
  ch_total DECIMAL(7,1) NOT NULL,
  ch_presencial DECIMAL(7,1) NOT NULL,
  ch_ead DECIMAL(7,1) NOT NULL DEFAULT 0,
  qtd_ucs INT, qtd_pi INT, qtd_saidas INT,
  horas_dia_diurno DECIMAL(3,1) NOT NULL DEFAULT 4,
  horas_dia_noturno DECIMAL(3,1) NOT NULL DEFAULT 3.5,
  frequencia_minima INT NOT NULL DEFAULT 75,
  arredondamento VARCHAR(20) NOT NULL DEFAULT 'Por conteúdo',
  tolerancia_excesso DECIMAL(4,1) NOT NULL DEFAULT 3.5,
  livre TINYINT(1) NOT NULL DEFAULT 0,          -- curso livre: sem saídas intermediárias, Projeto Integrador e indicadores
  escolaridade_minima VARCHAR(160), estagio VARCHAR(20),
  requisitos_acesso TEXT, perfil_profissional TEXT, perfil_docente TEXT, instalacoes TEXT, observacoes TEXT,
  UNIQUE (unidade_id, acronimo, versao),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE RESTRICT
);

-- Saída intermediária: certificado de qualificação entregue ao concluir um grupo de UCs
CREATE TABLE IF NOT EXISTS saidas_intermediarias (
  id INT AUTO_INCREMENT PRIMARY KEY,
  curso_id INT NOT NULL,
  ordem INT NOT NULL,
  nome VARCHAR(200) NOT NULL,
  ch_prevista DECIMAL(7,1),
  perfil VARCHAR(2000),
  observacoes VARCHAR(1000),
  UNIQUE (curso_id, ordem),
  FOREIGN KEY (curso_id) REFERENCES cursos(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ucs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  curso_id INT NOT NULL,
  numero INT NOT NULL,
  nome VARCHAR(400) NOT NULL,
  tipo VARCHAR(30) NOT NULL DEFAULT 'Competência',
  ch DECIMAL(6,1) NOT NULL,
  ch_ead DECIMAL(6,1) NOT NULL DEFAULT 0,
  saida_id INT NULL,
  correquisito VARCHAR(100) NOT NULL DEFAULT '',
  apos_ucs VARCHAR(100) NOT NULL DEFAULT '',          -- sequência: UCs que terminam antes desta começar
  concomitante_ucs VARCHAR(100) NOT NULL DEFAULT '',  -- sequência: UCs que correm junto com esta
  qtd_indicadores INT,
  controla_frequencia TINYINT(1) NOT NULL DEFAULT 1,
  origem_uc_id INT NULL,                        -- UC reaproveitada de outro curso (referência, sem vínculo de exclusão)
  perfil_docente TEXT, apresentacao TEXT, habilidades TEXT, atitudes TEXT,
  bibliografia_basica TEXT, bibliografia_complementar TEXT, observacoes TEXT,
  UNIQUE (curso_id, numero),
  FOREIGN KEY (curso_id) REFERENCES cursos(id) ON DELETE CASCADE,
  FOREIGN KEY (saida_id) REFERENCES saidas_intermediarias(id) ON DELETE SET NULL
);

-- Conteúdo ou parte da competência (ex.: UC de 100h = 50h de Windows Server + 50h de Linux)
CREATE TABLE IF NOT EXISTS conteudos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uc_id INT NOT NULL,
  numero INT NOT NULL,
  nome VARCHAR(250) NOT NULL,
  ch DECIMAL(6,1) NOT NULL,
  docente_id INT NULL,
  descricao TEXT, observacoes TEXT,
  UNIQUE (uc_id, numero),
  FOREIGN KEY (uc_id) REFERENCES ucs(id) ON DELETE CASCADE,
  FOREIGN KEY (docente_id) REFERENCES funcionarios(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS indicadores (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uc_id INT NOT NULL,
  conteudo_id INT NULL,
  numero INT NOT NULL,
  descricao VARCHAR(1500) NOT NULL,
  conhecimentos TEXT,
  correlacao VARCHAR(100),
  observacoes VARCHAR(1000),
  UNIQUE (uc_id, numero),
  FOREIGN KEY (uc_id) REFERENCES ucs(id) ON DELETE CASCADE,
  FOREIGN KEY (conteudo_id) REFERENCES conteudos(id) ON DELETE SET NULL
);

-- ===== Versão 1.2: Turmas, Plano Coletivo, Projeto Integrador, Feedback e Afinidades =====
CREATE TABLE IF NOT EXISTS turmas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  curso_id INT NOT NULL,
  codigo VARCHAR(40) NOT NULL,
  codigo_oferta VARCHAR(30),
  periodo VARCHAR(10) NOT NULL,
  horas_dia DECIMAL(3,1) NOT NULL,
  hora_entrada TIME, hora_intervalo TIME, hora_saida TIME,
  data_inicio DATE,
  dias_semana VARCHAR(40) NOT NULL DEFAULT 'Segunda,Terça,Quarta,Quinta,Sexta',
  dia_ead VARCHAR(10) NULL,                 -- dia da semana das aulas EAD (ex.: Sexta); as presenciais usam dias_semana
  docente_principal_id INT NULL,                  -- curso livre: docente de todas as aulas; técnico: padrão das UCs sem principal
  sala_id INT NULL,                              -- sala padrão da turma
  situacao VARCHAR(60) NOT NULL DEFAULT 'Planejada',
  observacoes TEXT,
  UNIQUE (unidade_id, codigo),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE RESTRICT,
  FOREIGN KEY (curso_id) REFERENCES cursos(id) ON DELETE RESTRICT
);

-- Plano Coletivo de Trabalho Docente (PCTD): uma linha por aula de cada conteúdo da turma
CREATE TABLE IF NOT EXISTS plano_aulas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  turma_id INT NOT NULL,
  conteudo_id INT NOT NULL,
  numero INT NOT NULL,
  horas DECIMAL(3,1) NULL,                      -- aula parcial (dia compartilhado ou último dia da UC); NULL = aula inteira da turma
  aula_n INT NULL,                              -- nº da aula do conteúdo (trechos do mesmo dia/aula de referência compartilham o número)
  dia_uc INT NULL,                              -- dia dentro da UC: aulas com o mesmo número caem na mesma data
  docente_id INT NULL,
  docente2_id INT NULL,                         -- dupla docência: segundo docente na mesma aula
  tema_dupla VARCHAR(120) NULL,
  sala_id INT NULL,                             -- sala deste conteúdo na turma (vazio = sala padrão da turma)
  planejada TEXT, executada TEXT,
  recursos VARCHAR(500), observacoes VARCHAR(1000),
  UNIQUE (turma_id, conteudo_id, numero),
  FOREIGN KEY (turma_id) REFERENCES turmas(id) ON DELETE CASCADE,
  FOREIGN KEY (conteudo_id) REFERENCES conteudos(id) ON DELETE RESTRICT,
  FOREIGN KEY (docente_id) REFERENCES funcionarios(id) ON DELETE SET NULL,
  CONSTRAINT fk_plano_aulas_docente2 FOREIGN KEY (docente2_id) REFERENCES funcionarios(id) ON DELETE SET NULL
);

-- Projeto Integrador: um padrão por UC de projeto (turma_id NULL) e, se quiser, versões por turma
CREATE TABLE IF NOT EXISTS projetos_integradores (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uc_id INT NOT NULL,
  turma_id INT NULL,
  titulo VARCHAR(200) NOT NULL,
  situacao VARCHAR(20) NOT NULL DEFAULT 'Ativo',
  problematizacao TEXT, desenvolvimento TEXT, sintese TEXT,
  observacoes VARCHAR(2000),
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  atualizado_por INT NULL,
  FOREIGN KEY (uc_id) REFERENCES ucs(id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id) REFERENCES turmas(id) ON DELETE CASCADE,
  FOREIGN KEY (atualizado_por) REFERENCES funcionarios(id) ON DELETE SET NULL
);

-- Atividades das aulas EAD de uma UC (pesquisa, trabalho, projeto...). turma_id NULL = padrão do curso
CREATE TABLE IF NOT EXISTS atividades_ead (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uc_id INT NOT NULL,
  turma_id INT NULL,
  conteudo_id INT NULL,
  numero INT NOT NULL DEFAULT 1,
  titulo VARCHAR(200) NOT NULL,
  tipo VARCHAR(30) NOT NULL DEFAULT 'Pesquisa',
  ch DECIMAL(5,1) NOT NULL DEFAULT 0,
  situacao VARCHAR(20) NOT NULL DEFAULT 'Planejada',
  plataforma VARCHAR(200) NULL,
  entrega VARCHAR(200) NULL,
  objetivo TEXT, orientacoes TEXT, criterios TEXT,
  observacoes VARCHAR(2000),
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  atualizado_por INT NULL,
  FOREIGN KEY (uc_id) REFERENCES ucs(id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id) REFERENCES turmas(id) ON DELETE CASCADE,
  FOREIGN KEY (conteudo_id) REFERENCES conteudos(id) ON DELETE SET NULL,
  FOREIGN KEY (atualizado_por) REFERENCES funcionarios(id) ON DELETE SET NULL
);

-- Modelos de feedback (unidade_id NULL = todas as unidades)
CREATE TABLE IF NOT EXISTS feedbacks (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NULL,
  tipo VARCHAR(30) NOT NULL,
  titulo VARCHAR(120) NOT NULL,
  descricao TEXT NOT NULL,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE
);

-- Afinidade do docente com cada conteúdo: 1 Básico, 2 Intermediário, 3 Avançado (sem linha = sem afinidade)
CREATE TABLE IF NOT EXISTS afinidades (
  funcionario_id INT NOT NULL,
  conteudo_id INT NOT NULL,
  nivel TINYINT NOT NULL,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (funcionario_id, conteudo_id),
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE,
  FOREIGN KEY (conteudo_id) REFERENCES conteudos(id) ON DELETE CASCADE
);

-- ===== Versão 1.3: listas personalizáveis, arquivos das salas e alunos =====
CREATE TABLE IF NOT EXISTS listas_opcoes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  chave VARCHAR(40) NOT NULL,
  valor VARCHAR(60) NOT NULL,
  ordem INT NOT NULL DEFAULT 0,
  unidade_id INT NULL,  -- NULL = vale para todas as unidades
  INDEX (chave, unidade_id),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sala_arquivos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  sala_id INT NOT NULL,
  tipo VARCHAR(10) NOT NULL,       -- planta | foto
  arquivo VARCHAR(80) NOT NULL,
  nome_original VARCHAR(160),
  legenda VARCHAR(160),
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (sala_id),
  FOREIGN KEY (sala_id) REFERENCES salas(id) ON DELETE CASCADE
);

-- Alunos nunca são apagados pela tela: a situação (desistente, cancelado...) preserva o volume da turma
CREATE TABLE IF NOT EXISTS alunos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  turma_id INT NOT NULL,
  numero INT,                          -- posição na lista de chamada
  id_ss VARCHAR(30),
  nome VARCHAR(160) NOT NULL,          -- nome de registro (como vem do Sistema SS)
  nome_social VARCHAR(160),
  data_nascimento DATE,
  genero VARCHAR(30),
  email VARCHAR(160), email_senac VARCHAR(160),
  linkedin VARCHAR(200), github VARCHAR(200),
  avaliacao_diagnostica TEXT,
  aprendiz TINYINT(1) NOT NULL DEFAULT 0,
  deficit TINYINT(1) NOT NULL DEFAULT 0,
  laudo TEXT,
  bolsa TINYINT(1) NOT NULL DEFAULT 0,
  qp TINYINT(1) NOT NULL DEFAULT 0,
  representante TINYINT(1) NOT NULL DEFAULT 0,
  condicoes VARCHAR(500) NULL,
  situacao VARCHAR(40) NOT NULL DEFAULT 'Ativo',
  data_situacao DATE,
  motivo_saida VARCHAR(255),
  informacoes_restritas TEXT,          -- somente coordenação pedagógica / coordenadores do curso
  foto VARCHAR(80),
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (turma_id, situacao),
  INDEX (unidade_id, id_ss),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE RESTRICT,
  FOREIGN KEY (turma_id) REFERENCES turmas(id) ON DELETE RESTRICT
);

-- Situação do aluno em cada UC (sem linha = não cursa; usado em QP e para o relatório de evasão)
CREATE TABLE IF NOT EXISTS aluno_uc (
  aluno_id INT NOT NULL, uc_id INT NOT NULL,
  status VARCHAR(40) NOT NULL,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (aluno_id, uc_id),
  FOREIGN KEY (aluno_id) REFERENCES alunos(id) ON DELETE CASCADE,
  FOREIGN KEY (uc_id) REFERENCES ucs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS aluno_historico (
  id INT AUTO_INCREMENT PRIMARY KEY,
  aluno_id INT NOT NULL,
  data DATE NOT NULL,
  uc_id INT NULL,
  de_status VARCHAR(40), para_status VARCHAR(40) NOT NULL,
  motivo VARCHAR(255),
  usuario_id INT,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (aluno_id),
  FOREIGN KEY (aluno_id) REFERENCES alunos(id) ON DELETE CASCADE
);

-- ===== Versão 1.4: Aulas (um registro por dia de aula da turma) =====
CREATE TABLE IF NOT EXISTS aulas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  turma_id INT NOT NULL,
  data DATE NOT NULL,
  periodo VARCHAR(10) NOT NULL,                 -- período da turma (Manhã, Tarde, Noite)
  grupo VARCHAR(5) NOT NULL DEFAULT 'Todos',    -- Todos | A | B (turma dividida em duas salas)
  tipo VARCHAR(60) NOT NULL DEFAULT 'Aula',
  titulo VARCHAR(160),                          -- dias sem conteúdo (palestra, evento, reunião)
  conteudo_id INT NULL,
  uc_id INT NULL,                               -- atividade externa que conta na UC (ou no Projeto Integrador) sem conteúdo específico
  plano_aula_id INT NULL,                       -- aula correspondente no Plano Coletivo
  numero_manual INT NULL,                       -- troca a contagem automática "aula 5 de 10"
  conta_dia TINYINT(1) NOT NULL DEFAULT 1,      -- conta como dia efetivo do curso
  modalidade VARCHAR(10) NOT NULL DEFAULT 'Presencial',
  horas DECIMAL(3,1) NOT NULL,
  ead_link VARCHAR(500),
  docente_id INT NULL,
  docente2_id INT NULL,                         -- dupla docência: segundo docente, na mesma turma, horário e sala (conta como aula dada para os dois)
  tema_dupla VARCHAR(120) NULL,                 -- tema transversal tratado em dupla (ex.: Cyberbullying)
  docente_previsto_id INT NULL,                 -- cobertura: docente previsto no plano (docente_id passa a ser quem lecionou)
  motivo_cobertura VARCHAR(200) NULL,
  sala_id INT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'Planejada',
  motivo VARCHAR(80),
  excecao_calendario TINYINT(1) NOT NULL DEFAULT 0,  -- aula mantida em dia sem aula do calendário
  recursos VARCHAR(500),
  observacoes VARCHAR(1000),
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX (turma_id, data), INDEX (unidade_id, data), INDEX (docente_id, data), INDEX (sala_id, data), INDEX (conteudo_id),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE RESTRICT,
  FOREIGN KEY (turma_id) REFERENCES turmas(id) ON DELETE CASCADE,
  FOREIGN KEY (conteudo_id) REFERENCES conteudos(id) ON DELETE RESTRICT,
  FOREIGN KEY (plano_aula_id) REFERENCES plano_aulas(id) ON DELETE SET NULL,
  FOREIGN KEY (docente_id) REFERENCES funcionarios(id) ON DELETE SET NULL,
  CONSTRAINT fk_aulas_docente2 FOREIGN KEY (docente2_id) REFERENCES funcionarios(id) ON DELETE SET NULL,
  FOREIGN KEY (sala_id) REFERENCES salas(id) ON DELETE SET NULL
);

-- Quem mudou o quê: remanejamentos, cancelamentos e trocas ficam registrados
CREATE TABLE IF NOT EXISTS aula_historico (
  id INT AUTO_INCREMENT PRIMARY KEY,
  aula_id INT NULL,
  turma_id INT NOT NULL,
  acao VARCHAR(30) NOT NULL,
  de_data DATE, para_data DATE,
  detalhe VARCHAR(255),
  usuario_id INT,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (aula_id), INDEX (turma_id, criado_em),
  FOREIGN KEY (turma_id) REFERENCES turmas(id) ON DELETE CASCADE
);

-- v1.5: alertas internos, mensagens (e-mail interno) e chat. Alunos não têm acesso.
CREATE TABLE IF NOT EXISTS alertas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  chave VARCHAR(120) NOT NULL,            -- identifica o problema (ex.: conf-docente:12); evita repetir o mesmo alerta
  tipo VARCHAR(30) NOT NULL,
  nivel VARCHAR(10) NOT NULL,             -- danger | warning | info
  titulo VARCHAR(200) NOT NULL,
  texto VARCHAR(600) NOT NULL,
  rota VARCHAR(120),
  docente_id INT NULL,                    -- se informado, o docente também enxerga o alerta
  curso_id INT NULL, pessoa_id INT NULL,  -- sobre qual curso/pessoa é o alerta (acesso por área)
  modulo VARCHAR(20) NOT NULL DEFAULT 'aulas',  -- aulas | inventario | estoque (define quem enxerga)
  resolvido TINYINT(1) NOT NULL DEFAULT 0,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  resolvido_em DATETIME NULL,
  UNIQUE (unidade_id, chave),
  INDEX (unidade_id, resolvido),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE,
  FOREIGN KEY (docente_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);
-- Bloqueios, desbloqueios, desativações e reativações de usuários (alertam o coordenador direto e os administradores)
CREATE TABLE IF NOT EXISTS acesso_eventos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  funcionario_id INT NOT NULL,
  acao VARCHAR(20) NOT NULL,              -- Bloqueado | Desbloqueado | Desativado | Reativado
  feito_por INT NULL,
  em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (funcionario_id, em),
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS alerta_leitura (
  alerta_id INT NOT NULL, usuario_id INT NOT NULL,
  lido TINYINT(1) NOT NULL DEFAULT 0, fixado TINYINT(1) NOT NULL DEFAULT 0, lido_em DATETIME NULL,
  PRIMARY KEY (alerta_id, usuario_id),
  FOREIGN KEY (alerta_id) REFERENCES alertas(id) ON DELETE CASCADE,
  FOREIGN KEY (usuario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS mensagens (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  remetente_id INT NOT NULL,
  assunto VARCHAR(150) NOT NULL,
  corpo TEXT NOT NULL,
  resposta_a INT NULL,
  destino_texto VARCHAR(400) NOT NULL DEFAULT '',
  remetente_excluiu TINYINT(1) NOT NULL DEFAULT 0,
  enviada_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (unidade_id, enviada_em),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE,
  FOREIGN KEY (remetente_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS mensagem_dest (
  mensagem_id INT NOT NULL, usuario_id INT NOT NULL,
  lida TINYINT(1) NOT NULL DEFAULT 0, fixada TINYINT(1) NOT NULL DEFAULT 0, excluida TINYINT(1) NOT NULL DEFAULT 0, lida_em DATETIME NULL,
  PRIMARY KEY (mensagem_id, usuario_id), INDEX (usuario_id, excluida),
  FOREIGN KEY (mensagem_id) REFERENCES mensagens(id) ON DELETE CASCADE,
  FOREIGN KEY (usuario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);

-- tipo: geral (toda a unidade), grupo (membros do grupo) ou direto (chave d:menor-maior)
CREATE TABLE IF NOT EXISTS chat_canais (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  tipo VARCHAR(10) NOT NULL,
  nome VARCHAR(100) NOT NULL,
  grupo_id INT NULL,
  chave VARCHAR(60) NOT NULL,
  UNIQUE (unidade_id, chave),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE,
  FOREIGN KEY (grupo_id) REFERENCES grupos(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS chat_msgs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  canal_id INT NOT NULL, usuario_id INT NOT NULL,
  texto VARCHAR(1000) NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (canal_id, id),
  FOREIGN KEY (canal_id) REFERENCES chat_canais(id) ON DELETE CASCADE,
  FOREIGN KEY (usuario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS chat_leitura (
  canal_id INT NOT NULL, usuario_id INT NOT NULL, ultima_id BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (canal_id, usuario_id),
  FOREIGN KEY (canal_id) REFERENCES chat_canais(id) ON DELETE CASCADE,
  FOREIGN KEY (usuario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);

-- ===== Versão 1.6: Logs, Inventário de equipamentos e Estoque de materiais =====
-- Log de auditoria: somente inclusão. Não há rota nem permissão para alterar ou apagar. O nome do usuário é copiado
-- para o registro (continua legível mesmo que o cadastro mude) e não há chave estrangeira para não perder o histórico.
CREATE TABLE IF NOT EXISTS logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  quando DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  funcionario_id INT NULL, usuario_nome VARCHAR(120), unidade_id INT NULL,
  acao VARCHAR(20) NOT NULL,              -- criar | alterar | excluir | acesso | negado | consulta | outro
  funcao VARCHAR(80) NOT NULL,            -- tela/função do sistema (Turmas, Equipamentos...)
  entidade VARCHAR(40), registro_id INT NULL,
  descricao VARCHAR(300), metodo VARCHAR(8), rota VARCHAR(160), status SMALLINT, ip VARCHAR(45),
  INDEX (quando), INDEX (funcionario_id, quando), INDEX (unidade_id, quando), INDEX (funcao, quando)
);
-- Marcas e observações do administrador sobre um registro do log (o registro original nunca muda)
CREATE TABLE IF NOT EXISTS log_marcas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  log_id BIGINT NOT NULL,
  tipo VARCHAR(12) NOT NULL,              -- Observação | Alerta
  texto VARCHAR(500) NOT NULL,
  criado_por INT NULL, criado_nome VARCHAR(120), criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (log_id),
  FOREIGN KEY (log_id) REFERENCES logs(id) ON DELETE RESTRICT
);

-- Equipamentos com patrimônio (tombo) ou chapeados (kits), por laboratório
CREATE TABLE IF NOT EXISTS equipamentos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  sala_id INT NULL,
  tipo VARCHAR(60) NOT NULL,
  classe VARCHAR(60) NOT NULL,            -- Educacional (patrimônio, não mexer), Kit de manutenção, Infraestrutura de rede...
  fabricante VARCHAR(80), modelo VARCHAR(80), numero_serie VARCHAR(80), patrimonio VARCHAR(40),
  cpu VARCHAR(120), ram VARCHAR(60), discos VARCHAR(200), placa_video VARCHAR(120), placas_rede VARCHAR(200),
  monitor VARCHAR(120), sistema_operacional VARCHAR(80),
  posicao VARCHAR(120),                   -- Ex.: Mesa Centro, Fileira 2, 3º computador
  situacao VARCHAR(60) NOT NULL DEFAULT 'Em uso',
  protegido TINYINT(1) NOT NULL DEFAULT 0,
  substitui_id INT NULL,                  -- equipamento que este substituiu
  observacoes TEXT,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE (unidade_id, patrimonio),
  INDEX (unidade_id, sala_id), INDEX (unidade_id, situacao),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE,
  FOREIGN KEY (sala_id) REFERENCES salas(id) ON DELETE SET NULL,
  FOREIGN KEY (substitui_id) REFERENCES equipamentos(id) ON DELETE SET NULL
);
-- Histórico do equipamento: local, posição, patrimônio, empréstimos, manutenção, substituição e baixa
CREATE TABLE IF NOT EXISTS equipamento_hist (
  id INT AUTO_INCREMENT PRIMARY KEY,
  equipamento_id INT NOT NULL,
  quando DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  funcionario_id INT NULL, usuario_nome VARCHAR(120),
  tipo VARCHAR(30) NOT NULL,
  descricao VARCHAR(500) NOT NULL,
  INDEX (equipamento_id, quando),
  FOREIGN KEY (equipamento_id) REFERENCES equipamentos(id) ON DELETE CASCADE
);
-- Saída temporária do laboratório (projeto integrador, apresentações, casa aberta...)
CREATE TABLE IF NOT EXISTS equipamento_saidas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  equipamento_id INT NOT NULL,
  saiu_em DATE NOT NULL, retorno_previsto DATE NULL, voltou_em DATE NULL,
  motivo VARCHAR(200) NOT NULL, destino VARCHAR(160), responsavel_id INT NULL, responsavel_nome VARCHAR(120),
  sala_origem_id INT NULL, posicao_origem VARCHAR(120),
  INDEX (equipamento_id, voltou_em),
  FOREIGN KEY (equipamento_id) REFERENCES equipamentos(id) ON DELETE CASCADE
);
-- Chamados para a Manutenção
CREATE TABLE IF NOT EXISTS chamados (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  equipamento_id INT NULL, sala_id INT NULL,
  titulo VARCHAR(160) NOT NULL, descricao TEXT,
  prioridade VARCHAR(10) NOT NULL DEFAULT 'Normal',   -- Normal | Alta | Urgente
  status VARCHAR(20) NOT NULL DEFAULT 'Aberto',       -- Aberto | Em atendimento | Resolvido | Cancelado
  aberto_por INT NULL, aberto_nome VARCHAR(120), aberto_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atendido_por INT NULL, atendido_nome VARCHAR(120), resolvido_em DATETIME NULL, solucao TEXT,
  INDEX (unidade_id, status),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE,
  FOREIGN KEY (equipamento_id) REFERENCES equipamentos(id) ON DELETE SET NULL,
  FOREIGN KEY (sala_id) REFERENCES salas(id) ON DELETE SET NULL
);

-- Estoque: locais (almoxarifados e laboratórios), materiais, saldos, movimentações e solicitações
CREATE TABLE IF NOT EXISTS locais_estoque (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  nome VARCHAR(100) NOT NULL,
  tipo VARCHAR(30) NOT NULL DEFAULT 'Almoxarifado',   -- Almoxarifado | Laboratório | Outro
  acesso VARCHAR(30) NOT NULL DEFAULT 'Livre',        -- Livre | Mediante solicitação
  sala_id INT NULL, responsavel VARCHAR(120), observacoes VARCHAR(300),
  chave_em VARCHAR(120) NULL,                          -- onde retirar a chave (ex.: Apoio Técnico)
  baixa_por_contagem TINYINT(1) NOT NULL DEFAULT 0,    -- uso livre sem anotação: baixa por contagem geral
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE (unidade_id, nome),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE,
  FOREIGN KEY (sala_id) REFERENCES salas(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS materiais (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  nome VARCHAR(140) NOT NULL,
  categoria VARCHAR(60) NOT NULL,
  natureza VARCHAR(20) NOT NULL DEFAULT 'Consumo',    -- Consumo | Ferramenta (volta ao estoque)
  unidade_medida VARCHAR(20) NOT NULL DEFAULT 'un',
  estoque_minimo DECIMAL(12,2) NOT NULL DEFAULT 0,
  preco_medio DECIMAL(12,2) NULL,                     -- só para ter noção do custo (R$ por unidade de medida)
  especificacao VARCHAR(300), observacoes VARCHAR(500),
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE (unidade_id, nome),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS estoque_saldo (
  material_id INT NOT NULL, local_id INT NOT NULL,
  quantidade DECIMAL(12,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (material_id, local_id),
  FOREIGN KEY (material_id) REFERENCES materiais(id) ON DELETE CASCADE,
  FOREIGN KEY (local_id) REFERENCES locais_estoque(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS estoque_mov (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL, material_id INT NOT NULL, local_id INT NOT NULL, local_destino_id INT NULL,
  tipo VARCHAR(20) NOT NULL,              -- Entrada | Saída | Ajuste | Transferência | Descarte | Devolução | Compra
  quantidade DECIMAL(12,2) NOT NULL,      -- sempre positiva; Ajuste guarda o saldo novo e "saldo_antes"
  saldo_antes DECIMAL(12,2), saldo_depois DECIMAL(12,2),
  motivo VARCHAR(300), turma_id INT NULL,
  funcionario_id INT NULL, usuario_nome VARCHAR(120), quando DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (unidade_id, quando), INDEX (material_id, quando),
  FOREIGN KEY (material_id) REFERENCES materiais(id) ON DELETE CASCADE,
  FOREIGN KEY (local_id) REFERENCES locais_estoque(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS solicitacoes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  tipo VARCHAR(10) NOT NULL,              -- Uso | Compra
  material_id INT NULL, descricao VARCHAR(200),   -- compra de item ainda não cadastrado: descrição livre
  quantidade DECIMAL(12,2) NOT NULL, local_id INT NULL, turma_id INT NULL,
  necessidade DATE NULL, justificativa VARCHAR(400),
  status VARCHAR(20) NOT NULL DEFAULT 'Pendente',  -- Pendente | Aprovada | Atendida | Devolvida | Recebida | Negada | Cancelada
  solicitante_id INT NULL, solicitante_nome VARCHAR(120), solicitado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolvido_por INT NULL, resolvido_nome VARCHAR(120), resolvido_em DATETIME NULL, resposta VARCHAR(300),
  INDEX (unidade_id, status),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE,
  FOREIGN KEY (material_id) REFERENCES materiais(id) ON DELETE SET NULL,
  FOREIGN KEY (local_id) REFERENCES locais_estoque(id) ON DELETE SET NULL
);

-- ===== Versão 1.7: preferências, frequência, áreas e formações do docente, painel de TV, PO/PC =====
-- Preferências de cada usuário (tema, menu lateral, ano fixado no Ano Letivo e nos Feriados)
CREATE TABLE IF NOT EXISTS preferencias (
  funcionario_id INT PRIMARY KEY,
  tema VARCHAR(10) NULL,                       -- NULL = padrão da unidade
  menu_oculto TINYINT(1) NOT NULL DEFAULT 0,
  ano_fixo INT NULL,                           -- NULL = sempre o ano corrente
  menu_layout TEXT NULL,                       -- organização do menu lateral (JSON); NULL = padrão do sistema
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);

-- Chamada: só são gravados os alunos que faltaram (quem não aparece, estava presente)
CREATE TABLE IF NOT EXISTS frequencia (
  aula_id INT NOT NULL, aluno_id INT NOT NULL,
  situacao VARCHAR(12) NOT NULL,               -- Falta | Abonada (abonada não conta no limite de faltas)
  obs VARCHAR(160),
  registrado_por INT, registrado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (aula_id, aluno_id), INDEX (aluno_id),
  FOREIGN KEY (aula_id) REFERENCES aulas(id) ON DELETE CASCADE,
  FOREIGN KEY (aluno_id) REFERENCES alunos(id) ON DELETE CASCADE
);

-- Áreas / centros de custo (coordenador em várias; docente em uma)
CREATE TABLE IF NOT EXISTS funcionario_areas (
  funcionario_id INT NOT NULL, area VARCHAR(60) NOT NULL,
  PRIMARY KEY (funcionario_id, area),
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);

-- Histórico de áreas (rodízio): quando cada pessoa entrou e saiu de cada área; o acesso vale só para as áreas atuais
CREATE TABLE IF NOT EXISTS funcionario_areas_hist (
  id INT AUTO_INCREMENT PRIMARY KEY,
  funcionario_id INT NOT NULL, area VARCHAR(60) NOT NULL,
  desde DATE NOT NULL, ate DATE NULL,
  alterado_por INT NULL,
  INDEX (funcionario_id, area),
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);

-- Treinamentos PDE e certificações (com validade)
CREATE TABLE IF NOT EXISTS funcionario_formacoes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  funcionario_id INT NOT NULL,
  tipo VARCHAR(30) NOT NULL,                   -- Treinamento PDE | Certificação | Outro curso
  titulo VARCHAR(160) NOT NULL,
  emissor VARCHAR(80),
  obtido_em DATE, vence_em DATE NULL,
  registrado_ss TINYINT(1) NOT NULL DEFAULT 0, -- já registrado na Educação Corporativa (Sistema SS)
  observacao VARCHAR(255),
  atualizado_por INT, criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (funcionario_id, vence_em),
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);

-- Painéis da "Programação do Dia" para as TVs (link com chave secreta, sem login)
CREATE TABLE IF NOT EXISTS tv_paineis (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  nome VARCHAR(80) NOT NULL,
  token CHAR(40) NOT NULL UNIQUE,
  periodos VARCHAR(40) NOT NULL DEFAULT 'Manhã,Tarde,Noite',
  modo VARCHAR(10) NOT NULL DEFAULT 'Automático',  -- Automático (pelo horário) | Manual (período fixo)
  periodo_fixo VARCHAR(10) NULL,
  rotacao_seg INT NOT NULL DEFAULT 10,
  linhas INT NOT NULL DEFAULT 10,
  mostrar_docente TINYINT(1) NOT NULL DEFAULT 1,
  mostrar_encerradas TINYINT(1) NOT NULL DEFAULT 0,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE
);

-- Plano de Oferta (PO) e Plano do Curso (PC) em PDF
CREATE TABLE IF NOT EXISTS curso_arquivos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  curso_id INT NOT NULL,
  tipo VARCHAR(4) NOT NULL,                    -- PO | PC
  arquivo VARCHAR(80) NOT NULL, nome_original VARCHAR(160), tamanho INT,
  enviado_por INT, criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (curso_id, tipo),
  FOREIGN KEY (curso_id) REFERENCES cursos(id) ON DELETE CASCADE
);

-- Escala flexível 5x2: entrada e saída por dia (1=Segunda ... 6=Sábado). As horas líquidas do dia ficam em funcionario_jornada.
-- Coordenador direto fica em funcionarios.coordenador_id; os apoios (um ou mais) nesta tabela
CREATE TABLE IF NOT EXISTS funcionario_apoios (
  funcionario_id INT NOT NULL, apoio_id INT NOT NULL,
  PRIMARY KEY (funcionario_id, apoio_id),
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE,
  FOREIGN KEY (apoio_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS funcionario_escala (
  funcionario_id INT NOT NULL, dia TINYINT NOT NULL, entrada TIME NOT NULL, saida TIME NOT NULL,
  PRIMARY KEY (funcionario_id, dia),
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);

-- Contratos CLT, PJ e PF (histórico). PJ/PF têm início e fim e carência antes de voltar.
CREATE TABLE IF NOT EXISTS contratos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  funcionario_id INT NOT NULL,
  vinculo ENUM('CLT','PJ','PF') NOT NULL,
  inicio DATE NOT NULL, fim DATE NULL,
  carencia_meses TINYINT NOT NULL DEFAULT 3,
  observacao VARCHAR(255),
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (funcionario_id, inicio),
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);

-- Horários de funcionamento da unidade (só o que for diferente do padrão precisa ser gravado)
CREATE TABLE IF NOT EXISTS unidade_horarios (
  unidade_id INT NOT NULL,
  grupo ENUM('Semana','Sábado') NOT NULL,
  periodo ENUM('Funcionamento','Manhã','Tarde','Noite') NOT NULL,
  ativo TINYINT NOT NULL DEFAULT 1,
  inicio TIME NOT NULL, fim TIME NOT NULL,
  PRIMARY KEY (unidade_id, grupo, periodo),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE
);

-- Configurações: parâmetros e regras de negócio por unidade (sem linha = vale o padrão do sistema)
CREATE TABLE IF NOT EXISTS parametros (
  unidade_id INT NOT NULL,
  chave VARCHAR(60) NOT NULL,
  valor VARCHAR(60) NOT NULL,
  PRIMARY KEY (unidade_id, chave),
  CONSTRAINT fk_parametros_un FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Parceiros: empresas e instituições (visitas, feiras, projetos externos)
CREATE TABLE IF NOT EXISTS parceiros (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  nome VARCHAR(160) NOT NULL,
  tipo VARCHAR(40) NOT NULL DEFAULT 'Empresa',
  documento VARCHAR(30), contato VARCHAR(120), telefone VARCHAR(30), email VARCHAR(160),
  endereco VARCHAR(200), observacoes TEXT,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE (unidade_id, nome),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE RESTRICT
);

-- Reservas de espaços (Átrio, biblioteca, Lab Maker em uso aberto...): solicitada, aprovada pelo responsável, visto da coordenação
CREATE TABLE IF NOT EXISTS reservas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  sala_id INT NOT NULL,
  solicitante_id INT NULL,
  titulo VARCHAR(160) NOT NULL,
  finalidade VARCHAR(500),
  data DATE NOT NULL,
  hora_inicio TIME NOT NULL, hora_fim TIME NOT NULL,
  participantes INT NULL,
  turma_id INT NULL,
  recursos VARCHAR(500),
  status VARCHAR(30) NOT NULL DEFAULT 'Solicitada',  -- Solicitada | Aguardando visto | Aprovada | Recusada | Realizada | Cancelada
  aprovador_id INT NULL, aprovado_em DATETIME NULL,
  visto_id INT NULL, visto_em DATETIME NULL,
  motivo VARCHAR(255),
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (unidade_id, data), INDEX (sala_id, data), INDEX (solicitante_id),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE RESTRICT,
  FOREIGN KEY (sala_id) REFERENCES salas(id) ON DELETE CASCADE,
  FOREIGN KEY (solicitante_id) REFERENCES funcionarios(id) ON DELETE SET NULL,
  FOREIGN KEY (turma_id) REFERENCES turmas(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS reserva_equipamentos (
  reserva_id INT NOT NULL, equipamento_id INT NOT NULL,
  PRIMARY KEY (reserva_id, equipamento_id),
  FOREIGN KEY (reserva_id) REFERENCES reservas(id) ON DELETE CASCADE,
  FOREIGN KEY (equipamento_id) REFERENCES equipamentos(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS reserva_hist (
  id INT AUTO_INCREMENT PRIMARY KEY,
  reserva_id INT NOT NULL, acao VARCHAR(30) NOT NULL, usuario_id INT NULL, detalhe VARCHAR(255),
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (reserva_id),
  FOREIGN KEY (reserva_id) REFERENCES reservas(id) ON DELETE CASCADE
);

-- Atividade externa (visita, feira, evento): dados extras do dia de aula
CREATE TABLE IF NOT EXISTS atividades_externas (
  aula_id INT NOT NULL PRIMARY KEY,
  parceiro_id INT NULL,
  local VARCHAR(160), transporte VARCHAR(120), custo DECIMAL(10,2) NULL,
  computa VARCHAR(20) NOT NULL DEFAULT 'Conteúdo',   -- Conteúdo | UC | Projeto Integrador (Curso e Complementar: registros antigos)
  observacoes VARCHAR(500),
  FOREIGN KEY (aula_id) REFERENCES aulas(id) ON DELETE CASCADE,
  FOREIGN KEY (parceiro_id) REFERENCES parceiros(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS aula_acompanhantes (
  aula_id INT NOT NULL, funcionario_id INT NOT NULL,
  PRIMARY KEY (aula_id, funcionario_id),
  FOREIGN KEY (aula_id) REFERENCES aulas(id) ON DELETE CASCADE,
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS atividade_autorizacoes (
  aula_id INT NOT NULL, aluno_id INT NOT NULL,
  situacao VARCHAR(20) NOT NULL DEFAULT 'Pendente',  -- Pendente | Autorizado | Não autorizado
  observacao VARCHAR(255),
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (aula_id, aluno_id),
  FOREIGN KEY (aula_id) REFERENCES aulas(id) ON DELETE CASCADE,
  FOREIGN KEY (aluno_id) REFERENCES alunos(id) ON DELETE CASCADE
);

-- Ocorrências do aluno (pedagógicas, saúde, contato com responsável, elogios...). Restritas só aparecem para quem vê informações restritas.
CREATE TABLE IF NOT EXISTS aluno_ocorrencias (
  id INT AUTO_INCREMENT PRIMARY KEY,
  aluno_id INT NOT NULL,
  data DATE NOT NULL,
  tipo VARCHAR(60) NOT NULL,
  descricao TEXT NOT NULL,
  restrita TINYINT(1) NOT NULL DEFAULT 0,
  registrado_por INT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (aluno_id, data),
  FOREIGN KEY (aluno_id) REFERENCES alunos(id) ON DELETE CASCADE,
  FOREIGN KEY (registrado_por) REFERENCES funcionarios(id) ON DELETE SET NULL
);

-- Projetos: Projeto Integrador por turma, serviços/projetos externos do Lab Maker e projetos internos (entidade única)
CREATE TABLE IF NOT EXISTS projeto_ideias (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  docente_id INT NULL,
  titulo VARCHAR(200) NOT NULL,
  descricao TEXT,
  tecnologias VARCHAR(300),
  curso_id INT NULL,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (unidade_id, ativo),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE,
  FOREIGN KEY (docente_id) REFERENCES funcionarios(id) ON DELETE SET NULL,
  FOREIGN KEY (curso_id) REFERENCES cursos(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS projetos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  tipo VARCHAR(30) NOT NULL,                       -- Projeto Integrador | Serviço Lab Maker | Interno
  titulo VARCHAR(200) NOT NULL,
  resumo TEXT, tecnologias VARCHAR(300),
  status VARCHAR(20) NOT NULL DEFAULT 'Proposta',  -- Proposta | Aprovado | Em andamento | Pausado | Concluído | Cancelado
  turma_id INT NULL, uc_id INT NULL, ideia_id INT NULL,
  modalidade VARCHAR(12) NULL,                     -- Individual | Grupo (PI)
  orientador_id INT NULL, lider_id INT NULL,
  data_inicio DATE NULL, data_fim DATE NULL,
  percentual TINYINT NOT NULL DEFAULT 0,
  solicitante VARCHAR(160), solicitante_contato VARCHAR(160), parceiro_id INT NULL,
  escopo TEXT, viabilidade VARCHAR(20) NULL,       -- A analisar | Viável | Inviável
  viabilidade_obs VARCHAR(500),
  entrega_prevista DATE NULL, entregue_em DATE NULL,
  aceite_nome VARCHAR(160), aceite_em DATE NULL, aceite_obs VARCHAR(500),
  outros_custos DECIMAL(12,2) NOT NULL DEFAULT 0,
  reserva_id INT NULL,
  criado_por INT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX (unidade_id, tipo, status), INDEX (turma_id),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id) REFERENCES turmas(id) ON DELETE SET NULL,
  FOREIGN KEY (uc_id) REFERENCES ucs(id) ON DELETE SET NULL,
  FOREIGN KEY (ideia_id) REFERENCES projeto_ideias(id) ON DELETE SET NULL,
  FOREIGN KEY (orientador_id) REFERENCES funcionarios(id) ON DELETE SET NULL,
  FOREIGN KEY (lider_id) REFERENCES funcionarios(id) ON DELETE SET NULL,
  FOREIGN KEY (parceiro_id) REFERENCES parceiros(id) ON DELETE SET NULL,
  FOREIGN KEY (reserva_id) REFERENCES reservas(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS projeto_etapas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  projeto_id INT NOT NULL,
  ordem INT NOT NULL DEFAULT 1,
  nome VARCHAR(160) NOT NULL,
  inicio DATE NULL, fim DATE NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Pendente',  -- Pendente | Em andamento | Concluída
  percentual TINYINT NOT NULL DEFAULT 0,
  responsavel_id INT NULL,
  observacoes VARCHAR(500),
  INDEX (projeto_id, ordem),
  FOREIGN KEY (projeto_id) REFERENCES projetos(id) ON DELETE CASCADE,
  FOREIGN KEY (responsavel_id) REFERENCES funcionarios(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS projeto_membros (
  id INT AUTO_INCREMENT PRIMARY KEY,
  projeto_id INT NOT NULL,
  aluno_id INT NULL, funcionario_id INT NULL,
  papel VARCHAR(30) NOT NULL DEFAULT 'Membro',     -- Líder | Membro | Orientador | Professor | Apoio
  horas_alocadas DECIMAL(6,1) NULL,
  UNIQUE (projeto_id, aluno_id), UNIQUE (projeto_id, funcionario_id),
  FOREIGN KEY (projeto_id) REFERENCES projetos(id) ON DELETE CASCADE,
  FOREIGN KEY (aluno_id) REFERENCES alunos(id) ON DELETE CASCADE,
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS projeto_orientacoes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  projeto_id INT NOT NULL,
  data DATE NOT NULL,
  descricao TEXT NOT NULL,
  percentual TINYINT NULL,
  registrado_por INT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (projeto_id, data),
  FOREIGN KEY (projeto_id) REFERENCES projetos(id) ON DELETE CASCADE,
  FOREIGN KEY (registrado_por) REFERENCES funcionarios(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS projeto_horas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  projeto_id INT NOT NULL,
  funcionario_id INT NOT NULL,
  data DATE NOT NULL,
  horas DECIMAL(4,1) NOT NULL,
  descricao VARCHAR(200),
  registrado_por INT NULL,
  INDEX (projeto_id), INDEX (funcionario_id, data),
  FOREIGN KEY (projeto_id) REFERENCES projetos(id) ON DELETE CASCADE,
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS projeto_materiais (
  id INT AUTO_INCREMENT PRIMARY KEY,
  projeto_id INT NOT NULL,
  material_id INT NOT NULL, local_id INT NOT NULL,
  quantidade DECIMAL(12,2) NOT NULL,
  mov_id BIGINT NULL, estornado TINYINT(1) NOT NULL DEFAULT 0,
  registrado_por INT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (projeto_id),
  FOREIGN KEY (projeto_id) REFERENCES projetos(id) ON DELETE CASCADE,
  FOREIGN KEY (material_id) REFERENCES materiais(id) ON DELETE CASCADE,
  FOREIGN KEY (local_id) REFERENCES locais_estoque(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS projeto_arquivos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  projeto_id INT NOT NULL,
  arquivo VARCHAR(80) NOT NULL,
  nome_original VARCHAR(160) NOT NULL,
  tamanho INT NOT NULL,
  enviado_por INT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (projeto_id),
  FOREIGN KEY (projeto_id) REFERENCES projetos(id) ON DELETE CASCADE
);

-- E-mail (SMTP/MTA) da unidade e controle dos resumos de alertas enviados
CREATE TABLE IF NOT EXISTS smtp_config (
  unidade_id INT NOT NULL PRIMARY KEY,
  host VARCHAR(253) NOT NULL,
  porta INT NOT NULL DEFAULT 587,
  seguranca VARCHAR(10) NOT NULL DEFAULT 'STARTTLS',   -- Nenhuma | STARTTLS | SSL/TLS
  usuario VARCHAR(160) NULL,
  senha_cifrada TEXT NULL,                              -- AES-256-GCM; a chave fica fora do banco (CHAVE_SEGREDOS ou .chave-segredos)
  remetente_nome VARCHAR(120) NULL,
  remetente_email VARCHAR(160) NOT NULL,
  ativo TINYINT(1) NOT NULL DEFAULT 0,
  ultimo_resumo_em DATETIME NULL,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS alerta_email_envio (
  alerta_id INT NOT NULL, usuario_id INT NOT NULL,
  enviado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (alerta_id, usuario_id),
  FOREIGN KEY (alerta_id) REFERENCES alertas(id) ON DELETE CASCADE,
  FOREIGN KEY (usuario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
);

-- Quadro de Avisos (v2.8): comunicados da coordenação/apoio, com publicação e remoção programadas. Nunca são apagados.
CREATE TABLE IF NOT EXISTS avisos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL,
  titulo VARCHAR(160) NOT NULL,
  texto TEXT NOT NULL,
  imagem VARCHAR(80) NULL,
  importante TINYINT(1) NOT NULL DEFAULT 0,
  publicar_em DATETIME NOT NULL,
  expirar_em DATETIME NULL,
  encerrado_em DATETIME NULL,
  encerrado_por INT NULL,
  criado_por INT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY (unidade_id, publicar_em),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE,
  FOREIGN KEY (criado_por) REFERENCES funcionarios(id) ON DELETE SET NULL,
  FOREIGN KEY (encerrado_por) REFERENCES funcionarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS aviso_leitura (
  aviso_id INT NOT NULL,
  usuario_id INT NOT NULL,
  lido_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (aviso_id, usuario_id),
  FOREIGN KEY (aviso_id) REFERENCES avisos(id) ON DELETE CASCADE,
  FOREIGN KEY (usuario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Banco de horas dos docentes (v2.10): só a coordenação acessa. Nada é apagado sem registro no log.
-- Escala de referência do RH por dia da semana (1=Seg ... 6=Sáb): 4 pontos (entrada/saída da manhã ou tarde e da noite)
CREATE TABLE IF NOT EXISTS bh_escala (
  funcionario_id INT NOT NULL, dia TINYINT NOT NULL,
  e1 TIME NULL, s1 TIME NULL, e2 TIME NULL, s2 TIME NULL,
  PRIMARY KEY (funcionario_id, dia),
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- Quem controla banco de horas: por padrão, o perfil Docente; aqui a coordenação liga ou desliga cada pessoa
CREATE TABLE IF NOT EXISTS bh_config (
  funcionario_id INT NOT NULL PRIMARY KEY,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  observacao VARCHAR(255) NULL,
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- Um registro por dia com algo a controlar (marcações, ocorrência, troca, cobertura, compensação)
CREATE TABLE IF NOT EXISTS bh_dias (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL, funcionario_id INT NOT NULL, data DATE NOT NULL,
  tipo VARCHAR(40) NOT NULL DEFAULT 'Trabalho',
  e1 TIME NULL, s1 TIME NULL, e2 TIME NULL, s2 TIME NULL,
  marcas_txt VARCHAR(120) NULL,                 -- marcações como vieram do ponto (conferência)
  previsto_min INT NOT NULL DEFAULT 0,
  trabalhado_min INT NOT NULL DEFAULT 0,
  ajuste_min INT NOT NULL DEFAULT 0,            -- minutos somados ou descontados à mão (ex.: -15 de intervalo)
  saldo_rh_min INT NULL,                        -- saldo do dia na Justificativa de Ponto, só para conferir
  saldo_manual_min INT NULL,                    -- se preenchido, vale no lugar do calculado
  saldo_min INT NOT NULL DEFAULT 0,             -- saldo final do dia
  abonado TINYINT(1) NOT NULL DEFAULT 0,
  revisar TINYINT(1) NOT NULL DEFAULT 0,
  motivo VARCHAR(255) NULL,
  acordado_com VARCHAR(120) NULL,
  turma_id INT NULL,
  par_data DATE NULL,                           -- outro dia da troca de horário
  origem VARCHAR(20) NOT NULL DEFAULT 'Manual', -- Manual | Justificativa | Compensação
  criado_por INT NULL, criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (funcionario_id, data), KEY (unidade_id, data),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE,
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id) REFERENCES turmas(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- Saldo oficial do RH (Intranet), sempre de meses atrás: é a base do saldo estimado de hoje
CREATE TABLE IF NOT EXISTS bh_saldos_rh (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL, funcionario_id INT NOT NULL,
  competencia CHAR(7) NOT NULL,                 -- AAAA-MM: mês cujo fechamento o RH informou
  saldo_min INT NOT NULL,
  observacao VARCHAR(255) NULL,
  registrado_por INT NULL, registrado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY (funcionario_id, competencia),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE,
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- Pedidos de compensação: usar crédito (folga) ou pagar débito (horas a mais), com decisão da coordenação
CREATE TABLE IF NOT EXISTS bh_compensacoes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  unidade_id INT NOT NULL, funcionario_id INT NOT NULL,
  data DATE NOT NULL, minutos INT NOT NULL,
  tipo VARCHAR(20) NOT NULL DEFAULT 'Folga',    -- Folga (usa crédito) | Horas a mais (paga débito)
  situacao VARCHAR(20) NOT NULL DEFAULT 'Solicitada', -- Solicitada | Autorizada | Recusada | Realizada | Cancelada
  motivo VARCHAR(255) NULL, decisao_obs VARCHAR(255) NULL,
  solicitado_por INT NULL, decidido_por INT NULL, decidido_em DATETIME NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY (unidade_id, situacao, data), KEY (funcionario_id, data),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE,
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- Conferência do mês pela coordenação (o docente lança, a coordenação confere; se o docente mexer depois, reabre)
CREATE TABLE IF NOT EXISTS bh_conferencias (
  funcionario_id INT NOT NULL, competencia CHAR(7) NOT NULL,
  unidade_id INT NOT NULL, conferido_por INT NULL, conferido_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, observacao VARCHAR(255) NULL,
  PRIMARY KEY (funcionario_id, competencia),
  FOREIGN KEY (funcionario_id) REFERENCES funcionarios(id) ON DELETE CASCADE,
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;


-- v2.10.17: docente principal por UC (curso técnico) em cada turma
CREATE TABLE IF NOT EXISTS turma_uc_docentes (
  turma_id INT NOT NULL,
  uc_id INT NOT NULL,
  docente_id INT NULL,
  PRIMARY KEY (turma_id, uc_id),
  CONSTRAINT fk_tud_turma FOREIGN KEY (turma_id) REFERENCES turmas(id) ON DELETE CASCADE,
  CONSTRAINT fk_tud_uc FOREIGN KEY (uc_id) REFERENCES ucs(id) ON DELETE CASCADE,
  CONSTRAINT fk_tud_docente FOREIGN KEY (docente_id) REFERENCES funcionarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
