#!/bin/sh
# Lance Bureau Léger sur cette machine avec Docker : https://localhost:8443
#   sh deploiement/local.sh            démarre (crée deploiement/.env au premier lancement)
#   sh deploiement/local.sh demo       ajoute le cabinet de démonstration (agent@demo.tn / Demo-Bureau-2026)
#   sh deploiement/local.sh arret      arrête (les données sont conservées)
# Ports : 8443 (site) et 8025 (courriels de test). À changer dans deploiement/.env si occupés.
set -eu
ICI=$(cd "$(dirname "$0")" && pwd)
C="docker compose -f $ICI/docker-compose.yml -f $ICI/docker-compose.local.yml --env-file $ICI/.env"

if [ ! -f "$ICI/.env" ]; then
  alea() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }
  cat > "$ICI/.env" <<FIN
# Essai local généré par local.sh. Ne pas réutiliser ces secrets sur un serveur.
DOMAINE=localhost
PORT_HTTP=8088
PORT_HTTPS=8443
PORT_COURRIELS=8025
ADRESSE_PUBLIQUE=https://localhost:8443
COURRIEL_TLS=essai@localhost
MDP_PROPRIETAIRE=$(alea)
MDP_APPLICATION=$(alea)
CLE_CHIFFREMENT_HEX=$(alea)
CLE_HMAC_HEX=$(alea)
SMTP_URL=smtp://mailpit:1025
DOSSIER_SAUVEGARDES=./sauvegardes
FIN
  echo "deploiement/.env créé (secrets aléatoires)."
fi

case "${1:-demarrer}" in
  demarrer)
    $C up -d --build
    echo "Attente du démarrage…"
    i=0; until $C ps api | grep -q healthy; do i=$((i+1)); [ $i -gt 90 ] && { $C logs --tail 40 api; exit 1; }; sleep 2; done
    P=$(grep '^PORT_HTTPS=' "$ICI/.env" | cut -d= -f2); M=$(grep '^PORT_COURRIELS=' "$ICI/.env" | cut -d= -f2)
    echo ""
    echo "Bureau Léger : https://localhost:$P   (certificat local : accepter l'avertissement du navigateur la première fois)"
    echo "Courriels de test : http://localhost:$M"
    ;;
  demo) $C exec -e AUTORISER_DEMO=1 api node dist/prisma/seed.js ;;
  arret) $C stop ;;
  *) echo "usage : $0 [demarrer|demo|arret]"; exit 2 ;;
esac
