#!/usr/bin/env bash
# Certificats HTTPS du serveur local d'une agence (réseau sans Internet).
#
#   scripts/tls/creer-certificats.sh <dossier> <adresse IP ou nom> [autres adresses…]
#   ex. : scripts/tls/creer-certificats.sh /etc/qms/tls 192.168.1.10 qms-kaloum.local
#
# Crée, si elle n'existe pas déjà dans <dossier>, une autorité de certification propre à l'agence
# (ca.crt / ca.key, 10 ans), puis le certificat du serveur (server.crt / server.key, 2 ans) pour
# les adresses données. Relancer le script renouvelle le certificat du serveur sans changer
# l'autorité : les postes déjà configurés restent valables.
#
# À installer sur chaque poste, écran et borne : ca.crt seulement. ca.key ne quitte pas le serveur.
# API : TLS_CERT_FILE=<dossier>/server.crt et TLS_KEY_FILE=<dossier>/server.key.
set -euo pipefail
# Git Bash (Windows) : ne pas convertir « /O=QMS/CN=… » en chemin de fichier.
export MSYS_NO_PATHCONV=1

if [ "$#" -lt 2 ]; then
  sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'
  exit 1
fi
command -v openssl >/dev/null || { echo "openssl est requis" >&2; exit 1; }

DIR=$1
shift
mkdir -p "$DIR"
umask 077

# Noms alternatifs : IP ou nom DNS selon la forme de chaque adresse.
SAN=""
for host in "$@"; do
  if [[ $host =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ || $host == *:* ]]; then
    SAN+="IP:$host,"
  else
    SAN+="DNS:$host,"
  fi
done
SAN=${SAN%,}

if [ ! -f "$DIR/ca.key" ]; then
  openssl req -x509 -new -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
    -keyout "$DIR/ca.key" -out "$DIR/ca.crt" -days 3650 \
    -subj "/O=QMS/CN=Autorite locale QMS $(date +%Y%m%d%H%M%S)" \
    -addext "basicConstraints=critical,CA:TRUE,pathlen:0" \
    -addext "keyUsage=critical,keyCertSign,cRLSign" 2>/dev/null
  echo "Autorité créée : $DIR/ca.crt (à installer sur les postes)"
fi

openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
  -keyout "$DIR/server.key" -out "$DIR/server.csr" -subj "/O=QMS/CN=$1" 2>/dev/null
cat > "$DIR/server.ext" <<EXT
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=$SAN
EXT
openssl x509 -req -in "$DIR/server.csr" -CA "$DIR/ca.crt" -CAkey "$DIR/ca.key" -CAcreateserial \
  -out "$DIR/server.crt" -days 730 -sha256 -extfile "$DIR/server.ext" 2>/dev/null
rm -f "$DIR/server.csr" "$DIR/server.ext" "$DIR/ca.srl"
chmod 644 "$DIR/ca.crt" "$DIR/server.crt"
echo "Certificat du serveur : $DIR/server.crt ($SAN)"
