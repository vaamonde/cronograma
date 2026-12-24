#!/usr/bin/env bash
# Restauração de fábrica: apaga TODOS os dados e volta ao estado de instalação nova, na mesma versão.
#   sudo /opt/cronograma/deploy/resetar.sh
# Apaga: cadastros, lançamentos, usuários, logs e arquivos enviados. Volta o usuário admin / senha admin.
# Mantém: versão do sistema, .env (banco, porta, pasta, fuso), serviço, opções de backup e backups.
# Opções: --configuracoes (volta também porta, rede, sessão, HTTPS, consultas e fuso ao padrão)
#         --sem-backup    (não copia antes; não há como desfazer)
#         --sim           (não pede confirmação; para testes automatizados)
set -euo pipefail

main() {
  source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
  umask 022
  local CONFIG=0 COPIAR=1
  SIM=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --configuracoes) CONFIG=1 ;; --sem-backup) COPIAR=0 ;; --sim) SIM=1 ;;
      -h|--help) sed -n '2,9p' "${BASH_SOURCE[0]}"; exit 0 ;;
      *) erro "Opção desconhecida: $1" ;;
    esac
    shift
  done
  exigir_root; travar; achar_node
  cd "$RAIZ"
  [ -f "$ARQ_ENV" ] || erro "Sistema não instalado (.env ausente). Use deploy/instalar.sh."
  [ -d node_modules ] || erro "Dependências ausentes. Use deploy/instalar.sh."
  command -v mysql >/dev/null || erro "Cliente mysql não encontrado (apt install mysql-client)."
  local up; up="$(pasta_uploads)"; validar_pasta_uploads "$up"

  criar_cnf
  trap 'fim_reset $?' EXIT
  trap 'exit 130' INT TERM HUP
  PAROU=0
  sql -e "SELECT 1" "$BANCO" >/dev/null || erro "Sem conexão com o banco; nada foi alterado. Confira o MySQL ou use configurar.sh banco."

  # mostra o que será perdido, para não zerar o servidor errado
  contar() { sql -e "SELECT COUNT(*) FROM \`$1\`" "$BANCO" 2>/dev/null || echo "?"; }
  echo
  echo "RESTAURAÇÃO DE FÁBRICA em $(hostname), banco '$BANCO' em $(env_ler DB_HOST localhost)"
  echo "  Unidades: $(contar unidades) | Funcionários: $(contar funcionarios) | Cursos: $(contar cursos) | Turmas: $(contar turmas) | Alunos: $(contar alunos) | Aulas: $(contar aulas)"
  echo "  Arquivos enviados: $(find "$up" -type f 2>/dev/null | wc -l)"
  [ "$COPIAR" = 1 ] && echo "  Um backup será feito antes." || echo "  SEM BACKUP: não haverá como desfazer."
  echo
  if [ "$SIM" != 1 ]; then
    [ -t 0 ] || erro "Sem terminal: use --sim se tiver certeza."
    local r; read -rp "Para apagar tudo, digite ZERAR: " r
    [ "$r" = ZERAR ] || erro "Cancelado; nada foi alterado."
  fi

  info "Parando o serviço..."; PAROU=1; parar_servico

  COPIA=""
  if [ "$COPIAR" = 1 ]; then
    local saida rc=0
    saida="$(mktemp /tmp/cronograma-saida.XXXXXX)"
    CRONO_SAIDA="$saida" bash "$FERRAMENTAS/backup.sh" --motivo antes-zerar || rc=$?
    COPIA="$(cat "$saida")"; rm -f -- "/tmp/cronograma-saida.${saida##*.}"
    [ "$rc" = 0 ] || [ "$rc" = 3 ] || { systemctl start cronograma || true; PAROU=0; erro "O backup falhou; nada foi apagado."; }
  fi

  info "Apagando o banco..."
  criar_cnf   # o backup, como processo à parte, não mexe nas credenciais deste
  apagar_tabelas

  if [ -d "$up" ]; then
    local guardado; guardado="$BASE_BACKUP/substituidos/$(date +%Y%m%d-%H%M%S)"
    if [ "$COPIAR" = 1 ]; then
      install -d -m 700 "$guardado/uploads"
      find "$up" -mindepth 1 -maxdepth 1 -exec mv -t "$guardado/uploads" -- {} +
    else
      info "Removendo os arquivos enviados..."
      find "$up" -mindepth 1 -delete
    fi
  fi

  if [ "$CONFIG" = 1 ]; then
    info "Voltando as configurações ao padrão..."
    local k
    for k in PORTA HOST COOKIE_SECURE SESSAO_HORAS SESSAO_OCIOSA_MIN CONSULTAS_EXTERNAS TZ; do
      "$NODE" "$FERRAMENTAS/env.js" "$ARQ_ENV" padrao "$RAIZ" "$k"
    done
  fi

  info "Criando o banco como em uma instalação nova..."
  "$NODE" --env-file="$ARQ_ENV" scripts/init-db.js
  ajustar_permissoes
  instalar_servico
  systemctl restart cronograma
  saude 60 || erro "O banco foi zerado, mas o sistema não respondeu. Veja: journalctl -u cronograma -n 50"
  PAROU=0

  info "Sistema restaurado de fábrica (versão $("$NODE" -p 'require("./package.json").version'))."
  echo
  echo "Entre com admin / admin e troque a senha AGORA: até lá, qualquer pessoa na rede consegue entrar."
  [ -z "$COPIA" ] || echo "Para desfazer: sudo $RAIZ/deploy/recuperar.sh $(basename "$COPIA")"
}

fim_reset() {
  local rc=$1
  trap - EXIT
  apagar_cnf
  if [ "$rc" != 0 ] && [ "$PAROU" = 1 ]; then
    aviso "O serviço ficou PARADO. Repita o resetar.sh ou restaure: sudo $RAIZ/deploy/recuperar.sh ${COPIA:+$(basename "$COPIA")}"
  fi
  exit "$rc"
}

main "$@"; exit
