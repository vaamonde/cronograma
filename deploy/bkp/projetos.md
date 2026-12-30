repositório atualizado:  https://github.com/vaamonde/cronograma
verificar o arquivo de checklist.md: https://github.com/vaamonde/cronograma/blob/main/deploy/checklist.md 

Nova versão: Alunos, Projetos, Lab Maker, espaços e atividades externas

A. Espaços por solicitação.

Quem aprova: cada espaço teria um modo de uso, Aula fixa ou Mediante solicitação, com um responsável que aprova. O Átrio, a biblioteca e o Lab Maker em uso aberto entrariam como "mediante solicitação".
Fluxo: a solicitação passa por Solicitada, Aprovada ou Recusada e Realizada.
Conflitos: o sistema checa conflito com aulas e com outras reservas, aproveitando o motor de conflitos de sala que já existe.
Lab Maker: teria os dois usos, aula normal e atendimento a projetos. A reserva de equipamentos (impressora 3D, por exemplo) usaria o Inventário.

B. Atividades externas (visitas, feiras, eventos).

Novo tipo de dia: "Atividade externa" na agenda, com a sala "Externa" que já existe.
Conta como aula: as horas contam na carga horária e na chamada, como uma aula comum. Haveria também a opção "complementar", que não computa horas.
Campos: parceiro (cadastro de empresas e instituições), local, transporte, docentes acompanhantes, custo e autorização para menores.
Conflitos: conflito de docente e de turma continua valendo, e o de sala não se aplica.

C. Projetos, com uma entidade só e três usos.
Todos teriam etapas com datas, equipe, materiais, recursos, anexos e status. Uma visão Gantt leve (HTML e SVG, sem biblioteca nova) mostraria as etapas.

Projeto Integrador por turma:
Banco de ideias do docente, e o aluno escolhe uma ideia ou cria a própria.
Individual ou em grupo, com membros.
Etapas padrão (proposta, planejamento, execução, apresentação), com registros de orientação e % de evolução.
Apresentação reservada no Átrio.
Acervo pesquisável por curso, tecnologia ou ano, para servir de exemplo às próximas turmas. Exige autorização de autoria e de uso de imagem.
Projeto externo / serviço do Lab Maker:
Solicitante, escopo e viabilidade.
Cronograma com Gantt, líder e professores com horas alocadas.
Material baixado do estoque, entrega e termo de aceite.
Relatório final de horas e custo.
As horas dos professores entrariam na escala 5x2 e na jornada, com aviso de sobrecarga.

Alunos:
Matrícula na turma e importação por CSV, no mesmo modelo das turmas.
Alerta de faltas seguidas, ocorrências e histórico.
Autorização de menores para atividade externa.
---

O que preciso saber antes de implementar
Nos livres sem indicadores, o resultado é só "Concluiu / Não concluiu" por frequência, como nos PCs? SIM
A atividade externa conta as horas em qual conteúdo da UC, ou numa carga própria? POSSIBILIDADE DE ESCOLHA (CONTEÚDO OU PC)
Quem aprova as reservas de cada espaço (coordenação, secretaria, responsável pelo espaço)? RESPONSÁVEL PELO ESPAÇO COM VISTO DA COORDENAÇÃO
As horas dos professores em projeto externo contam na jornada ou ficam fora? SIM, ENTRA NO 70/30
O acervo de projetos precisa de autorização de uso de imagem e autoria, ou você prefere guardar só o resumo e os anexos? SÓ GUARDAR O RESUMO E ANEXOS.