

-- AlterTable
ALTER TABLE "Bordereau" ADD COLUMN     "commissionsPercues" BIGINT,
ADD COLUMN     "commissionsPercuesLe" DATE;

-- AlterTable
ALTER TABLE "ChargeFixe" ADD COLUMN     "libelle" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "LigneReversement" ADD COLUMN     "encaissementId" UUID NOT NULL;

-- AlterTable
ALTER TABLE "Mandat" ADD COLUMN     "compensationCommissions" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Reversement" ADD COLUMN     "commissionsCompensees" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "creePar" UUID,
ADD COLUMN     "documentId" UUID,
ADD COLUMN     "montantBrut" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "reference" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "LigneReversement_encaissementId_key" ON "LigneReversement"("encaissementId");

-- CreateIndex
CREATE INDEX "Reversement_agenceId_statut_dateLimite_idx" ON "Reversement"("agenceId", "statut", "dateLimite");

-- AddForeignKey
ALTER TABLE "Reversement" ADD CONSTRAINT "Reversement_compagnieId_fkey" FOREIGN KEY ("compagnieId") REFERENCES "Compagnie"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LigneReversement" ADD CONSTRAINT "LigneReversement_encaissementId_fkey" FOREIGN KEY ("encaissementId") REFERENCES "Encaissement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Séparation stricte des flux, sens inverse : les primes des compagnies ne transitent jamais par le compte propre.
CREATE OR REPLACE FUNCTION chk_flux_propre() RETURNS trigger AS $$
BEGIN
  IF (SELECT nature FROM "CompteTresorerie" WHERE id = NEW."compteId") = 'PROPRE_AGENCE'
     AND NEW.categorie IN ('PRIME_ENCAISSEE','REVERSEMENT','REMBOURSEMENT_CLIENT','REJET_EFFET') THEN
    RAISE EXCEPTION 'Catégorie % interdite sur le compte propre', NEW.categorie;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_flux_propre BEFORE INSERT OR UPDATE ON "MouvementTresorerie"
  FOR EACH ROW EXECUTE FUNCTION chk_flux_propre();

-- Un montant de reversement n'est jamais négatif.
ALTER TABLE "Reversement" ADD CONSTRAINT reversement_montant_positif CHECK ("montantDu" >= 0 AND "montantBrut" >= 0);
