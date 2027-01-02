# Sistema de Cronogramas - versão 2.10.13 (01/01/2027)

Histórico consolidado das versões 1.0 a 2.10.13. Repositório: https://github.com/vaamonde/cronograma (clone em /opt/cronograma).

## Ambiente validado em produção (SENAC Lapa Tito)
Ubuntu Server 26.04.1 LTS, Node.js 26.15.1, MySQL 8.4.13, serviço systemd na porta 20000, Chrome e Firefox funcionando. Atualização: `sudo git -C /opt/cronograma pull && sudo /opt/cronograma/deploy/instalar.sh` (faz backup do banco antes). Alternativa em Docker: `docker compose up -d --build` (ainda não executada de fato). `npm audit`: 0 vulnerabilidades.

## Técnica
Node.js (Express 5) + MySQL, HTML/CSS/JS com Bootstrap 5.3.9 sem etapa de build, JSON para importação de PO/PC. Segurança: senhas scrypt, sessão com expiração por inatividade (30 min), CSRF por cabeçalho, CSP, isolamento por unidade, permissões por módulo (1 ver, 2 editar, 3 excluir), logs de auditoria somente de inclusão (sem expurgo, por decisão).

## Histórico de versões
- **1.0**: login por unidade com aparência própria, Ano Letivo, Unidades, Feriados/Emendas, Docentes e Equipe (grupos, permissões, jornada, férias, foto), Salas, Painel de alertas, Documentação.
- **1.1**: Cursos, saídas intermediárias, UCs, conteúdos/competências e indicadores; importação de PO/PC por JSON.
- **1.2**: validação de indicadores, Projeto Integrador, Plano Coletivo (PCTD), modelos de Feedback, Afinidades dos docentes.
- **1.3**: Turmas e Alunos.
- **1.4**: Cadastro de Aulas (agenda, conflitos de docente/sala/turma/calendário, remanejamento, cancelamento com reposição, grupos A/B, EAD).
- **1.5**: Relatórios, Dashboard e Alertas.
- **1.6**: Inventário e Estoque de material de consumo, áreas Almoxarifado/Manutenção, Logs.
- **1.7**: faltas e regra 70/30, certificações, Programação do Dia para TVs, tema claro/escuro e menu lateral, calendário anual, upload de PO/PC em PDF, mensagens e chat, ajuda (?).
- **1.8 e 1.9**: correções de checklist (segurança, bugs, itens novos).
- **2.0**: Ano Letivo com meses atípicos (mais de 5 semanas), horários de funcionamento da unidade, escala 5x2 flexível e contratos CLT/PJ/PF com carência, README com instalação manual e Docker. Relatório 05 fica fora deste projeto.
- **2.0.1 e 2.0.2**: horas da escala: cada período completo (manhã, tarde, noite) vale 4 h, almoço de 1 h; migração recalcula escalas gravadas.
- **2.1.0**:
  - Sugestão de feriados do ano (nacionais, móveis, estadual e municipais de São Paulo, pontos facultativos e emendas).
  - `GET /api/publico/saude` para monitoramento; cabeçalhos de segurança adicionais.
  - **Assistente "Turma nova"**: escolhe curso, período, início e dias; sugere o código; cria turma, Plano Coletivo e aulas na agenda respeitando calendário e feriados; "Conferir antes" simula sem gravar; tudo ou nada. "Gerar plano e aulas" completa turma existente vazia.
  - **Copiar turma** do ano anterior com novas datas (mantém sequência de conteúdos, docentes ativos, aula planejada e recursos; nunca copia aula executada). **Copiar plano de outra turma** (só o Plano Coletivo, sem sobrescrever).
  - **Conferências ao montar**: docente sem afinidade, sala menor que a turma ou inativa, conteúdos sem docente.
  - **Ajustar calendário de todas as turmas** em lote após um feriado novo; **importação de turmas por CSV** (até 200, tudo ou nada, erros por linha, modelo para baixar).
  - UCs recolhíveis (clique no título; recolher/expandir todas) em Cursos (Conteúdos e Indicadores) e no Plano Coletivo.
  - Manual dentro do sistema atualizado a cada recurso; 30 testes automáticos passando.

