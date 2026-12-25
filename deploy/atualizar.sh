#!/usr/bin/env bash
# Atualiza o sistema com backup antes e volta automática se algo falhar.
#   sudo /opt/cronograma/deploy/atualizar.sh               # mostra o que muda, pergunta e atualiza
#   sudo /opt/cronograma/deploy/atualizar.sh --checar      # só mostra se há versão nova
# Opções: --sim (não pergunta)  --forcar (refaz dependências, banco e serviço mesmo sem versão nova)
#         --ambiente (atualiza também os pacotes do Ubuntu, inclusive MySQL e Node.js instalados por apt)
set -euo pipefail

# Tudo dentro de main(): o próprio arquivo pode ser trocado pela atualização enquanto roda
main() {
  source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
  umask 022
  local CHECAR=0 FORCAR=0 AMBIENTE=0
  SIM=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --checar) CHECAR=1 ;; --sim) SIM=1 ;; --forcar) FORCAR=1 ;; --ambiente) AMBIENTE=1 ;;
      -h|--help) sed -n '2,7p' "${BASH_SOURCE[0]}"; exit 0 ;;
      *) erro "Opção desconhecida: $1" ;;
    esac
    shift
  done
  exigir_root; travar; achar_node
  cd "$RAIZ"
  [ -f .env ] || erro "Sistema ainda não instalado (.env ausente). Use deploy/instalar.sh."
  [ -d .git ] || erro "$RAIZ não é um clone do Git; não há de onde atualizar."
  servico_existe || erro "Serviço não instalado. Use deploy/instalar.sh."
  git() { command git -c safe.directory="$RAIZ" -c core.fileMode=false -C "$RAIZ" "$@"; }

  local mudancas; mudancas="$(git status --porcelain --untracked-files=no)"
  if [ -n "$mudancas" ]; then
    echo "$mudancas"
    erro "Há arquivos do sistema alterados neste servidor. Guarde as alterações (git stash) ou desfaça antes de atualizar."
  fi

  info "Procurando atualizações em $(git remote get-url origin | sed 's#//[^/@]*@#//#')..."
  git fetch --quiet origin || erro "Não foi possível acessar o repositório."
  local ramo atual novo
  ramo="$(git rev-parse --abbrev-ref HEAD)"
  [ "$ramo" != HEAD ] || erro "O repositório está fora de um ramo. Execute: git -C $RAIZ checkout main"
  atual="$(git rev-parse HEAD)"; novo="$(git rev-parse "origin/$ramo")"
  if [ "$atual" = "$novo" ]; then
    info "O sistema já está na versão mais recente."
    [ "$FORCAR" = 1 ] || [ "$AMBIENTE" = 1 ] || return 0
  else
    git merge-base --is-ancestor "$atual" "$novo" || erro "O histórico local divergiu do repositório (há commits locais ou o remoto foi reescrito). Investigue antes de atualizar."
    echo; git log --format='%h %ad %an: %s' --date=short "$atual..$novo"; echo; git diff --stat "$atual" "$novo" | tail -n 15; echo
  fi
  [ "$CHECAR" = 0 ] || return 0

  # conferências antes de mexer em qualquer coisa
  git show "$novo:package.json" | node_atende || erro "A nova versão exige um Node.js mais novo que o instalado ($("$NODE" -v)). Atualize o Node e repita."
  [ "$(df -Pm "$RAIZ" | awk 'NR==2{print $4}')" -ge 500 ] || erro "Menos de 500 MB livres em disco."
  saude 6 || aviso "O sistema não está respondendo agora, antes da atualização."
  confirmar "Fazer backup e atualizar? O sistema ficará fora do ar por alguns minutos." || erro "Atualização cancelada."

  # cópia dos scripts atuais: a volta funciona mesmo que a versão nova venha com defeito neles
  APOIO="$(mktemp -d /tmp/cronograma-apoio.XXXXXX)"; BACKUP=""; MIGROU=0; PAROU=0
  cp -a "$RAIZ/deploy/." "$APOIO/"
  trap 'fim_atualizacao $?' EXIT
  trap 'exit 130' INT TERM HUP

  # o serviço para antes do backup: nada é lançado entre a cópia e a atualização
  info "Parando o serviço..."; PAROU=1; parar_servico
  local rc=0
  CRONO_SAIDA="$APOIO/backup.txt" bash "$APOIO/backup.sh" --motivo antes-atualizar || rc=$?
  [ "$rc" = 0 ] || [ "$rc" = 3 ] || erro "O backup falhou; nada foi atualizado."
  BACKUP="$(cat "$APOIO/backup.txt")"

  if [ "$AMBIENTE" = 1 ]; then
    info "Atualizando pacotes do sistema operacional..."
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get upgrade -y -o Dpkg::Options::=--force-confold
    achar_node
    node_atende < "$RAIZ/package.json" || erro "O Node.js instalado após o apt não atende a versão exigida."
  fi

  if [ "$atual" != "$novo" ]; then
    info "Baixando a nova versão..."
    MIGROU=0
    git merge --ff-only --quiet "$novo"
  fi
  info "Instalando dependências..."
  npm ci --omit=dev --ignore-scripts --no-fund --no-audit
  info "Atualizando o banco..."
  MIGROU=1
  "$NODE" --env-file=.env scripts/init-db.js
  ajustar_permissoes
  instalar_servico
  info "Iniciando o serviço..."
  marcar_atualizacao
  systemctl restart cronograma
  saude 60 || erro "O sistema não respondeu depois da atualização."
  PAROU=0

  info "Atualizado para a versão $("$NODE" -p 'require("./package.json").version') ($(git rev-parse --short HEAD))."
  info "Backup anterior à atualização: $BACKUP"
  npm audit --omit=dev || aviso "Há alertas de segurança nas dependências (veja acima)."
  [ ! -f /var/run/reboot-required ] || aviso "O Ubuntu pede reinicialização do servidor."
}

fim_atualizacao() {
  local rc=$1 manter=0
  trap - EXIT; trap '' INT TERM HUP
  if [ "$rc" != 0 ] && [ "$PAROU" = 1 ]; then
    if [ -z "$BACKUP" ]; then
      aviso "Falha antes da atualização; religando a versão atual."
      systemctl start cronograma || true
    else
      aviso "A atualização falhou. Voltando para a versão anterior..."
      local partes=(--codigo)
      if [ "$MIGROU" = 1 ]; then partes+=(--banco --arquivos); fi
      if CRONO_RAIZ="$RAIZ" bash "$APOIO/recuperar.sh" "$BACKUP" "${partes[@]}" --sim --sem-seguranca; then
        aviso "Versão anterior restaurada e no ar. Veja o erro acima e o registro em $REGISTRO."
      else
        aviso "A VOLTA AUTOMÁTICA TAMBÉM FALHOU. Siga deploy/recuperacao-desastres.md. Backup: $BACKUP"
        aviso "Os scripts usados estão em $APOIO"
        manter=1; rc=2
      fi
    fi
  fi
  apagar_cnf
  [ "$manter" = 1 ] || rm -rf -- "/tmp/cronograma-apoio.${APOIO##*.}"
  exit "$rc"
}

main "$@"; exit
