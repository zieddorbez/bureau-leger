-- CreateEnum
CREATE TYPE "CanalMessage" AS ENUM ('SMS', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "StatutMessage" AS ENUM ('EN_ATTENTE', 'ENVOYE', 'DELIVRE', 'LU', 'ECHEC', 'NON_CONFIGURE');

-- CreateTable
CREATE TABLE "MessageSortant" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "clientId" UUID,
    "canal" "CanalMessage" NOT NULL,
    "modele" TEXT NOT NULL,
    "langue" "Langue" NOT NULL,
    "destinataire" TEXT NOT NULL,
    "texte" TEXT NOT NULL,
    "segments" INTEGER NOT NULL DEFAULT 1,
    "statut" "StatutMessage" NOT NULL DEFAULT 'EN_ATTENTE',
    "fournisseur" TEXT NOT NULL,
    "idFournisseur" TEXT,
    "erreur" TEXT,
    "objetType" TEXT,
    "objetId" UUID,
    "cle" TEXT,
    "automatique" BOOLEAN NOT NULL DEFAULT false,
    "envoyeParId" UUID,
    "creeLe" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "envoyeLe" TIMESTAMPTZ(3),
    "delivreLe" TIMESTAMPTZ(3),

    CONSTRAINT "MessageSortant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MessageEntrant" (
    "id" UUID NOT NULL,
    "agenceId" UUID,
    "canal" "CanalMessage" NOT NULL,
    "de" TEXT NOT NULL,
    "texte" TEXT NOT NULL,
    "fournisseur" TEXT NOT NULL,
    "arret" BOOLEAN NOT NULL DEFAULT false,
    "recuLe" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageEntrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OppositionMessage" (
    "canal" "CanalMessage" NOT NULL,
    "numero" TEXT NOT NULL,
    "depuis" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT NOT NULL,

    CONSTRAINT "OppositionMessage_pkey" PRIMARY KEY ("canal","numero")
);

-- CreateTable
CREATE TABLE "ParametresMessages" (
    "agenceId" UUID NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT false,
    "canalPrefere" "CanalMessage" NOT NULL DEFAULT 'WHATSAPP',
    "renouvellement" BOOLEAN NOT NULL DEFAULT true,
    "impaye" BOOLEAN NOT NULL DEFAULT true,
    "visiteTechnique" BOOLEAN NOT NULL DEFAULT true,
    "piecesSinistre" BOOLEAN NOT NULL DEFAULT true,
    "delais" JSONB NOT NULL,
    "modifieLe" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ParametresMessages_pkey" PRIMARY KEY ("agenceId")
);

-- CreateIndex
CREATE INDEX "MessageSortant_agenceId_creeLe_idx" ON "MessageSortant"("agenceId", "creeLe");

-- CreateIndex
CREATE INDEX "MessageSortant_idFournisseur_idx" ON "MessageSortant"("idFournisseur");

-- CreateIndex
CREATE INDEX "MessageSortant_destinataire_idx" ON "MessageSortant"("destinataire");

-- CreateIndex
CREATE UNIQUE INDEX "MessageSortant_agenceId_cle_key" ON "MessageSortant"("agenceId", "cle");

-- CreateIndex
CREATE INDEX "MessageEntrant_agenceId_recuLe_idx" ON "MessageEntrant"("agenceId", "recuLe");

-- AddForeignKey
ALTER TABLE "MessageSortant" ADD CONSTRAINT "MessageSortant_agenceId_fkey" FOREIGN KEY ("agenceId") REFERENCES "Agence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageSortant" ADD CONSTRAINT "MessageSortant_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParametresMessages" ADD CONSTRAINT "ParametresMessages_agenceId_fkey" FOREIGN KEY ("agenceId") REFERENCES "Agence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
--  Cloisonnement des relances
-- =============================================================================
-- Journal des messages : chaque cabinet ne voit et n'écrit que les siens ; pas de suppression (preuve des envois).
REVOKE DELETE ON "MessageSortant" FROM bureau_app;
ALTER TABLE "MessageSortant" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "MessageSortant" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());

-- Réponses reçues : écrites par les webhooks (propriétaire), lues par le cabinet concerné.
REVOKE INSERT, UPDATE, DELETE ON "MessageEntrant" FROM bureau_app;
ALTER TABLE "MessageEntrant" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_lecture ON "MessageEntrant" FOR SELECT USING ("agenceId" = app_agence());

-- Liste d'opposition commune à la plateforme : propriétaire seulement (elle contient les numéros de tous les cabinets).
REVOKE ALL ON "OppositionMessage" FROM bureau_app;

ALTER TABLE "ParametresMessages" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "ParametresMessages" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
