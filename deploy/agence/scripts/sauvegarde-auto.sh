#!/bin/sh
# Conteneur « sauvegarde » : une sauvegarde au démarrage, puis chaque jour à BACKUP_HOUR heures.
set -eu
echo "Sauvegardes automatiques : chaque jour à ${BACKUP_HOUR}h, conservation ${BACKUP_KEEP_DAYS} jours."
sh /scripts/sauvegarder.sh || echo "Échec de la sauvegarde de démarrage (nouvel essai à l'heure prévue)."
last=""
while true; do
  today=$(date +%F)
  if [ "$(date +%H)" = "$BACKUP_HOUR" ] && [ "$last" != "$today" ]; then
    sh /scripts/sauvegarder.sh && last="$today" || echo "Échec de la sauvegarde ; nouvel essai dans 5 minutes."
  fi
  sleep 300
done
