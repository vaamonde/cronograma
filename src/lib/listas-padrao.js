// Valores padrão das listas personalizáveis (sem acesso ao banco)
const PADROES = {
  tipo_feriado: {
    titulo: 'Tipos de feriado e dia sem aula', fixos: ['Feriado'], usos: [['feriados', 'tipo']],
    itens: ['Feriado', 'Emenda', 'Férias', 'Recesso', 'Sem Aula', 'Reunião'],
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
  tipo_sala: {
    titulo: 'Tipos de sala e laboratório', usos: [['salas', 'tipo']],
    itens: ['Laboratório', 'Sala Teórica', 'Auditório', 'Externa', 'Outro'],
  },
  tipo_aula: {
    titulo: 'Tipos de dia de aula', fixos: ['Aula'], usos: [['aulas', 'tipo']],
    itens: ['Aula', 'Palestra Informativa', 'Reunião Pedagógica', 'Evento', 'Prova / Avaliação', 'Reposição'],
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
};
// Situações em que o aluno deixa de contar como "ativo" na turma
const SITUACOES_SAIDA = ['Desistente', 'Cancelado', 'Transferido', 'Trancado'];


module.exports = { PADROES, SITUACOES_SAIDA };
