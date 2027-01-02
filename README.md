# Sistema de Cronogramas de Aulas - v2.2.0

Gestão dos cronogramas de aulas dos cursos técnicos e livres: Ano Letivo, Unidades, Feriados, Docentes e Equipe, Cursos e UCs, Turmas, Alunos, Aulas e Agenda, Relatórios, Painel, Alertas, Inventário e Estoque.

Há **três formas de instalar**. Escolha uma:

| Forma | Quando usar |
|---|---|
| [1. Instalação automática (script)](#1-instalação-automática-com-o-script) | Servidor Ubuntu com Node.js e MySQL já instalados (o caminho mais curto) |
| [2. Instalação manual (passo a passo)](#2-instalação-manual-passo-a-passo) | Quando quiser entender e executar cada passo, ou o script não puder ser usado |
| [3. Instalação com Docker](#3-instalação-com-docker) | Quando preferir contêineres: o MySQL e o sistema sobem juntos, sem instalar Node.js nem MySQL no servidor |

## Requisitos
- **Formas 1 e 2**: Ubuntu Server 26.04 LTS, Node.js >= 26.15 instalado para todo o sistema (não use `nvm` em pasta de usuário), MySQL Server >= 8.4 e Git.
- **Forma 3**: apenas Docker Engine com o plugin Docker Compose e Git.
- Porta padrão do sistema: **20000** (HTTP).

## Criando o banco de dados no MySQL (formas 1 e 2)

```bash
# Acessando o MySQL
sudo mysql -u root -p
```
```sql
-- Banco de dados do Cronograma
CREATE DATABASE cronograma CHARACTER SET utf8mb4;

-- Usuário e senha de acesso (troque a senha)
CREATE USER 'cronograma' IDENTIFIED WITH caching_sha2_password BY 'cronograma';

-- Permissões somente no banco do Cronograma
GRANT USAGE ON *.* TO 'cronograma';
GRANT ALL PRIVILEGES ON cronograma.* TO 'cronograma';
FLUSH PRIVILEGES;

-- Conferindo
SELECT user,host FROM mysql.user WHERE user='cronograma';
SHOW DATABASES;
exit
```

## 1. Instalação automática com o script

```bash
cd /opt
sudo git clone https://github.com/vaamonde/cronograma
cd cronograma
sudo ./deploy/instalar.sh
```

O instalador pergunta somente (Enter aceita o padrão):

| **Pergunta** | **Padrão** |
|---|---|
| Endereço do servidor MySQL (`host` ou `host:porta`) | `localhost` |
| Nome do banco | `cronograma` |
| Usuário do banco | `cronograma` |
| Senha do usuário | `cronograma` |

Ele instala as dependências, grava o `.env`, cria as tabelas, cria o usuário de sistema `cronograma` e registra o serviço `systemd`. Para atualizar depois: `sudo /opt/cronograma/deploy/atualizar.sh` (faz backup antes e volta sozinho se falhar). Backup, recuperação e reconfiguração: [deploy/recuperacao-desastres.md](deploy/recuperacao-desastres.md).

## 2. Instalação manual (passo a passo)

Os passos abaixo fazem, um a um, o que o script faz. Execute em um Ubuntu Server 26.04 limpo.

**Passo 1 - Atualizar o sistema e instalar as ferramentas**
```bash
sudo apt update && sudo apt -y upgrade
sudo apt -y install git curl ca-certificates mysql-server
```

**Passo 2 - Instalar o Node.js (versão 26.15 ou maior) para todo o sistema**

Use o método oficial de sua preferência (pacote do repositório NodeSource, binário oficial em `/usr/local` ou o pacote da sua organização). Exemplo com NodeSource (confirme a versão no site https://nodejs.org):
```bash
curl -fsSL https://deb.nodesource.com/setup_26.x | sudo -E bash -
sudo apt -y install nodejs
node -v      # precisa mostrar v26.15.0 ou maior
npm -v
```
Confirme que o `node` está fora de `/home` e `/root`: `readlink -f $(command -v node)`.

**Passo 3 - Criar o banco e o usuário no MySQL**

Execute os comandos da seção "Criando o banco de dados no MySQL" acima (use uma senha forte no lugar de `cronograma`).

**Passo 4 - Baixar o sistema**
```bash
cd /opt
sudo git clone https://github.com/vaamonde/cronograma
cd /opt/cronograma
```
O sistema precisa ficar em `/opt/cronograma` (o serviço `systemd` aponta para esse caminho).

**Passo 5 - Instalar as dependências (sem pacotes de desenvolvimento)**
```bash
sudo npm ci --omit=dev --ignore-scripts
```

**Passo 6 - Criar o arquivo de configuração `.env`**
```bash
sudo cp .env.example .env
sudo nano .env
```
Ajuste, no mínimo, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` e `DB_NAME`, e confira `UPLOAD_DIR=/opt/cronograma/uploads`. Outras opções:

| Variável | Para que serve | Padrão |
|---|---|---|
| `PORTA` | Porta do sistema | `20000` |
| `HOST` | Endereço em que escuta (`127.0.0.1` quando houver proxy HTTPS) | `0.0.0.0` |
| `COOKIE_SECURE` | `true` somente com HTTPS na frente | `false` |
| `SESSAO_HORAS` | Duração máxima de uma sessão | `10` |
| `SESSAO_OCIOSA_MIN` | Encerra a sessão após N minutos sem uso (5 a 480) | `30` |
| `CONSULTAS_EXTERNAS` | Consulta de CEP e CNPJ (precisa de internet) | `true` |

**Passo 7 - Criar as tabelas (pode repetir sem medo: não apaga dados)**
```bash
sudo node --env-file=.env scripts/init-db.js
```
Deve terminar com `Banco pronto.`

**Passo 8 - Testar antes de criar o serviço**
```bash
sudo node --env-file=.env src/server.js
```
Abra `http://IP-DO-SERVIDOR:20000`; para parar, use `Ctrl+C`.

**Passo 9 - Criar o usuário de sistema e ajustar as permissões**
```bash
sudo useradd --system --home /opt/cronograma --shell /usr/sbin/nologin cronograma
sudo mkdir -p /opt/cronograma/uploads
sudo chown root:cronograma /opt/cronograma/.env && sudo chmod 640 /opt/cronograma/.env
sudo chown -R cronograma:cronograma /opt/cronograma/uploads && sudo chmod 750 /opt/cronograma/uploads
```

**Passo 10 - Registrar e iniciar o serviço systemd**
```bash
NODE="$(readlink -f "$(command -v node)")"
sudo sh -c "sed 's#__NODE__#$NODE#' /opt/cronograma/deploy/cronograma.service > /etc/systemd/system/cronograma.service"
sudo systemctl daemon-reload
sudo systemctl enable --now cronograma
systemctl status cronograma --no-pager
```

**Passo 11 - Liberar a porta no firewall (se o UFW estiver ativo)**
```bash
sudo ufw allow 20000/tcp
```

**Passo 12 - Primeiro acesso**: veja a seção "Primeiro acesso" abaixo.

**Atualizar uma instalação manual**: `sudo /opt/cronograma/deploy/atualizar.sh` (exige o serviço `systemd` do passo anterior).

**Backup automático diário**: `sudo /opt/cronograma/deploy/configurar.sh habilitar backup-diario`. Se você tinha a linha do `backup.sh` no `crontab -e`, remova-a.

## 3. Instalação com Docker

O `docker-compose.yml` sobe dois contêineres: **db** (MySQL 8.4, sem porta exposta na rede) e **app** (o Cronograma, porta 20000). Os dados ficam em dois volumes (`cronograma_dados-mysql` e `cronograma_arquivos`), que sobrevivem a atualizações e reinícios.

**Passo 1 - Instalar o Docker Engine e o plugin Compose** (Ubuntu): siga o guia oficial https://docs.docker.com/engine/install/ubuntu/ e confira:
```bash
docker --version
docker compose version
```

**Passo 2 - Baixar o sistema**
```bash
cd /opt
sudo git clone https://github.com/vaamonde/cronograma
cd /opt/cronograma
```

**Passo 3 - Criar o arquivo `.env` do Docker e trocar as senhas**
```bash
sudo cp .env.docker.example .env
sudo nano .env      # MYSQL_ROOT_PASSWORD e DB_PASSWORD obrigatórios
sudo chmod 600 .env
```

**Passo 4 - Construir a imagem e subir**
```bash
sudo docker compose up -d --build
```
Na primeira vez o MySQL leva alguns segundos; o sistema espera o banco ficar pronto, cria as tabelas e inicia sozinho.

**Passo 5 - Conferir**
```bash
sudo docker compose ps                    # db e app devem estar "healthy"/"running"
sudo docker compose logs -f app           # Ctrl+C para sair
```
Acesse `http://IP-DO-SERVIDOR:20000` e faça o primeiro acesso (seção abaixo).

**Comandos do dia a dia**
| Tarefa | Comando |
|---|---|
| Parar / iniciar | `sudo docker compose stop` / `sudo docker compose start` |
| Ver o log | `sudo docker compose logs -f app` |
| Recuperar a senha do admin | `sudo docker compose exec app node scripts/redefinir-senha.js admin` |
| Entrar no MySQL | `sudo docker compose exec db sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'` |
| Remover os contêineres (os dados ficam) | `sudo docker compose down` |
| Remover tudo, **inclusive os dados** | `sudo docker compose down -v` (irreversível) |

**Atualizar a versão**
```bash
cd /opt/cronograma
# 1) backup (veja abaixo)
sudo git pull
sudo docker compose up -d --build        # reconstrói a imagem; as tabelas são atualizadas na partida
```

**Backup e restauração**
```bash
# Banco de dados
sudo docker compose exec -T db sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --no-tablespaces --default-character-set=utf8mb4 "$MYSQL_DATABASE"' | gzip > banco_$(date +%F).sql.gz
# Arquivos enviados (fotos, plantas, PDFs)
sudo docker run --rm -v cronograma_arquivos:/dados -v "$PWD":/backup alpine tar czf /backup/uploads_$(date +%F).tar.gz -C /dados .

# Restaurar o banco (em um sistema recém-criado)
gunzip -c banco_AAAA-MM-DD.sql.gz | sudo docker compose exec -T db sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
# Restaurar os arquivos
sudo docker run --rm -v cronograma_arquivos:/dados -v "$PWD":/backup alpine sh -c 'cd /dados && tar xzf /backup/uploads_AAAA-MM-DD.tar.gz'
sudo docker compose restart app
```
Os backups têm dados pessoais (LGPD): guarde-os com permissão restrita.

**HTTPS**: coloque Nginx/Apache (ou outro proxy) na frente, aponte para `127.0.0.1:20000` e use `COOKIE_SECURE=true` no `.env`. Para publicar apenas no próprio servidor, troque a linha `ports` do `docker-compose.yml` para `"127.0.0.1:20000:20000"`.

**Mudar de systemd para Docker** (ou o contrário): faça o backup do banco e dos arquivos na instalação atual, instale a outra forma e restaure os dois no destino.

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

## Operação (instalação com systemd)
| Tarefa | Comando |
|---|---|
| Ver o serviço | `systemctl status cronograma` |
| Ver o log | `journalctl -u cronograma -f` |
| Recuperar senha | `cd /opt/cronograma && sudo npm run admin:senha -- admin` |
| Backup | `sudo /opt/cronograma/deploy/backup.sh` |
| Atualizar | `sudo /opt/cronograma/deploy/atualizar.sh` |
| Restaurar | `sudo /opt/cronograma/deploy/recuperar.sh listar` |
| Zerar (restauração de fábrica) | `sudo /opt/cronograma/deploy/resetar.sh` |
| Reconfigurar / diagnosticar | `sudo /opt/cronograma/deploy/configurar.sh` |
| Mudar o banco | `sudo /opt/cronograma/deploy/configurar.sh banco` |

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
    docker/     entrada do contêiner (Dockerfile e docker-compose.yml ficam na raiz)

## Testes
    npm test                      # regras de calendário e CNPJ
    TESTE_DB=1 npm test           # inclui a API (usa o banco do .env; SOMENTE banco de testes vazio)

## Próximas etapas sugeridas
- 2FA/TOTP, perfil personalizável, inventário por sala, API de integrações. O Relatório 05 será tratado em outro projeto.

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

## Versão 2.0 - Escala 5x2, horários da unidade, contratos e meses atípicos (Etapa11)

Itens "Novo" do checklist.

- **Ano Letivo**: meses com **mais de 5 semanas** (segunda a domingo que tocam o mês, como na planilha) ficam marcados como **Atípico**, com aviso na tela e no Painel (ex.: Maio/2027).
- **Unidades > Horários de funcionamento**: segunda a sexta (unidade aberta 08:00-22:30; manhã 08:00-12:00, tarde 13:30-17:30, noite 19:00-22:30) e sábado (aberta 08:00-12:00; manhã; tarde opcional, desligada por padrão). Cada período pode ser ligado/desligado e ajustado; o sistema confere se cabe no funcionamento e se os períodos não se sobrepõem.
- **Docentes > Escala semanal 5x2**: entrada e saída em cada dia, horários livres. Regras: no máximo **5 dias trabalhados** por semana; mínimo de **11 h** entre a saída de um dia e a entrada do seguinte; cada período completo (manhã, tarde, noite) conta **4 h** de trabalho, com 1 h de almoço/janta já incluída; a escala precisa caber no funcionamento da unidade. As horas líquidas por dia alimentam o 70/30 e os alertas existentes. Jornadas antigas (só horas) continuam valendo até a escala ser preenchida.
- **Agenda**: aula fora do horário de entrada/saída do docente naquele dia gera aviso de "Fora da escala" (nunca bloqueia).
- **Docentes > Contratos (CLT, PJ e PF)**: histórico por pessoa. PJ e PF têm início e término obrigatórios e **carência** (padrão 3 meses; ajustável) antes de um novo contrato PJ/PF; virar CLT não exige carência; contratos não podem se sobrepor. Aula fora do período do contrato avisa na agenda e gera **alerta para a coordenação** (também 30 dias antes do fim do contrato). A lista de docentes mostra o vínculo atual.
- Atualizar: backup, `git pull` e `deploy/instalar.sh` (ou `docker compose up -d --build`). As tabelas novas são criadas sozinhas.
- Novidade de instalação: procedimentos **manuais** passo a passo e instalação com **Docker** (veja o início deste arquivo).

## Versão 2.0.2 - Correção do cálculo da escala de trabalho

- As horas do dia contam **4 h por período completo** da jornada: manhã (08:00-12:00), tarde (13:30-17:30) e noite (19:00-22:30), mesmo a noite, que tem 3,5 h em sala. Manhã+tarde (08:00 às 17:30) = 8 h; tarde+noite (13:30 às 22:30) = 8 h; um período (por exemplo 18:30 às 22:30) = 4 h. O almoço/janta de 1 hora já está dentro dessa conta. Escala de exemplo: seg 18:30-22:30 (4 h), ter 13:30-22:30 (8 h), qua 18:30-22:30 (4 h), qui e sex 13:30-22:30 (8 h) = 32 h semanais.
- Os períodos seguem os **Horários de funcionamento da unidade**. Jornada sem nenhum período completo (por exemplo 09:00-12:00) conta o tempo corrido.
- A migração recalcula sozinha as horas das escalas já gravadas.

## Versão 2.2.0 - Backup, atualização e recuperação de desastres

- Novos scripts em `deploy/`: `atualizar.sh`, `recuperar.sh`, `configurar.sh` e `resetar.sh` (restauração de fábrica); guia em `deploy/recuperacao-desastres.md`.
- `backup.sh`: respeita `UPLOAD_DIR`, inclui `.env` e código, confere SHA-256, criptografia e cópia externa opcionais.
- `instalar.sh`: copia o banco antes de qualquer migração e confirma que o sistema respondeu.

## Versão 2.1.0 - Feriados automáticos, monitoramento e reforço de segurança

- **Feriados e Emendas > Sugerir feriados**: calcula os feriados do ano (nacionais, móveis a partir da Páscoa, estadual e municipais de São Paulo), com pontos facultativos e emendas possíveis. A unidade marca o que adota; datas já cadastradas ficam bloqueadas, então pode repetir sem duplicar. Confira com o calendário oficial.
- **Monitoramento**: `GET /api/publico/saude` responde 200 quando o sistema e o banco estão no ar (usado pelo healthcheck do Docker; serve também para Zabbix, Uptime Kuma etc.).
- **Segurança**: novos cabeçalhos `Permissions-Policy`, `Cross-Origin-Opener-Policy` e `Cross-Origin-Resource-Policy`; `Strict-Transport-Security` quando `COOKIE_SECURE=true` (HTTPS).

### Lançamentos mais rápidos (parte da 2.1.0)

- **Turma nova (assistente)**: em *Turmas e Plano Coletivo*, escolha curso, período, início e dias. O sistema sugere o código, cria a turma, gera o Plano Coletivo e lança todas as aulas na agenda, usando calendário, feriados, recessos e emendas. *Conferir antes* mostra o resultado sem gravar; se algo falhar, nada fica pela metade. API: `POST /api/turmas/assistente` (`?simular=1` para a prévia) e `GET /api/turmas/assistente/sugestao`.
- **Gerar plano e aulas** de uma turma que já existe e está vazia (`POST /api/turmas/:id/montar`), completando só o que falta.
- **Copiar turma**: duplica uma turma do ano anterior com novas datas (`POST /api/turmas/:id/copiar`): mesma sequência de conteúdos, docentes ativos, aula planejada e recursos; nunca copia aula executada. As datas seguem o calendário do novo ano.
- **UCs recolhíveis**: clique no título da UC em Cursos (Conteúdos e Indicadores) e no Plano Coletivo; botões *Recolher todas* / *Expandir todas*.
- Permissões: turmas (editar), planos (excluir/coordenação) e aulas (excluir/coordenação), como nos lançamentos manuais.
- **Copiar plano de outra turma** (`POST /api/turmas/:id/plano/copiar-de`): só o Plano Coletivo, sem mexer na agenda; não sobrescreve o que a turma de destino já preencheu.
- **Conferências ao montar**: docente sem afinidade, sala menor que a turma (ou inativa) e conteúdos sem docente aparecem como avisos (`conferencias` nas respostas do assistente, da cópia e da importação).
- **Ajustar calendário de todas as turmas** (Aulas, `POST /api/aulas/ajustar-calendario-lote`, `?simular=1` para a prévia): depois de um feriado novo, devolve as aulas para dias válidos em todas as turmas de uma vez.
- **Importar turmas por CSV** (Turmas > Importar CSV; `POST /api/turmas/importar`, modelo em `GET /api/turmas/importar/modelo`): até 200 turmas, separador `;` ou `,`, datas dd/mm/aaaa, dias como `Seg-Sex`. Tudo ou nada, com a lista de erros por linha.

## Versão 2.2.0 - Configurações, menu em grupos, quadro do mês e equipe

- **Hora da atualização**: `instalar.sh`, `atualizar.sh` e `recuperar.sh` gravam `.atualizado-em` (ignorado pelo Git); o login e o menu mostram "atualizado em dd/mm/aaaa hh:mm". Sem o arquivo, aparece a data da versão.
- **Menu em grupos**: *Organizar menu* (rodapé do menu) reordena itens, cria grupos, move itens entre grupos e restaura o padrão. Fica por usuário (`preferencias.menu_layout`, validado em `PUT /api/preferencias`).
- **Ano Letivo > quadro do mês** (`GET /api/anos/:ano/mes/:mes`): semanas Seg-Dom, semana ISO, dias úteis por período, horas e alertas.
- **Calendário por período**: opção "Mostrar os períodos"; clique no dia (`GET /api/calendario/:ano/dia/:data`) para ver horários, turmas e docentes. Visibilidade em `src/lib/escopo.js`.
- **Coordenador direto e Apoios** na ficha do docente (`coordenador_id`, `funcionario_apoios`); lista e ficha mostram coordenador, apoios, cursos e a equipe.
- **Configurações** (`GET/PUT /api/parametros`, tabela `parametros`): horas por período, padrões de curso novo e janelas de alerta, por unidade, com padrão do sistema. Para criar um parâmetro novo, acrescente uma linha em `CATALOGO` (`src/lib/parametros.js`).

## Versão 2.3.0 - Carga horária por horas, conferência da turma e cursos livres

- **Distribuição por horas** (`src/lib/distribuicao.js`): com "Por UC" o plano e o lançamento deixam de arredondar cada conteúdo; as horas correm na UC, conteúdos dividem o dia e só o último dia fica parcial (100 h em 3,5 h = 29 dias). "Por conteúdo" continua como antes. `plano_aulas.horas` e `plano_aulas.dia_uc` guardam a fatia; aulas do mesmo dia da UC caem na mesma data.
- **Conflitos**: duas aulas da mesma turma no dia só são conflito quando somam mais que as horas do dia.
- **Conferir carga** (`GET /api/turmas/:id/carga`) e **corrigir** (`POST /api/turmas/:id/carga/corrigir`, `?simular=1`): refaz as aulas planejadas pela regra do curso; não mexe em UC com aula executada nem em turma A/B.
- **Curso livre** (`cursos.livre`) e **reaproveitar UC** de outro curso (`POST /api/cursos/:id/ucs/reaproveitar`, copia conteúdos escolhidos e afinidades; `ucs.origem_uc_id`).
- Novo padrão de arredondamento para cursos novos: Por UC (Configurações).

## Versão 2.4.0 - Reservas de espaços, parceiros e atividade externa

- **Salas**: `modo_uso` (Aula fixa, Mediante solicitação, Aula e solicitação) e `responsavel_id`.
- **Reservas** (`/api/reservas`, módulo `reservas`): Solicitada → aprovada pelo responsável (Aguardando visto) → visto da coordenação (Aprovada) → Realizada; recusa com motivo; cancelamento; histórico. Conflitos com aulas, outras reservas e equipamentos do Inventário; alertas de pendências.
- **Parceiros** (módulo `parceiros`): empresas e instituições.
- **Atividade externa**: novo tipo de dia com parceiro, local, transporte, custo, acompanhantes e escolha de como contam as horas (Conteúdo, Curso ou Complementar); sala Externa sem conflito de sala; autorização de menores (`PUT /api/aulas/:id/autorizacoes`) com alerta.
- Migração automática das permissões novas nos grupos padrão; 5 manuais novos.

## Versão 2.5.0 - Faltas seguidas, ocorrências e resultado dos cursos livres

- **Faltas seguidas** (`src/lib/frequencia.js`, `faltasSeguidas`): coluna Seguidas na matriz de faltas e alerta por aluno (parâmetro `alerta_faltas_seguidas`, padrão 3).
- **Ocorrências do aluno** (`aluno_ocorrencias`, `GET/POST /api/alunos/:id/ocorrencias`, `PUT/DELETE /api/ocorrencias/:id`), com tipo personalizável e opção restrita.
- **Curso livre**: resultado Concluiu / Não concluiu / Em andamento pela frequência do curso todo (`resultadoLivre`).
- Correções: texto "null" no topo do formulário da aula (e "undefined" em telas com bloco opcional) resolvido na base (`append`/`replaceChildren` ignoram vazios); coluna UCs dos cursos livres; o batimento `/api/sessao/ativa` deixou de ser gravado nos logs.

## Versão 2.6.0 - Projetos (Projeto Integrador, Gantt e serviço do Lab Maker)

- **Projetos** (módulo `gprojetos`, rotas `/api/gestao-projetos`, tela `public/js/projetos.js`): entidade única com três usos: Projeto Integrador por turma, Serviço Lab Maker (externo) e Interno. As rotas antigas `/api/projetos` continuam sendo o registro curricular do PI da UC (`projetos_integradores`).
- **Etapas com datas e Gantt em SVG** (sem biblioteca), equipe (alunos e professores), orientações com % de evolução, anexos PDF/imagem, banco de ideias do docente.
- **Acervo de PI** (concluídos) pesquisável por curso, ano e tecnologia: só resumo e anexos.
- **Apresentação no Átrio** pelo fluxo de Reservas (`criarReserva` exportada de `src/rotas/reservas.js`).
- **Serviço Lab Maker**: viabilidade, líder, horas alocadas, materiais baixados do Estoque (com devolução), termo de aceite obrigatório para concluir e relatório final de horas e custo (parâmetro `projeto_valor_hora`).
- **Horas de projeto no 70/30** (`src/lib/carga-docente.js`: `proj_h` por semana) e aviso de sobrecarga ao lançar horas; alertas de etapa atrasada, viabilidade a analisar e entrega próxima.
- Correção: o botão "Copiar prompt para a IA" (e outros que copiam texto) falhava com `navigator.clipboard is undefined` ao abrir o sistema por HTTP; agora há cópia alternativa (`copiarTexto` em `base.js`). Com HTTPS a cópia direta também volta a funcionar.
- Janelas abertas sobre outra janela agora ficam por cima corretamente.
- Migração automática da permissão nos grupos padrão; 4 manuais novos.

## Versão 2.10.17 - Docente principal, cobertura e agenda atualizada pelo plano

- **Conteúdos/competências sem "Docente habilitado"**: o curso não depende de docente; quem leciona vem da turma, do Plano Coletivo e das Afinidades (a lista de docentes mostra primeiro quem tem afinidade).
- **Docente principal**: curso livre, em Dados da turma; curso técnico, por UC no Plano Coletivo (no Projeto Integrador: docente responsável, com aviso para fechar a UC e a saída intermediária). É só o padrão: cada conteúdo e aula pode ter outro docente. **Sala padrão** da turma e sala por conteúdo.
- **Atualizar a agenda pelo plano**: troca de docente/sala no plano mostra uma prévia e atualiza as aulas já lançadas (todas as não executadas ou a partir de uma data); nunca mexe em executadas, canceladas ou com cobertura; conflitos aparecem na prévia e cada troca vai para o histórico. Botão "Atualizar agenda pelo plano" e verificação após "Gerar plano e aulas na agenda".
- **Cobertura de aula**: outro docente assume a aula ou o dia da turma sem alterar o plano; o docente previsto fica guardado, o que lecionou vale para 70/30, carga, escala e Banco de Horas; relatórios e TV mostram quem lecionou. Alertas de chamada pendente incluem o segundo docente da dupla.
- Banco: `turmas.docente_principal_id`, `turmas.sala_id`, `plano_aulas.sala_id`, `aulas.docente_previsto_id`, `aulas.motivo_cobertura` e a tabela `turma_uc_docentes` (migração automática; a coluna `conteudos.docente_id` fica no banco, sem uso).

## Versão 2.10.16 - Dupla Docência

- **Dois docentes na mesma aula, turma, horário e sala** (ex.: infraestrutura + psicossocial em Cyberbullying, Racismo, Homofobia). Campos novos "Segundo docente (dupla docência)" e "Tema da dupla docência" na Agenda e no Plano Coletivo (por aula ou por conteúdo). A dupla do plano é copiada ao lançar as aulas.
- A aula continua sendo **uma só** (sem conflito de turma/sala) e conta como dada para os dois: 70/30, carga semanal, agenda, TV, relatórios, escopo por docente e banco de horas.
- O segundo docente altera a situação e faz a chamada da aula; conflitos, escala, contrato e férias são verificados para os dois.
- Banco: colunas `docente2_id` e `tema_dupla` em `aulas` e `plano_aulas` e a visão `aulas_docente` (uma linha por docente). Migração automática; manual novo em Aulas.

## Versão 2.10.15 - Textos e contagens da noite de 3,5 h

- **Assistente de turma nova, Lançar e Gerar plano:** a prévia diz "10 aulas planejadas (uma por conteúdo)" e "12 dias de aula" (com a explicação do dia dividido) em vez de 20 aulas.
- **Aulas e Agenda > Resumo:** "10 aulas lançadas em 12 dias de aula", por UC e por conteúdo com Aulas (lançadas/previstas), Dias de aula previstos/lançados e Início/Fim com dia da semana e horas do dia dividido; avisos contam dias.
- Textos explicativos novos no Plano Coletivo, no Lançar, na legenda do calendário e no manual. 62 testes.

## Versão 2.10.14 - Aula única por conteúdo e um cartão por dia

- **Plano Coletivo** com uma aula por conteúdo, igual em qualquer turno (4 h = "1/1 · 4 h" na manhã e na noite). Quando a aula ocupa dois dias (3,5 h + 0,5 h) a linha mostra as datas da agenda; planejada, executada, recursos, observações e docente valem para a aula inteira. Coluna "Aulas" da lista de turmas igual nos dois turnos; o cabeçalho da UC mostra "6 aulas em 7 dias de aula".
- **Agenda** (calendário, lista e Agenda geral) com um cartão por dia: conteúdos que dividem o dia aparecem juntos, com janela para editar cada um, marcar o dia como executado e chamada do dia; arrastar move o dia todo. Programação do Dia (TV) sem linhas repetidas. Aulas com "parte 1/2".
- Nova coluna `plano_aulas.aula_n` (migração automática numera as turmas existentes; nada é apagado). 62 testes.

## Versão 2.10.13 - Arredondamento Automático (noite de 3,5 h)

- Novo arredondamento **Automático** (padrão para cursos novos): por conteúdo onde os conteúdos fecham em dias inteiros, Por UC onde não fecham. UC de 24 h com 6 conteúdos de 4 h = 6 dias de manhã/tarde e 7 dias à noite, sem a sobra de 18 h; um só curso atende todos os turnos. Cursos existentes não mudam até trocar o arredondamento.
- Plano Coletivo mostra "7 dias de aula (12 trechos)"; a chamada de um trecho vale para os outros trechos do mesmo dia sem chamada; o aviso de sobra de horas sugere o Automático.
- Tela de UCs do curso ganha as colunas **Após as UCs** e **Junto com as UCs**. 61 testes.

## Versão 2.10.12 - Sequência das UCs (após e em concomitância)

- UC ganhou "Desenvolver após as UCs" e "Em concomitância com as UCs" (seção "Sequência das UCs (PO)"), com validação (mesma UC nas duas listas e auto-referência são recusadas; UC inexistente e ciclo viram avisos).
- O assistente de turma nova respeita a sequência ao lançar o curso inteiro (UCs concomitantes alternam os dias; "após" só começa depois do fim) e mostra o início e o fim de cada UC.
- Plano Coletivo, lista de UCs e previsão do relatório exibem/consideram a sequência; "fora de ordem" não é apontado quando há sequência declarada.
- Sem sequência declarada, nada muda (ordem numérica). Manual novo: "Sequência das UCs". 60 testes.

## Versão 2.10.11 - Telas de Cursos e UCs padronizadas e Aulas EAD

- **Grade padrão dos formulários** (todas as telas de cadastro): rótulo, campo e dica alinhados por linha, seções com título, rodapé fixo com Salvar/Excluir.
- Dados do Curso, UC, Saída, Conteúdo, Indicador e Projeto reorganizados em seções; cabeçalho do curso com quadro-resumo (carga, presencial, EAD, horas por dia, frequência); formato de oferta acompanha as horas EAD; UC mostra presencial + EAD.
- **Aba Aulas EAD** (só em curso com EAD, depois de Projeto Integrador): atividades por UC (pesquisa, trabalho, projeto...) com horas, conteúdo, plataforma, entrega, objetivo, orientações e critérios; padrão do curso ou por turma; ao lançar o EAD a aula n recebe o título da atividade n. Tabela `atividades_ead`.
- Correção: o assistente de turma nova ganhou o campo **Dia das aulas EAD** (antes o EAD automático nunca disparava por ali); a cópia de turma mantém o dia do EAD.

## Versão 2.10.10 - Correção: salvar curso

- Editar curso dava `form.elements[c.nome] is undefined`: o campo **Área / centro de custo** (2.10.6) não estava em nenhuma seção do formulário. Agora aparece em Identificação, e qualquer campo futuro fora das seções vai para "Outros".

## Versão 2.10.9 - Cursos técnicos com EAD (Informática 2027)

- **Dia das aulas EAD** na turma (ex.: sexta); "Dias de aula presenciais" ficam só com os dias presenciais.
- UC com **EAD (h)**: o Plano Coletivo, os dias previstos e a conferência de carga passam a usar só as horas presenciais (o EAD é retirado dos conteúdos proporcionalmente).
- **Lançar EAD** em Aulas e Agenda (`POST /api/turmas/:id/aulas/lancar-ead`): cria as aulas EAD de cada UC no dia do EAD, a partir do início da UC, pulando feriados, emendas e Reunião Pedagógica; repetir só cria o que falta. O assistente de turma nova também lança o EAD.
- **Ajustar ao calendário / remanejar**: presenciais e EAD são remanejadas separadamente (EAD só pelas sextas).
- **70/30**: Reunião Pedagógica lançada como aula não conta como aula; EAD conta como aula por padrão (parâmetro `ead_conta_aula`).
- Resumo da turma avisa quando as horas EAD lançadas não batem com as da UC.

## Versão 2.10.8 - Checklist de 31/12 (20:34)

- **Última alteração** (nome, data e hora) no canto superior direito de cada tela com mudanças, a partir da auditoria (`GET /api/ultima-alteracao/:tela`); **último login** no menu do usuário e abaixo da versão no menu lateral (`funcionarios.login_em` e `login_anterior`).
- **Ano Letivo**: colunas Dias, Semanas, Seg-Sex, Sábados, Úteis manhã (inclui sábado), tarde e noite; quadro do mês redesenhado (resumo do mês e conta de cada período).
- **Feriados**: seleção de vários dias para alterar ou excluir (`POST /api/feriados/acao-lote`) e **horário parcial** opcional (`hora_ini`/`hora_fim`) usado no banco de horas.
- **Calendário anual**: seletor de ano de 2024 a 2040.

## Versão 2.10.7 - Alerta de bloqueio de usuários e membros dos grupos

- Bloquear, desbloquear, desativar ou reativar um usuário gera um alerta (30 dias) para os administradores e para o coordenador direto da pessoa (tabela `acesso_eventos`).
- Usuário do grupo Administrador não pode ser excluído e só o administrador geral o bloqueia ou desativa.
- Grupos e Permissões: coluna **Usuários** e, ao editar o grupo, a lista de quem faz parte.

## Versão 2.10.6 - Acesso por área (centro de custo) e barra superior fixa

- **Acesso por área** (parâmetro `escopo_por_area`, desligado por padrão): ligado, **Coordenador** e **Docente** enxergam só os cursos, turmas, aulas, alunos, docentes e apoios das suas áreas (mais as turmas em que lecionam). Gerentes, Secretaria, Almoxarifado, Manutenção, Apoio e demais perfis de serviço continuam vendo tudo. Vale para listas, dashboard, painel do coordenador, relatórios, alertas e Banco de Horas.
- Curso tem agora o campo **Área / centro de custo**; curso sem área fica visível a todos até ser classificado. O coordenador pode ter várias áreas.
- **Rodízio**: a troca de áreas é feita só pela Gerência/administração; quem perde a área perde o acesso na hora e, se voltar, recupera todo o histórico (os dados ficam ligados à área). Cada troca é registrada em `funcionario_areas_hist`.
- Com o recurso ligado, o calendário da unidade (feriados, recessos, dias abonados) só é alterado pela Gerência/administração.
- **Barra superior** congelada na rolagem e, ao lado de "Cronograma", versão e relógio dinâmico (data e hora) para monitoramento em tela cheia (F11).
- Limitações conhecidas: avisos de conflito e relatórios de ocupação de salas/equipamentos mostram códigos de turmas de outras áreas (recursos compartilhados); a programação pública (TV) não é filtrada.

## Versão 2.10.4 - Estoque (preço médio, contagem geral), telas e custo

- **Materiais**: campo **Preço médio** (só para noção de custo); a lista mostra preço e valor em estoque, o painel o valor total e as movimentações o custo estimado das saídas e descartes.
- **Locais de estoque**: campos **Retirar a chave em** e **Uso livre, baixa por contagem geral**; botão **Contar** (contagem geral): informa-se o que foi contado e só as diferenças viram Ajuste com motivo "Contagem geral"; a lista mostra a última contagem (amarelo após 60 dias).
- **Relatório "Custo estimado dos materiais usados"** (Gestão da unidade): por material e por turma.
- **Telas**: Chamados (Inventário) e Solicitações (Estoque) reorganizados com menos colunas, formulários em janela larga e rótulos no padrão dos demais formulários, sem sobreposição em qualquer zoom; filtro de equipamentos no novo chamado.

## Versão 2.10.3 - Relatório de horas a compensar e aviso no Recesso

- **Aviso ao cadastrar** Recesso, Emenda ou Dispensa da unidade (formulário de Feriados e lançamento de período): as horas ficam a pagar para os docentes; para dia sem cobrança use "Dia Abonado".
- **Novo relatório "Horas a compensar"** (Relatórios > Gestão da unidade; `GET /api/relatorios-g/horas-compensar?mes=AAAA-MM`): por docente e mês, horas de recesso, dispensa e emenda a compensar, saldo do mês, saldo estimado e o dia a dia. A coordenação vê todos (filtro por docente); o docente vê só o próprio. Imprime/PDF e CSV. Exige o módulo Banco de Horas.

## Versão 2.10.2 - Dias sem aula no Banco de Horas e escolha de mês

- **Dia Abonado** (novo tipo de evento: dado pelo Gerente Geral, sem aula e sem horas a pagar) e **Dispensa da unidade** (falta de energia etc.: sem aula, horas a compensar). Ambos bloqueiam as aulas como Feriado/Emenda/Recesso. Bancos já populados recebem os tipos na lista por migração (`tipos-feriado-2.10.2`).
- **Banco de Horas do docente** passa a considerar só Feriado e Dia Abonado (abonados) e Recesso, Emenda e Dispensa (débito a compensar). O **Recesso é pago**: vira débito. **Ponto facultativo/Carnaval**: cadastre como Recesso. **Quarta-feira de Cinzas**: Recesso só na Manhã (até as 14h) desconta só a parte da escala até as 14h. **Férias dos cursos** deixam de aparecer como férias do docente (valem só as férias aprovadas dele).
- **Vale para os cursos** em Feriados (`feriados.aplica_a`: Todas, Técnica ou Livre): o evento afeta o calendário só das turmas técnicas ou só dos cursos livres; não muda o banco de horas.
- **Mês e ano** em caixas de seleção na aba Mês do Banco de Horas, mais o botão "Mês atual".
- Regras em `src/lib/dias-sem-aula.js`; 2 manuais novos no sistema.

## Versão 2.10.1 - Permissões do Banco de Horas

- O **docente acessa só o próprio banco de horas** e faz tudo nele (escala do RH, saldos, lançamentos, importação, cartas e pedidos de compensação); **Coordenação e Administração** veem todos, conferem e corrigem. Permissão `bancohoras`: nível 1 = só o próprio, nível 3 = todos (grupo Docente recebe o nível 1 na atualização).
- **Conferência do mês** pela coordenação (`bh_conferencias`): reaberta automaticamente se o docente alterar o mês depois; o painel mostra "conferido" ou "a conferir" do mês anterior.
- Decisão das compensações, ligar/desligar o controle de uma pessoa e os alertas do banco de horas continuam só da coordenação.

## Versão 2.10.0 - Banco de Horas dos docentes

- **Módulo Banco de Horas** (`bancohoras`, só Administração e Coordenação; `src/rotas/banco-horas.js`, `src/lib/banco-horas.js` e `banco-horas-db.js`, `public/js/banco-horas.js`; tabelas `bh_escala`, `bh_config`, `bh_dias`, `bh_saldos_rh`, `bh_compensacoes`). Panorama da unidade com saldo estimado de cada docente, ficha por docente (mês, saldos do RH, escala do RH, compensações, cartas e importação do ponto).
- Cálculo conferido dia a dia contra a Justificativa de Ponto do RH (50 de 50 dias reais de ago, out e nov/2026 iguais): tolerância de 5 minutos por marcação (soma máxima de 10 min no dia), noite até 22:26, previsto pela escala do RH, feriado e férias abonados, emenda como débito, falta, atestado, ocorrência natural, troca de horário, hora extra acordada, compensação autorizada.
- **Importar Justificativa de Ponto** colando o texto do PDF (prévia antes de gravar; dias ímpares ficam para revisão).
- **Cartas** de crédito, débito e compensação no modelo do RH, para imprimir ou salvar em PDF.
- **Compensações** com análise do impacto nas aulas do dia e alertas (saldo negativo ou alto, dias sem justificativa, pedido pendente, compensação autorizada com aulas). Os alertas só aparecem para a coordenação.
- Limites em Configurações > Banco de horas (tolerância, 30/15 minutos de justificativa, 1h30 de hora extra, 22:26, alertas). Permissão nova `bancohoras`, 3 manuais novos.

## Versão 2.9.0 - Relatórios de gestão e avisos no Painel

- **10 relatórios novos** (`src/rotas/relatorios-gestao.js`, `GET /api/relatorios-g/:chave`; telas em `public/js/relatorios3.js`): carga horária planejada/lançada/executada, frequência e risco de reprovação, ocupação de salas, uso de equipamentos, projetos (horas e custo Lab Maker), atividades externas, evasão e conclusão, cobertura de afinidades, leituras dos avisos e agenda semanal do docente (70/30). Impressão/PDF e CSV por tabela; permissões por módulo.
- **Quadro de Avisos no Painel** (`blocoAvisos` em `public/js/avisos.js`) com "Li e estou ciente".
- 2 manuais novos. Fica para a próxima etapa: unificação FCP-FO 4H/3.5H e erros de carga horária/dias de aula.

## Versão 2.8.0 - Checklist de 31/12 e Quadro de Avisos

- **Quadro de Avisos** (módulo `avisos`, `src/rotas/avisos.js`, `public/js/avisos.js`, tabelas `avisos` e `aviso_leitura`): coordenação e apoio publicam texto e imagem com data/hora de entrada e saída; cada aviso no ar vira alerta; "Li e estou ciente" e relatório de leituras para quem publicou; encerrados ficam só como registro (nada é apagado). Permissões padrão: coordenação 3, apoio 2, demais 1.
- **Afinidades em lote** (`PUT /api/afinidades/lote`).
- **Curso**: exportar em JSON (`GET /api/cursos/:id/exportar`), fechar a janela após importar, botão "Copiar para Outra Unidade"; exclusão de curso e turma volta para a lista e explica o que impede (alunos/turmas).
- **Listas personalizadas** novas: `tipo_parceiro`, `condicao_aluno` (campo `alunos.condicoes`), `tipo_feedback`, `tipo_local_estoque`.
- **Feriados** com anos de 2024 a 2040; **Alunos** com filtro "Todos" por padrão e sem duplicidade Ativo/Ativos.
- **Reservas**: formulário em blocos e seletor de equipamentos com busca, tipo e espaço. **Projetos**: telas de novo/editar/ver reorganizadas. Itens novos do menu entram no grupo padrão mesmo com menu personalizado.

## Versão 2.7.0 - Retenção de logs, e-mail, Painel do coordenador e atividade externa

- **Retenção dos logs** (Configurações; `src/lib/retencao.js`, `/api/admin/retencao`): guarda mínima de 5 anos (LGPD), contada por ano; CSV antes de limpar; execução manual com confirmação ou automática (`log_retencao_auto`); a limpeza fica registrada.
- **E-mail SMTP e alertas por e-mail** (`src/lib/email.js`, `email-alertas.js`, `agendador.js`; dependência nova `nodemailer`, instalada por `npm ci` no instalar.sh). A senha SMTP é cifrada (AES-256-GCM) com a chave de `CHAVE_SEGREDOS` ou do arquivo `.chave-segredos` (fora do Git): faça backup junto com o `.env`. Cada pessoa liga "Alertas por e-mail" em Meu perfil.
- **Painel do coordenador** (`/api/painel-coordenador`, `public/js/painel-coordenador.js`).
- **Aviso no feriado** com o número de aulas e turmas afetadas.
- **Atividade externa na carga horária**: computa Conteúdo, UC ou Projeto Integrador (`aulas.uc_id`), sempre conta dia de aula e tem docente acompanhante.