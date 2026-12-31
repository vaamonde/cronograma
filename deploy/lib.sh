#!/usr/bin/env bash
# shellcheck disable=SC2034  # variáveis usadas pelos scripts que carregam este arquivo
# Funções comuns dos scripts de manutenção (backup, atualizar, recuperar, configurar).
# Não executar diretamente: é carregado com "source".

# CRONO_RAIZ permite rodar uma cópia dos scripts de fora do projeto (usado na volta automática de versão)
RAIZ="${CRONO_RAIZ:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)}"
export CRONO_RAIZ="$RAIZ"
FERRAMENTAS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
ARQ_ENV="${CRONO_ENV:-$RAIZ/.env}"
# Pasta fixa dos backups. A limpeza automática só acontece dentro dela.
BASE_BACKUP=/var/backups/cronograma
ARQ_BACKUP_CONF=/etc/cronograma/backup.conf
ARQ_CHAVE=/etc/cronograma/backup.chave
UNIT=/etc/systemd/system/cronograma.service
DROPIN=/etc/systemd/system/cronograma.service.d/10-ambiente.conf
REGISTRO=/var/log/cronograma-manutencao.log
CNF=""

info()  { echo "• $*"; registrar "$*"; }
aviso() { echo "AVISO: $*" >&2; registrar "AVISO: $*"; }
erro()  { echo "ERRO: $*" >&2; registrar "ERRO: $*"; exit 1; }
registrar() {
  [ "$(id -u)" -eq 0 ] || return 0
  [ -e "$REGISTRO" ] || install -m 600 /dev/null "$REGISTRO" 2>/dev/null || return 0
  printf '%s %s: %s\n' "$(date '+%F %T')" "$(basename "$0")" "$*" >> "$REGISTRO" 2>/dev/null || true
}

# Grava a data e a hora desta instalação/atualização (o login mostra "atualizado em dd/mm/aaaa hh:mm")
marcar_atualizacao() {
  date '+%Y-%m-%dT%H:%M:%S%z' > "$RAIZ/.atualizado-em" 2>/dev/null && chmod 644 "$RAIZ/.atualizado-em" 2>/dev/null || true
}

exigir_root() { [ "$(id -u)" -eq 0 ] || { echo "Execute com sudo."; exit 1; }; }

# Impede duas manutenções ao mesmo tempo (os scripts chamados por outro herdam a trava)
travar() {
  [ "${CRONO_TRAVADO:-0}" = 1 ] && return 0
  exec 9>/run/lock/cronograma-manutencao.lock
  flock -n 9 || erro "Já existe uma manutenção em andamento (backup, atualização ou recuperação)."
  export CRONO_TRAVADO=1
}

# SIM=1 (opção --sim) dispensa perguntas; sem terminal e sem --sim, a resposta é não
confirmar() {
  [ "${SIM:-0}" = 1 ] && return 0
  [ -t 0 ] || return 1
  local r; read -rp "$1 [s/N]: " r; [[ "$r" =~ ^[sS]$ ]]
}

achar_node() {
  NODE="$(command -v node || true)"
  [ -n "$NODE" ] || erro "Node.js não encontrado."
  NODE="$(readlink -f "$NODE")"
}

# Confere o Node instalado contra o "engines" de um package.json (lido pela entrada padrão)
node_atende() {
  "$NODE" -e '
    const pkg = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const min = String(pkg.engines?.node || ">=0").replace(/[^0-9.]/g, "").split(".").map(Number);
    const tem = process.versions.node.split(".").map(Number);
    for (let i = 0; i < 3; i++) { const a = tem[i] || 0, b = min[i] || 0; if (a !== b) process.exit(a > b ? 0 : 1); }
  '
}

# Lê uma chave do .env com o mesmo interpretador que o Node usa: env_ler CHAVE [padrão]
env_ler() {
  "$NODE" -e '
    const fs = require("fs"), { parseEnv } = require("util");
    const [arq, chave, padrao] = process.argv.slice(1);
    const v = fs.existsSync(arq) ? parseEnv(fs.readFileSync(arq, "utf8"))[chave] : undefined;
    process.stdout.write(v === undefined || v === "" ? padrao : v);
  ' "$ARQ_ENV" "$1" "${2:-}"
}

