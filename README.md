# Sistema de Cronogramas de Aulas - v1.1.0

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
- v1.3 Cadastro de aulas (usa calendário, férias e salas) e relatórios · v2.0 2FA/TOTP, perfil personalizável, inventário por sala e containers.

## Versão 1.1 - Cursos, UCs, Conteúdos e Indicadores

Menu **Cursos e UCs**. Ordem de cadastro: Curso > Saídas intermediárias > UCs > Conteúdos/competências > Indicadores.

- **Curso** (por unidade): carga horária total = presencial + EAD, quantidades previstas de UCs/PIs/saídas, dados do Plano de Curso, regras de cálculo (horas por dia, frequência mínima, arredondamento, tolerância).
- **UC**: número, descrição (como no PO/PC), carga horária, tipo (Competência, Projeto Integrador...), correquisito e saída intermediária. O sistema calcula dias de aula (manhã/tarde e noite) e quanto o aluno pode faltar (25%).
- **Conteúdos/competências**: partes da UC; a soma nunca pode ficar abaixo da carga da UC (alerta). Arredondamento por conteúdo ou por UC.
- **Indicadores**: por UC, com conhecimentos e correlação.
- **Importar PO/PC (JSON)**: arquivos em `public/modelos/` (modelo, exemplo do PC 316 e prompt para IA). Há prévia que não grava.
- Atualização: `sudo git -C /opt/cronograma pull && sudo /opt/cronograma/deploy/instalar.sh` (o banco é atualizado sozinho; os grupos Administrador e Coordenação ganham os novos módulos).
