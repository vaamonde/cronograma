// Definição dos cadastros: a mesma descrição valida no servidor e desenha a tela.
// Para personalizar um cadastro, acrescente o campo aqui e a coluna no banco.
const { PERIODOS } = require('./lib/calendario');
const { PADROES } = require('./lib/listas-padrao');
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
      c('gerente_nome', 'Responsável pela unidade (Gerente Geral)', 'texto', { max: 120, col: 6 }),
      c('gerente_email', 'E-mail do responsável', 'email', { col: 6 }),
      c('ativo', 'Ativa', 'bool', { inicial: 1, lista: true }),
    ],
  },
  feriados: {
    tabela: 'feriados', titulo: 'Feriados, Emendas e Dias sem Aula', ordem: 'data, id',
    campos: [
      c('data', 'Data', 'data', { obrig: true, lista: true, col: 4 }),
      c('tipo', 'Tipo', 'enum', { obrig: true, lista: true, col: 8, dinamica: 'tipo_feriado', opcoes: [] }),
      c('descricao', 'Descrição', 'texto', { obrig: true, lista: true }),
      c('periodos', 'Períodos sem aula', 'set', { obrig: true, lista: true, opcoes: PERIODOS, inicial: PERIODOS.join(',') }),
      c('turma_id', 'Sem aula somente para a turma', 'enum', { fonte: 'turmas', opcoes: [], lista: true, dica: 'Em branco: vale para todas as turmas da unidade.' }),
    ],
  },
  salas: {
    tabela: 'salas', titulo: 'Salas e Laboratórios', ordem: 'acronimo', escopo: 'unidade_id',
    campos: [
      c('nome', 'Nome completo', 'texto', { obrig: true, max: 120, lista: true, col: 8 }),
      c('acronimo', 'Acrônimo', 'texto', { obrig: true, max: 20, lista: true, col: 4 }),
      c('tipo', 'Tipo', 'enum', { obrig: true, lista: true, col: 4, dinamica: 'tipo_sala', opcoes: [] }),
      c('localizacao', 'Localização física', 'texto', { max: 120, lista: true, col: 8 }),
      c('externo_local', 'Local externo (nome)', 'texto', { max: 120, col: 6, se: { campo: 'tipo', contem: 'extern' }, dica: 'Onde a aula acontece fora da unidade.' }),
      c('externo_contato', 'Contato do local externo', 'texto', { max: 120, col: 6, se: { campo: 'tipo', contem: 'extern' } }),
      c('externo_endereco', 'Endereço do local externo', 'texto', { max: 200, se: { campo: 'tipo', contem: 'extern' } }),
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

  // ---- Cursos e estrutura curricular (PO/PC). Opções de lista: edite aqui para personalizar. ----
  cursos: {
    tabela: 'cursos', titulo: 'Cursos', ordem: 'acronimo, versao', escopo: 'unidade_id',
    campos: [
      c('nome', 'Nome do curso', 'texto', { obrig: true, max: 160, lista: true, col: 8 }),
      c('acronimo', 'Acrônimo', 'texto', { obrig: true, max: 20, lista: true, col: 2 }),
      c('versao', 'Versão do PC', 'texto', { obrig: true, max: 20, lista: true, col: 2, inicial: '1' }),
      c('tipo', 'Tipo', 'enum', { obrig: true, lista: true, col: 4, dinamica: 'tipo_curso', opcoes: [] }),
      c('situacao', 'Situação', 'enum', { obrig: true, lista: true, col: 4, inicial: 'Em cadastro', dinamica: 'situacao_curso', opcoes: [] }),
      c('formato_oferta', 'Formato de oferta', 'enum', { col: 4, inicial: 'Presencial', opcoes: ['Presencial', 'Híbrido', 'EAD'] }),
      c('ch_total', 'Carga horária total (h)', 'dec', { obrig: true, lista: true, col: 4, min: 1, maxv: 9999 }),
      c('ch_presencial', 'Presencial (h)', 'dec', { col: 4, lista: true, maxv: 9999 }),
      c('ch_ead', 'EAD (h)', 'dec', { col: 4, padrao: 0, inicial: 0, maxv: 9999 , dica: 'Parte da carga horária feita a distância. Ex.: 1200h = 1000 presencial + 200 EAD.' }),
      c('qtd_ucs', 'Qtde. de UCs prevista', 'int', { col: 4, lista: true, maxv: 200 }),
      c('qtd_pi', 'Qtde. de Projetos Integradores', 'int', { col: 4, maxv: 50 }),
      c('qtd_saidas', 'Qtde. de saídas intermediárias', 'int', { col: 4, maxv: 50 }),
      c('numero_plano', 'Nº do Plano de Curso', 'texto', { max: 20, col: 4 }),
      c('ficha_tecnica', 'Ficha técnica', 'texto', { max: 20, col: 4 }),
      c('cbo', 'Código CBO', 'texto', { max: 20, col: 4 }),
      c('area_negocio', 'Área de negócio', 'texto', { max: 80, col: 4 }),
      c('subarea', 'Subárea', 'texto', { max: 80, col: 4 }),
      c('eixo', 'Eixo tecnológico', 'texto', { max: 80, col: 4 }),
      c('resolucao', 'Autorização / resolução', 'texto', { max: 160, col: 8 }),
      c('vigencia_inicio', 'Vigente a partir de', 'data', { col: 4 }),
      c('escolaridade_minima', 'Escolaridade mínima', 'texto', { max: 160, col: 6 }),
      c('estagio', 'Estágio', 'enum', { col: 3, inicial: 'Não tem', opcoes: ['Não tem', 'Opcional', 'Obrigatório'] }),
      c('curso_experimental', 'Curso experimental', 'bool', { col: 3 }),
      c('horas_dia_diurno', 'Horas por dia - Manhã/Tarde', 'dec', { obrig: true, col: 3, min: 1, maxv: 12, inicial: 4 }),
      c('horas_dia_noturno', 'Horas por dia - Noite', 'dec', { obrig: true, col: 3, min: 1, maxv: 12, inicial: 3.5 }),
      c('frequencia_minima', 'Frequência mínima (%)', 'int', { obrig: true, col: 3, min: 1, maxv: 100, inicial: 75 , dica: 'MEC: 75%. Reprova por falta quem passa de 25% da carga horária da UC.' }),
      c('arredondamento', 'Arredondar dias por', 'enum', { obrig: true, col: 3, inicial: 'Por conteúdo', opcoes: ['Por conteúdo', 'Por UC'] , dica: 'Por conteúdo: cada conteúdo fecha em dias inteiros (pode sobrar carga). Por UC: soma tudo e arredonda uma vez.' }),
      c('tolerancia_excesso', 'Tolerância de excesso por UC (h)', 'dec', { obrig: true, col: 4, maxv: 100, inicial: 3.5 , dica: 'Gera alerta quando os dias inteiros sobram além deste limite. 3,5h = um dia de noite: arredondar uma única vez nunca passa disso.' }),
      c('requisitos_acesso', 'Requisitos e formas de acesso', 'area', { max: 5000 }),
      c('perfil_profissional', 'Perfil profissional de conclusão', 'area', { max: 20000 }),
      c('perfil_docente', 'Perfil do pessoal docente', 'area', { max: 5000 }),
      c('instalacoes', 'Instalações e equipamentos', 'area', { max: 10000 }),
      c('observacoes', 'Observações', 'area', { max: 5000 }),
    ],
  },
  saidas: {
    tabela: 'saidas_intermediarias', titulo: 'Saídas Intermediárias', ordem: 'ordem',
    campos: [
      c('ordem', 'Ordem', 'int', { obrig: true, lista: true, col: 3, min: 1, maxv: 50 }),
      c('nome', 'Certificado / Qualificação', 'texto', { obrig: true, max: 200, lista: true, col: 9 }),
      c('ch_prevista', 'Carga horária prevista no PC (h)', 'dec', { col: 6, lista: true, maxv: 9999 }),
      c('perfil', 'Descrição do perfil da qualificação', 'area', { max: 2000 }),
      c('observacoes', 'Observações', 'area', { max: 1000 }),
    ],
  },
  ucs: {
    tabela: 'ucs', titulo: 'Unidades Curriculares', ordem: 'numero',
    campos: [
      c('numero', 'Nº da UC', 'int', { obrig: true, lista: true, col: 3, min: 0, maxv: 999 }),
      c('tipo', 'Tipo', 'enum', { obrig: true, lista: true, col: 5, inicial: 'Competência', opcoes: ['Competência', 'Projeto Integrador', 'Palestra/Evento', 'Outra'] }),
      c('ch', 'Carga horária (h)', 'dec', { obrig: true, lista: true, col: 2, min: 0.5, maxv: 2000 }),
      c('ch_ead', 'Dessas, EAD (h)', 'dec', { col: 2, padrao: 0, inicial: 0, maxv: 2000 }),
      c('nome', 'Descrição da UC (conforme PO/PC)', 'area', { obrig: true, max: 400, lista: true }),
      c('saida_id', 'Saída intermediária', 'int', { col: 4, min: 0, maxv: 2147483647 }), // lista montada na tela
      c('correquisito', 'Correquisito (nºs das UCs)', 'texto', { max: 100, col: 5 , dica: 'Ex.: "1, 2 e 3", "1-4" ou "Nenhum". Base das saídas intermediárias.' }),
      c('qtd_indicadores', 'Qtde. de indicadores', 'int', { col: 3, maxv: 100 }),
      c('controla_frequencia', 'Controla frequência', 'bool', { inicial: 1, col: 4 , dica: 'Desmarque nos Projetos Integradores (aprovação só por menção).' }),
      c('perfil_docente', 'Perfil docente da UC', 'area', { max: 3000 }),
      c('apresentacao', 'Apresentação da UC', 'area', { max: 5000 }),
      c('habilidades', 'Habilidades', 'area', { max: 5000 }),
      c('atitudes', 'Atitudes / valores', 'area', { max: 5000 }),
      c('bibliografia_basica', 'Bibliografia básica', 'area', { max: 3000 }),
      c('bibliografia_complementar', 'Bibliografia complementar', 'area', { max: 3000 }),
      c('observacoes', 'Observações', 'area', { max: 2000 }),
    ],
  },
  conteudos: {
    tabela: 'conteudos', titulo: 'Conteúdos e Competências', ordem: 'numero',
    campos: [
      c('numero', 'Nº', 'int', { col: 3, lista: true, min: 1, maxv: 99 }),
      c('nome', 'Conteúdo / competência', 'texto', { obrig: true, max: 250, lista: true, col: 9 }),
      c('ch', 'Carga horária (h)', 'dec', { obrig: true, lista: true, col: 4, min: 0.5, maxv: 2000 }),
      c('docente_id', 'Docente habilitado', 'int', { col: 8, min: 0, maxv: 2147483647 }), // lista montada na tela
      c('descricao', 'Descrição / ementa', 'area', { max: 5000 }),
      c('observacoes', 'Observações', 'area', { max: 2000 }),
    ],
  },
  indicadores: {
    tabela: 'indicadores', titulo: 'Indicadores', ordem: 'numero',
    campos: [
      c('numero', 'Nº do indicador', 'int', { col: 3, lista: true, min: 1, maxv: 99 }),
      c('conteudo_id', 'Conteúdo / competência', 'int', { col: 9, min: 0, maxv: 2147483647 }), // lista montada na tela
      c('descricao', 'Indicador', 'area', { obrig: true, max: 1500, lista: true }),
      c('conhecimentos', 'Conhecimentos', 'area', { max: 20000 }),
      c('correlacao', 'Correlação (nºs dos tópicos de conhecimento)', 'texto', { max: 100, col: 6 , dica: 'Ex.: "1, 2, 3"' }),
      c('observacoes', 'Observações', 'area', { max: 1000, col: 6 }),
    ],
  },

  // ---- v1.2 ----
  turmas: {
    tabela: 'turmas', titulo: 'Turmas', ordem: 'codigo', escopo: 'unidade_id',
    campos: [
      c('codigo', 'Turma', 'texto', { obrig: true, max: 40, lista: true, col: 3, dica: 'Ex.: TEI-02-2025 (nome livre em cada unidade)' }),
      c('codigo_oferta', 'Código da oferta', 'texto', { max: 30, col: 3, lista: true }),
      c('id_ss', 'ID do curso no Sistema SS', 'texto', { max: 30, col: 3, lista: true, dica: 'Usado para localizar a turma no Sistema SS.' }),
      c('qtd_alunos_inicio', 'Alunos no início do curso', 'int', { col: 3, lista: true, min: 0, maxv: 500, dica: 'Base para o cálculo de evasão.' }),
      c('curso_id', 'Curso', 'int', { obrig: true, col: 3, min: 1, maxv: 2147483647 }), // lista montada na tela
      c('periodo', 'Período', 'enum', { obrig: true, lista: true, col: 3, opcoes: ['Manhã', 'Tarde', 'Noite'] }),
      c('horas_dia', 'Horas por dia de aula', 'dec', { col: 3, min: 1, maxv: 12, lista: true, dica: 'Em branco: usa 4h (manhã/tarde) ou 3,5h (noite) do curso.' }),
      c('data_inicio', 'Início do curso', 'data', { col: 3, lista: true }),
      c('situacao', 'Situação', 'enum', { obrig: true, lista: true, col: 3, inicial: 'Planejada', dinamica: 'situacao_turma', opcoes: [] }),
      c('hora_entrada', 'Entrada', 'hora', { col: 4 }),
      c('hora_intervalo', 'Intervalo', 'hora', { col: 4 }),
      c('hora_saida', 'Saída', 'hora', { col: 4 }),
      c('dias_semana', 'Dias de aula', 'set', { obrig: true, col: 12, inicial: 'Segunda,Terça,Quarta,Quinta,Sexta', opcoes: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'] }),
      c('observacoes', 'Observações', 'area', { max: 3000 }),
    ],
  },
  aulas: { // Plano Coletivo: campos editados pelo docente
    tabela: 'plano_aulas', titulo: 'Aula', ordem: 'numero',
    campos: [
      c('planejada', 'Aula planejada', 'area', { max: 5000 }),
      c('executada', 'Aula executada', 'area', { max: 5000 }),
      c('recursos', 'Recursos necessários', 'area', { max: 500 }),
      c('observacoes', 'Observações', 'area', { max: 1000 }),
    ],
  },
  projetos: {
    tabela: 'projetos_integradores', titulo: 'Projeto Integrador', ordem: 'titulo',
    campos: [
      c('titulo', 'Título do projeto', 'texto', { obrig: true, max: 200, lista: true, col: 8 }),
      c('situacao', 'Situação', 'enum', { obrig: true, lista: true, col: 4, inicial: 'Ativo', opcoes: ['Ativo', 'Arquivado'] }),
      c('problematizacao', 'Problematização (tema gerador, contexto e situação-problema)', 'area', { max: 20000 }),
      c('desenvolvimento', 'Desenvolvimento (plano de trabalho e etapas)', 'area', { max: 20000 }),
      c('sintese', 'Síntese (avaliação, resultados e produto final)', 'area', { max: 20000 }),
      c('observacoes', 'Observações', 'area', { max: 2000 }),
    ],
  },
  feedbacks: {
    tabela: 'feedbacks', titulo: 'Modelos de Feedback', ordem: 'tipo, titulo',
    campos: [
      c('tipo', 'Tipo', 'enum', { obrig: true, lista: true, col: 4, opcoes: ['Avaliativo', 'Construtivo', 'Formativo', 'Positivo', 'Negativo', 'Geral', 'Outro'] }),
      c('titulo', 'Título do modelo', 'texto', { obrig: true, max: 120, lista: true, col: 8 }),
      c('descricao', 'Texto do feedback', 'area', { obrig: true, max: 5000, dica: 'Use [colchetes] onde o docente deve completar: [conteúdo da UC], [indicador]...' }),
      c('ativo', 'Ativo', 'bool', { inicial: 1 }),
    ],
  },
  // ---- v1.3 ----
  alunos: {
    tabela: 'alunos', titulo: 'Alunos', ordem: 'numero, nome',
    campos: [
      c('numero', 'Nº na chamada', 'int', { col: 2, min: 1, maxv: 500 }),
      c('id_ss', 'ID-SS', 'texto', { max: 30, col: 3, lista: true, dica: 'Número do aluno no Sistema SS.' }),
      c('nome', 'Nome completo (registro)', 'texto', { obrig: true, max: 160, col: 7, lista: true, dica: 'Como vem na chamada do Sistema SS.' }),
      c('nome_social', 'Nome social', 'texto', { max: 160, col: 6, lista: true, dica: 'Menores aparecem na chamada com o nome de registro; ao completar 18 anos o aluno pode informar o nome social, conforme a legislação.' }),
      c('data_nascimento', 'Data de nascimento', 'data', { col: 3, dica: 'O docente confirma com o aluno em sala.' }),
      c('genero', 'Sexo / gênero', 'enum', { col: 3, dinamica: 'genero', opcoes: [] }),
      c('email', 'E-mail pessoal', 'email', { col: 6 }),
      c('email_senac', 'E-mail @senacsp.edu.br', 'email', { col: 6, dica: 'Usado no login e no grupo do Teams.' }),
      c('linkedin', 'LinkedIn', 'url', { col: 6 }),
      c('github', 'GitHub', 'url', { col: 6 }),
      c('aprendiz', 'Aprendiz', 'bool', { col: 3 }),
      c('deficit', 'Déficit (alerta)', 'bool', { col: 3, dica: 'Mesmo sem laudo: serve de alerta e observação.' }),
      c('bolsa', 'Bolsista', 'bool', { col: 3 }),
      c('qp', 'QP (cursa só algumas UCs)', 'bool', { col: 3, dica: 'Qualificação profissional: marque abaixo as UCs que o aluno cursa.' }),
      c('representante', 'Representante de sala', 'bool', { col: 3 }),
      c('situacao', 'Situação', 'enum', { obrig: true, col: 3, lista: true, inicial: 'Ativo', dinamica: 'situacao_aluno', opcoes: [] }),
      c('motivo_saida', 'Motivo / observação da situação', 'texto', { max: 255, col: 6 }),
      c('avaliacao_diagnostica', 'Avaliação diagnóstica (observações do docente)', 'area', { max: 5000 }),
      c('laudo', 'Laudo (informações importantes para o docente)', 'area', { max: 5000 }),
      c('informacoes_restritas', 'Outras informações (só coordenação pedagógica e do curso)', 'area', { max: 5000 }),
    ],
  },
  agenda: { // um dia de aula da turma
    tabela: 'aulas', titulo: 'Aula', ordem: 'data',
    campos: [
      c('data', 'Data', 'data', { obrig: true, col: 4 }),
      c('grupo', 'Grupo', 'enum', { obrig: true, col: 4, inicial: 'Todos', opcoes: ['Todos', 'A', 'B'], dica: 'A e B: turma dividida ao meio (ordem alfabética) em salas menores; cada grupo vem em dias diferentes.' }),
      c('tipo', 'Tipo do dia', 'enum', { obrig: true, col: 4, inicial: 'Aula', dinamica: 'tipo_aula', opcoes: [] }),
      c('conteudo_id', 'Conteúdo / competência', 'int', { col: 12, min: 0, maxv: 2147483647 }), // lista montada na tela
      c('titulo', 'Título (dias sem conteúdo)', 'texto', { max: 160, col: 8, dica: 'Ex.: Palestra Informativa de Início de Curso.' }),
      c('conta_dia', 'Conta como dia do curso', 'bool', { col: 4, inicial: 1, dica: 'A palestra informativa normalmente não conta.' }),
      c('modalidade', 'Modalidade', 'enum', { obrig: true, col: 4, inicial: 'Presencial', opcoes: ['Presencial', 'EAD'] }),
      c('horas', 'Horas da aula', 'dec', { col: 4, min: 0.5, maxv: 12, dica: 'Em branco: horas por dia da turma.' }),
      c('numero_manual', 'Nº da aula no conteúdo', 'int', { col: 4, min: 1, maxv: 200, dica: 'Em branco: contagem automática.' }),
      c('docente_id', 'Docente', 'int', { col: 6, min: 0, maxv: 2147483647 }), // lista montada na tela
      c('sala_id', 'Sala / laboratório', 'int', { col: 6, min: 0, maxv: 2147483647 }), // lista montada na tela
      c('ead_link', 'Link / atividade EAD', 'url', { col: 12 }),
      c('status', 'Situação', 'enum', { obrig: true, col: 6, inicial: 'Planejada', dinamica: 'status_aula', opcoes: [] }),
      c('motivo', 'Motivo (cancelamento ou remanejamento)', 'enum', { col: 6, dinamica: 'motivo_aula', opcoes: [] }),
      c('excecao_calendario', 'Manter mesmo em dia sem aula do calendário', 'bool', { col: 12 }),
      c('recursos', 'Recursos necessários', 'area', { max: 500 }),
      c('observacoes', 'Observações da aula', 'area', { max: 1000 }),
    ],
  },
  equipamentos: {
    tabela: 'equipamentos', titulo: 'Equipamentos',
    campos: [
      c('tipo', 'Tipo', 'enum', { obrig: true, col: 4, lista: true, dinamica: 'tipo_equipamento', opcoes: [] }),
      c('classe', 'Classe', 'enum', { obrig: true, col: 4, lista: true, dinamica: 'classe_equipamento', opcoes: [] }),
      c('situacao', 'Situação', 'enum', { obrig: true, col: 4, lista: true, inicial: 'Em uso', dinamica: 'situacao_equipamento', opcoes: [] }),
      c('sala_id', 'Laboratório / sala', 'int', { col: 6, min: 0, maxv: 2147483647 }), // lista montada na tela
      c('posicao', 'Posição na sala', 'texto', { max: 120, col: 6, lista: true, dica: 'Ex.: Mesa Centro, Fileira 2, 3º computador.' }),
      c('fabricante', 'Fabricante', 'texto', { max: 80, col: 4, lista: true }),
      c('modelo', 'Modelo', 'texto', { max: 80, col: 4, lista: true }),
      c('numero_serie', 'Número de série', 'texto', { max: 80, col: 4 }),
      c('patrimonio', 'Patrimônio (tombo)', 'texto', { max: 40, col: 4, lista: true, dica: 'Em branco para kits sem etiqueta. Não pode repetir na unidade.' }),
      c('protegido', 'Equipamento educacional protegido', 'bool', { col: 8, dica: 'Não alterar, formatar nem mudar de lugar: só com chamado técnico (Digisystem) ou pela Manutenção/Almoxarifado.' }),
      c('cpu', 'CPU', 'texto', { max: 120, col: 6 }),
      c('ram', 'Memória RAM', 'texto', { max: 60, col: 3 }),
      c('sistema_operacional', 'Sistema operacional', 'texto', { max: 80, col: 3, inicial: 'Microsoft Windows' }),
      c('discos', 'Discos (HD/SSD)', 'texto', { max: 200, col: 6, dica: 'Pode ter mais de um. Ex.: SSD 256 GB; HD 1 TB.' }),
      c('placa_video', 'Placa de vídeo', 'texto', { max: 120, col: 6 }),
      c('placas_rede', 'Placas de rede', 'texto', { max: 200, col: 6, dica: 'Pode ter mais de uma (laboratório de redes).' }),
      c('monitor', 'Monitor', 'texto', { max: 120, col: 6 }),
      c('observacoes', 'Observações', 'area', { max: 2000 }),
    ],
  },
  locais_estoque: {
    tabela: 'locais_estoque', titulo: 'Locais de estoque',
    campos: [
      c('nome', 'Nome do local', 'texto', { obrig: true, max: 100, col: 6, lista: true }),
      c('tipo', 'Tipo', 'enum', { obrig: true, col: 3, lista: true, inicial: 'Almoxarifado', opcoes: ['Almoxarifado', 'Laboratório', 'Outro'] }),
      c('acesso', 'Acesso', 'enum', { obrig: true, col: 3, lista: true, inicial: 'Livre', opcoes: ['Livre', 'Mediante solicitação'], dica: 'Mediante solicitação: só o Almoxarifado movimenta; os demais pedem.' }),
      c('sala_id', 'Laboratório vinculado', 'int', { col: 6, min: 0, maxv: 2147483647 }), // lista montada na tela
      c('responsavel', 'Responsável', 'texto', { max: 120, col: 6 }),
      c('observacoes', 'Observações', 'texto', { max: 300 }),
      c('ativo', 'Ativo', 'bool', { inicial: 1, lista: true }),
    ],
  },
  materiais: {
    tabela: 'materiais', titulo: 'Materiais',
    campos: [
      c('nome', 'Material', 'texto', { obrig: true, max: 140, col: 8, lista: true, dica: 'Ex.: Cabo de rede Cat6 caixa 305 m.' }),
      c('categoria', 'Categoria', 'enum', { obrig: true, col: 4, lista: true, dinamica: 'categoria_material', opcoes: [] }),
      c('natureza', 'Natureza', 'enum', { obrig: true, col: 4, lista: true, inicial: 'Consumo', opcoes: ['Consumo', 'Ferramenta'], dica: 'Ferramenta volta ao estoque depois do uso.' }),
      c('unidade_medida', 'Unidade de medida', 'enum', { obrig: true, col: 4, lista: true, inicial: 'un', dinamica: 'unidade_medida', opcoes: [] }),
      c('estoque_minimo', 'Estoque mínimo', 'dec', { col: 4, min: 0, maxv: 9999999, inicial: 0, dica: 'Abaixo disso o item entra na lista de compras e gera alerta.' }),
      c('especificacao', 'Especificação', 'texto', { max: 300, dica: 'Ex.: Cat6A blindado, plugue RJ45 blindado.' }),
      c('observacoes', 'Observações', 'texto', { max: 500 }),
      c('ativo', 'Ativo', 'bool', { inicial: 1, lista: true }),
    ],
  },
  // Funcionários tem rotas próprias (unidades, jornada, acesso e férias)
  funcionarios: {
    tabela: 'funcionarios', titulo: 'Docentes e Equipe',
    campos: [
      c('nome', 'Nome completo', 'texto', { obrig: true, lista: true, col: 8 }),
      c('perfil', 'Perfil', 'enum', { obrig: true, lista: true, col: 4, dinamica: 'perfil', opcoes: [] }),
      c('matricula', 'Matrícula', 'texto', { max: 30, col: 4 }),
      c('area', 'Área / especialidade', 'texto', { max: 120, col: 4 }),
      c('data_admissao', 'Admissão', 'data', { col: 4 }),
      c('email', 'E-mail institucional', 'email', { col: 6, lista: true }),
      c('email_pessoal', 'E-mail pessoal', 'email', { col: 6 }),
      c('celular', 'Celular', 'texto', { max: 30, col: 6, lista: true }),
      c('telefone', 'Telefone', 'texto', { max: 30, col: 6 }),
      c('linkedin', 'LinkedIn', 'url', { col: 6, dica: 'Endereço do perfil (https://...)' }),
      c('instagram', 'Instagram', 'url', { col: 6, dica: 'Endereço do perfil (https://...)' }),
      c('escolaridade', 'Escolaridade (marque todas que couberem)', 'set', { dinamica: 'escolaridade', opcoes: [] }),
      c('ch_semanal', 'Carga horária semanal', 'dec', { maxv: 60, col: 4, lista: true }),
      c('tipo_ferias', 'Tipo de férias', 'enum', { obrig: true, col: 4, opcoes: ['Integral', 'Fracionada'], inicial: 'Integral' }),
      c('turnos', 'Turnos', 'set', { opcoes: PERIODOS, lista: true }),
      c('observacoes', 'Observações', 'area', { max: 2000 }),
      c('ativo', 'Ativo', 'bool', { inicial: 1, lista: true }),
    ],
  },
};
// Campos de lista personalizável começam com os valores padrão (o servidor troca pelos da unidade)
for (const ent of Object.values(module.exports)) {
  for (const campo of ent.campos) if (campo.dinamica) campo.opcoes = [...PADROES[campo.dinamica].itens];
}

