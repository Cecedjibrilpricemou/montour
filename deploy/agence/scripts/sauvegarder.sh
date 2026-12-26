#!/bin/sh
# Sauvegarde complète de la base (format personnalisé, compressé), vérifiée puis copiée.
# Dans le conteneur « sauvegarde » : PGHOST, PGUSER, PGPASSWORD, PGDATABASE sont fournis.
set -eu
dir=/sauvegardes
mkdir -p "$dir"
file="$dir/qms-$(date +%Y%m%d-%H%M%S).dump"
tmp="$file.partiel"
pg_dump --format=custom --compress=6 --file="$tmp"
# Une sauvegarde illisible ne doit jamais remplacer une bonne : on la relit avant de la garder.
pg_restore --list "$tmp" > /dev/null
mv "$tmp" "$file"
echo "Sauvegarde : $(basename "$file") ($(du -h "$file" | cut -f1))"
if [ -d /copie ] && [ -w /copie ]; then
  cp "$file" /copie/ && echo "Copie : /copie/$(basename "$file")"
  find /copie -name 'qms-*.dump' -mtime +"${BACKUP_KEEP_DAYS:-30}" -delete
fi
find "$dir" -name 'qms-*.dump' -mtime +"${BACKUP_KEEP_DAYS:-30}" -delete
find "$dir" -name '*.partiel' -delete