- **2.2.0** (24/12/2026; patch já aplicado no GitHub): segurança e recuperação de desastres.
  - Depois, `deploy/resetar.sh` (restauração de fábrica mantendo versão e `.env`), entregue como patch separado em 24/12, a aplicar.
  - `deploy/atualizar.sh` (backup antes e volta automática), `recuperar.sh`, `configurar.sh`; guia `deploy/recuperacao-desastres.md`.
  - `backup.sh` corrigido: ignorava `UPLOAD_DIR` e a porta do MySQL com host `localhost`, e falhava com destino relativo; agora inclui `.env` e código, SHA-256, criptografia e cópia externa opcionais.
  - `instalar.sh`: copia o banco antes de migrar (também na reinstalação) e confirma que o sistema respondeu.
  - Testado em Ubuntu 24.04 com MySQL 8.0, Node 26.15.1 e systemd simulado; falta validar no servidor real (Ubuntu 26.04, MySQL 8.4).

- **2.3.0**: carga horária de 3,5 h (arredondamento "Por UC", horas corridas entre conteúdos), conferência e correção da carga da turma, curso livre (modelo simplificado) e reaproveitamento de UC de outro curso.
- **2.4.0**: espaços por solicitação e **Reservas** (aprovação do responsável pelo espaço e visto da coordenação, conflitos com aulas, reservas e equipamentos), **Parceiros**, **atividade externa** (horas contam como Conteúdo, Curso ou Complementar; acompanhantes; autorização de menores).
- **2.5.0**: alerta de faltas seguidas, ocorrências do aluno (com opção restrita), resultado Concluiu/Não concluiu nos cursos livres pela frequência; correções (texto "null" na aula, log do heartbeat).
- **2.6.0**: **Projetos** (módulo `gprojetos`): Projeto Integrador por turma (banco de ideias, individual ou grupo, etapas padrão, orientações com % de evolução, apresentação reservada no Átrio, acervo só com resumo e anexos), Serviço Lab Maker (viabilidade, equipe e horas, material baixado do Estoque, termo de aceite, relatório de horas e custo) e projetos internos, com Gantt em SVG. As horas de projeto entram na regra 70/30 e no aviso de sobrecarga. Correção da cópia de texto em HTTP (`navigator.clipboard`). 36 testes automáticos passando.

- **2.6.1**: arquivos estáticos com `Cache-Control: no-cache` (fim do problema de JS antigo após atualização).
- **2.7.0** (Etapa 21): **retenção dos logs** em Configurações (mínimo 5 anos, LGPD, contada por ano; CSV antes de limpar; limpeza manual com confirmação ou automática; a limpeza fica registrada); **e-mail SMTP e alertas por e-mail** (senha cifrada AES-256-GCM, chave em `CHAVE_SEGREDOS` ou `.chave-segredos`, teste de envio, resumo por usuário que marcar "Alertas por e-mail" em Meu perfil); **Painel do coordenador**; **aviso de aulas e turmas afetadas** ao cadastrar feriado; **atividade externa** sempre na carga horária e conta dia de aula, computando Conteúdo, UC ou Projeto Integrador, com docente acompanhante obrigatório. Dependência nova: `nodemailer`. 37 testes automáticos passando.

- **2.8.0** (Etapa 22, checklist de 31/12): **Quadro de Avisos** (módulo `avisos`; coordenação e apoio publicam texto e imagem com entrada e saída programadas, alerta para a equipe, "li e estou ciente", leituras para quem publicou, encerrados ficam só como registro); **afinidades em lote**; **exportar curso em JSON**; exclusão de curso e turma volta para a lista e explica o bloqueio; listas personalizadas novas (tipo de parceiro, condições do aluno, tipo de feedback, tipo de local de estoque); anos de feriado 2024-2040; filtro de alunos sem duplicidade; Reservas com seletor de equipamentos filtrável; Projetos com telas reorganizadas. 38 testes automáticos passando.

- **2.9.0** (Etapa 23): **10 relatórios de gestão** (grupo "Gestão da unidade" em Relatórios; `GET /api/relatorios-g/:chave`): carga horária planejada/lançada/executada, frequência e risco de reprovação, ocupação de salas, uso de equipamentos, projetos (horas e custo Lab Maker), atividades externas, evasão e conclusão, cobertura de afinidades, leituras dos avisos e agenda semanal do docente 70/30; impressão/PDF e CSV; permissões por módulo. **Quadro de Avisos no Painel** com "li e estou ciente". 39 testes automáticos passando. Ficam aguardando o usuário: unificação FCP-FO 4H/3.5H e erros de carga horária/dias de aula.

