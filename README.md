# Sistema de Cronogramas de Aulas - v1.7.0

Login por unidade e os cadastros de Ano Letivo, Unidades, Feriados/Emendas, Docentes e Equipe (com grupos, permissões e férias) e Salas/Laboratórios.

## Requisitos do Sistema (já instalados no servidor)
- Ubuntu Server 26.04.x LTS;
- Node.js >= 26.15, instalado para todo o sistema;
- MySQL Server >= 8.4, com um banco de dados **vazio** e um usuário com permissão nele.

## Criando o Banco de Dados do Cronograma no MySQL Server

```bash
#Acessando o Banco de Dados do MySQL
sudo mysql -u root -p
```
```sql
-- Criando o Banco de Dados do Cronograma
CREATE DATABASE cronograma CHARACTER SET utf8mb4;

-- Criando o usuário e senha de acesso ao Banco de Dados Cronograma
CREATE USER 'cronograma' IDENTIFIED WITH caching_sha2_password BY 'cronograma';

-- Aplicando as Permissões do Usuário no Banco de Dados Cronograma
GRANT USAGE ON *.* TO 'cronograma';
GRANT ALL PRIVILEGES ON wordpress.* TO 'cronograma';
FLUSH PRIVILEGES;

-- Verificando o usuário criado no Banco de Dados MySQL
SELECT user,host,authentication_string FROM mysql.user WHERE user='cronograma';

-- Visualizando os Banco de Dados do MySQL
SHOW DATABASES;

-- Usando o Banco de Dados de Cronograma
USE cronograma;
exit
```

## Instalação do Cronograma no Ubuntu Server

```bash
#Acessando o diretório /opt (Options)
cd /opt
```
```bash
#Clonando o projeto do Github
sudo git clone https://github.com/vaamonde/cronograma
```
```bash
#Acessando e instalando o Cronograma no Ubuntu Server
cd cronograma/
sudo ./deploy/instalar.sh
```

O instalador pergunta somente (Enter aceita o padrão):

| **Pergunta** | **Padrão** |
|---|---|
| Endereço do servidor MySQL (`host` ou `host:porta`) | `localhost` |
| Nome do banco | `cronograma` |
| Usuário do banco | `cronograma` |
| Senha do usuário | `cronograma` |
---

## Primeiro acesso ao Sistema de Cronograma
1. Abra `http://IP-DO-SERVIDOR:20000` e entre com **admin** / **admin**.
2. Defina a nova senha (obrigatório).
3. Cadastre a primeira unidade. Os demais cadastros são feitos pelo menu.

Faça isso **logo após instalar**: até a troca, qualquer pessoa na rede pode entrar com `admin/admin`. O sistema começa sem anos, feriados, salas ou docentes; traz apenas os grupos de permissão e as páginas de ajuda.

## Usuários
| Ação | Efeito |
|---|---|
| Bloquear | não entra no sistema; continua na equipe |
| Desativar (desligar "Ativo") | para quem saiu da instituição |
| Excluir | apaga o cadastro e as férias; não vale para o `admin` |

O `admin` só pode ser bloqueado ou desativado por outro administrador geral.

## Operação
| Tarefa | Comando |
|---|---|
| Ver o serviço | `systemctl status cronograma` |
| Ver o log | `journalctl -u cronograma -f` |
| Recuperar senha | `cd /opt/cronograma && sudo npm run admin:senha -- admin` |
| Backup | `sudo /opt/cronograma/deploy/backup.sh` |
| Refazer a configuração do banco | apague `/opt/cronograma/.env` e rode o instalador |

## Antes de usar em produção
- **HTTPS**: a porta 20000 é HTTP puro (senhas trafegam sem criptografia). Coloque Nginx/Apache com
  certificado na frente e, no `/opt/cronograma/.env`, use `COOKIE_SECURE=true` e `HOST=127.0.0.1`.
  No proxy, o bloqueio de tentativas passa a ver o IP do proxy (50 erros em 15 min bloqueiam todos).
- Libere no firewall apenas a porta usada. O MySQL não precisa ficar exposto.
- Há dados pessoais de funcionários (LGPD): restrinja os grupos e proteja os backups.
- Troque a senha padrão do banco (`cronograma`) por uma forte.
- CEP (ViaCEP) e CNPJ (BrasilAPI) precisam de internet no servidor. Sem ela, preencha à mão.

