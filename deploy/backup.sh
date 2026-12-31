#!/usr/bin/env bash
# Backup completo: banco, arquivos enviados, configuração (.env) e código da versão em uso.
#   sudo /opt/cronograma/deploy/backup.sh [pasta-de-destino] [--motivo texto]
# Cada execução cria uma pasta AAAAMMDD-HHMMSS_motivo com SHA256SUMS.
# Retenção, criptografia, cópia externa e agendamento: deploy/configurar.sh
# A limpeza de backups antigos só acontece na pasta padrão /var/backups/cronograma.
# Saída: 0 = ok; 3 = backup local ok, mas a cópia externa falhou; outro = falhou.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
umask 077   # os backups têm dados pessoais (LGPD): só o root lê

MOTIVO=manual; DIR=""
while [ $# -gt 0 ]; do
  case "$1" in
    --motivo) MOTIVO="${2:?informe o motivo}"; shift 2 ;;
    -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
    -*) erro "Opção desconhecida: $1" ;;
    *) DIR="$1"; shift ;;
  esac
done
exigir_root; travar; achar_node
[[ "$MOTIVO" =~ ^[a-z0-9-]+$ ]] || erro "Motivo: use letras minúsculas, números e hífen."
[ -f "$ARQ_ENV" ] || erro "Arquivo .env não encontrado em $ARQ_ENV."
DIR="$(realpath -m "${DIR:-$BASE_BACKUP}")"   # caminho relativo vale a partir de onde você está
UPLOADS="$(pasta_uploads)"
case "$DIR/" in "$RAIZ"/*) erro "O backup não pode ficar dentro da pasta do sistema ($RAIZ)." ;; esac
case "$DIR/" in "$UPLOADS"/*) erro "O backup não pode ficar dentro da pasta de arquivos enviados." ;; esac

CIFRAR="$(conf_ler CIFRAR nao)"
if [ "$CIFRAR" = sim ]; then
  [ -s "$ARQ_CHAVE" ] || erro "Criptografia ligada, mas a chave $ARQ_CHAVE não existe."
  command -v gpg >/dev/null || erro "gpg não instalado (apt install gnupg)."
fi
command -v mysqldump >/dev/null || erro "mysqldump não encontrado (apt install mysql-client)."

# grava a entrada padrão no arquivo, cifrando antes quando a criptografia está ligada
gravar() {
  if [ "$CIFRAR" = sim ]; then
    gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$ARQ_CHAVE" --symmetric --cipher-algo AES256 -o "$1.gpg"
  else cat > "$1"; fi
}
ler() {
  if [ "$CIFRAR" = sim ]; then
    gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$ARQ_CHAVE" --decrypt "$1.gpg"
  else cat "$1"; fi
}

mkdir -p "$DIR"
NOME="$(date +%Y%m%d-%H%M%S)_$MOTIVO"
while [ -e "$DIR/$NOME" ] || [ -e "$DIR/$NOME.parcial" ]; do sleep 1; NOME="$(date +%Y%m%d-%H%M%S)_$MOTIVO"; done
TMP="$DIR/$NOME.parcial"
fim_backup() {
  apagar_cnf
  if [ -d "$TMP" ]; then
    if [ "$DIR" = "$BASE_BACKUP" ]; then rm -rf -- "/var/backups/cronograma/${NOME:?}.parcial"
    else aviso "Sobrou um backup incompleto em $TMP; apague quando quiser."; fi
  fi
}
trap fim_backup EXIT
mkdir "$TMP"
[ "$DIR" != "$BASE_BACKUP" ] || chmod 700 "$DIR"

criar_cnf
info "Copiando o banco '$BANCO'..."
mysqldump --defaults-extra-file="$CNF" --single-transaction --no-tablespaces --set-gtid-purged=OFF \
  --hex-blob --default-character-set=utf8mb4 "$BANCO" | gzip | gravar "$TMP/banco.sql.gz"
# relê o que foi gravado: íntegro, decifrável e terminado como um dump completo
ler "$TMP/banco.sql.gz" | gunzip -c | tail -n 3 | grep -q "Dump completed" || erro "Backup do banco incompleto."

info "Copiando os arquivos enviados ($UPLOADS)..."
ORIGEM=(.)
[ -d "$UPLOADS" ] || { aviso "A pasta $UPLOADS não existe."; ORIGEM=(-T /dev/null); }
set +e
tar -czf - -C "$([ -d "$UPLOADS" ] && echo "$UPLOADS" || echo /)" "${ORIGEM[@]}" | gravar "$TMP/uploads.tar.gz"
ST=("${PIPESTATUS[@]}")
set -e
[ "${ST[0]}" -le 1 ] && [ "${ST[1]}" -eq 0 ] || erro "Falha ao compactar os arquivos enviados."
[ "${ST[0]}" -eq 0 ] || aviso "Algum arquivo mudou durante a cópia; ele entra no próximo backup."
ler "$TMP/uploads.tar.gz" | tar -tz >/dev/null

gravar "$TMP/config.env" < "$ARQ_ENV"
EXCLUIR=(--exclude=./node_modules --exclude='./.env*' --exclude=./.chave-segredos --exclude=./uploads --exclude=./.git)
case "$UPLOADS/" in "$RAIZ"/*) EXCLUIR+=(--exclude="./${UPLOADS#"$RAIZ"/}") ;; esac
tar -czf "$TMP/codigo.tar.gz" "${EXCLUIR[@]}" -C "$RAIZ" .

{
  echo "data=$(date --iso-8601=seconds)"
  echo "motivo=$MOTIVO"
  echo "servidor=$(hostname)"
  echo "versao=$("$NODE" -p 'require(process.argv[1]).version' "$RAIZ/package.json")"
  echo "commit=$(git -c safe.directory="$RAIZ" -C "$RAIZ" rev-parse HEAD 2>/dev/null || echo desconhecido)"
  echo "node=$("$NODE" -v)"
  echo "banco=$BANCO"
  echo "tabelas=$(sql -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE()" "$BANCO")"
  echo "cifrado=$CIFRAR"
} > "$TMP/manifesto.txt"
SOMAS="$(cd "$TMP" && sha256sum -- *)"
printf '%s\n' "$SOMAS" > "$TMP/SHA256SUMS"
mv "$TMP" "$DIR/$NOME"
info "Backup salvo em $DIR/$NOME"
[ -z "${CRONO_SAIDA:-}" ] || echo "$DIR/$NOME" > "$CRONO_SAIDA"

# Retenção: só na pasta padrão, só depois de um backup bom, e os 3 mais recentes nunca são apagados
DIAS="$(conf_ler RETENCAO_DIAS 30)"
if [ "$DIR" = "$BASE_BACKUP" ] && [ "${CRONO_SEM_RETENCAO:-0}" != 1 ] && [[ "$DIAS" =~ ^[0-9]+$ ]] && [ "$DIAS" -gt 0 ]; then
  find /var/backups/cronograma -mindepth 1 -maxdepth 1 -type d -regextype posix-extended -regex '.*/[0-9]{8}-[0-9]{6}_[a-z0-9-]+' | sort | head -n -3 |
    while IFS= read -r antigo; do
      if [ -n "$(find "$antigo" -maxdepth 0 -mtime +"$DIAS")" ]; then rm -rf -- "/var/backups/cronograma/$(basename "${antigo:?}")"; fi
    done
  # arquivos soltos do formato antigo (até a versão 2.1.0)
  find /var/backups/cronograma -maxdepth 1 -type f \( -name 'banco_*.sql.gz' -o -name 'uploads_*.tar.gz' \) -mtime +"$DIAS" -delete
fi

DESTINO_EXTERNO="$(conf_ler COPIA_PARA)"
if [ -n "$DESTINO_EXTERNO" ]; then
  info "Copiando para $DESTINO_EXTERNO..."
  if ! { command -v rsync >/dev/null && rsync -a -- "$DIR/$NOME" "$DESTINO_EXTERNO/"; }; then
    aviso "A cópia externa falhou (o backup local está salvo). Confira o destino e se o rsync está instalado."
    exit 3
  fi
fi
