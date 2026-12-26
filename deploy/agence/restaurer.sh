#!/usr/bin/env bash
# Restaure une sauvegarde : ./restaurer.sh sauvegardes/qms-AAAAMMJJ-HHMMSS.dump
# L'API est arrêtée pendant l'opération ; une sauvegarde de l'état actuel est faite avant.
set -euo pipefail
cd "$(dirname "$0")"
file="${1:-}"
if [[ -z "$file" || ! -f "$file" ]]; then
  echo "Usage : $0 sauvegardes/qms-AAAAMMJJ-HHMMSS.dump" >&2
  ls -1t sauvegardes/qms-*.dump 2>/dev/null | head -5 | sed 's/^/  /' >&2 || true
  exit 1
fi
if [[ "${2:-}" != "--oui" ]]; then
  read -r -p "Remplacer TOUTES les données actuelles par $(basename "$file") ? Taper RESTAURER : " ok
  [[ "$ok" == "RESTAURER" ]] || { echo "Annulé."; exit 1; }
fi
echo "Sauvegarde de sécurité de l'état actuel…"
docker compose exec -T sauvegarde sh /scripts/sauvegarder.sh
docker compose stop api
echo "Restauration…"
docker compose exec -T db sh -c 'dropdb -U qms --force qms && createdb -U qms qms'
docker compose exec -T db pg_restore -U qms -d qms --no-owner --exit-on-error < "$file"
docker compose start api
echo "Restauration terminée. L'API redémarre (migrations appliquées si la sauvegarde est ancienne)."