## Personalização
- Login por unidade: menu **Aparência do Login** (cores, logo, fundo, mensagem, links).
- Novos campos: acrescente em `src/entidades.js` e crie a coluna no banco. A tela se ajusta sozinha.

## Estrutura
    src/        servidor (Express), permissões e regras de calendário
    public/     telas (JavaScript + Bootstrap, sem etapa de build)
    db/         schema.sql
    scripts/    configuração, criação das tabelas e recuperação de senha
    deploy/     instalação, serviço systemd e backup

## Testes
    npm test                      # regras de calendário e CNPJ
    TESTE_DB=1 npm test           # inclui a API (usa o banco do .env; SOMENTE banco de testes vazio)

## Próximas etapas sugeridas
- v1.1 Cursos, UCs, conteúdos e indicadores (importação de PC/PO) · v1.2 Turmas e alunos ·
- v1.4 Aulas (entregue) · v1.5 Relatórios, Painel e Alertas (entregue) · próximo: controle de faltas, Inventário e API · v2.0 2FA/TOTP, perfil personalizável, inventário por sala e containers.

## Versão 1.1 - Cursos, UCs, Conteúdos e Indicadores

Menu **Cursos e UCs**. Ordem de cadastro: Curso > Saídas intermediárias > UCs > Conteúdos/competências > Indicadores.

- **Curso** (por unidade): carga horária total = presencial + EAD, quantidades previstas de UCs/PIs/saídas, dados do Plano de Curso, regras de cálculo (horas por dia, frequência mínima, arredondamento, tolerância).
- **UC**: número, descrição (como no PO/PC), carga horária, tipo (Competência, Projeto Integrador...), correquisito e saída intermediária. O sistema calcula dias de aula (manhã/tarde e noite) e quanto o aluno pode faltar (25%).
- **Conteúdos/competências**: partes da UC; a soma nunca pode ficar abaixo da carga da UC (alerta). Arredondamento por conteúdo ou por UC.
- **Indicadores**: por UC, com conhecimentos e correlação.
- **Importar PO/PC (JSON)**: arquivos em `public/modelos/` (modelo, exemplo do PC 316 e prompt para IA). Há prévia que não grava.
- Atualização: `sudo git -C /opt/cronograma pull && sudo /opt/cronograma/deploy/instalar.sh` (o banco é atualizado sozinho; os grupos Administrador e Coordenação ganham os novos módulos).

## Versão 1.2 - Turmas, Plano Coletivo, Projeto Integrador, Afinidades e Feedback

- **Turmas** (pré-requisito do plano): curso, período, código (ex.: TEI-02-2025), horas por dia (3,5h/4h), horários, dias da semana e início.
- **Plano Coletivo (PCTD)**: uma linha por aula, gerada a partir da carga dos conteúdos (aulas = CH ÷ horas por dia, arredondado para cima). Campos: docente, planejadas, executadas ("Executadas = planejadas" copia a coluna), recursos e observações. Vários docentes podem dividir a mesma UC. Conferências avisam quando a carga não fecha.
  - Coordenação (nível 3) gera, atribui docentes e edita tudo; docente (nível 2) edita apenas as aulas atribuídas a ele.
- **Projeto Integrador**: aba na página do curso; Problematização, Desenvolvimento e Síntese por UC do tipo Projeto Integrador, padrão do curso ou específico de uma turma.
- **Afinidades**: matriz docente × conteúdo (Sem, Básico, Intermediário, Avançado). Nunca impede a alocação, apenas avisa coordenação e docente e mostra a cobertura da equipe. Cada docente altera a própria linha.
- **Modelos de Feedback**: modelos por tipo (Avaliativo, Construtivo, Formativo, Positivo, Negativo, Geral, Outro), globais ou da unidade, com botão Copiar e destaque dos [campos].
- Atualização: `sudo git -C /opt/cronograma pull && sudo /opt/cronograma/deploy/instalar.sh` (a migração `perm-turmas-1.2` roda uma vez e cria permissões e 4 modelos de feedback). Faça backup com `mysqldump` antes.

## Versão 1.3 - Checklist de validação, Turmas completas e Alunos

