-- Correctif : « ligne IS NOT NULL » est faux dès qu'une colonne de la ligne est nulle (ligneReleveId…),
-- le contrôle du mois clôturé était donc ignoré. On teste explicitement l'ancienne et la nouvelle ligne.
CREATE OR REPLACE FUNCTION chk_periode_cloturee() RETURNS trigger AS $$
DECLARE
  v_mois TEXT;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW."date", NEW."montant", NEW."sens", NEW."categorie", NEW."compteId", NEW."pieceRef")
     IS NOT DISTINCT FROM (OLD."date", OLD."montant", OLD."sens", OLD."categorie", OLD."compteId", OLD."pieceRef") THEN
    RETURN NEW;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    v_mois := to_char(OLD."date", 'YYYY-MM');
    IF EXISTS (SELECT 1 FROM "PeriodeCloturee" p JOIN "CompteTresorerie" c ON c."agenceId" = p."agenceId" WHERE c.id = OLD."compteId" AND p.mois = v_mois) THEN
      RAISE EXCEPTION 'Mois % clôturé : écriture de trésorerie non modifiable', v_mois;
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    v_mois := to_char(NEW."date", 'YYYY-MM');
    IF EXISTS (SELECT 1 FROM "PeriodeCloturee" p JOIN "CompteTresorerie" c ON c."agenceId" = p."agenceId" WHERE c.id = NEW."compteId" AND p.mois = v_mois) THEN
      RAISE EXCEPTION 'Mois % clôturé : écriture de trésorerie non modifiable', v_mois;
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;
