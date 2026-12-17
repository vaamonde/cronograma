#!/usr/bin/env bash
# Instalação no Ubuntu Server. Requer Node.js >= 26.15 e um MySQL já instalado.
# Executar na pasta do projeto: sudo ./deploy/instalar.sh
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Execute com sudo."; exit 1; }
ORIGEM="$(cd "$(dirname "$0")/.." && pwd)"
DESTINO=/opt/cronograma
[ "$ORIGEM" != "$DESTINO" ] || { echo "Execute a partir da pasta descompactada, não de $DESTINO."; exit 1; }

NODE="$(command -v node || true)"
[ -n "$NODE" ] || { echo "Node.js não encontrado."; exit 1; }
"$NODE" -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>26||(a===26&&b>=15)?0:1)' \
  || { echo "Node.js $($NODE -v) é antigo; é preciso >= 26.15."; exit 1; }
case "$NODE" in /home/*|/root/*) echo "Instale o Node para todo o sistema (não use nvm na pasta do usuário)."; exit 1;; esac

id cronograma >/dev/null 2>&1 || useradd --system --home "$DESTINO" --shell /usr/sbin/nologin cronograma
mkdir -p "$DESTINO"
cp -r "$ORIGEM"/{package.json,package-lock.json,README.md,.env.example,src,public,db,scripts,deploy,test} "$DESTINO"/
cd "$DESTINO"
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
  # só vira .env se o banco aceitar a conexão
  if ! "$NODE" --env-file=.env.novo scripts/init-db.js; then
    rm -f .env.novo
    echo "Não foi possível preparar o banco. Confira os dados e execute novamente."; exit 1
  fi
  mv .env.novo .env
fi
"$NODE" --env-file=.env scripts/init-db.js

mkdir -p uploads
chown -R root:root "$DESTINO"
chown root:cronograma .env && chmod 640 .env
chown -R cronograma:cronograma uploads && chmod 750 uploads

sed "s#__NODE__#$NODE#" deploy/cronograma.service > /etc/systemd/system/cronograma.service
systemctl daemon-reload
systemctl enable cronograma
systemctl restart cronograma
sleep 2
systemctl --no-pager --lines=5 status cronograma
echo
echo "Acesse AGORA http://$(hostname -I | awk '{print $1}'):3000"
echo "Usuário admin, senha admin. Troque a senha imediatamente."