- **Listas personalizáveis** (menu Listas Personalizadas): tipos de feriado, perfis da equipe, escolaridade, tipos/situações de curso, situação de turma, tipos de sala, sexo/gênero e situações do aluno. Os campos ENUM do banco viraram texto (migração `listas-1.3`).
- **Unidades**: responsável (Gerente Geral) e e-mail. **Docentes**: LinkedIn, Instagram e escolaridade (várias opções).
- **Feriados**: dia sem aula pode valer só para uma turma (não entra no calendário geral da unidade).
- **Salas**: local externo (nome, endereço, contato) quando o tipo é Externa; upload de planta baixa (PDF/imagem) e até 12 fotos.
- **Turmas**: ID do curso no Sistema SS, alunos no início do curso, término previsto calculado com feriados, emendas e dias sem aula.
- **Alunos**: carômetro, situação por UC, QP, histórico, importação da chamada do SS, evasão, informações restritas à coordenação (módulo `alunos_restrito`). Alunos não são excluídos na rotina.
- **Painel por perfil**: "Minhas turmas e aulas" para docentes, turmas em andamento com evasão para a coordenação.
- Atualização: backup (`mysqldump`), `git pull` e `deploy/instalar.sh`. As migrações `listas-1.3` e `perm-alunos-1.3` rodam uma única vez.

## Versão 1.4 - Aulas e Agenda (Etapa05)

- **Aulas e Agenda** (menu): um registro por dia de aula da turma (equivale à planilha CadastroAulas). Mostra ID/dia efetivo, data, dia da semana, semana do ano (ISO) e do mês, conteúdo, UC, cargas horárias, marcadores Início/Fim por UC, aula n de N previstas (automático, com número manual opcional), docente, sala, modalidade (Presencial/EAD com horas e link), situação (Planejada, Executada, Cancelada), motivo, recursos e observações.
- **Calendário mensal com arrastar e soltar**: arraste a aula para outro dia. Em dia sem aula (feriado/emenda) o sistema pergunta e, se confirmado, mantém a aula como *exceção do calendário*. No celular a tela abre na lista e a aula tem o campo "Mover para".
- **Conflitos nunca bloqueiam, apenas avisam**: docente em duas turmas no mesmo período, sala ocupada (informa turma, UC e docente), turma com dois dias iguais, dia sem aula, dia que não é da turma, docente fora da escala/turno (banco de horas) ou de férias aprovadas, sala menor que a turma (sugere dividir em A e B). EAD não ocupa sala nem docente presencial.
- **Lançar por período**: escolha conteúdos na ordem, data inicial, dias da semana (ex.: seg, qua, sex), docente, sala, grupo e modalidade; há pré-visualização. Pula dias sem aula e dias já ocupados.
- **Remanejamento**: *Remanejar* desloca N dias de aula (turma toda ou só uma UC) com pré-visualização; *Cancelar* exige motivo e pode repor a aula empurrando as seguintes; *Ajustar ao calendário* reorganiza quando um feriado novo cai sobre aulas planejadas. Aulas executadas/canceladas não se movem. Todo movimento fica no histórico da aula.
- **Turma dividida (A/B)**: cada aula tem grupo Todos, A ou B; a contagem de aulas e os marcadores Início/Fim são por grupo.
- **Palestra Informativa** e outros tipos de dia (reunião, evento, prova, reposição): por padrão não contam como dia do curso.
- **Permissões** (módulo Aulas): coordenação (nível 3) faz tudo; docente (nível 2) altera situação, motivo, recursos e observações das próprias aulas e pode cancelá-las; secretaria/recepção (nível 1) consultam. Tipos de dia e motivos são listas personalizáveis.
- **Agenda**: consulta por período (até 93 dias), turma, docente ou sala, com avisos e exportação CSV.
- **Checklist 19/12**: créditos do desenvolvedor e direitos de uso na tela de login; o Ano Letivo desconta apenas Feriados e Emendas (férias dos cursos não entram).
- Atualização: `sudo git -C /opt/cronograma pull && sudo /opt/cronograma/deploy/instalar.sh` (o backup do banco é feito automaticamente antes). A migração `perm-aulas-1.4` roda uma única vez.

## Versão 1.5 - Relatórios, Painel e Alertas (Etapa06)

