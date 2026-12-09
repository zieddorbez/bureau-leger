-- AlterTable
ALTER TABLE "MouvementTresorerie" ADD COLUMN     "creeLe" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "ligneReleveId" UUID;

-- CreateTable
CREATE TABLE "ReleveBancaire" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "compteId" UUID NOT NULL,
    "du" DATE NOT NULL,
    "au" DATE NOT NULL,
    "soldeDebut" BIGINT NOT NULL,
    "soldeFin" BIGINT NOT NULL,
    "sha256" TEXT NOT NULL,
    "fichierDocumentId" UUID NOT NULL,
    "nbLignes" INTEGER NOT NULL,
    "importePar" UUID NOT NULL,
    "importeLe" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReleveBancaire_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LigneReleve" (
    "id" UUID NOT NULL,
    "releveId" UUID NOT NULL,
    "numero" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "dateValeur" DATE,
    "libelle" TEXT NOT NULL,
    "reference" TEXT,
    "sens" "Sens" NOT NULL,
    "montant" BIGINT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'NON_RAPPROCHEE',
    "motif" TEXT,
    "traitePar" UUID,
    "traiteLe" TIMESTAMPTZ(3),

    CONSTRAINT "LigneReleve_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PeriodeCloturee" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "mois" TEXT NOT NULL,
    "clotureLe" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cloturePar" UUID NOT NULL,
    "synthese" JSONB NOT NULL,
    "exportDocumentId" UUID,

    CONSTRAINT "PeriodeCloturee_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReleveBancaire_compteId_au_idx" ON "ReleveBancaire"("compteId", "au");

-- CreateIndex
CREATE UNIQUE INDEX "ReleveBancaire_agenceId_compteId_sha256_key" ON "ReleveBancaire"("agenceId", "compteId", "sha256");

-- CreateIndex
CREATE INDEX "LigneReleve_releveId_statut_idx" ON "LigneReleve"("releveId", "statut");

-- CreateIndex
CREATE UNIQUE INDEX "PeriodeCloturee_agenceId_mois_key" ON "PeriodeCloturee"("agenceId", "mois");

-- AddForeignKey
ALTER TABLE "ReleveBancaire" ADD CONSTRAINT "ReleveBancaire_compteId_fkey" FOREIGN KEY ("compteId") REFERENCES "CompteTresorerie"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LigneReleve" ADD CONSTRAINT "LigneReleve_releveId_fkey" FOREIGN KEY ("releveId") REFERENCES "ReleveBancaire"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MouvementTresorerie" ADD CONSTRAINT "MouvementTresorerie_ligneReleveId_fkey" FOREIGN KEY ("ligneReleveId") REFERENCES "LigneReleve"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- =============================================================================
--  Cloisonnement des nouvelles tables (même principe que 20261126081000).
-- =============================================================================
ALTER TABLE "ReleveBancaire" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "ReleveBancaire" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "PeriodeCloturee" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "PeriodeCloturee" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "LigneReleve" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "LigneReleve"
  USING (EXISTS (SELECT 1 FROM "ReleveBancaire" x WHERE x."id" = "LigneReleve"."releveId"))
  WITH CHECK (EXISTS (SELECT 1 FROM "ReleveBancaire" x WHERE x."id" = "LigneReleve"."releveId"));
GRANT SELECT, INSERT, UPDATE ON "ReleveBancaire", "LigneReleve", "PeriodeCloturee" TO bureau_app;
-- Un relevé et une clôture ne se suppriment pas.
REVOKE DELETE ON "ReleveBancaire", "LigneReleve", "PeriodeCloturee" FROM bureau_app;

-- =============================================================================
--  Frais bancaires : la banque peut les prélever sur le compte tiers ; ils restent une charge du cabinet.
-- =============================================================================
CREATE OR REPLACE FUNCTION chk_flux_tiers() RETURNS trigger AS $$
BEGIN
  IF (SELECT nature FROM "CompteTresorerie" WHERE id = NEW."compteId") = 'TIERS_PRIMES_COMPAGNIE'
     AND NEW.categorie NOT IN ('PRIME_ENCAISSEE','REVERSEMENT','REMBOURSEMENT_CLIENT','REJET_EFFET','COMMISSION_COMPENSEE','FRAIS_BANCAIRES') THEN
    RAISE EXCEPTION 'Catégorie % interdite sur le compte tiers', NEW.categorie;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- =============================================================================
--  Lignes de relevé : contenu bancaire figé (seuls le statut et le pointage évoluent).
-- =============================================================================
CREATE OR REPLACE FUNCTION chk_ligne_releve() RETURNS trigger AS $$
BEGIN
  IF (NEW."date", NEW."montant", NEW."sens", NEW."libelle", NEW."releveId") IS DISTINCT FROM (OLD."date", OLD."montant", OLD."sens", OLD."libelle", OLD."releveId") THEN
    RAISE EXCEPTION 'Ligne de relevé bancaire : contenu non modifiable';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_ligne_releve BEFORE UPDATE ON "LigneReleve" FOR EACH ROW EXECUTE FUNCTION chk_ligne_releve();

-- =============================================================================
--  Mois clôturé : aucune écriture de trésorerie ajoutée, modifiée ou supprimée dans ce mois.
--  Le pointage (rapproche, ligneReleveId) reste possible.
-- =============================================================================
CREATE OR REPLACE FUNCTION chk_periode_cloturee() RETURNS trigger AS $$
DECLARE
  r RECORD;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW."date", NEW."montant", NEW."sens", NEW."categorie", NEW."compteId", NEW."pieceRef")
     IS NOT DISTINCT FROM (OLD."date", OLD."montant", OLD."sens", OLD."categorie", OLD."compteId", OLD."pieceRef") THEN
    RETURN NEW;
  END IF;
  FOR r IN SELECT * FROM (VALUES (CASE WHEN TG_OP <> 'INSERT' THEN OLD END), (CASE WHEN TG_OP <> 'DELETE' THEN NEW END)) v(m) WHERE m IS NOT NULL LOOP
    IF EXISTS (
      SELECT 1 FROM "PeriodeCloturee" p JOIN "CompteTresorerie" c ON c."agenceId" = p."agenceId"
      WHERE c.id = (r.m)."compteId" AND p.mois = to_char((r.m)."date", 'YYYY-MM')
    ) THEN
      RAISE EXCEPTION 'Mois % clôturé : écriture de trésorerie non modifiable', to_char((r.m)."date", 'YYYY-MM');
    END IF;
  END LOOP;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_periode_cloturee BEFORE INSERT OR UPDATE OR DELETE ON "MouvementTresorerie"
  FOR EACH ROW EXECUTE FUNCTION chk_periode_cloturee();
