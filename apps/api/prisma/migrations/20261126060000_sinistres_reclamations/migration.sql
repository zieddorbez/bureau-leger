

-- AlterTable
ALTER TABLE "PieceSinistre" ADD COLUMN     "deposeLe" TIMESTAMPTZ(3),
ADD COLUMN     "libelle" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Reclamation" ADD COLUMN     "accuseDocumentId" UUID,
ADD COLUMN     "categorie" TEXT NOT NULL DEFAULT 'AUTRE',
ADD COLUMN     "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "dateAccuse" DATE,
ADD COLUMN     "issue" TEXT,
ADD COLUMN     "policeId" UUID,
ADD COLUMN     "reponseDocumentId" UUID,
ADD COLUMN     "sinistreId" UUID,
ADD COLUMN     "traitePar" UUID;

-- AlterTable
ALTER TABLE "Sinistre" ADD COLUMN     "alerteCouverture" TEXT,
ADD COLUMN     "circonstances" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "corporel" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "creePar" UUID,
ADD COLUMN     "dateEtape" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "dateLimiteDeclaration" DATE,
ADD COLUMN     "dateReglement" DATE,
ADD COLUMN     "declarationHorsDelai" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lieu" TEXT,
ADD COLUMN     "motifCloture" TEXT,
ADD COLUMN     "nature" TEXT NOT NULL DEFAULT 'ACCIDENT',
ADD COLUMN     "tiersImplique" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "EvenementSinistre" (
    "id" BIGSERIAL NOT NULL,
    "sinistreId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "auteurId" UUID,
    "horodatage" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvenementSinistre_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EvenementSinistre_sinistreId_horodatage_idx" ON "EvenementSinistre"("sinistreId", "horodatage");

-- AddForeignKey
ALTER TABLE "EvenementSinistre" ADD CONSTRAINT "EvenementSinistre_sinistreId_fkey" FOREIGN KEY ("sinistreId") REFERENCES "Sinistre"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reclamation" ADD CONSTRAINT "Reclamation_sinistreId_fkey" FOREIGN KEY ("sinistreId") REFERENCES "Sinistre"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Journal sinistre inaltérable.
CREATE TRIGGER evenement_sinistre_immuable BEFORE UPDATE OR DELETE ON "EvenementSinistre"
  FOR EACH ROW EXECUTE FUNCTION interdire_modification();

-- Registre des réclamations (CGA 2023-01) : aucune suppression, identité de la réclamation figée.
CREATE OR REPLACE FUNCTION chk_registre_reclamations() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Registre des réclamations : suppression interdite';
  END IF;
  IF NEW."numeroRegistre" <> OLD."numeroRegistre" OR NEW."dateReception" <> OLD."dateReception"
     OR NEW."objet" <> OLD."objet" OR NEW."clientId" <> OLD."clientId" OR NEW."agenceId" <> OLD."agenceId" THEN
    RAISE EXCEPTION 'Registre des réclamations : numéro, date de réception, client et objet ne sont pas modifiables';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER registre_reclamations BEFORE UPDATE OR DELETE ON "Reclamation"
  FOR EACH ROW EXECUTE FUNCTION chk_registre_reclamations();
