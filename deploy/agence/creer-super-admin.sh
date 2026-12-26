#!/usr/bin/env bash
# Premier compte d'un serveur neuf. Usage : ./creer-super-admin.sh admin@editeur.gn "Nom Prénom"
set -euo pipefail
cd "$(dirname "$0")"
docker compose exec -T api node apps/api/dist/db/create-super-admin.js "$@"
