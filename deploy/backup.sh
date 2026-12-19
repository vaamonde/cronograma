#!/usr/bin/env bash
# Backup do banco e dos arquivos enviados (fotos, plantas, logotipos). Executar com sudo (pode ir para o cron).
#   sudo /opt/cronograma/deploy/backup.sh [pasta-de-destino]
# O instalar.sh chama este script antes de atualizar um sistema já instalado.
set -euo pipefail
umask 077   # os backups têm dados pessoais (LGPD): só o root lê
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
DIR="${1:-/var/backups/cronograma}"
DATA="$(date +%F_%H%M%S)"
mkdir -p "$DIR" "$RAIZ/uploads"
cd "$RAIZ"
[ -f .env ] || { echo "Arquivo .env não encontrado em $RAIZ."; exit 1; }
CNF="$(mktemp)"; SQL=""
trap 'rm -f "$CNF"; [ -n "$SQL" ] && [ "${OK:-0}" != 1 ] && rm -f "$SQL"' EXIT
node --env-file=.env scripts/mysql-cnf.js > "$CNF"
BANCO="$(node --env-file=.env -e "process.stdout.write(require('./src/config').db.database)")"
SQL="$DIR/banco_$DATA.sql.gz"; OK=0
mysqldump --defaults-extra-file="$CNF" --single-transaction --no-tablespaces --default-character-set=utf8mb4 "$BANCO" | gzip > "$SQL"
# confere se o arquivo é íntegro e termina como um dump completo do mysqldump
gzip -t "$SQL"
gunzip -c "$SQL" | tail -n 3 | grep -q "Dump completed" || { echo "Backup do banco incompleto: $SQL"; rm -f "$SQL"; exit 1; }
OK=1
tar -czf "$DIR/uploads_$DATA.tar.gz" -C "$RAIZ" uploads
find "$DIR" -type f \( -name 'banco_*' -o -name 'uploads_*' \) -mtime +30 -delete
echo "Backup salvo em $DIR (banco_$DATA.sql.gz e uploads_$DATA.tar.gz)"
