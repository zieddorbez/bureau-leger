#!/bin/sh
# Démarrage du conteneur API : migrations (propriétaire du schéma), préparation du rôle applicatif
# et du référentiel, puis serveur. Toute étape en échec arrête le conteneur (Docker le relance).
set -e
cd /app/apps/api
echo "[demarrage] migrations de la base"
DATABASE_URL="$DIRECT_URL" ./../../node_modules/.bin/prisma migrate deploy --schema prisma/schema.prisma
node dist/prisma/preparer.js
echo "[demarrage] API"
exec node dist/src/main.js
