#!/usr/bin/env bash
# Installation du serveur d'agence sur Ubuntu Server 24.04 (mini-PC de l'agence).
# Usage (dans deploy/agence) : sudo ./installer.sh <adresse IP du serveur> [nom DNS]
# Fait : Docker (démarrage au boot), .env avec mot de passe aléatoire, certificats HTTPS de
# l'agence, construction et démarrage. Ensuite : premier compte (SUPER_ADMIN_* dans .env)
set -euo pipefail
cd "$(dirname "$0")"
ip="${1:-}"
dns="${2:-qms.agence.local}"
if [[ -z "$ip" ]]; then
  echo "Usage : sudo $0 <adresse IP fixe du serveur> [nom DNS]" >&2
  exit 1
fi

if ! command -v docker >/dev/null; then
  echo "▶ Installation de Docker…"
  apt-get update -q
  apt-get install -y -q docker.io docker-compose-v2 openssl
fi
systemctl enable --now docker
echo "✔ Docker démarre avec la machine"

if [[ ! -f .env ]]; then
  cp .env.example .env
  pw=$(openssl rand -base64 33 | tr -d '/+=' | cut -c1-32)
  sed -i "s/^QMS_DB_PASSWORD=.*/QMS_DB_PASSWORD=${pw}/" .env
  chmod 600 .env
  echo "✔ .env créé (mot de passe de la base généré)"
fi

if [[ ! -f tls/server.crt ]]; then
  echo "▶ Certificats HTTPS de l'agence…"
  ../../scripts/tls/creer-certificats.sh tls "$ip" "$dns"
  # L'API tourne sous l'utilisateur « node » (uid 1000) dans le conteneur : il doit lire la clé.
  chown 1000:1000 tls/server.key tls/server.crt
  chmod 600 tls/server.key
fi

mkdir -p sauvegardes
echo "▶ Construction et démarrage (quelques minutes la première fois)…"
docker compose up -d --build
echo "▶ Attente du serveur…"
for _ in $(seq 1 60); do
  if [[ "$(docker inspect -f '{{.State.Health.Status}}' qms-api-1 2>/dev/null)" == "healthy" ]]; then
    echo "✔ Serveur prêt : https://${ip}/  (installer tls/ca.crt sur les postes, bornes et écrans)"
    echo "  Étape suivante : Renseigner SUPER_ADMIN_EMAIL, SUPER_ADMIN_NAME et SUPER_ADMIN_PASSWORD dans .env, puis : docker compose up -d"
    exit 0
  fi
  sleep 5
done
echo "Le serveur ne répond pas encore : docker compose logs api" >&2
exit 1
