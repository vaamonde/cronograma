// Definição dos cadastros: a mesma descrição valida no servidor e desenha a tela.
// Para personalizar um cadastro, acrescente o campo aqui e a coluna no banco.
const { PERIODOS } = require('./lib/calendario');
const c = (nome, rotulo, tipo = 'texto', extra = {}) => ({ nome, rotulo, tipo, ...extra });
const UF = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

module.exports = {
  anos: {
    tabela: 'anos_letivos', titulo: 'Ano Letivo', ordem: 'ano DESC',
    campos: [
      c('ano', 'Ano', 'int', { obrig: true, min: 2000, maxv: 2100, lista: true }),
      c('situacao', 'Situação', 'enum', { obrig: true, lista: true, opcoes: ['Planejamento', 'Em andamento', 'Encerrado'] }),
      c('ptu', 'PTU - anotações do planejamento', 'area', { max: 5000 }),
    ],
  },
  unidades: {
    tabela: 'unidades', titulo: 'Unidades', ordem: 'nome', escopo: 'id',
    campos: [
      c('nome', 'Nome da unidade', 'texto', { obrig: true, max: 120, lista: true, col: 8 }),
      c('acronimo', 'Acrônimo', 'texto', { obrig: true, max: 10, lista: true, col: 4 }),
      c('cnpj', 'CNPJ', 'cnpj', { col: 4, lista: true }),
      c('razao_social', 'Razão social', 'texto', { col: 8 }),
      c('inscricao_estadual', 'Inscrição estadual', 'texto', { max: 30, col: 4 }),
      c('cep', 'CEP', 'cep', { col: 4 }),
      c('logradouro', 'Logradouro', 'texto', { col: 8 }),
      c('numero', 'Número', 'texto', { max: 20, col: 4 }),
      c('complemento', 'Complemento', 'texto', { max: 80, col: 4 }),
      c('bairro', 'Bairro', 'texto', { max: 80, col: 4 }),
      c('cidade', 'Cidade', 'texto', { max: 80, col: 4, lista: true }),
      c('uf', 'UF', 'enum', { opcoes: UF, col: 2 }),
      c('referencia', 'Referência', 'texto', { col: 6 }),
      c('telefone', 'Telefone', 'texto', { max: 30, col: 4 }),
      c('email', 'E-mail', 'email', { col: 4 }),
      c('site', 'Site', 'url', { col: 4 }),
      c('ativo', 'Ativa', 'bool', { inicial: 1, lista: true }),
    ],
  },
  feriados: {
    tabela: 'feriados', titulo: 'Feriados, Emendas e Dias sem Aula', ordem: 'data, id',
    campos: [
      c('data', 'Data', 'data', { obrig: true, lista: true, col: 4 }),
      c('tipo', 'Tipo', 'enum', { obrig: true, lista: true, col: 8, opcoes: ['Feriado', 'Emenda', 'Férias', 'Recesso', 'Sem Aula', 'Reunião'] }),
      c('descricao', 'Descrição', 'texto', { obrig: true, lista: true }),
      c('periodos', 'Períodos sem aula', 'set', { obrig: true, lista: true, opcoes: PERIODOS, inicial: PERIODOS.join(',') }),
    ],
  },
  salas: {
    tabela: 'salas', titulo: 'Salas e Laboratórios', ordem: 'acronimo', escopo: 'unidade_id',
    campos: [
      c('nome', 'Nome completo', 'texto', { obrig: true, max: 120, lista: true, col: 8 }),
      c('acronimo', 'Acrônimo', 'texto', { obrig: true, max: 20, lista: true, col: 4 }),
      c('tipo', 'Tipo', 'enum', { obrig: true, lista: true, col: 4, opcoes: ['Laboratório', 'Sala Teórica', 'Auditório', 'Externa', 'Outro'] }),
      c('localizacao', 'Localização física', 'texto', { max: 120, lista: true, col: 8 }),
      c('capacidade_alunos', 'Capacidade (alunos)', 'int', { obrig: true, lista: true, col: 4 }),
      c('capacidade_docentes', 'Docentes', 'int', { padrao: 1, inicial: 1, col: 4 }),
      c('qtd_equipamentos', 'Qtde. de equipamentos', 'int', { lista: true, col: 4 }),
      c('equipamentos', 'Tipo de equipamento', 'texto', { lista: true }),
      c('finalidade', 'Finalidade', 'texto', { lista: true }),
      c('recursos', 'Outros recursos (projetor, rede, softwares...)', 'area', { max: 500 }),
      c('observacoes', 'Observações', 'area', { max: 2000 }),
      c('ativo', 'Ativa', 'bool', { inicial: 1 }),
    ],
  },
  documentos: {
    tabela: 'documentos', titulo: 'Documentação e Procedimentos', ordem: 'categoria, titulo',
    campos: [
      c('categoria', 'Categoria', 'texto', { obrig: true, max: 60, lista: true, col: 4 }),
      c('titulo', 'Título', 'texto', { obrig: true, lista: true, col: 8 }),
      c('conteudo', 'Conteúdo / passo a passo', 'area', { max: 20000 }),
      c('url', 'Link externo', 'url'),
    ],
  },
  // Funcionários tem rotas próprias (unidades, jornada, acesso e férias)
  funcionarios: {
    tabela: 'funcionarios', titulo: 'Docentes e Equipe',
    campos: [
      c('nome', 'Nome completo', 'texto', { obrig: true, lista: true, col: 8 }),
      c('perfil', 'Perfil', 'enum', { obrig: true, lista: true, col: 4, opcoes: ['Docente', 'Coordenador', 'Apoio', 'Secretaria', 'Recepção', 'Administrador'] }),
      c('matricula', 'Matrícula', 'texto', { max: 30, col: 4 }),
      c('area', 'Área / especialidade', 'texto', { max: 120, col: 4 }),
      c('data_admissao', 'Admissão', 'data', { col: 4 }),
      c('email', 'E-mail institucional', 'email', { col: 6, lista: true }),
      c('email_pessoal', 'E-mail pessoal', 'email', { col: 6 }),
      c('celular', 'Celular', 'texto', { max: 30, col: 6, lista: true }),
      c('telefone', 'Telefone', 'texto', { max: 30, col: 6 }),
      c('ch_semanal', 'Carga horária semanal', 'dec', { maxv: 60, col: 4, lista: true }),
      c('tipo_ferias', 'Tipo de férias', 'enum', { obrig: true, col: 4, opcoes: ['Integral', 'Fracionada'], inicial: 'Integral' }),
      c('turnos', 'Turnos', 'set', { opcoes: PERIODOS, lista: true }),
      c('observacoes', 'Observações', 'area', { max: 2000 }),
      c('ativo', 'Ativo', 'bool', { inicial: 1, lista: true }),
    ],
  },
};
