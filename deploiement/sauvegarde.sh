#!/bin/sh
# Sauvegarde quotidienne : base (pg_dump, format personnalisé, vérifié) et fichiers stockés (lettres, pièces).
#   sh sauvegarde.sh maintenant   → une sauvegarde immédiate
#   sh sauvegarde.sh boucle       → chaque jour à HEURE_SAUVEGARDE, conservation RETENTION_JOURS jours
# Les clés CLE_CHIFFREMENT_HEX / CLE_HMAC_HEX ne sont PAS dans la sauvegarde : les conserver à part,
# sans quoi les n° de CIN sauvegardés sont illisibles.
set -eu
DOSSIER=/sauvegardes
HEURE="${HEURE_SAUVEGARDE:-02:30}"
RETENTION="${RETENTION_JOURS:-14}"

sauver() {
  t=$(date +%Y%m%d-%H%M)
  mkdir -p "$DOSSIER"
  pg_dump -Fc -f "$DOSSIER/bureau-$t.dump.part"
  pg_restore -l "$DOSSIER/bureau-$t.dump.part" > /dev/null   # sauvegarde lisible, sinon échec
  mv "$DOSSIER/bureau-$t.dump.part" "$DOSSIER/bureau-$t.dump"
  tar -czf "$DOSSIER/stockage-$t.tar.gz" -C /stockage .
  find "$DOSSIER" -name 'bureau-*.dump' -mtime +"$RETENTION" -delete
  find "$DOSSIER" -name 'stockage-*.tar.gz' -mtime +"$RETENTION" -delete
  echo "[sauvegarde] $(date '+%F %T') bureau-$t.dump ($(du -h "$DOSSIER/bureau-$t.dump" | cut -f1)) et stockage-$t.tar.gz"
}

case "${1:-maintenant}" in
  maintenant) sauver ;;
  boucle)
    echo "[sauvegarde] chaque jour à $HEURE, conservation $RETENTION jours"
    while true; do
      if [ "$(date +%H:%M)" = "$HEURE" ]; then sauver || echo "[sauvegarde] ÉCHEC $(date '+%F %T')"; sleep 61; fi
      sleep 20
    done ;;
  *) echo "usage : $0 maintenant|boucle"; exit 2 ;;
esac
