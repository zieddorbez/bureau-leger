#!/bin/sh
# Restauration d'une sauvegarde sur ce serveur (ou un nouveau serveur avec le même deploiement/.env).
#   sh deploiement/restaurer.sh deploiement/sauvegardes/bureau-AAAAMMJJ-HHMM.dump [deploiement/sauvegardes/stockage-AAAAMMJJ-HHMM.tar.gz]
# Arrête le site et l'API, remplace TOUTE la base par la sauvegarde, puis redémarre.
set -eu
DUMP="${1:?usage : restaurer.sh fichier.dump [stockage.tar.gz]}"
ARCHIVE="${2:-}"
C="docker compose -f $(dirname "$0")/docker-compose.yml"
[ -f "$DUMP" ] || { echo "Fichier introuvable : $DUMP"; exit 1; }
printf "La base actuelle va être remplacée par %s. Taper RESTAURER pour confirmer : " "$DUMP"
read -r ok
[ "$ok" = "RESTAURER" ] || { echo "Abandon."; exit 1; }

$C stop caddy web api
$C up -d db
until $C exec -T db pg_isready -U proprietaire -d bureau > /dev/null 2>&1; do sleep 1; done
# Le rôle applicatif est global au serveur PostgreSQL : il doit exister avant la restauration des droits.
$C exec -T db psql -v ON_ERROR_STOP=1 -U proprietaire -d postgres -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='bureau_app') THEN CREATE ROLE bureau_app NOLOGIN; END IF; END \$\$;"
$C exec -T db psql -v ON_ERROR_STOP=1 -U proprietaire -d postgres -c "DROP DATABASE IF EXISTS bureau WITH (FORCE);" -c "CREATE DATABASE bureau OWNER proprietaire;"
$C exec -T db pg_restore -U proprietaire -d bureau --exit-on-error < "$DUMP"
if [ -n "$ARCHIVE" ]; then
  $C run --rm --no-deps -T --entrypoint sh -v "$(cd "$(dirname "$ARCHIVE")" && pwd)/$(basename "$ARCHIVE"):/archive.tar.gz:ro" -u root api \
    -c 'find /donnees/stockage -mindepth 1 -delete && tar -xzf /archive.tar.gz -C /donnees/stockage && chown -R node:node /donnees/stockage'
fi
$C up -d
echo "Restauration terminée. Vérifier : $C ps  (api et web « healthy »), puis se connecter."
