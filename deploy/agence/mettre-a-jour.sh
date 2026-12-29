#!/usr/bin/env bash
# Mise à jour : sauvegarde, récupération du code, reconstruction, redémarrage (migrations au démarrage).
set -euo pipefail
cd "$(dirname "$0")"
./sauvegarder.sh
git -C ../.. pull --ff-only
docker compose build api
docker compose up -d
echo "Mise à jour terminée. État :"
docker compose ps
