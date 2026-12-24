# Sistema de Cronogramas - versão 2.1.0 (23/12/2026)

Histórico consolidado das versões 1.0 a 2.1.0. Repositório: https://github.com/vaamonde/cronograma (clone em /opt/cronograma).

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

- **2.2.0** (24/12/2026; entregue como patch, ainda não aplicada no GitHub nem no servidor): segurança e recuperação de desastres.
  - `deploy/atualizar.sh` (backup antes e volta automática), `recuperar.sh`, `configurar.sh`; guia `deploy/recuperacao-desastres.md`.
  - `backup.sh` corrigido: ignorava `UPLOAD_DIR` e a porta do MySQL com host `localhost`, e falhava com destino relativo; agora inclui `.env` e código, SHA-256, criptografia e cópia externa opcionais.
  - `instalar.sh`: copia o banco antes de migrar (também na reinstalação) e confirma que o sistema respondeu.
  - Testado em Ubuntu 24.04 com MySQL 8.0, Node 26.15.1 e systemd simulado; falta validar no servidor real (Ubuntu 26.04, MySQL 8.4).

## Decisões
- Dias úteis por período (manhã, tarde, noite); sábado à parte. Lançamentos de calendário são da unidade (o administrador geral pode marcar para todas).
- CNPJ aceita formato alfanumérico. Usuários podem ser bloqueados ou desativados; o `admin` não pode ser excluído.
- Cópia de turma lança aulas presenciais para a turma inteira (sem grupos A/B nem EAD); ajustes finos na agenda.
- Foco atual: cadastrar e validar cursos reais e ganhar tempo nos lançamentos, reduzindo falhas humanas.

## Pendências e ideias adiadas (o usuário avaliará depois da validação de vários cursos)
Backup agendado e off-site, HTTPS atrás de proxy reverso (antes de expor fora da rede), 2FA/TOTP, política de retenção dos logs, alertas por e-mail, painel do coordenador, avisar no cadastro de feriado quantas turmas foram afetadas, validar a execução real em Docker.
