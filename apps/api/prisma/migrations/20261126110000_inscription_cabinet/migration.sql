-- CreateEnum
CREATE TYPE "StatutAgence" AS ENUM ('EN_CONFIGURATION', 'ACTIVE', 'SUSPENDUE');

-- AlterTable
ALTER TABLE "Agence" ADD COLUMN     "configureeLe" TIMESTAMPTZ(3),
ADD COLUMN     "emailContact" TEXT,
ADD COLUMN     "statut" "StatutAgence" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "telephone" TEXT;

-- AlterTable
ALTER TABLE "BaremeCommission" ADD COLUMN     "agenceId" UUID;

-- CreateTable
CREATE TABLE "DemandeInscription" (
    "id" UUID NOT NULL,
    "email" CITEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "donnees" JSONB NOT NULL,
    "expireLe" TIMESTAMPTZ(3) NOT NULL,
    "confirmeeLe" TIMESTAMPTZ(3),
    "agenceId" UUID,
    "ip" TEXT,
    "creeLe" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DemandeInscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JetonReinitialisation" (
    "id" UUID NOT NULL,
    "utilisateurId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expireLe" TIMESTAMPTZ(3) NOT NULL,
    "utiliseLe" TIMESTAMPTZ(3),
    "ip" TEXT,
    "creeLe" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JetonReinitialisation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourrielSortant" (
    "id" UUID NOT NULL,
    "agenceId" UUID,
    "destinataire" TEXT NOT NULL,
    "sujet" TEXT NOT NULL,
    "texte" TEXT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'EN_ATTENTE',
    "erreur" TEXT,
    "creeLe" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "envoyeLe" TIMESTAMPTZ(3),

    CONSTRAINT "CourrielSortant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DemandeInscription_tokenHash_key" ON "DemandeInscription"("tokenHash");

-- CreateIndex
CREATE INDEX "DemandeInscription_email_idx" ON "DemandeInscription"("email");

-- CreateIndex
CREATE UNIQUE INDEX "JetonReinitialisation_tokenHash_key" ON "JetonReinitialisation"("tokenHash");

-- AddForeignKey
ALTER TABLE "JetonReinitialisation" ADD CONSTRAINT "JetonReinitialisation_utilisateurId_fkey" FOREIGN KEY ("utilisateurId") REFERENCES "Utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BaremeCommission" ADD CONSTRAINT "BaremeCommission_agenceId_fkey" FOREIGN KEY ("agenceId") REFERENCES "Agence"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- =============================================================================
--  Cloisonnement des nouvelles tables
-- =============================================================================
-- Inscriptions, liens de réinitialisation et courriels (qui contiennent des liens secrets) : propriétaire seulement.
REVOKE ALL ON "DemandeInscription", "JetonReinitialisation", "CourrielSortant" FROM bureau_app;

-- Barèmes : la plateforme fournit des barèmes de référence (agenceId nul, lecture seule) ; chaque cabinet
-- saisit les taux de ses propres mandats, visibles de lui seul et prioritaires sur la référence.
GRANT INSERT, UPDATE, DELETE ON "BaremeCommission" TO bureau_app;
ALTER TABLE "BaremeCommission" ENABLE ROW LEVEL SECURITY;
CREATE POLICY bareme_lecture ON "BaremeCommission" FOR SELECT USING ("agenceId" IS NULL OR "agenceId" = app_agence());
CREATE POLICY bareme_ecriture ON "BaremeCommission" FOR INSERT WITH CHECK ("agenceId" = app_agence());
CREATE POLICY bareme_modification ON "BaremeCommission" FOR UPDATE USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
CREATE POLICY bareme_suppression ON "BaremeCommission" FOR DELETE USING ("agenceId" = app_agence());
