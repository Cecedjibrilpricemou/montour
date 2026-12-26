#!/usr/bin/env bash
# Installation de la plateforme QMS sur un VPS Ubuntu 24.04 (Hostinger KVM ou autre).
# Usage (dans deploy/web) : sudo ./installer.sh qms.mondomaine.com contact@mondomaine.com
# Avant : l'enregistrement DNS A du domaine pointe vers l'adresse IP du VPS, ports 80 et 443 ouverts.
# Fait : Docker (démarrage au boot), .env avec mot de passe aléatoire, construction et démarrage ;
# Caddy obtient le certificat HTTPS. Ensuite : compléter Brevo dans .env, puis le premier compte (SUPER_ADMIN_* dans .env)
set -euo pipefail
cd "$(dirname "$0")"
domain="${1:-}"
email="${2:-}"
if [[ -z "$domain" || -z "$email" ]]; then
  echo "Usage : sudo $0 <nom de domaine> <e-mail de contact Let's Encrypt>" >&2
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
  sed -i "s/^QMS_DOMAIN=.*/QMS_DOMAIN=${domain}/" .env
  sed -i "s/^QMS_EMAIL=.*/QMS_EMAIL=${email}/" .env
  # Brevo pas encore renseigné : l'API démarre sans code par e-mail, à activer ensuite.
  sed -i "s/^OTP_MODE=email/OTP_MODE=off/; s/^MAIL_TRANSPORT=brevo/MAIL_TRANSPORT=none/" .env
  chmod 600 .env
  echo "✔ .env créé (mot de passe de la base généré)"
fi

ip=$(curl -fsS https://api.ipify.org 2>/dev/null || true)
dns=$(getent ahostsv4 "$domain" 2>/dev/null | awk 'NR==1{print $1}' || true)
if [[ -n "$ip" && "$dns" != "$ip" ]]; then
  echo "⚠ $domain pointe vers « ${dns:-rien} » et non vers ce serveur ($ip)."
  echo "  Le certificat HTTPS ne pourra pas être obtenu tant que le DNS n'est pas corrigé."
fi

mkdir -p sauvegardes
echo "▶ Construction et démarrage (quelques minutes la première fois)…"
docker compose up -d --build
echo "▶ Attente du serveur…"
for _ in $(seq 1 60); do
  if [[ "$(docker inspect -f '{{.State.Health.Status}}' qms-web-api-1 2>/dev/null)" == "healthy" ]]; then
    echo "✔ Serveur prêt : https://${domain}/"
    echo "  Étapes suivantes :"
    echo "   1. Renseigner Brevo dans .env (OTP_MODE=email, MAIL_TRANSPORT=brevo…)"
    echo "   2. Renseigner SUPER_ADMIN_EMAIL, SUPER_ADMIN_NAME et SUPER_ADMIN_PASSWORD dans .env, puis : docker compose up -d"
    echo "      (compte créé au démarrage ; rien n'est affiché)"
    exit 0
  fi
  sleep 5
done
echo "Le serveur ne répond pas encore : docker compose logs api caddy" >&2
exit 1
