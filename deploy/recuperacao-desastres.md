# Backup, atualização e recuperação de desastres

Vale para a instalação com `systemd` em `/opt/cronograma`. Na instalação com Docker, use os comandos do README.

## Scripts (sempre com `sudo`, em `/opt/cronograma/deploy`)

| Script | Para que serve |
|---|---|
| `instalar.sh` | primeira instalação |
| `backup.sh` | cópia do banco, arquivos enviados, `.env` e código |
| `atualizar.sh` | backup, nova versão, dependências, banco; volta sozinho se falhar |
| `recuperar.sh` | restaura um backup |
| `resetar.sh` | apaga todos os dados e volta ao estado de instalação nova, na mesma versão |
| `configurar.sh` | muda banco, porta, pasta, fuso, recursos e permissões |

Registro de tudo o que os scripts fazem: `/var/log/cronograma-manutencao.log`.

## Preparação (faça uma vez)

```bash
cd /opt/cronograma/deploy
sudo ./configurar.sh habilitar backup-criptografado
sudo ./configurar.sh habilitar backup-diario
sudo ./configurar.sh backup copia usuario@outro-servidor:/backups/cronograma   # ou uma pasta montada (NAS)
sudo ./configurar.sh testar
```

1. Copie `/etc/cronograma/backup.chave` para um cofre de senhas ou pendrive guardado fora do servidor.
   **Sem a chave, o backup criptografado não abre.**
2. A cópia para outro servidor usa `rsync`; com SSH, o `root` precisa de uma chave SSH autorizada lá, sem senha.
   Use no destino uma conta só para isso.
3. O código não é criptografado (não contém senhas). Banco, arquivos e `.env` são.

## Metas

| Item | Com backup diário às 02:30 |
|---|---|
| Perda máxima de lançamentos | até 24 h (agende mais vezes se for muito) |
| Retenção | 30 dias, mantendo sempre os 3 últimos |

Os arquivos ficam em `/var/backups/cronograma/AAAAMMDD-HHMMSS_motivo/` e só o `root` lê.
A limpeza automática só atua nessa pasta. No destino externo nada é apagado: controle o espaço lá.

## Teste de restauração (uma vez por mês)

Backup não testado não é garantia. `verificar` confere hashes, decifra e valida sem alterar nada:

```bash
sudo ./recuperar.sh listar
sudo ./recuperar.sh verificar ultimo
```

Uma vez por semestre, faça a restauração completa em uma máquina de teste (cenário 4).

## Restauração de fábrica (ambiente de testes)

```bash
sudo ./resetar.sh                    # pede para digitar ZERAR; faz backup antes
sudo ./resetar.sh --configuracoes    # também volta porta, rede, sessão, HTTPS, consultas e fuso ao padrão
```

Apaga cadastros, lançamentos, usuários, logs de auditoria e arquivos enviados. Mantém versão, `.env` do banco,
opções de backup e backups. Não use em produção: os logs de auditoria também saem do sistema.

Cada execução guarda uma cópia `antes-zerar`, sujeita à mesma retenção dos demais backups. Para voltar a um
estado específico, use o nome exato mostrado ao final do reset (não `ultimo`, que pode ser a cópia de um sistema já zerado).
Com `--sem-backup` não há como desfazer.

## Cenários

### 1. A atualização falhou
`atualizar.sh` volta sozinho para a versão anterior. Se também a volta falhar:

```bash
sudo ./recuperar.sh listar
sudo ./recuperar.sh NOME_antes-atualizar --codigo --banco --arquivos
```

Se o `recuperar.sh` não existir mais na versão antiga, o `atualizar.sh` informa a pasta em `/tmp` com a cópia dos scripts:
`sudo CRONO_RAIZ=/opt/cronograma bash /tmp/cronograma-apoio.XXXXXX/recuperar.sh ...`

### 2. Erro de operação (exclusão ou alteração indevida)
Tudo o que foi lançado depois do backup se perde, inclusive os registros de log desse intervalo.
O estado atual é copiado antes (`antes-recuperar`), para consulta.

```bash
sudo ./recuperar.sh ultimo --banco --arquivos
```

### 3. Banco corrompido
Se a cópia de segurança do estado atual falhar, acrescente `--sem-seguranca`.
Se o MySQL não iniciar, resolva o serviço primeiro (`journalctl -u mysql`) ou aponte para outro banco com `configurar.sh banco`.

### 4. Servidor perdido ou troca de servidor
1. Instale Ubuntu, Node.js, MySQL e Git e crie o usuário e o banco (README).
2. `cd /opt && sudo git clone https://github.com/vaamonde/cronograma && sudo cronograma/deploy/instalar.sh`
3. Copie a pasta do backup para `/var/backups/cronograma/` e a chave para `/etc/cronograma/backup.chave` (permissão 600).
4. `sudo /opt/cronograma/deploy/recuperar.sh NOME --banco --arquivos`
5. `sudo /opt/cronograma/deploy/configurar.sh testar` e refaça a preparação (agendamento e cópia externa).

Não use `--env` em um servidor novo, a menos que endereço, senha e pastas sejam os mesmos.

### 5. Suspeita de invasão
1. **Isole o servidor** da rede. Não apague nada: discos e logs são evidência.
2. Avise o responsável de TI e o encarregado de dados. O sistema guarda dados pessoais e a LGPD prevê comunicação de incidentes.
3. Monte um **servidor novo** (cenário 4), com o código baixado de novo do GitHub. Não use `--codigo` nem `--env`.
4. Restaure um backup **anterior** à suspeita, de preferência da cópia externa.
5. Troque as senhas do MySQL, do Linux, das chaves SSH, do GitHub e de todos os usuários do sistema
   (admin: `cd /opt/cronograma && sudo npm run admin:senha -- admin`). Gere uma chave de backup nova.
6. Antes de religar, confira usuários e grupos com acesso total e a tela de Logs.

O `SHA256SUMS` detecta corrompimento, mas quem tiver acesso de `root` pode refazê-lo. Por isso a cópia externa deve ficar
onde o servidor do sistema **não consiga apagar** (NAS com versões, *snapshot* ou coleta feita pelo outro lado).
