// Valores padrão das listas personalizáveis (sem acesso ao banco)
const PADROES = {
  tipo_feriado: {
    titulo: 'Tipos de feriado e dia sem aula', fixos: ['Feriado', 'Dia Abonado', 'Dispensa da unidade'], usos: [['feriados', 'tipo']],
    itens: ['Feriado', 'Emenda', 'Férias', 'Recesso', 'Dia Abonado', 'Dispensa da unidade', 'Sem Aula', 'Reunião'],
  },
  perfil: {
    titulo: 'Perfis da equipe', fixos: ['Docente', 'Coordenador', 'Apoio', 'Secretaria', 'Recepção', 'Administrador'], usos: [['funcionarios', 'perfil']],
    itens: ['Docente', 'Coordenador', 'Apoio', 'Secretaria', 'Recepção', 'Administrador'],
  },
  escolaridade: {
    titulo: 'Níveis de escolaridade', usos: [['funcionarios', 'escolaridade', 'set']],
    itens: ['Ensino Médio', 'Técnico', 'Superior', 'Pós-Graduação', 'Mestrado', 'Doutorado'],
  },
  tipo_curso: {
    titulo: 'Tipos de curso', usos: [['cursos', 'tipo']],
    itens: ['Habilitação Técnica', 'Qualificação Técnica', 'Qualificação Profissional', 'Aperfeiçoamento', 'Curso Livre', 'Outro'],
  },
  situacao_curso: {
    titulo: 'Situações do curso', fixos: ['Ativo'], usos: [['cursos', 'situacao']],
    itens: ['Em cadastro', 'Ativo', 'Encerrado'],
  },
  situacao_turma: {
    titulo: 'Situações da turma', usos: [['turmas', 'situacao']],
    itens: ['Planejada', 'Em andamento', 'Encerrada'],
  },
  tipo_ocorrencia: {
    titulo: 'Tipos de ocorrência do aluno', usos: [['aluno_ocorrencias', 'tipo']],
    itens: ['Pedagógica', 'Faltas e atrasos', 'Contato com o aluno', 'Contato com o responsável', 'Saúde', 'Disciplinar', 'Elogio', 'Outro'],
  },
  tipo_parceiro: {
    titulo: 'Tipos de parceiro', usos: [['parceiros', 'tipo']],
    itens: ['Empresa', 'Instituição de ensino', 'Órgão público', 'ONG / associação', 'Outro'],
  },
  condicao_aluno: {
    titulo: 'Condições do aluno (marcadores extras)', usos: [['alunos', 'condicoes', 'set']],
    itens: ['Trabalhador', 'Estrangeiro', 'Transferido de outra unidade', 'Egresso do Senac', 'Gratuidade (PSG)', 'Programa social', 'Atleta', 'Gestante ou lactante', 'Necessita adaptação de prova', 'Menor de idade'],
  },
  tipo_feedback: {
    titulo: 'Tipos de modelo de feedback', usos: [['feedbacks', 'tipo']],
    itens: ['Avaliativo', 'Construtivo', 'Formativo', 'Positivo', 'Negativo', 'Geral', 'Outro'],
  },
  tipo_local_estoque: {
    titulo: 'Tipos de local de estoque', fixos: ['Almoxarifado', 'Laboratório', 'Outro'], usos: [['locais_estoque', 'tipo']],
    itens: ['Almoxarifado', 'Laboratório', 'Outro'],
  },
  tipo_sala: {
    titulo: 'Tipos de sala e laboratório', usos: [['salas', 'tipo']],
    itens: ['Laboratório', 'Sala Teórica', 'Auditório', 'Externa', 'Outro'],
  },
  tipo_aula: {
    titulo: 'Tipos de dia de aula', fixos: ['Aula', 'Atividade externa'], usos: [['aulas', 'tipo']],
    itens: ['Aula', 'Atividade externa', 'Palestra Informativa', 'Reunião Pedagógica', 'Evento', 'Prova / Avaliação', 'Reposição'],
  },
  status_aula: {
    titulo: 'Situações da aula', fixos: ['Planejada', 'Executada', 'Cancelada'], usos: [['aulas', 'status']],
    itens: ['Planejada', 'Executada', 'Cancelada'],
  },
  motivo_aula: {
    titulo: 'Motivos de cancelamento e remanejamento', usos: [['aulas', 'motivo']],
    itens: ['Docente com atestado médico', 'Evento local (Casa Aberta)', 'Docente aplicou prova EAD (graduação)', 'Falta de energia elétrica', 'Sem internet', 'Reunião pedagógica', 'Dia sem aula não previsto', 'Troca de sala', 'Outro'],
  },
  genero: {
    titulo: 'Sexo / gênero (alunos)', usos: [['alunos', 'genero']],
    itens: ['Feminino', 'Masculino', 'Outros'],
  },
  situacao_aluno: {
    titulo: 'Situações do aluno', fixos: ['Ativo', 'Fila de espera'], usos: [['alunos', 'situacao'], ['aluno_uc', 'status']],
    itens: ['Ativo', 'Fila de espera', 'Desistente', 'Cancelado', 'Transferido', 'Trancado', 'Concluído'],
  },
  tipo_equipamento: {
    titulo: 'Tipos de equipamento', usos: [['equipamentos', 'tipo']],
    itens: ['Desktop', 'Notebook', 'iMac / Apple', 'Impressora', 'Rack aberto', 'Rack fechado', 'Switch', 'Roteador', 'Access Point', 'Firewall', 'Kit Cisco', 'Kit de manutenção', 'Monitor', 'Outro'],
  },
  classe_equipamento: {
    titulo: 'Classes de equipamento', usos: [['equipamentos', 'classe']],
    itens: ['Educacional (patrimônio)', 'Kit de manutenção', 'Infraestrutura de rede', 'Outro'],
  },
  situacao_equipamento: {
    titulo: 'Situações do equipamento', fixos: ['Em uso', 'Fora do laboratório', 'Substituído', 'Baixado'], usos: [['equipamentos', 'situacao']],
    itens: ['Em uso', 'Em manutenção', 'Fora do laboratório', 'Substituído', 'Baixado'],
  },
  categoria_material: {
    titulo: 'Categorias de material', usos: [['materiais', 'categoria']],
    itens: ['Cabeamento de rede', 'Conectores e plugues', 'Ferramentas', 'Elétrica', 'Solda e eletrônica', 'Limpeza técnica', 'Redes sem fio', 'Casa inteligente', 'Energia solar', 'Outro'],
  },
  unidade_medida: {
    titulo: 'Unidades de medida do estoque', usos: [['materiais', 'unidade_medida']],
    itens: ['un', 'cx', 'm', 'rolo', 'L', 'kg', 'par', 'kit', 'pacote'],
  },
  area_atuacao: {
    titulo: 'Áreas / centros de custo', usos: [['funcionario_areas', 'area']],
    itens: ['Redes e Infraestrutura', 'Desenvolvimento', 'Aplicativos', 'Dados e IA', 'Hardware', 'Design e Multimídia', 'Segurança'],
  },
  formacao_docencia: {
    titulo: 'Formação para docência (exigência do MEC)', usos: [['funcionarios', 'formacao_docencia', 'set']],
    itens: ['Licenciatura', 'Pedagogia', 'Pós-graduação em Docência do Ensino Técnico', 'Outra formação pedagógica', 'Em andamento', 'Não possui'],
  },
  emissor_certificacao: {
    titulo: 'Fabricantes e emissores de certificação', usos: [['funcionario_formacoes', 'emissor']],
    itens: ['AWS', 'Google Cloud', 'Microsoft', 'Cisco', 'Furukawa', 'CompTIA', 'Red Hat', 'Senac / PDE', 'Outro'],
  },
};
// Situações em que o aluno deixa de contar como "ativo" na turma
const SITUACOES_SAIDA = ['Desistente', 'Cancelado', 'Transferido', 'Trancado'];


module.exports = { PADROES, SITUACOES_SAIDA };
