-- CreateExtension

-- CreateExtension

-- DropIndex
DROP INDEX "Utilisateur_agenceId_email_key";

-- AlterTable
ALTER TABLE "Utilisateur" ADD COLUMN     "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "derniereConnexion" TIMESTAMPTZ(3),
ADD COLUMN     "doitChangerMotDePasse" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "echecsConnexion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "motDePasseChangeLe" TIMESTAMPTZ(3),
ADD COLUMN     "motDePasseHash" TEXT,
ADD COLUMN     "totpActif" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "totpDernierPas" INTEGER,
ADD COLUMN     "verrouilleJusquA" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "SessionUtilisateur" (
    "id" UUID NOT NULL,
    "utilisateurId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "creeLe" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "derniereActivite" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expireLe" TIMESTAMPTZ(3) NOT NULL,
    "revoqueLe" TIMESTAMPTZ(3),
    "motifRevocation" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "SessionUtilisateur_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DefiConnexion" (
    "id" UUID NOT NULL,
    "utilisateurId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "secretEnc" BYTEA,
    "tentatives" INTEGER NOT NULL DEFAULT 0,
    "expireLe" TIMESTAMPTZ(3) NOT NULL,
    "consommeLe" TIMESTAMPTZ(3),
    "creeLe" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DefiConnexion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CodeSecours" (
    "id" UUID NOT NULL,
    "utilisateurId" UUID NOT NULL,
    "codeHash" TEXT NOT NULL,
    "utiliseLe" TIMESTAMPTZ(3),

    CONSTRAINT "CodeSecours_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SessionUtilisateur_tokenHash_key" ON "SessionUtilisateur"("tokenHash");

-- CreateIndex
CREATE INDEX "SessionUtilisateur_utilisateurId_idx" ON "SessionUtilisateur"("utilisateurId");

-- CreateIndex
CREATE UNIQUE INDEX "DefiConnexion_tokenHash_key" ON "DefiConnexion"("tokenHash");

-- CreateIndex
CREATE INDEX "CodeSecours_utilisateurId_idx" ON "CodeSecours"("utilisateurId");

-- CreateIndex
CREATE UNIQUE INDEX "Utilisateur_email_key" ON "Utilisateur"("email");

-- AddForeignKey
ALTER TABLE "SessionUtilisateur" ADD CONSTRAINT "SessionUtilisateur_utilisateurId_fkey" FOREIGN KEY ("utilisateurId") REFERENCES "Utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DefiConnexion" ADD CONSTRAINT "DefiConnexion_utilisateurId_fkey" FOREIGN KEY ("utilisateurId") REFERENCES "Utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodeSecours" ADD CONSTRAINT "CodeSecours_utilisateurId_fkey" FOREIGN KEY ("utilisateurId") REFERENCES "Utilisateur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