- **Relatórios** (menu): Mensal (calendário do mês com semana do mês/ano, dias fora do mês em cinza, técnico seg–sex e livres seg–sáb; visão *Professor* com conteúdo/competência e visão *Alunos e responsáveis* só com UC, CH, nº da aula, docente, sala, Início/Fim e turma dividida), Previsões das UCs (sequencial, descontando feriados/emendas/férias; modo dinâmico por turma ou modo de planejamento de nova turma), Aulas dadas por UC e por Conteúdo (previstas × lançadas × dadas, % e o que falta em dias e horas) e Estatísticas (docentes, banco de horas fora da escala, salas, meses, cancelamentos, alunos, evasão por UC, andamento).
- **Imprimir / PDF** (impressão do navegador, "Salvar como PDF") e **CSV** em todos os relatórios. O relatório 05 (aprovação do diretor) ficou de fora por decisão.
- **"Dadas" = aulas executadas.** Em Aulas e Agenda há o botão de marcar executada e o fechamento do período (executadas até uma data).
- **Painel** com indicadores clicáveis e gráficos (aulas por mês, andamento das turmas, carga dos docentes, ocupação das salas, conflitos, minhas próximas aulas).
- **Alertas** (sino ao lado do nome): conflitos, docente de férias/fora da escala, aulas sem docente ou sala, UC atrasada, turma sem aulas, capacidade e evasão. Verificação a cada 5 minutos; ler, marcar e fixar. Coordenação vê todos; docente vê os seus.
- **Mensagens** (correio interno por pessoa ou grupo) e **Chat** (geral, por grupo e direto). Alunos não têm acesso.
- **Versão e data de atualização** na tela de login e no menu (`src/versao.js`).
- Atualização: `sudo git -C /opt/cronograma pull && sudo /opt/cronograma/deploy/instalar.sh`. A migração `perm-comunicacao-1.5` roda uma vez e libera os novos módulos para os grupos existentes (grupos criados depois precisam ser configurados em Grupos e Permissões).
- **Não incluído nesta versão:** controle de faltas por aluno e UC; vínculo dos recursos com o almoxarifado.

## Versão 1.6 - Inventário, Estoque de Materiais e Logs (Etapa07)

**Atualizar:** `sudo git -C /opt/cronograma pull && sudo /opt/cronograma/deploy/instalar.sh` (o backup do banco é feito antes). A migração `perm-inventario-1.6` cria os grupos novos, aplica as permissões padrão e copia a auditoria antiga para os logs.

- **Inventário** (menu Inventário): equipamentos por laboratório com fabricante, modelo, nº de série, patrimônio (tombo), CPU, RAM, discos e placas de rede (vários), vídeo, monitor e sistema; posição na sala (ex.: Mesa Centro, Fileira Dois, Terceiro Computador); ficha completa e histórico. Equipamentos **protegidos** (educacionais) só são criados, alterados, movidos, substituídos ou emprestados por quem tem nível 3 (Manutenção/Almoxarifado/Administração). Substituição guarda o histórico (o novo herda sala e posição), baixa mantém o histórico, saída temporária exige motivo e retorno, e qualquer usuário com acesso abre **chamado** para a Manutenção (que recebe mensagem interna).
- **Estoque** (menu Estoque de Materiais): materiais de consumo e ferramentas com saldo por local, estoque mínimo, lista de **compras** (falta = mínimo − saldo), **solicitações** de uso e de compra (aprovar, negar, atender, devolver ferramenta, receber compra), movimentações (entrada, saída, ajuste, transferência, descarte, devolução, compra) e locais. Local **Livre** (ex.: almoxarifado da coordenação de TI): movimenta quem tem estoque nível 2. Local **Mediante solicitação** (almoxarifado geral): só nível 3. Não se controla consumo por docente.
- **Grupos novos:** Almoxarifado e Manutenção (inventário 3; estoque 3 e 2). Grupos criados por vocês precisam ter os módulos Inventário, Estoque e Logs marcados.
- **Alertas:** material zerado ou abaixo do mínimo, chamados abertos (urgentes e antigos), equipamento fora do laboratório além do prazo, solicitações pendentes (visíveis a partir do nível 2).
- **Logs de auditoria** (menu Logs de Auditoria): registra usuário, data, hora, função e ação em tudo que é criado, alterado, excluído, além de acessos e tentativas negadas. Somente leitura. Docente vê o seu; Coordenação vê o seu e o de Docentes, Apoio, Secretaria e Recepção; Administrador vê toda a unidade. Só o nível 3 marca registros (observação ou alerta, que não podem ser editados) e encaminha por mensagem interna.
- **LGPD:** o log guarda apenas os **nomes** dos campos alterados, nunca valores (senha, CPF, telefone, e-mail, foto etc. nem aparecem), e consultar o log também fica registrado. Ainda não há rotina de descarte por prazo de retenção (a definir).
- **PDF:** imprimir pelo navegador e escolher "Salvar como PDF".

