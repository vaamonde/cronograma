#!/usr/bin/env bash
# Reconfigura o ambiente sem editar o .env à mão. Sem argumentos abre o menu.
#   sudo /opt/cronograma/deploy/configurar.sh mostrar                  # valores atuais e padrões
#   sudo ... configurar.sh definir CHAVE VALOR                         # ex.: definir PORTA 8080
#   sudo ... configurar.sh padrao CHAVE | --tudo                       # volta ao padrão (--tudo não mexe em banco nem pasta)
#   sudo ... configurar.sh banco                                       # outro servidor/banco/usuário/senha
#   sudo ... configurar.sh recursos                                    # o que está ligado
#   sudo ... configurar.sh habilitar|desabilitar RECURSO
#        RECURSO: consultas-externas https acesso-rede backup-diario backup-criptografado reforco-seguranca
#   sudo ... configurar.sh backup retencao DIAS | hora HH:MM | copia DESTINO|nao
#   sudo ... configurar.sh servico        # depois de trocar de Node.js ou de servidor
#   sudo ... configurar.sh permissoes     # corrige donos e permissões
#   sudo ... configurar.sh testar         # diagnóstico do ambiente
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
umask 022
CRON=/etc/cron.d/cronograma-backup
REFORCO=/etc/systemd/system/cronograma.service.d/20-reforco.conf
SIM=0; [ "${1:-}" != --sim ] || { SIM=1; shift; }

env_js() { "$NODE" "$FERRAMENTAS/env.js" "$ARQ_ENV" "$1" "$RAIZ" "${2:-}"; }

guardar_env() {
  ANTERIOR=""
  [ -f "$ARQ_ENV" ] || return 0
  install -d -m 700 "$BASE_BACKUP" "$BASE_BACKUP/config"
  ANTERIOR="$BASE_BACKUP/config/env.$(date +%Y%m%d-%H%M%S.%N)"
  install -m 600 "$ARQ_ENV" "$ANTERIOR"
}

# Aplica o .env atual ao serviço e confere; se o sistema não subir, volta ao anterior
aplicar() {
  ajustar_permissoes
  instalar_servico
  systemctl restart cronograma
  if saude 40; then info "Configuração aplicada; sistema no ar."; return 0; fi
  [ -n "${ANTERIOR:-}" ] || erro "O sistema não respondeu. Veja: journalctl -u cronograma -n 50"
  aviso "O sistema não respondeu. Voltando à configuração anterior..."
  install -m 640 "$ANTERIOR" "$ARQ_ENV"
  ajustar_permissoes; instalar_servico; systemctl restart cronograma
  saude 40 && erro "Mudança desfeita; o sistema voltou com a configuração anterior."
  erro "Mudança desfeita, mas o sistema continua sem responder. Veja: journalctl -u cronograma -n 50"
}