- **2.10.0** (Etapa 24): **Banco de Horas dos Docentes** (módulo `bancohoras`, só Administração e Coordenação; menu Pessoas). Saldo estimado = último saldo oficial do RH (Intranet, defasado) + lançamentos depois do fechamento. Escala de referência do RH por dia (dia completo 13:30-17:30 e 18:30-22:26 = 7h56; noite 18:30-22:26 = 3h56; o RH usa 22:26 e não 22:30). Regras conferidas contra a Justificativa de Ponto real (50 de 50 dias iguais): tolerância de 5 min por marcação (soma máx. 10 min/dia), crédito > 30 min e débito > 15 min exigem justificativa. Tipos de dia: trabalho, hora extra acordada, necessidade da unidade, troca de horário, compensação autorizada, falta, falta justificada, atestado, ocorrência natural, férias, feriado, emenda (débito). Importação do texto da Justificativa de Ponto (prévia; ímpares para revisão), cartas de crédito/débito/compensação no modelo do RH, pedidos de compensação com impacto nas aulas do dia, alertas só para a coordenação. Limites configuráveis (grupo Banco de horas). 47 testes automáticos passando. Dados do banco de horas são sensíveis (LGPD): acesso restrito e auditado no log.

- **2.10.1**: permissões do Banco de Horas: o docente acessa e lança só o próprio (nível 1, grupo Docente) e a Coordenação/Administração veem todos, conferem e corrigem (nível 3). Conferência do mês pela coordenação, reaberta se o docente alterar depois. Decisão de compensações e alertas só da coordenação.

- **2.10.2** (Etapa 25, checklist de 31/12): novos tipos de dia sem aula **Dia Abonado** (dado pelo Gerente Geral, sem horas a pagar) e **Dispensa da unidade** (horas a compensar). Banco de Horas do docente considera só Feriado e Dia Abonado (abonados) e Recesso, Emenda e Dispensa (débito a compensar; Recesso é pago; ponto facultativo/Carnaval = Recesso; Quarta de Cinzas = Recesso só na Manhã, até as 14h, desconta só a parte da escala). "Férias dos cursos" deixa de aparecer como férias do docente. Campo **Vale para os cursos** (Todas/Técnica/Livre) em Feriados, que filtra só o calendário das turmas. Mês e ano em caixas de seleção no Banco de Horas. 50 testes automáticos passando.

- **2.10.3**: aviso ao cadastrar Recesso, Emenda ou Dispensa (horas ficam a pagar) e novo relatório **Horas a compensar** (por docente e mês: recesso, dispensa, emenda, saldo do mês e estimado, dia a dia; coordenação vê todos, docente só o próprio). 51 testes automáticos passando.

- **2.10.4** (checklist 31/12 17:20): Estoque com **Preço médio** nos materiais (valor em estoque, custo estimado das saídas), locais com **chave** e **contagem geral** (uso livre sem anotação; diferença vira Ajuste "Contagem geral"; amarelo após 60 dias), relatório **Custo estimado dos materiais usados**; telas de Chamados e Solicitações reorganizadas, rótulos dos formulários padronizados por CSS. 52 testes automáticos passando.

- **2.10.5** (entregue como patch em 31/12/2026, a aplicar): IP real do visitante atrás do Nginx (`trust proxy` só para loopback; antes, 5 erros de um estranho bloqueavam o usuário e 50 bloqueavam todos), `CHAVE_SEGREDOS` criada no `.env` (salvar a senha do SMTP dava erro 500 na instalação com systemd), `.chave-segredos` fora do backup sem criptografia, assistente de turma sem código, modelo `deploy/nginx/cronograma.conf`. 54 testes automáticos passando.

- **2.10.6** (Etapa 28): **acesso por área (centro de custo)**, parâmetro `escopo_por_area` (desligado por padrão). Ligado, Coordenador e Docente veem só cursos, turmas, aulas, alunos, docentes e apoios das suas áreas (e as turmas em que lecionam); Gerentes, Secretaria, Almoxarifado, Manutenção, Apoio, Assistente Social etc. veem tudo. Curso ganha o campo **Área / centro de custo** (sem área = visível a todos até classificar). Coordenador pode ter várias áreas; a troca (rodízio) é feita só pela Gerência/administração, quem perde a área perde o acesso e, ao voltar, recupera todo o histórico; trocas ficam em `funcionario_areas_hist`. Dashboard, painel do coordenador, relatórios, alertas e Banco de Horas respeitam o escopo; calendário da unidade só pela Gerência. **Barra superior fixa** na rolagem com **versão e relógio dinâmico** (data e hora) para monitoramento em F11. Limites conhecidos: conflitos e ocupação de salas/equipamentos mostram códigos de turmas de outras áreas (recursos compartilhados); programação pública (TV) não filtrada. 55 testes automáticos passando.

