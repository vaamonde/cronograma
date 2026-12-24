#!/usr/bin/env bash
# Restaura um backup (falha na atualização, erro de operação, banco corrompido, invasão, troca de servidor).
#   sudo /opt/cronograma/deploy/recuperar.sh listar
#   sudo /opt/cronograma/deploy/recuperar.sh verificar <backup|ultimo>
#   sudo /opt/cronograma/deploy/recuperar.sh <backup|ultimo> [partes] [--sim]
# Partes: --banco  --arquivos  --codigo  --env  --tudo     (sem indicar: --banco --arquivos)
# <backup> = pasta AAAAMMDD-HHMMSS_motivo, ou um arquivo antigo banco_AAAA-MM-DD_HHMMSS.sql.gz
# --sem-seguranca: não copia o estado atual antes (só se o banco atual estiver ilegível)
# Arquivos e código substituídos não são apagados: vão para /var/backups/cronograma/substituidos/
# Chave de outro servidor: sudo CRONO_CHAVE=/caminho/chave /opt/cronograma/deploy/recuperar.sh ...
set -euo pipefail

main() {
  source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
  umask 022
  local ALVO="" ACAO=restaurar BANCO_=0 ARQUIVOS=0 CODIGO=0 ENVF=0 SEGURANCA=1
  SIM=0
  while [ $# -gt 0 ]; do
    case "$1" in
      listar|verificar) ACAO="$1" ;;
      --banco) BANCO_=1 ;; --arquivos) ARQUIVOS=1 ;; --codigo) CODIGO=1 ;; --env) ENVF=1 ;;
      --tudo) BANCO_=1 ARQUIVOS=1 CODIGO=1 ENVF=1 ;;
      --sim) SIM=1 ;; --sem-seguranca) SEGURANCA=0 ;;
      -h|--help) sed -n '2,11p' "${BASH_SOURCE[0]}"; exit 0 ;;
      -*) erro "Opção desconhecida: $1" ;;
      *) ALVO="$1" ;;
    esac
    shift
  done
  exigir_root; achar_node

  if [ "$ACAO" = listar ]; then listar; return 0; fi
  [ -n "$ALVO" ] || { listar; erro "Informe qual backup (ou 'ultimo')."; }
  if [ "$BANCO_$ARQUIVOS$CODIGO$ENVF" = 0000 ]; then BANCO_=1 ARQUIVOS=1; fi

  if [ "$ALVO" = ultimo ]; then
    ALVO="$(find "$BASE_BACKUP" -mindepth 1 -maxdepth 1 -type d -name '[0-9]*_*' ! -name '*.parcial' ! -name '*_antes-recuperar' 2>/dev/null | sort | tail -n 1)"
    [ -n "$ALVO" ] || erro "Nenhum backup em $BASE_BACKUP."
  elif [ ! -e "$ALVO" ]; then ALVO="$BASE_BACKUP/$ALVO"; fi
  [ -e "$ALVO" ] || erro "Backup não encontrado: $ALVO"
  ALVO="$(realpath "$ALVO")"

  travar
  TRAB="$(mktemp -d /tmp/cronograma-recuperar.XXXXXX)"; PAROU=0
  trap 'fim_recuperacao $?' EXIT
  trap 'exit 130' INT TERM HUP
  preparar "$ALVO"
  info "Backup verificado: $ALVO"
  [ ! -f "$TRAB/manifesto.txt" ] || sed 's/^/    /' "$TRAB/manifesto.txt"
  [ "$ACAO" != verificar ] || { info "Arquivos íntegros."; return 0; }

  [ "$ENVF" = 0 ] || [ -f "$TRAB/config.env" ] || erro "Este backup não tem o .env."
  [ "$CODIGO" = 0 ] || [ -f "$TRAB/codigo.tar.gz" ] || erro "Este backup não tem o código."
  echo "Serão SUBSTITUÍDOS:$([ $BANCO_ = 1 ] && echo ' banco')$([ $ARQUIVOS = 1 ] && echo ' arquivos')$([ $CODIGO = 1 ] && echo ' código')$([ $ENVF = 1 ] && echo ' .env')"
  confirmar "Tudo o que foi lançado depois deste backup sai do sistema. Continuar?" || erro "Recuperação cancelada."

  PAROU=1; parar_servico
  GUARDADO="$BASE_BACKUP/substituidos/$(date +%Y%m%d-%H%M%S)"

  if [ "$SEGURANCA" = 1 ] && [ -f "$ARQ_ENV" ]; then
    info "Guardando o estado atual antes de restaurar..."
    local rc=0
    CRONO_SEM_RETENCAO=1 bash "$FERRAMENTAS/backup.sh" --motivo antes-recuperar || rc=$?
    [ "$rc" = 0 ] || [ "$rc" = 3 ] || erro "Não consegui copiar o estado atual. Se o banco estiver corrompido, repita com --sem-seguranca."
  fi

  if [ "$ENVF" = 1 ]; then
    info "Restaurando o .env..."
    install -m 640 "$TRAB/config.env" "$RAIZ/.env"
  fi
  [ -f "$ARQ_ENV" ] || erro "Não há .env. Use --env ou crie com deploy/configurar.sh banco."

  if [ "$CODIGO" = 1 ]; then restaurar_codigo; fi
  cd "$RAIZ"
  if [ "$CODIGO" = 1 ] || [ ! -d node_modules ]; then
    info "Instalando dependências..."
    npm ci --omit=dev --ignore-scripts --no-fund --no-audit
  fi

  if [ "$BANCO_" = 1 ]; then restaurar_banco; fi
  if [ "$ARQUIVOS" = 1 ]; then restaurar_arquivos; fi
  info "Conferindo as tabelas..."
  "$NODE" --env-file="$ARQ_ENV" scripts/init-db.js
  # sessões abertas no momento do backup não voltam a valer
  criar_cnf; sql -e "DELETE FROM sessoes" "$BANCO"
  ajustar_permissoes
  instalar_servico
  info "Iniciando o serviço..."
  systemctl restart cronograma
  saude 60 || erro "Restaurado, mas o sistema não respondeu. Veja: journalctl -u cronograma -n 50"
  PAROU=0
  info "Recuperação concluída. Todos os usuários precisam entrar novamente."
  [ ! -d "$GUARDADO" ] || info "O que foi substituído está em $GUARDADO (apague depois de conferir)."
}