definir() {
  local chave="$1" valor="$2" antiga=""
  case "$chave" in DB_HOST|DB_PORT|DB_NAME|DB_USER|DB_PASSWORD) erro "Dados do banco: use 'configurar.sh banco' (testa a conexão antes de gravar)." ;; esac
  if [ "$chave" = UPLOAD_DIR ]; then
    valor="$(realpath -m "$valor")"; validar_pasta_uploads "$valor"; antiga="$(pasta_uploads)"
    [ "$valor" != "$antiga" ] || return 0
    case "$valor/" in "$antiga"/*) erro "A nova pasta não pode ficar dentro da atual." ;; esac
    # a pasta passa a pertencer ao serviço: só aceita uma nova ou vazia
    [ ! -e "$valor" ] || [ -z "$(ls -A "$valor")" ] || erro "A pasta $valor não está vazia."
  fi
  guardar_env
  CFG_VALOR="$valor" env_js definir "$chave"
  if [ -n "$antiga" ] && [ -d "$antiga" ]; then
    info "Copiando os arquivos de $antiga para $valor..."
    parar_servico; mkdir -p "$valor"; cp -a "$antiga/." "$valor/"
    info "Os originais continuam em $antiga; apague depois de conferir."
  fi
  aplicar
}

voltar_padrao() {
  if [ "$1" != --tudo ]; then
    case "$1" in DB_*) [ "$1" = DB_SSL ] || erro "Dados do banco: use 'configurar.sh banco'." ;; esac
    [ "$1" != UPLOAD_DIR ] || { definir UPLOAD_DIR "$RAIZ/uploads"; return; }
    guardar_env; env_js padrao "$1"; aplicar; return
  fi
  confirmar "Voltar porta, rede, sessão, HTTPS, consultas e fuso ao padrão?" || erro "Cancelado."
  guardar_env
  local k
  for k in PORTA HOST COOKIE_SECURE SESSAO_HORAS SESSAO_OCIOSA_MIN CONSULTAS_EXTERNAS TZ; do env_js padrao "$k"; done
  aplicar
}

perguntar() { local r; read -rp "$1 [$2]: " r; printf '%s' "${r:-$2}"; }

banco() {
  [ -t 0 ] || erro "Este comando é interativo."
  [ -f "$ARQ_ENV" ] || install -m 600 "$RAIZ/.env.example" "$ARQ_ENV"
  local host porta nome usuario senha novo="$RAIZ/.env.novo"
  host="$(perguntar 'Servidor MySQL' "$(env_ler DB_HOST localhost)")"
  porta="$(perguntar 'Porta' "$(env_ler DB_PORT 3306)")"
  nome="$(perguntar 'Nome do banco' "$(env_ler DB_NAME cronograma)")"
  usuario="$(perguntar 'Usuário' "$(env_ler DB_USER cronograma)")"
  IFS= read -rsp "Senha (Enter mantém a atual): " senha; echo
  [ -n "$senha" ] || senha="$(env_ler DB_PASSWORD cronograma)"

  install -m 600 "$ARQ_ENV" "$novo"
  trap 'rm -f -- "$RAIZ/.env.novo"; apagar_cnf' EXIT
  local par
  for par in "DB_HOST=$host" "DB_PORT=$porta" "DB_NAME=$nome" "DB_USER=$usuario" "DB_PASSWORD=$senha"; do
    CFG_VALOR="${par#*=}" "$NODE" "$FERRAMENTAS/env.js" "$novo" definir "$RAIZ" "${par%%=*}"
  done

  info "Testando a conexão..."
  local tabelas
  tabelas="$(cd "$RAIZ" && "$NODE" --env-file="$novo" -e '
    const mysql = require("mysql2/promise"), { db } = require("./src/config");
    (async () => {
      try { const c = await mysql.createConnection(db); const [r] = await c.query("SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema=DATABASE()"); console.log(r[0].n); await c.end(); }
      catch (e) { if (e.code !== "ER_BAD_DB_ERROR") { console.error(e.message); process.exit(1); } console.log(0); }
    })();')" || erro "Não conectou. Nada foi alterado."

  local atual_banco nova_base copia="" saida
  atual_banco="$(env_ler DB_HOST localhost):$(env_ler DB_PORT 3306)/$(env_ler DB_NAME cronograma)"
  nova_base="$host:$porta/$nome"
  if [ "$atual_banco" != "$nova_base" ]; then
    saida="$(mktemp /tmp/cronograma-saida.XXXXXX)"
    info "Parando o serviço e copiando o banco atual..."
    parar_servico
    if CRONO_SAIDA="$saida" bash "$FERRAMENTAS/backup.sh" --motivo antes-configurar; then copia="$(cat "$saida")"
    else confirmar "Não consegui copiar o banco atual. Trocar mesmo assim?" || { systemctl start cronograma || true; erro "Cancelado."; }; fi
    rm -f -- "/tmp/cronograma-saida.${saida##*.}"
  fi
  if [ "$tabelas" -gt 0 ]; then
    info "O banco escolhido já tem $tabelas tabelas; copiando-o antes de qualquer ajuste..."
    CRONO_ENV="$novo" bash "$FERRAMENTAS/backup.sh" --motivo antes-configurar-destino || erro "Não consegui copiar o banco de destino. Nada foi alterado."
  fi
  (cd "$RAIZ" && "$NODE" --env-file="$novo" scripts/init-db.js) || { systemctl start cronograma || true; erro "Não foi possível preparar o banco. Nada foi alterado."; }

  guardar_env
  install -m 640 "$novo" "$ARQ_ENV"
  if [ -n "$copia" ] && [ "$tabelas" = 0 ] && confirmar "O banco novo está vazio. Copiar para ele os dados do banco atual?"; then
    bash "$FERRAMENTAS/recuperar.sh" "$copia" --banco --sim --sem-seguranca
  else
    aplicar
    [ -z "$copia" ] || info "Cópia do banco anterior: $copia"
  fi
}

# ----- backup.conf e agendamento -----
conf_gravar() {
  install -d -m 700 "$(dirname "$ARQ_BACKUP_CONF")"
  local resto=""
  [ ! -f "$ARQ_BACKUP_CONF" ] || resto="$(grep -v "^$1=" "$ARQ_BACKUP_CONF" || true)"
  { [ -z "$resto" ] || echo "$resto"; echo "$1=$2"; } > "$ARQ_BACKUP_CONF"
  chmod 600 "$ARQ_BACKUP_CONF"
}
agendar() {
  local hora; hora="$(conf_ler HORA 02:30)"
  {
    echo "# Gerado por deploy/configurar.sh"
    # o cron tem PATH reduzido e não acharia um Node instalado em /usr/local/bin
    echo "PATH=$(dirname "$NODE"):/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
    echo "$((10#${hora#*:})) $((10#${hora%:*})) * * * root bash $RAIZ/deploy/backup.sh --motivo diario >> $REGISTRO 2>&1"
  } > "$CRON"
  chmod 644 "$CRON"
  command -v cron >/dev/null || aviso "O serviço cron não está instalado (apt install cron)."
}
backup_opcao() {
  case "${1:-}" in
    retencao) [[ "${2:-}" =~ ^[0-9]{1,4}$ ]] || erro "Informe os dias (0 = nunca apagar)."; conf_gravar RETENCAO_DIAS "$2" ;;
    hora) [[ "${2:-}" =~ ^([01][0-9]|2[0-3]):[0-5][0-9]$ ]] || erro "Hora no formato HH:MM."; conf_gravar HORA "$2"; [ ! -f "$CRON" ] || agendar ;;
    copia)
      [ -n "${2:-}" ] || erro "Informe o destino (pasta montada ou usuario@servidor:/pasta) ou 'nao'."
      if [ "$2" = nao ]; then conf_gravar COPIA_PARA ""; else
        conf_gravar COPIA_PARA "$2"
        [ "$(conf_ler CIFRAR nao)" = sim ] || aviso "A cópia sairá do servidor SEM criptografia. Recomendado: configurar.sh habilitar backup-criptografado"
      fi ;;
    *) erro "Use: backup retencao DIAS | hora HH:MM | copia DESTINO|nao" ;;
  esac
  info "Opção de backup gravada."
}

# ----- recursos liga/desliga -----
recurso() {
  local liga="$1" nome="${2:-}"
  case "$nome" in
    consultas-externas) definir CONSULTAS_EXTERNAS "$([ "$liga" = 1 ] && echo true || echo false)" ;;
    https)
      [ "$liga" = 0 ] || confirmar "Só ligue com um proxy HTTPS funcionando, senão ninguém consegue entrar. Há HTTPS na frente?" || erro "Cancelado."
      definir COOKIE_SECURE "$([ "$liga" = 1 ] && echo true || echo false)" ;;
    acesso-rede) definir HOST "$([ "$liga" = 1 ] && echo 0.0.0.0 || echo 127.0.0.1)" ;;
    backup-diario)
      if [ "$liga" = 1 ]; then agendar; info "Backup diário às $(conf_ler HORA 02:30)."
      else rm -f -- /etc/cron.d/cronograma-backup; info "Backup diário desligado."; fi ;;
    backup-criptografado)
      if [ "$liga" = 1 ]; then
        command -v gpg >/dev/null || erro "gpg não instalado (apt install gnupg)."
        install -d -m 700 "$(dirname "$ARQ_CHAVE")"
        [ -s "$ARQ_CHAVE" ] || (umask 077; "$NODE" -p 'require("crypto").randomBytes(32).toString("base64url")' > "$ARQ_CHAVE")
        conf_gravar CIFRAR sim
        info "Criptografia ligada. GUARDE UMA CÓPIA de $ARQ_CHAVE fora deste servidor: sem ela o backup não abre."
      else conf_gravar CIFRAR nao; info "Criptografia desligada (a chave foi mantida para abrir os backups antigos)."; fi ;;
    reforco-seguranca)
      if [ "$liga" = 1 ]; then
        mkdir -p "$(dirname "$REFORCO")"
        cat > "$REFORCO" <<'UNIDADE'
# Restrições extras do systemd (configurar.sh desabilitar reforco-seguranca para remover)
[Service]
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
ProtectClock=true
ProtectHostname=true
RestrictSUIDSGID=true
RestrictRealtime=true
RestrictNamespaces=true
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK
LockPersonality=true
UMask=0027
UNIDADE
      else rm -f -- /etc/systemd/system/cronograma.service.d/20-reforco.conf; fi
      systemctl daemon-reload; systemctl restart cronograma
      if saude 40; then info "Reforço de segurança $([ "$liga" = 1 ] && echo ligado || echo desligado)."
      else
        rm -f -- /etc/systemd/system/cronograma.service.d/20-reforco.conf; systemctl daemon-reload; systemctl restart cronograma
        erro "O sistema não respondeu com o reforço; ele foi removido."
      fi ;;
    *) erro "Recurso: consultas-externas https acesso-rede backup-diario backup-criptografado reforco-seguranca" ;;
  esac
}

recursos() {
  estado() { if "$@"; then echo ligado; else echo desligado; fi; }
  printf '%-22s %-10s %s\n' RECURSO ESTADO PADRAO
  printf '%-22s %-10s %s\n' consultas-externas "$(estado test "$(env_ler CONSULTAS_EXTERNAS true)" != false)" ligado
  printf '%-22s %-10s %s\n' https "$(estado test "$(env_ler COOKIE_SECURE false)" = true)" desligado
  printf '%-22s %-10s %s\n' acesso-rede "$(estado test "$(env_ler HOST 0.0.0.0)" != 127.0.0.1)" ligado
  printf '%-22s %-10s %s\n' backup-diario "$(estado test -f "$CRON")" desligado
  printf '%-22s %-10s %s\n' backup-criptografado "$(estado test "$(conf_ler CIFRAR nao)" = sim)" desligado
  printf '%-22s %-10s %s\n' reforco-seguranca "$(estado test -f "$REFORCO")" desligado
  echo "Backup: retenção $(conf_ler RETENCAO_DIAS 30) dias, hora $(conf_ler HORA 02:30), cópia externa: $(conf_ler COPIA_PARA nenhuma)"
}

testar() {
  local problemas=0 up
  ok() { echo "  [ok]    $1"; }
  nao() { echo "  [FALHA] $1"; problemas=$((problemas + 1)); }
  alerta() { echo "  [aviso] $1"; }
  up="$(pasta_uploads)"
  if node_atende < "$RAIZ/package.json"; then ok "Node.js $("$NODE" -v)"; else nao "Node.js $("$NODE" -v) antigo"; fi
  case "$NODE" in /home/*|/root/*) nao "Node instalado em pasta de usuário" ;; esac
  if command -v mysqldump >/dev/null && command -v mysql >/dev/null; then ok "Clientes mysql e mysqldump"; else nao "Instale mysql-client"; fi
  if [ -f "$ARQ_ENV" ]; then ok ".env presente"; else nao ".env ausente"; fi
  case "$(stat -c '%a %U:%G' "$ARQ_ENV" 2>/dev/null)" in "640 root:cronograma"|"600 root:root") ok "Permissões do .env" ;; *) nao "Permissões do .env (rode: configurar.sh permissoes)" ;; esac
  if [ -z "$(find "$RAIZ" -path "$up" -prune -o ! -type l \( ! -user root -o -perm /022 \) -print -quit)" ]; then ok "Código só alterável pelo root"; else nao "Há código alterável por outros usuários (configurar.sh permissoes)"; fi
  if runuser -u cronograma -- test -w "$up" 2>/dev/null; then ok "Serviço grava em $up"; else nao "Serviço não grava em $up"; fi
  if systemctl is-active --quiet cronograma; then ok "Serviço ativo"; else nao "Serviço parado"; fi
  if saude 3; then ok "Sistema e banco respondendo"; else nao "Sistema não responde"; fi
  [ "$(env_ler DB_PASSWORD cronograma)" != cronograma ] || alerta "Senha do banco é a padrão 'cronograma': troque no MySQL e rode 'configurar.sh banco'"
  criar_cnf
  local n; n="$(sql -e "SELECT COUNT(*) FROM funcionarios WHERE login='admin' AND trocar_senha=1 AND ativo=1 AND bloqueado=0" "$BANCO" 2>/dev/null || true)"
  apagar_cnf
  [ "${n:-0}" = 0 ] || alerta "O usuário admin está com senha provisória: entre e troque agora"
  [ -n "$(find "$BASE_BACKUP" -maxdepth 1 -name '[0-9]*_*' ! -name '*.parcial' -mtime -2 -print -quit 2>/dev/null)" ] || alerta "Sem backup nas últimas 48 h"
  [ -f "$CRON" ] || alerta "Backup diário desligado"
  [ -n "$(conf_ler COPIA_PARA)" ] || alerta "Sem cópia externa: se o servidor for perdido, os backups vão junto"
  [ "$(env_ler COOKIE_SECURE false)" = true ] || alerta "Acesso sem HTTPS (aceitável só em rede interna confiável)"
  echo "Falhas: $problemas"; [ "$problemas" = 0 ]
}

menu() {
  [ -t 0 ] || erro "Sem terminal: informe um comando (--help)."
  local o a b
  while :; do
    printf '\n 1) Mostrar configuração  2) Alterar um valor  3) Voltar ao padrão  4) Banco de dados\n 5) Recursos (ligar/desligar)  6) Opções de backup  7) Serviço  8) Permissões  9) Diagnóstico  0) Sair\n'
    read -rp "Opção: " o || break
    case "$o" in
      1) bash "$0" mostrar || true ;;
      2) read -rp "Chave: " a; read -rp "Novo valor: " b; bash "$0" definir "$a" "$b" || true ;;
      3) read -rp "Chave (ou --tudo): " a; bash "$0" padrao "$a" || true ;;
      4) bash "$0" banco || true ;;
      5) bash "$0" recursos || true; read -rp "habilitar ou desabilitar (Enter volta): " a; [ -z "$a" ] || { read -rp "Recurso: " b; bash "$0" "$a" "$b" || true; } ;;
      6) read -rp "retencao, hora ou copia: " a; read -rp "Valor: " b; bash "$0" backup "$a" "$b" || true ;;
      7) bash "$0" servico || true ;;
      8) bash "$0" permissoes || true ;;
      9) bash "$0" testar || true ;;
      0) break ;;
    esac
  done
}

case "${1:-}" in -h|--help) sed -n '2,15p' "$0"; exit 0 ;; esac
exigir_root; achar_node
case "${1:-}" in
  "") menu ;;
  mostrar) env_js mostrar ;;
  recursos) recursos ;;
  testar) testar ;;
  definir|padrao|banco|habilitar|desabilitar|backup|servico|permissoes)
    travar
    case "$1" in
      definir) [ $# -eq 3 ] || erro "Use: definir CHAVE VALOR"; definir "$2" "$3" ;;
      padrao) voltar_padrao "${2:?informe a chave ou --tudo}" ;;
      banco) banco ;;
      habilitar) recurso 1 "${2:-}" ;;
      desabilitar) recurso 0 "${2:-}" ;;
      backup) backup_opcao "${2:-}" "${3:-}" ;;
      servico) ANTERIOR=""; aplicar ;;
      permissoes) ajustar_permissoes; info "Permissões ajustadas." ;;
    esac ;;
  *) erro "Comando desconhecido: $1 (use --help)" ;;
esac