- **2.10.7**: alerta (30 dias) aos administradores e ao coordenador direto quando um usuário é bloqueado, desbloqueado, desativado ou reativado (tabela `acesso_eventos`); usuário do grupo Administrador não pode ser excluído e só o administrador geral o bloqueia/desativa; Grupos e Permissões com coluna **Usuários** e lista de membros ao editar o grupo. 56 testes automáticos passando.

- **2.10.8** (checklist 31/12 20:34): **última alteração** (quem, data e hora) no canto superior direito de cada tela, vinda da auditoria; **último login** no menu do usuário e abaixo da versão no menu lateral; Ano Letivo com colunas reordenadas (Úteis manhã inclui sábado) e quadro do mês redesenhado; Feriados com **seleção em lote** (alterar/excluir) e **horário parcial** (até as 14h etc., usado no banco de horas e 70/30); Calendário anual com anos 2024 a 2040. 57 testes automáticos passando.

- **2.10.9** (Etapa 31, cursos técnicos 2027 com EAD): turma ganha **Dia das aulas EAD** (ex.: sexta) e "Dias de aula presenciais" ficam só com os dias presenciais; UC com "Dessas, EAD (h)" faz o Plano Coletivo, os dias previstos e a conferência de carga usarem só as horas presenciais; botão **Lançar EAD** em Aulas (`POST /api/turmas/:id/aulas/lancar-ead`, pré-visualização, idempotente) cria as aulas EAD de cada UC no dia do EAD, pulando feriados, emendas e Reunião Pedagógica; assistente de turma nova também lança o EAD; Ajustar ao calendário remaneja presencial e EAD separadamente. **70/30**: Reunião Pedagógica nunca conta como aula; EAD conta como aula por padrão (parâmetro `ead_conta_aula`). Banco de Horas não é afetado (Reunião é só da turma). Informática 2027 com EAD (1200 h = 960 presenciais + 240 EAD); Redes e Segurança Cibernética sem EAD. 58 testes automáticos passando.

- **2.10.10**: correção ao salvar Dados do curso (`form.elements[c.nome] is undefined`): o campo Área / centro de custo (2.10.6) não estava em nenhuma seção do formulário; agora está em Identificação e campos fora das seções vão para "Outros". 58 testes passando.

- **2.10.11** (checklist UX 01/01/2027): **grade padrão de formulários** em todo o sistema (rótulo, campo e dica alinhados por fila, seções, rodapé fixo); Dados do Curso, UC, Saída, Conteúdo, Indicador e Projeto reorganizados em seções, com quadro-resumo no topo do curso, formato de oferta acompanhando o EAD e UC mostrando presencial + EAD. **Aba Aulas EAD** (só em curso com EAD, depois de Projeto Integrador): atividades por UC (pesquisa, trabalho, projeto...) com horas, conteúdo, plataforma, entrega, objetivo, orientações e critérios, padrão do curso ou por turma (tabela `atividades_ead`, mesma permissão do Projeto Integrador); ao lançar o EAD a aula n recebe o título da atividade n. Correção: assistente de turma nova sem o campo Dia das aulas EAD (o EAD automático nunca disparava); cópia de turma mantém o dia do EAD. 59 testes passando.

