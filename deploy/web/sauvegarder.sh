#!/usr/bin/env bash
# Sauvegarde immédiate (avant une mise à jour, un déménagement…). Usage : ./sauvegarder.sh
set -euo pipefail
cd "$(dirname "$0")"
docker compose exec -T sauvegarde sh /scripts/sauvegarder.sh
