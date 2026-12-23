#!/bin/sh
# Espera o MySQL aceitar conexões, cria/atualiza as tabelas (idempotente: não apaga dados) e inicia o sistema.
set -e
TENTATIVAS=${DB_ESPERA_TENTATIVAS:-40}
n=0
until node scripts/init-db.js; do
  n=$((n + 1))
  if [ "$n" -ge "$TENTATIVAS" ]; then
    echo "O banco de dados não ficou disponível. Confira DB_HOST, DB_USER, DB_PASSWORD e DB_NAME." >&2
    exit 1
  fi
  echo "Aguardando o MySQL ($n/$TENTATIVAS)..."
  sleep 3
done
exec "$@"
