#!/usr/bin/env bash
# Instalação/atualização no Ubuntu Server (Node.js >= 26.15 e MySQL já instalados).
#   cd /opt && sudo git clone https://github.com/vaamonde/cronograma
#   cd /opt/cronograma/deploy && sudo ./instalar.sh
# Para atualizar um sistema instalado: sudo /opt/cronograma/deploy/atualizar.sh
set -euo pipefail
umask 022   # o serviço precisa ler o código e as dependências
[ "$(id -u)" -eq 0 ] || { echo "Execute com sudo."; exit 1; }
DESTINO=/opt/cronograma
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
[ "$RAIZ" = "$DESTINO" ] || { echo "O repositório precisa estar em $DESTINO (está em $RAIZ)."; exit 1; }

NODE="$(command -v node || true)"
[ -n "$NODE" ] || { echo "Node.js não encontrado."; exit 1; }
NODE="$(readlink -f "$NODE")"
"$NODE" -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>26||(a===26&&b>=15)?0:1)' \
  || { echo "Node.js $("$NODE" -v) é antigo; é preciso >= 26.15."; exit 1; }
case "$NODE" in /home/*|/root/*) echo "Instale o Node para todo o sistema (não use nvm na pasta do usuário)."; exit 1;; esac
command -v npm >/dev/null || { echo "npm não encontrado."; exit 1; }

cd "$DESTINO"
source "$DESTINO/deploy/lib.sh"   # backup, permissões, serviço e teste de funcionamento
travar
id cronograma >/dev/null 2>&1 || useradd --system --home "$DESTINO" --shell /usr/sbin/nologin cronograma

# Se o banco já tem tabelas, copia antes de qualquer alteração (vale também para reinstalação e troca de servidor).
# Sem conseguir conferir ou copiar, não continua. PULAR_BACKUP=1 ignora, por sua conta e risco.
proteger_banco() {
  [ "${PULAR_BACKUP:-0}" != "1" ] || return 0
  local tabelas
  tabelas="$("$NODE" --env-file="$1" -e 'require("mysql2/promise").createConnection(require("./src/config").db).then(async (c) => { const [r] = await c.query("SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema=DATABASE()"); console.log(r[0].n); await c.end(); }).catch((e) => { if (e.code === "ER_BAD_DB_ERROR") return console.log(0); console.error(e.message); process.exit(1); })')" \
    || return 1
  [ "$tabelas" -gt 0 ] || return 0
  echo "O banco já tem dados: fazendo backup antes de alterar..."
  local rc=0
  CRONO_ENV="$1" bash "$DESTINO/deploy/backup.sh" --motivo antes-instalar || rc=$?
  [ "$rc" = 0 ] || [ "$rc" = 3 ]
}

# dependências já presentes são necessárias para conferir o banco; numa atualização o backup vem antes de trocá-las
[ -d node_modules/mysql2 ] || npm ci --omit=dev --ignore-scripts
if [ -f .env ]; then
  proteger_banco .env || { echo "Não foi possível conferir ou copiar o banco; nada foi alterado. Veja o erro acima."; exit 1; }
fi
npm ci --omit=dev --ignore-scripts

if [ -f .env ]; then
  echo "Configuração existente mantida ($DESTINO/.env)."
else
  echo; echo "Banco de dados MySQL (Enter aceita o valor entre colchetes)"
  read -rp "Endereço do servidor MySQL [localhost]: " CFG_HOST
  read -rp "Nome do banco [cronograma]: " CFG_BANCO
  read -rp "Usuário do banco [cronograma]: " CFG_USUARIO
  IFS= read -rsp "Senha do usuário [cronograma]: " CFG_SENHA; echo
  CFG_HOST="${CFG_HOST:-localhost}" CFG_BANCO="${CFG_BANCO:-cronograma}" CFG_USUARIO="${CFG_USUARIO:-cronograma}" \
  CFG_SENHA="${CFG_SENHA:-cronograma}" CFG_UPLOADS="$DESTINO/uploads" "$NODE" scripts/configurar.js .env.novo
  # só vira .env se o banco aceitar a conexão, o backup (se houver dados) e a criação das tabelas derem certo
  if ! proteger_banco .env.novo || ! "$NODE" --env-file=.env.novo scripts/init-db.js; then
    rm -f .env.novo
    echo "Não foi possível preparar o banco. Confira os dados e execute novamente."; exit 1
  fi
  mv .env.novo .env
fi
"$NODE" --env-file=.env scripts/init-db.js   # idempotente: não apaga dados

ajustar_permissoes
instalar_servico
marcar_atualizacao
systemctl restart cronograma
if ! saude 40; then
  systemctl --no-pager --lines=30 status cronograma || true
  echo "O serviço foi instalado, mas o sistema NÃO respondeu. Veja: journalctl -u cronograma -n 50"
  exit 1
fi
systemctl --no-pager --lines=8 status cronograma || true

PORTA="$(env_ler PORTA 20000)"
echo
echo "Acesse http://$(hostname -I | awk '{print $1}'):$PORTA"
echo "Usuário admin, senha admin: troque a senha logo no primeiro acesso."
echo "Libere a porta $PORTA no firewall (ex.: sudo ufw allow $PORTA/tcp), se estiver ativo."
[ "$(env_ler DB_PASSWORD cronograma)" != cronograma ] || echo "ATENÇÃO: o banco usa a senha padrão 'cronograma'. Troque no MySQL e rode: sudo $DESTINO/deploy/configurar.sh banco"
echo "Próximo passo de segurança: sudo $DESTINO/deploy/configurar.sh (backup diário, criptografia, cópia externa)."
