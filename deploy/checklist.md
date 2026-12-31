## Checklsit de validação do ambiente - atualizado: 31/12/2026 - 13:00

**SEGURANÇA:** Segurança geral da aplicação:<br>
- Sempre sugerir e aplicar as seguranças básicas necessárias para o projeto.
---

**SCRIPT:** Scripts de automatização da aplicação:<br>
- OK
---

### LOGIN E DASHBOARD

0) Tela de Login;
- OK
---

1) Painel (Dashboard);
- OK
---

2) Painel do coordenador.
- OK
---

### PLANEJAMENTO 

3) Ano Letivo;
- OK
---

4) Feriados e Emendas;
- OBSERVAÇÃO: A lista dos anos vai de: 2023 até 2030, como aumentar mais anos? Melhor, pode considerar a partir de 2026 até 2040, ou criar essa opção em configurações ou associar quando é criado o Ano Letivo ele criar automáticamente o ano para Feriados e Emendas, veja o que for melhor.
- OK
---

5) Calendário anual;
- OK
---

6) Unidades;
- OK.
---

### PESSOAS

7) Docentes e Equipe;
- OK
---

8) Alunos;
- ALTERAR: Em alunos, deixar marcado sempre a opção: Todos, existe duas opções: Ativos e Ativo (singular/plural), qual a finalidade? Pode deixar só: Ativos
- OK
---

9) Afinidades;
- NOVO: Possibilidade de criar uma opção: Aplicar para todos, exemplo, no Curso TSC temos 16 UC com cerca de mais de 69 conteúdos, mesmo na Matriz da equipe como Por docente, o processo demora para mudar de Básico, Intermediário ou Avançado, geralmente marcamos individualmente ou colocamos todas as opções como Avançados e depois trabalhamos as excessões. Outro exemplo (ainda não consta no sistema o o Curso de Tecnico em Informática), ele tem 16 UCs, sendo que as UCs de 1 até 8 e referente a Redes e Infraestrutura e de 9 até 16 é de Desenvolvimento, ou coloco só Avançado da UC 1 até 8 e depois não tenho Afinidade, fica mais fácil lançar afinidades em várias UC.
- OK
---

10) Parceiros
- NOVO: Criar lista personalizada em: Tipo
- NOVO: Criar lsita personalizada em: Condições do aluno
- OK
---

### ENSINO

**BSERVAÇÃO:** TODAS AS TURMAS, PLANO COLETIVO, AULAS, AGENDA, ALUNOS FORAM EXCLUIDOS PARA TESTAR NOVAMENTE, ANALISAR O BACKUP DO SQL ANTES.
11) Cursos e UCs;
- OBSERVAÇÃO: Importação PO/PC (JSON) funcinou utilizando o Claude para gerar o JSON, foi importando o PO/PC do Técnico em Informática.
- BUG: Depois de importar o PO/PC via JSON a tela ainda fica, melhor fechar após a importação.
- BUG: Quando é excluido um Curso, e mostrado a mensagem de exclusão em verde, depois em vermelho que o curso não existe, e fica na mesma tela do curso que foi excluido, não voltando ou atualizando a tela para os cursos.
- NOVO: Possibilidade de criar um Botão para Exportar em JSON o Curso, para ser importado depois caso seja excluido acidentalmente.
- MELORIA: Botão Copiar mudar para Copiar para Outra Unidade.
- OK
---

12) Turmas e Plano Coletivo;
- BUG: Quando é excluido uma turma, e mostrado a mensagem de exclusão em verde, depois em vermelho que a turma não existe, e fica na mesma tela da turma que foi excluida, não voltando ou atualizando a tela para as turmas.
- OBSERVAÇÃO: Quando tentei excluir a Turma TSC foi mostrado o aviso que era necessário desativar algum recurso antes numa tela vermelha embaixo, na lógica estava relacionado aos Alunos da Turma, pode melhorar essa mensagem?
- OK
---

13) Aulas e Agenda;
- OK
---

14) Salas e Laboratórios;
- OK
---

15) Reservas de Espaços;
- MELHORIA: Na tela de Nova solicitação, melhorar o design em relação aos Recursos necessários e Finalidade, sobre Equipamentos do Inventário (opcional), com base no Espaço, já fazer um filtro, ou criar uma opção para pesquisar/filtrar para localizar fácil o equipamentos, pois a listagem vai ficar muito grande.
- OK
---

16) Projetos;
- MELHORIA: Na tela de Novo projeto, melhorar o design, a tela está realmente feita e desorganizada em relação as demais, principalmente em relação as datas de Início e Término estão sobrepostas, resumo pequeno e mau orgnizado igual a tecnologias.
- MELHORIAS: Na tela de visualizar o projeto está na mesma condição, melhorar a visualização, mesmo com zoom grande ou pequeno fica ruim analisar o projeto.
- OK
---

### RECURSOS

17) Inventário;
- OK
---

18) Estoque de Materiais
- OK
---

### ACOMPANHAMENTO

19) Relatórios;
- NOVO: Foram criados vários recursos no sistema, falta a criação de mais relatórios, sugerir os relatórios para serem criados, não fazer agora apenas sugerir, será feito na proxima estapa.
- OK
---

20) Alertas;
- OK
---

21) Logs e Auditoria
- OK
---

22) Modelos de Feedbacks;
- OK
---

### COMUNICAÇÃO

23) Mensagens;
- OK
---

24) Chat;
- OK
---

25) Quadro de Avisos;
- NOVO: Criar um "Quadro de Avisos" das Informações Importantes sobre a Instituição, Aulas, Turmas, etc..., esse quadro existe dentro da sala de aula, muitas vezes recebemos por email ou procedimentos que precisamos fazer com a turma, diferente das mensagens, chat, alertas ou email, essas mensagens são criadas pelos Coordenadores e Apoio para informar todos da Equipe sobre o que está acontecendo ou vai acontecer, ficando vísivel para todos e receber os alertas para saber o que se trata, com possibilidade de Texto e Imagem, com data/hora de lançamento e data/hora de finalização (remoção), ficando apenas os registro para quem fez o lançamento auditar depois que avisou.
- OK
---

### SISTEMA

26) Listas Personalizadas;
- OBSERVAÇÃO: Criar mais opções com base nos formulários, telas e recursos criados.
- OK
---

27) Configurações;
- OBSERVAÇÃO: Criar mais opções com base nos formulários, telas e recursos criados.
- OK
---

28) Grupos e Permissões;
- OK.
---

29) Aparência do Login;
- OK.
---

30) Documentação;
- OK
---

31) Meu Perfil;
- OK.
---