listar() {
  local d
  [ -d "$BASE_BACKUP" ] || { echo "Sem backups em $BASE_BACKUP."; return 0; }
  printf '%-40s %-8s %-8s %s\n' BACKUP VERSAO TAMANHO CIFRADO
  find "$BASE_BACKUP" -mindepth 1 -maxdepth 1 -type d -name '[0-9]*_*' ! -name '*.parcial' | sort | while IFS= read -r d; do
    printf '%-40s %-8s %-8s %s\n' "$(basename "$d")" "$(sed -n 's/^versao=//p' "$d/manifesto.txt" 2>/dev/null)" \
      "$(du -sh "$d" | cut -f1)" "$(sed -n 's/^cifrado=//p' "$d/manifesto.txt" 2>/dev/null)"
  done
  find "$BASE_BACKUP" -maxdepth 1 -type f -name 'banco_*.sql.gz' -printf '%f   (formato antigo)\n' | sort
}

# Copia para a área de trabalho, confere os hashes, decifra e valida o conteúdo antes de tocar no sistema
preparar() {
  local alvo="$1" chave f
  if [ -d "$alvo" ]; then
    [ -f "$alvo/SHA256SUMS" ] || erro "Backup sem SHA256SUMS."
    (cd "$alvo" && sha256sum --quiet --strict -c SHA256SUMS) || erro "Backup corrompido ou alterado."
    cp "$alvo"/* "$TRAB/"
    chave="${CRONO_CHAVE:-$ARQ_CHAVE}"
    for f in "$TRAB"/*.gpg; do
      [ -e "$f" ] || break
      [ -s "$chave" ] || erro "Backup criptografado e a chave não foi encontrada (CRONO_CHAVE=/caminho)."
      gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$chave" -o "${f%.gpg}" --decrypt "$f" || erro "Chave errada ou arquivo danificado."
    done
  else
    [[ "$(basename "$alvo")" =~ ^banco_(.+)\.sql\.gz$ ]] || erro "Arquivo de backup não reconhecido."
    cp "$alvo" "$TRAB/banco.sql.gz"
    f="$(dirname "$alvo")/uploads_${BASH_REMATCH[1]}.tar.gz"
    if [ -f "$f" ]; then cp "$f" "$TRAB/uploads.tar.gz"; echo antigo > "$TRAB/formato-antigo"; fi
  fi
  [ -f "$TRAB/banco.sql.gz" ] || erro "Backup sem o banco."
  { gzip -t "$TRAB/banco.sql.gz" && gunzip -c "$TRAB/banco.sql.gz" | tail -n 3 | grep -q "Dump completed"; } || erro "Dump do banco incompleto."
  if [ -f "$TRAB/uploads.tar.gz" ]; then validar_tar "$TRAB/uploads.tar.gz"; fi
  if [ -f "$TRAB/codigo.tar.gz" ]; then validar_tar "$TRAB/codigo.tar.gz"; fi
}

# Recusa pacotes com caminho absoluto, "..", links ou arquivos especiais
validar_tar() {
  local nomes tipos
  nomes="$(tar -tzf "$1")" || erro "Pacote danificado: $(basename "$1")"
  tipos="$(tar -tvzf "$1" | cut -c1 | sort -u | tr -d '\n')"
  if grep -qE '(^/|(^|/)\.\.(/|$))' <<<"$nomes"; then erro "Pacote com caminho suspeito: $(basename "$1")"; fi
  [[ "$tipos" =~ ^[-d]*$ ]] || erro "Pacote com links ou arquivos especiais: $(basename "$1")"
}

restaurar_codigo() {
  local commit p
  commit="$(sed -n 's/^commit=//p' "$TRAB/manifesto.txt")"
  g() { git -c safe.directory="$RAIZ" -C "$RAIZ" "$@"; }
  if [[ "$commit" =~ ^[0-9a-f]{40}$ ]] && [ -d "$RAIZ/.git" ] && g cat-file -e "$commit^{commit}" 2>/dev/null; then
    info "Voltando o código para o commit ${commit:0:7}..."
    g reset --hard --quiet "$commit"
  else
    info "Restaurando o código a partir do pacote do backup..."
    install -d -m 700 "$GUARDADO/codigo"
    for p in src public scripts db; do
      if [ -e "$RAIZ/$p" ]; then mv "$RAIZ/$p" "$GUARDADO/codigo/"; fi
    done
    tar -xzf "$TRAB/codigo.tar.gz" -C "$RAIZ" --no-same-owner
  fi
}

restaurar_banco() {
  command -v mysql >/dev/null || erro "Cliente mysql não encontrado (apt install mysql-client)."
  criar_cnf
  info "Restaurando o banco '$BANCO'..."
  # apaga todas as tabelas, inclusive as criadas depois do backup, e carrega o dump
  {
    echo "SET FOREIGN_KEY_CHECKS=0;"
    sql -e "SELECT CONCAT('DROP ', IF(table_type='VIEW','VIEW','TABLE'), ' \`', REPLACE(table_name,'\`','\`\`'), '\`;') FROM information_schema.tables WHERE table_schema=DATABASE()" "$BANCO"
  } | sql "$BANCO"
  # --binary-mode impede que comandos do cliente (ex.: \!) dentro do arquivo sejam executados
  gunzip -c "$TRAB/banco.sql.gz" | mysql --defaults-extra-file="$CNF" --binary-mode --default-character-set=utf8mb4 "$BANCO" \
    || erro "Falha ao carregar o banco. O estado anterior está no backup *_antes-recuperar."
}

restaurar_arquivos() {
  [ -f "$TRAB/uploads.tar.gz" ] || { aviso "Backup sem arquivos enviados; os atuais foram mantidos."; return 0; }
  local up antigo=()
  up="$(pasta_uploads)"; validar_pasta_uploads "$up"
  info "Restaurando os arquivos em $up..."
  mkdir -p "$up" "$TRAB/arquivos"
  [ ! -f "$TRAB/formato-antigo" ] || antigo=(--strip-components=1)
  tar -xzf "$TRAB/uploads.tar.gz" -C "$TRAB/arquivos" --no-same-owner "${antigo[@]}"
  install -d -m 700 "$GUARDADO/uploads"
  find "$up" -mindepth 1 -maxdepth 1 -exec mv -t "$GUARDADO/uploads" -- {} +
  cp -a "$TRAB/arquivos/." "$up/"
}

fim_recuperacao() {
  local rc=$1
  trap - EXIT
  apagar_cnf
  rm -rf -- "/tmp/cronograma-recuperar.${TRAB##*.}"
  [ "$rc" = 0 ] || [ "$PAROU" = 0 ] || aviso "O serviço ficou PARADO para não usar dados pela metade. Corrija e repita, ou: systemctl start cronograma"
  exit "$rc"
}

main "$@"; exit