pasta_uploads() {
  local u; u="$(env_ler UPLOAD_DIR "$RAIZ/uploads")"
  case "$u" in /*) ;; *) u="$RAIZ/$u" ;; esac
  realpath -m "$u"
}

# A pasta de uploads nunca pode ser do sistema (a restauração substitui o conteúdo dela)
validar_pasta_uploads() {
  case "$1" in
    /|/etc|/etc/*|/usr|/usr/*|/bin|/boot|/boot/*|/dev|/dev/*|/proc|/proc/*|/sys|/sys/*|/root|/root/*|/home|/home/*|/tmp|/srv|/mnt|/media|/var|/var/lib|/var/log|/var/log/*|/var/www|/var/backups|/var/backups/*|/opt|"$RAIZ"|"$RAIZ"/src*|"$RAIZ"/public*|"$RAIZ"/deploy*|"$RAIZ"/scripts*|"$RAIZ"/db*|"$RAIZ"/node_modules*|"$RAIZ"/.git*)
      erro "UPLOAD_DIR inseguro: $1" ;;
  esac
}

# Lê chave=valor do backup.conf sem executar o arquivo
conf_ler() {
  local v=""
  [ -f "$ARQ_BACKUP_CONF" ] && v="$(sed -n "s/^$1=//p" "$ARQ_BACKUP_CONF" | tail -n 1)"
  printf '%s' "${v:-${2:-}}"
}

# Credenciais temporárias para mysql/mysqldump (a senha nunca vai na linha de comando)
criar_cnf() {
  apagar_cnf
  CNF="$(mktemp /tmp/cronograma-cnf.XXXXXX)"
  (cd "$RAIZ" && "$NODE" --env-file="$ARQ_ENV" scripts/mysql-cnf.js) > "$CNF"
  BANCO="$(env_ler DB_NAME cronograma)"
}
apagar_cnf() {
  if [ -n "$CNF" ]; then rm -f -- "/tmp/cronograma-cnf.${CNF##*.}"; CNF=""; fi
}
sql() { mysql --defaults-extra-file="$CNF" --batch --skip-column-names "$@"; }

# Remove todas as tabelas e visões do banco configurado (chame criar_cnf antes)
apagar_tabelas() {
  {
    echo "SET FOREIGN_KEY_CHECKS=0;"
    sql -e "SELECT CONCAT('DROP ', IF(table_type='VIEW','VIEW','TABLE'), ' \`', REPLACE(table_name,'\`','\`\`'), '\`;') FROM information_schema.tables WHERE table_schema=DATABASE()" "$BANCO"
  } | sql "$BANCO"
}

servico_existe() { [ -f "$UNIT" ]; }
parar_servico()  { if servico_existe; then systemctl stop cronograma; fi; }

# Espera o sistema responder em /api/publico/saude (banco incluído). saude [segundos]
saude() {
  local porta host fim
  porta="$(env_ler PORTA 20000)"; host="$(env_ler HOST 0.0.0.0)"
  case "$host" in 0.0.0.0|::) host=127.0.0.1 ;; esac
  case "$host" in *:*) host="[$host]" ;; esac
  fim=$((SECONDS + ${1:-30}))
  while :; do
    "$NODE" -e 'fetch(process.argv[1], { signal: AbortSignal.timeout(3000) }).then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))' \
      "http://$host:$porta/api/publico/saude" && return 0
    [ "$SECONDS" -lt "$fim" ] || return 1
    sleep 2
  done
}

# Chave que cifra a senha do SMTP. O serviço não grava na pasta do código, então ela precisa estar no .env
# (que entra cifrado no backup). Se já existir um .chave-segredos, o conteúdo é aproveitado e nada muda.
garantir_chave_segredos() {
  [ -f "$ARQ_ENV" ] && [ -z "$(env_ler CHAVE_SEGREDOS)" ] || return 0
  local chave=""
  [ ! -s "$RAIZ/.chave-segredos" ] || chave="$(tr -d '[:space:]' < "$RAIZ/.chave-segredos")"
  [ "${#chave}" -ge 32 ] || chave="$("$NODE" -p 'require("crypto").randomBytes(32).toString("hex")')"
  [ -z "$(tail -c 1 "$ARQ_ENV")" ] || echo >> "$ARQ_ENV"
  printf 'CHAVE_SEGREDOS=%s\n' "$chave" >> "$ARQ_ENV"
}

# Código pertence ao root (o serviço só lê); .env legível pelo serviço; uploads gravável por ele
ajustar_permissoes() {
  local up; up="$(pasta_uploads)"; validar_pasta_uploads "$up"
  id cronograma >/dev/null 2>&1 || useradd --system --home /opt/cronograma --shell /usr/sbin/nologin cronograma
  mkdir -p "$up"
  garantir_chave_segredos
  find "$RAIZ" -path "$up" -prune -o -exec chown -h root:root {} +
  find "$RAIZ" \( -path "$up" -o -path "$RAIZ/.env*" -o -path "$RAIZ/.git" \) -prune -o ! -type l -exec chmod u=rwX,go=rX {} +
  if [ -f "$RAIZ/.env" ]; then chown root:cronograma "$RAIZ/.env"; chmod 640 "$RAIZ/.env"; fi
  if [ -f "$RAIZ/.chave-segredos" ]; then chown root:cronograma "$RAIZ/.chave-segredos"; chmod 640 "$RAIZ/.chave-segredos"; fi
  chown -R cronograma:cronograma "$up"; chmod 750 "$up"
}

# Grava a unidade do systemd (com o Node atual) e o complemento com o que depende do .env
instalar_servico() {
  local up tz; up="$(pasta_uploads)"; tz="$(env_ler TZ)"
  case "$NODE" in /home/*|/root/*) erro "Instale o Node para todo o sistema (não use nvm em pasta de usuário)." ;; esac
  sed "s#__NODE__#$NODE#" "$RAIZ/deploy/cronograma.service" > "$UNIT"
  chmod 644 "$UNIT"
  mkdir -p "$(dirname "$DROPIN")"
  {
    echo "# Gerado pelos scripts de deploy a partir do .env - não editar"
    echo "[Service]"
    echo "ReadWritePaths=\"$up\""
    [ -z "$tz" ] || echo "Environment=TZ=$tz"
    [ "$(env_ler PORTA 20000)" -ge 1024 ] || echo "AmbientCapabilities=CAP_NET_BIND_SERVICE"
  } > "$DROPIN"
  chmod 644 "$DROPIN"
  systemctl daemon-reload
  systemctl enable cronograma >/dev/null
}
