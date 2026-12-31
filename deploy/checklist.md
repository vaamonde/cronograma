## Checklsit de validação do ambiente - atualizado: 31/12/2026 - 16:20hs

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
- BUG: Pode afetar o Banco de Horas de docente, nesse caso analisar as possibilidades de marcar apenas as turma técnica, turma livre, ambas, em alguns casos as turmas livres começa antes do termino das férias, é conforme a escala do docente, os dias considerados para eles é: Feriados, Emendas de Feriados, Recesso, Dia Abonado (dia que o Gerente Geral dá para todos, não tem aula, não precisa pagar essas horas), meso que no dia não tenha aula, precisa depois pagar as horas, os alunos precisa repor o dia de aula mechendo no calendário de aula, exemplo hoje acobou a luz, aula cancelada para todos e geralmente os funcionários são dispensados, precisando depois justificar ou compensar, verificar as possibilida de são ponto facultativo que são os dias de carnaval.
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
NOVO
8) Alunos;
- OK
---

9) Afinidades;
- OK
---

10) Parceiros
- OK
---

11) Banco de Horas
- BUG: Na analise do mês, na coluna Tipo, os períodos de Férias e somente para as Turmas de Cursos Cursos e Livre não para os docentes, o docente segue o procedimento do seu cadastro de solicitação e aprovação de férias, os docentes só leve em consideração dias que são Feriados, Emendas de Feriados, Dia Abonado e Recesso, verificar sempre no cadastro do Docente.
 - BUG: Quando temos recesso temos que pagar esse recesso, pode ser que quando o dia é Abonado, ele é dado sem precisar pagar essas horas, somente o Gerente Gera pode determinar essa opção.
 - BUG: Caso do feriado do mês de Fevereiro, ele entra no cálculo de dever, pois segunda e terça são onto facultativo, assim como a manhã da Quarta-feira de Cinzas (10 de fevereiro, até as 14h)
 - MELHORIA: Na navgação e escolha do mês e ano, para facilitar a analisa dos relatórios e justificativa. 
 - OK

### ENSINO

12) Cursos e UCs;
- OK
---

13) Turmas e Plano Coletivo;
- OK
---

14) Aulas e Agenda;
- OK
---

15) Salas e Laboratórios;
- OK
---

16) Reservas de Espaços;
- OK
---

17) Projetos;
- OK
---

### RECURSOS

18) Inventário;
- OK
---

19) Estoque de Materiais
- OK
---

### ACOMPANHAMENTO

20) Relatórios;
- OBSERVAÇÃO: Criar novos relatórios conforme o sistema vai evoluindo para facilitar a gestão.
- OK
---

21) Alertas;
- OK
---

22) Logs e Auditoria
- OK
---

23) Modelos de Feedbacks;
- OK
---

### COMUNICAÇÃO

24) Mensagens;
- OK
---

25) Chat;
- OK
---

26) Quadro de Avisos;
- OK
---

### SISTEMA

27) Listas Personalizadas;
- OBSERVAÇÃO: Criar mais opções com base nos formulários, telas e recursos criados.
- OK
---

28) Configurações;
- OBSERVAÇÃO: Criar mais opções com base nos formulários, telas e recursos criados.
- OK
---

29) Grupos e Permissões;
- OK.
---

30) Aparência do Login;
- OK.
---

31) Documentação;
- OK
---

32) Meu Perfil;
- OK.
---