## Versão 1.7 - Faltas, 70/30, TV, calendário anual e aparência (Etapa08)

**Novidades**
- **Controle de faltas**: "Chamada (faltas)" na aula executada (só as faltas são gravadas; Falta ou Abonada). Limite de 25% da carga da UC, aviso de atenção a 80% do limite; matriz em Alunos > Faltas por UC e em Relatórios > Faltas por aluno e UC; alertas ao docente e à coordenação.
- **Regra 70/30**: meta de sala por docente (padrão 70%), relatório Carga docente 70/30 e alerta de sobrecarga/fora da meta (só docente e coordenação).
- **Certificações e formação**: treinamentos PDE, certificações com vencimento (alerta 60 dias antes), formação para docência (MEC) e áreas/centros de custo.
- **Programação do Dia** e **painéis de TV** (`/tv/<link secreto>`, sem login, sem dados de alunos; modos Automático, Manual e Todos; troca de tela e linhas configuráveis).
- **Calendário anual** (mês, trimestre, semestre, ano) com feriados, emendas, recesso e férias; ano fixo no perfil.
- **PO e PC em PDF** na tela do curso, com leitura na própria tela.
- **Tema claro/escuro/automático/por horário**, menu lateral ocultável, ícones separados de Mensagens e Chat, ajuda (?) nos campos.
- Relatórios agrupados no hub. Recesso agora entra na contagem do Ano Letivo (unidade fechada).
- **Relatorio05 (Aprovação do Diretor) não foi feito**: falta a planilha/descrição.

**Atualizar**: `sudo git -C /opt/cronograma pull && sudo /opt/cronograma/deploy/instalar.sh` (backup automático do banco).

**LGPD**: a tela da TV mostra apenas curso, turma, sala e observação (docente opcional). Quem tiver o link vê a programação; use "Novo link" para invalidar.

## Versão 1.8 - Correções do checklist, Inventário e Estoque (Etapa09)

- **Correções**: "null%" na frequência (Alunos) e "null" acima do botão Responder (Mensagens); o mesmo padrão foi corrigido na importação de PO/PC.
- **Inventário**: botão **Duplicar** na ficha (cria vários equipamentos iguais; informa só patrimônio, posição e nº de série, com gerador de sequência) e **foto** do equipamento.
- **Estoque**: **foto** e **link de referência** do material (aparece na Lista de compras); **editar** solicitação pendente/aprovada; **estornar** ou **cancelar com reversão** solicitação já atendida/recebida; **estorno** de movimentações lançadas por engano (lançamento inverso, com motivo, preservando o histórico).
- Atualizar: `sudo git -C /opt/cronograma pull && sudo /opt/cronograma/deploy/instalar.sh`. As fotos ficam em `uploads/inventario` e `uploads/estoque` (incluídas no backup de uploads).

## Versão 1.9 - Somente correções e segurança da sessão (Etapa10)

- **Segurança (checklist)**: a sessão agora **termina por inatividade** (padrão 30 min, ajustável em `.env` com `SESSAO_OCIOSA_MIN`, de 5 a 480) além do limite absoluto `SESSAO_HORAS`. O cookie é **de sessão** (fechar o navegador encerra o acesso), o navegador avisa 60 s antes de expirar (Continuar conectado / Sair agora), revalida ao voltar a uma aba esquecida e o **logout vale para todas as abas**. As atualizações automáticas (alertas, mensagens, chat) não prolongam a sessão. O servidor aplica a mesma regra, então não adianta manter a página aberta.
- **Correção**: "null" no Aluno, entre Frequência e faltas e o Histórico de situação.
- Pequeno ajuste: `/favicon.ico` não gera mais erro 404 no console.
- **Adiado para a 2.0.0 (itens "Novo" do checklist)**: meses com mais de 5 semanas no Ano Letivo, horários de funcionamento da Unidade, escala 5x2 flexível com intervalo mínimo de 11 h, e contratos CLT/PJ/PF dos docentes.
- Atualizar: `sudo git -C /opt/cronograma pull && sudo /opt/cronograma/deploy/instalar.sh` (o banco recebe a coluna nova automaticamente). Para mudar o tempo, acrescente `SESSAO_OCIOSA_MIN=20` (por exemplo) ao `/opt/cronograma/.env` e reinicie o serviço.
