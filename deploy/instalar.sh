#!/usr/bin/env bash
# Instalação/atualização no Ubuntu Server (Node.js >= 26.15 e MySQL já instalados).
#   cd /opt && sudo git clone https://github.com/vaamonde/cronograma
#   cd /opt/cronograma/deploy && sudo ./instalar.sh
# Para atualizar: sudo git -C /opt/cronograma pull && sudo /opt/cronograma/deploy/instalar.sh
set -euo pipefail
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
id cronograma >/dev/null 2>&1 || useradd --system --home "$DESTINO" --shell /usr/sbin/nologin cronograma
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
  # só vira .env se o banco aceitar a conexão e as tabelas forem criadas
  if ! "$NODE" --env-file=.env.novo scripts/init-db.js; then
    rm -f .env.novo
    echo "Não foi possível preparar o banco. Confira os dados e execute novamente."; exit 1
  fi
  mv .env.novo .env
fi
# Atualização de sistema já instalado: faz o backup antes de mexer no banco; se falhar, não continua
if [ -f .env ] && [ "${PULAR_BACKUP:-0}" != "1" ] && "$NODE" --env-file=.env -e 'require("mysql2/promise").createConnection(require("./src/config").db).then(c=>c.query("SELECT 1 FROM funcionarios LIMIT 1").then(()=>c.end())).catch(()=>process.exit(1))' 2>/dev/null; then
  echo "Fazendo backup antes de atualizar..."
  "$DESTINO/deploy/backup.sh" || { echo "O backup falhou; a atualização foi cancelada. Corrija o problema ou use PULAR_BACKUP=1."; exit 1; }
fi
"$NODE" --env-file=.env scripts/init-db.js   # idempotente: não apaga dados

mkdir -p uploads
chown root:cronograma .env && chmod 640 .env
chown -R cronograma:cronograma uploads && chmod 750 uploads

sed "s#__NODE__#$NODE#" deploy/cronograma.service > /etc/systemd/system/cronograma.service
systemctl daemon-reload
systemctl enable cronograma
systemctl restart cronograma
sleep 2
systemctl --no-pager --lines=8 status cronograma || true

PORTA="$("$NODE" --env-file=.env -e 'process.stdout.write(String(require("./src/config").porta))')"
echo
echo "Acesse http://$(hostname -I | awk '{print $1}'):$PORTA"
echo "Usuário admin, senha admin: troque a senha logo no primeiro acesso."
echo "Libere a porta $PORTA no firewall (ex.: sudo ufw allow $PORTA/tcp), se estiver ativo."
