#!/usr/bin/env bash
# Certificado para o servidor local (e provisório no VPS, até o certbot rodar).
#   sudo bash criar-certificado.sh cronograma.internal
# Cria uma autoridade (CA) que só vale para este nome. Instale o ca.crt nos computadores de teste.
# Rodar de novo renova o certificado e mantém a CA.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Execute com sudo."; exit 1; }
NOME="${1:?informe o endereço, ex.: cronograma.internal}"
[[ "$NOME" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || { echo "Endereço inválido: $NOME"; exit 1; }
DIR=/etc/ssl/cronograma
umask 077
install -d -m 755 "$DIR"
cd "$DIR"

if [ -f ca.crt ] && ! openssl x509 -in ca.crt -noout -text | grep -Fqx "                  DNS:$NOME"; then
  echo "A CA em $DIR foi criada para outro endereço. Mova a pasta (mv $DIR $DIR.antiga) e rode de novo."; exit 1
fi
if [ ! -f ca.crt ]; then
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -sha256 -days 1825 -nodes \
    -keyout ca.key -out ca.crt -subj "/CN=CA do Cronograma ($NOME)" \
    -addext "basicConstraints=critical,CA:TRUE,pathlen:0" -addext "keyUsage=critical,keyCertSign,cRLSign" \
    -addext "nameConstraints=critical,permitted;DNS:$NOME,excluded;IP:0.0.0.0/0.0.0.0,excluded;IP:0:0:0:0:0:0:0:0/0:0:0:0:0:0:0:0" 2>/dev/null
fi
openssl req -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout servidor.key.novo -out pedido.csr -subj "/CN=$NOME" 2>/dev/null
openssl x509 -req -in pedido.csr -CA ca.crt -CAkey ca.key -set_serial "0x$(openssl rand -hex 16)" -sha256 -days 397 -out servidor.crt.novo \
  -extfile <(printf 'subjectAltName=DNS:%s\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n' "$NOME") 2>/dev/null
openssl verify -CAfile ca.crt -verify_hostname "$NOME" servidor.crt.novo >/dev/null
mv servidor.key.novo servidor.key; mv servidor.crt.novo servidor.crt; rm -f pedido.csr
chmod 600 ca.key servidor.key; chmod 644 ca.crt servidor.crt
echo "Pronto: $DIR/servidor.crt, válido até $(openssl x509 -in servidor.crt -noout -enddate | cut -d= -f2)"
echo "Instale nos computadores de teste: $DIR/ca.crt (nunca copie ca.key)"