- **2.10.12** (PO v6 do Técnico em Informática): **Sequência das UCs**. A UC ganha "Desenvolver após as UCs" e "Em concomitância com as UCs" (seção Sequência das UCs (PO)), validadas ao salvar (mesma UC nas duas listas ou ela mesma = erro; UC inexistente ou ciclo = aviso na estrutura). O assistente de turma nova respeita a sequência ao lançar o curso inteiro (concomitantes alternam os dias, \"após\" só começa quando a anterior termina, o Projeto Integrador é espalhado junto das UCs que acompanha) e mostra início e fim de cada UC; Plano Coletivo e lista de UCs exibem o texto; a previsão do relatório usa a sequência e não marca \"fora de ordem\". Sem sequência declarada, vale a ordem numérica (nada muda); lançamentos parciais e UCs com aulas mantêm a ordem numérica. 60 testes passando. Análise do PO v6 (27/02/2026, 1200 h, PC 297 igual, formato ainda presencial, cursos Cisco NetAcad em 8 UCs) ficou como referência; as demais sugestões (campos dos cursos Cisco, atualizar curso por JSON, versão do PO, checklist de implantação) não foram pedidas.

- **2.10.13** (bug da noite de 3,5 h): arredondamento **Automático** (padrão de cursos novos): por conteúdo no turno em que os conteúdos fecham em dias inteiros, Por UC onde não fecham. UC de 24 h com 6 conteúdos de 4 h = 6 dias manhã/tarde e 7 à noite, sem sobra de 18 h; um curso só atende os três turnos (os dois FCP-FO podem ser unificados). Causa do bug: FCP-FO v2 estava em \"Por conteúdo\" (cada 4 h vira 2 dias na noite = 12); em \"Por UC\" eram 7 datas mas 12 lançamentos. Plano Coletivo mostra \"7 dias de aula (12 trechos)\"; chamada de um trecho vale para os outros do mesmo dia; aviso de sobra sugere o Automático. Tela de UCs com colunas Após as UCs e Junto com as UCs. Cursos existentes não mudam sozinhos. 61 testes. **Próximas (aprovadas na análise):** 2.10.14 Dupla Docência (segundo docente na aula, conta 70/30 dos dois, sem conflito de turma/sala) e ordem das UCs por turma (PI encerra o bloco, sequência dentro de cada saída intermediária); depois QP por bloco.

## Segurança do ambiente: local e VPS (01/01/2027)
- Guia: https://claude.ai/artifact/Ca1hVdRJo6v6DAWLmvrA6G. Arquivos no pacote `cronograma-seguranca.zip`, a colocar no repositório em `deploy/seguranca` (Nginx com HTTPS, MySQL, Fail2Ban, SSH, atualizações automáticas, `criar-certificado.sh`, `verificar.sh`).
- Mesmos arquivos nos dois servidores; mudam certificado (CA própria no local, Let's Encrypt no VPS), firewall e endereço. Substituem as configurações de SSH, MySQL e HTTPS (etapas 3, 4 e 7) do guia de migração.
- Testado em Ubuntu 26.04 isolado com Nginx 1.28.3, MySQL 8.4.13, Node 26.15.1 e a 2.10.8. Falta validar no servidor real: UFW, systemd, IPv6 e certbot.
- A corrigir no repositório: README cria o usuário do MySQL para qualquer host com senha padrão; `deploy/bkp` em repositório público; frase vencida sobre o IP do proxy.

## Migração para a nuvem (análise de 31/12/2026)
- Guia completo (segurança, capacidade, etapas): https://claude.ai/artifact/LbJ8anEj7s2KvmHR5UCZfv
- Recomendado: Contabo Cloud VPS Core 4, Europa (ANPD reconhece a UE como adequada, Resolução 32/2026), 3 meses antes de fechar 24.
- Medido com 100 pessoas simultâneas e um ano simulado de 100 cursos: 48% de 1 núcleo, 1,4 GB de RAM, cerca de 1 Mbit/s, banco de 630 MB. O limite é o disco: retenção de 30 dias não cabe em 100 GB no cenário completo; usar 7 dias no VPS e histórico no servidor da escola.
- Pendente com o usuário: autorização da instituição para os dados, domínio, forma de acesso do piloto. Antes da fase 2: 2FA. A visão por coordenador/área foi implementada na 2.10.6 (ligar `escopo_por_area` e classificar os cursos por área).

## Decisões
- Dias úteis por período (manhã, tarde, noite); sábado à parte. Lançamentos de calendário são da unidade (o administrador geral pode marcar para todas).
- CNPJ aceita formato alfanumérico. Usuários podem ser bloqueados ou desativados; bloquear/desbloquear/desativar/reativar alerta o coordenador direto e os administradores. O `admin` e os membros do grupo Administrador não podem ser excluídos (segurança).
- Cópia de turma lança aulas presenciais para a turma inteira (sem grupos A/B); se a turma tem dia de EAD, as aulas EAD também são lançadas.
- Sequência das UCs: \"e/ou\" do PO é escolhido pelo usuário por relação (após OU concomitância); o Projeto Integrador declara concomitância com as UCs que acompanha (o campo Abrange sozinho não muda o agendamento).
- EAD dos cursos técnicos fica em dia fixo da semana (sexta); Reunião Pedagógica pula a aula EAD para a sexta seguinte.
- Foco atual: cadastrar e validar cursos reais e ganhar tempo nos lançamentos, reduzindo falhas humanas.
- Em Grupos, ao editar mostra quem faz parte e a lista mostra a quantidade de usuários por grupo.

## Pendências e ideias adiadas (o usuário avaliará depois da validação de vários cursos)
Backup agendado e off-site, HTTPS atrás de proxy reverso (antes de expor fora da rede; também faz a cópia automática de texto funcionar sem o plano alternativo), unificar os cursos livres duplicados FCP-FO-4H/3.5H (opcional), 2FA/TOTP, validar a execução real em Docker.
