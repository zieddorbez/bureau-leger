-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "citext";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- AlterTable
ALTER TABLE "Bordereau" ADD COLUMN     "apparies" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "importePar" UUID,
ADD COLUMN     "nbLignes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "rejets" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "sha256" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "CertificatRAS" ADD COLUMN     "conforme" BOOLEAN,
ADD COLUMN     "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "rasCalculee" BIGINT;

-- AlterTable
ALTER TABLE "Commission" ADD COLUMN     "bordereauId" UUID;

-- AlterTable
ALTER TABLE "EcartBordereau" ADD COLUMN     "commentaire" TEXT,
ADD COLUMN     "detail" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "numeroQuittance" TEXT,
ADD COLUMN     "reclamationDocumentId" UUID,
ADD COLUMN     "traiteLe" TIMESTAMPTZ(3),
ADD COLUMN     "traitePar" UUID;

-- CreateIndex
CREATE INDEX "Bordereau_agenceId_periode_idx" ON "Bordereau"("agenceId", "periode");

-- CreateIndex
CREATE UNIQUE INDEX "Bordereau_agenceId_compagnieId_sha256_key" ON "Bordereau"("agenceId", "compagnieId", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "CertificatRAS_agenceId_compagnieId_periode_key" ON "CertificatRAS"("agenceId", "compagnieId", "periode");

-- AddForeignKey
ALTER TABLE "Commission" ADD CONSTRAINT "Commission_bordereauId_fkey" FOREIGN KEY ("bordereauId") REFERENCES "Bordereau"("id") ON DELETE SET NULL ON UPDATE CASCADE;

