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
  tipo ENUM('Feriado','Emenda','Férias','Recesso','Sem Aula','Reunião') NOT NULL,
  descricao VARCHAR(160) NOT NULL,
  periodos SET('Manhã','Tarde','Noite','Sábado') NOT NULL,
  INDEX (data),
  FOREIGN KEY (unidade_id) REFERENCES unidades(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS funcionarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nome VARCHAR(160) NOT NULL,
  perfil ENUM('Docente','Coordenador','Apoio','Secretaria','Recepção','Administrador') NOT NULL,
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
  todas_unidades TINYINT(1) NOT NULL DEFAULT 0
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
  tipo ENUM('Laboratório','Sala Teórica','Auditório','Externa','Outro') NOT NULL,
  localizacao VARCHAR(120),
  capacidade_alunos INT NOT NULL DEFAULT 0,
  capacidade_docentes INT NOT NULL DEFAULT 1,
  equipamentos VARCHAR(160), qtd_equipamentos INT,
  recursos VARCHAR(500), finalidade VARCHAR(160), observacoes TEXT,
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
