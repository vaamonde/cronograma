#!/usr/bin/env bash
# Confere a segurança do servidor. Não altera nada.
#   sudo bash verificar.sh cronograma.internal          # servidor local
#   sudo bash verificar.sh cronograma.seudominio.com.br # VPS
set -u   # sem pipefail: grep -q fecha o cano antes e daria falso erro
[ "$(id -u)" -eq 0 ] || { echo "Execute com sudo."; exit 1; }
NOME="${1:?informe o endereço do sistema}"
ENV=/opt/cronograma/.env
F=0
ok()    { echo "  [ok]    $1"; }
falha() { echo "  [FALHA] $1"; F=$((F + 1)); }
aviso() { echo "  [aviso] $1"; }
teste() { local m="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$m"; else falha "$m"; fi; }
env_ler() { sed -n "s/^$1=//p" "$ENV" | tail -n 1 | tr -d "\"'\`"; }

echo "Portas"
ESCUTA="$(ss -H -ltn | awk '{print $4}')"
fora() { echo "$ESCUTA" | grep -E ":$1\$" | grep -qvE '^(127\.|\[::1\])'; }
aberta() { echo "$ESCUTA" | grep -qE ":$1\$"; }
if ! aberta 20000; then falha "O sistema não está escutando na 20000"; elif fora 20000; then falha "Porta 20000 visível na rede (configurar.sh desabilitar acesso-rede)"; else ok "Sistema só em 127.0.0.1:20000"; fi
if fora 3306; then falha "MySQL visível na rede"; else ok "MySQL só neste servidor"; fi
if aberta 33060; then falha "Protocolo X do MySQL ligado (33060)"; else ok "Protocolo X desligado"; fi
OUTRAS="$(echo "$ESCUTA" | grep -vE '^(127\.|\[::1\])' | sed 's/.*://' | sort -un | grep -vxE '22|80|443' | paste -sd' ')"
[ -z "$OUTRAS" ] || aviso "Outras portas escutando na rede: $OUTRAS (o UFW deve bloqueá-las)"

echo "HTTPS ($NOME)"
CA=(); [ ! -f /etc/ssl/cronograma/ca.crt ] || grep -q '^ssl_certificate .*letsencrypt' /etc/nginx/snippets/cronograma-certificado.conf || CA=(--cacert /etc/ssl/cronograma/ca.crt)
web() { curl -s --noproxy '*' --max-time 8 --resolve "$NOME:443:127.0.0.1" --resolve "$NOME:80:127.0.0.1" "${CA[@]}" "$@"; }
teste "nginx -t" nginx -t
if [ "$(web -o /dev/null -w '%{http_code}' "https://$NOME/api/publico/saude")" = 200 ]; then ok "Certificado válido; sistema e banco respondem"; else falha "https://$NOME não respondeu, ou o certificado não confere"; fi
case "$(web -o /dev/null -w '%{http_code} %{redirect_url}' "http://$NOME/")" in "301 https://$NOME/") ok "HTTP redireciona para HTTPS" ;; *) falha "HTTP não redireciona para HTTPS" ;; esac
CAB="$(web -D - -o /dev/null "https://$NOME/" | tr -d '\r' | tr '[:upper:]' '[:lower:]')"
for c in strict-transport-security content-security-policy x-content-type-options x-frame-options; do
  case "$(echo "$CAB" | grep -c "^$c:")" in 1) ok "Cabeçalho $c" ;; 0) falha "Falta o cabeçalho $c" ;; *) falha "Cabeçalho $c repetido (retire o add_header do Nginx)" ;; esac
done
if web -k -o /dev/null --tls-max 1.1 --ciphers 'DEFAULT@SECLEVEL=0' "https://$NOME/"; then falha "Aceita TLS 1.1"; else ok "TLS 1.0 e 1.1 recusados"; fi
if curl -sk --noproxy '*' --max-time 8 -o /dev/null https://127.0.0.1/; then falha "Responde pelo IP"; else ok "Acesso direto pelo IP recusado"; fi
CRT="$(sed -nE 's/^ssl_certificate +([^;]+);.*/\1/p' /etc/nginx/snippets/cronograma-certificado.conf | head -n 1)"
if openssl x509 -in "$CRT" -noout -checkend 1209600 >/dev/null 2>&1; then ok "Certificado vale por mais de 14 dias"; else falha "Certificado vence em menos de 14 dias"; fi

echo "Sistema e banco"
if [ "$(env_ler HOST)" = 127.0.0.1 ]; then ok "HOST=127.0.0.1"; else falha "HOST deve ser 127.0.0.1"; fi
if [ "$(env_ler COOKIE_SECURE)" = true ]; then ok "COOKIE_SECURE=true"; else falha "COOKIE_SECURE deve ser true"; fi
if [ "$(env_ler DB_PASSWORD)" = cronograma ]; then falha "Senha do banco é a padrão"; else ok "Senha do banco trocada"; fi
if [ "$(stat -c '%a %U:%G' "$ENV")" = "640 root:cronograma" ]; then ok "Permissões do .env"; else falha "Permissões do .env (configurar.sh permissoes)"; fi
if CONTAS="$(mysql -N -B -e "SELECT CONCAT(user,'@',host) FROM mysql.user WHERE host NOT IN ('localhost','127.0.0.1','::1')" 2>/dev/null)"; then
  if [ -z "$CONTAS" ]; then ok "Nenhuma conta do MySQL aceita outra máquina"; else falha "Contas do MySQL abertas a outras máquinas: $(echo "$CONTAS" | paste -sd' ')"; fi
else aviso "Não consegui ler as contas do MySQL (root com senha?)"; fi

echo "Proteção do servidor"
if ufw status 2>/dev/null | grep -q '^Status: active'; then ok "UFW ativo"; else falha "UFW desligado"; fi
if ufw status 2>/dev/null | grep -qE '^20000'; then falha "O UFW ainda libera a porta 20000 (ufw delete allow 20000/tcp)"; else ok "Porta 20000 fora do UFW"; fi
teste "Fail2Ban vigiando o login" fail2ban-client status cronograma-login
if sshd -T 2>/dev/null | grep -qx 'passwordauthentication no'; then ok "SSH só com chave"; else aviso "SSH aceita senha (no VPS isto é falha)"; fi
if [ "$(apt-config dump APT::Periodic::Unattended-Upgrade 2>/dev/null | cut -d'"' -f2)" = 1 ]; then ok "Correções automáticas ligadas"; else falha "Correções automáticas desligadas"; fi

echo; echo "Falhas: $F"
echo "Complete com: sudo /opt/cronograma/deploy/configurar.sh testar"
[ "$F" = 0 ]
