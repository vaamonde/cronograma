#!/usr/bin/env bash
# Backup do banco e das imagens. Executar com sudo (pode ir para o cron).
set -euo pipefail
umask 077
DIR="${1:-/var/backups/cronograma}"
DATA="$(date +%F_%H%M)"
mkdir -p "$DIR"
cd /opt/cronograma
CNF="$(mktemp)"; trap 'rm -f "$CNF"' EXIT
node --env-file=.env scripts/mysql-cnf.js > "$CNF"
BANCO="$(node --env-file=.env -e "process.stdout.write(require('./src/config').db.database)")"
mysqldump --defaults-extra-file="$CNF" --single-transaction --no-tablespaces "$BANCO" | gzip > "$DIR/banco_$DATA.sql.gz"
tar -czf "$DIR/uploads_$DATA.tar.gz" -C /opt/cronograma uploads
find "$DIR" -type f -mtime +30 -delete
echo "Backup salvo em $DIR"
