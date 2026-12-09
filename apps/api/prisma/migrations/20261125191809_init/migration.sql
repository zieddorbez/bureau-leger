-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "citext";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- CreateEnum
CREATE TYPE "StatutMandat" AS ENUM ('ACTIF', 'SUSPENDU', 'RESILIE');

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('AGENT_TITULAIRE', 'ASSISTANT_POLYVALENT', 'COMPTABLE_LECTURE', 'CLIENT_PORTAIL');

-- CreateEnum
CREATE TYPE "Langue" AS ENUM ('FR', 'AR');

-- CreateEnum
CREATE TYPE "TypeClient" AS ENUM ('PERSONNE_PHYSIQUE', 'PERSONNE_MORALE');

-- CreateEnum
CREATE TYPE "NiveauRisque" AS ENUM ('FAIBLE', 'STANDARD', 'ELEVE');

-- CreateEnum
CREATE TYPE "TypePiece" AS ENUM ('CIN', 'PASSEPORT', 'CARTE_SEJOUR', 'EXTRAIT_RNE', 'STATUTS', 'PROCURATION', 'CARTE_GRISE', 'PERMIS', 'VISITE_TECHNIQUE', 'JUSTIFICATIF_ADRESSE');

-- CreateEnum
CREATE TYPE "Branche" AS ENUM ('AUTO_RC', 'AUTO_TOUS_RISQUES', 'AUTO_FLOTTE', 'SANTE_GROUPE', 'MRH', 'MR_PRO', 'INCENDIE', 'TRANSPORT_FACULTES_TERRESTRES', 'TRANSPORT_MARITIME_AERIEN', 'TRANSPORT_MARCHANDISES_EXPORT', 'VIE_EPARGNE', 'RC_DECENNALE', 'AGRICOLE', 'ASSISTANCE_VOYAGE', 'RC_GENERALE');

-- CreateEnum
CREATE TYPE "TypeContrat" AS ENUM ('INDIVIDUEL', 'COLLECTIF', 'FLOTTE');

-- CreateEnum
CREATE TYPE "Periodicite" AS ENUM ('ANNUELLE', 'SEMESTRIELLE', 'TRIMESTRIELLE', 'MENSUELLE', 'TEMPORAIRE');

-- CreateEnum
CREATE TYPE "StatutPolice" AS ENUM ('PROJET', 'EN_VIGUEUR', 'SUSPENDUE_ART11', 'RESILIEE', 'ECHUE');

-- CreateEnum
CREATE TYPE "NatureActe" AS ENUM ('AFFAIRE_NOUVELLE', 'RENOUVELLEMENT', 'AVENANT', 'ANNULATION', 'RISTOURNE');

-- CreateEnum
CREATE TYPE "StatutQuittance" AS ENUM ('EMISE', 'PARTIELLEMENT_PAYEE', 'PAYEE', 'IMPAYEE', 'ANNULEE');

-- CreateEnum
CREATE TYPE "EtatArt11" AS ENUM ('A_JOUR', 'ECHUE_NON_PAYEE', 'IMPAYE_CONSTATE', 'MISE_EN_DEMEURE_ENVOYEE', 'GARANTIE_SUSPENDUE', 'RESILIABLE', 'RESILIE', 'RECOUVREMENT_FORCE');

-- CreateEnum
CREATE TYPE "ModePaiement" AS ENUM ('ESPECES', 'CHEQUE', 'TRAITE', 'VIREMENT', 'CARTE', 'E_DINAR');

-- CreateEnum
CREATE TYPE "TypeValeur" AS ENUM ('CHEQUE', 'TRAITE');

-- CreateEnum
CREATE TYPE "StatutValeur" AS ENUM ('EN_COFFRE', 'REMIS_ENCAISSEMENT', 'ENCAISSE', 'REJETE', 'RESTITUE');

-- CreateEnum
CREATE TYPE "EtapeSinistre" AS ENUM ('DECLARATION', 'DESIGNATION_EXPERT', 'EXPERTISE_DEVIS', 'RECOURS_IDA', 'VALIDATION_INDEMNITE', 'REGLEMENT', 'CLOTURE');

-- CreateEnum
CREATE TYPE "NatureCompte" AS ENUM ('TIERS_PRIMES_COMPAGNIE', 'PROPRE_AGENCE');

-- CreateEnum
CREATE TYPE "Sens" AS ENUM ('DEBIT', 'CREDIT');

-- CreateTable
CREATE TABLE "Agence" (
    "id" UUID NOT NULL,
    "raisonSociale" TEXT NOT NULL,
    "matriculeFiscal" TEXT NOT NULL,
    "numeroRegistreCGA" TEXT NOT NULL,
    "regimeFiscal" TEXT NOT NULL,
    "tauxRasBps" INTEGER NOT NULL DEFAULT 1500,
    "adresse" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Agence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Mandat" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "compagnieId" UUID NOT NULL,
    "numeroMandat" TEXT NOT NULL,
    "dateEffet" DATE NOT NULL,
    "dateFin" DATE,
    "statut" "StatutMandat" NOT NULL DEFAULT 'ACTIF',
    "delaiReversementJ" INTEGER NOT NULL DEFAULT 30,
    "accessoiresCommissionnes" BOOLEAN NOT NULL DEFAULT false,
    "documentId" UUID,

    CONSTRAINT "Mandat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ControleConformite" (
    "id" UUID NOT NULL,
    "mandatId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "dateEcheance" DATE NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'A_FAIRE',
    "documentId" UUID,

    CONSTRAINT "ControleConformite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Compagnie" (
    "id" UUID NOT NULL,
    "nom" TEXT NOT NULL,
    "codeCGA" TEXT,
    "formatBordereau" TEXT,

    CONSTRAINT "Compagnie_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Utilisateur" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "email" CITEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "totpSecretEnc" BYTEA,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "langue" "Langue" NOT NULL DEFAULT 'FR',

    CONSTRAINT "Utilisateur_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Client" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "type" "TypeClient" NOT NULL,
    "nom" TEXT,
    "prenom" TEXT,
    "nomAr" TEXT,
    "dateNaissance" DATE,
    "nationalite" TEXT,
    "cinEnc" BYTEA,
    "cinHmac" TEXT,
    "profession" TEXT,
    "adresseProfessionnelle" JSONB,
    "denomination" TEXT,
    "formeJuridique" TEXT,
    "natureActivite" TEXT,
    "identifiantUnique" TEXT,
    "siegeSocial" JSONB,
    "adresse" JSONB NOT NULL,
    "telephone" TEXT,
    "whatsapp" TEXT,
    "email" CITEXT,
    "langueCourrier" "Langue" NOT NULL DEFAULT 'FR',
    "niveauRisqueLBC" "NiveauRisque" NOT NULL DEFAULT 'STANDARD',
    "ppe" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supprimeLe" TIMESTAMPTZ(3),

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistoriqueAdresse" (
    "id" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "adresse" JSONB NOT NULL,
    "valideDu" TIMESTAMPTZ(3) NOT NULL,
    "source" TEXT NOT NULL,

    CONSTRAINT "HistoriqueAdresse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Representant" (
    "id" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "qualite" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "cinEnc" BYTEA,
    "partCapitalBps" INTEGER,
    "documentId" UUID,

    CONSTRAINT "Representant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PieceKyc" (
    "id" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "type" "TypePiece" NOT NULL,
    "numeroEnc" BYTEA,
    "dateDelivrance" DATE,
    "dateExpiration" DATE,
    "documentId" UUID NOT NULL,
    "ocrConfiance" INTEGER,
    "verifiePar" UUID,
    "verifieLe" TIMESTAMPTZ(3),

    CONSTRAINT "PieceKyc_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Consentement" (
    "id" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "finalite" TEXT NOT NULL,
    "accorde" BOOLEAN NOT NULL,
    "canal" TEXT NOT NULL,
    "preuveDocumentId" UUID,
    "horodatage" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retireLe" TIMESTAMPTZ(3),

    CONSTRAINT "Consentement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Police" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "compagnieId" UUID NOT NULL,
    "numero" TEXT NOT NULL,
    "branche" "Branche" NOT NULL,
    "typeContrat" "TypeContrat" NOT NULL DEFAULT 'INDIVIDUEL',
    "dateEffet" DATE NOT NULL,
    "dateEcheance" DATE NOT NULL,
    "periodicite" "Periodicite" NOT NULL,
    "tacitReconduction" BOOLEAN NOT NULL DEFAULT true,
    "statut" "StatutPolice" NOT NULL DEFAULT 'EN_VIGUEUR',
    "declarationRisque" JSONB NOT NULL,
    "documentId" UUID,

    CONSTRAINT "Police_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Avenant" (
    "id" UUID NOT NULL,
    "policeId" UUID NOT NULL,
    "numero" TEXT NOT NULL,
    "nature" TEXT NOT NULL,
    "dateEffet" DATE NOT NULL,
    "declarationRisque" JSONB,
    "documentId" UUID,

    CONSTRAINT "Avenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vehicule" (
    "id" UUID NOT NULL,
    "policeId" UUID NOT NULL,
    "immatriculation" TEXT NOT NULL,
    "marque" TEXT,
    "puissanceFiscale" INTEGER,
    "dateMiseCirculation" DATE,
    "validiteVisiteTechnique" DATE,

    CONSTRAINT "Vehicule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Adhesion" (
    "id" UUID NOT NULL,
    "policeId" UUID NOT NULL,
    "adherentNom" TEXT NOT NULL,
    "adherentCinHmac" TEXT,
    "dateAdhesion" DATE NOT NULL,
    "dateSortie" DATE,
    "intermediaireChoisi" TEXT,
    "demandeChangementLe" TIMESTAMPTZ(3),

    CONSTRAINT "Adhesion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quittance" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "policeId" UUID NOT NULL,
    "numero" TEXT NOT NULL,
    "natureActe" "NatureActe" NOT NULL,
    "dateEcheance" DATE NOT NULL,
    "periodeDu" DATE NOT NULL,
    "periodeAu" DATE NOT NULL,
    "primeNette" BIGINT NOT NULL,
    "accessoires" BIGINT NOT NULL,
    "tauxTuaBps" INTEGER NOT NULL,
    "tua" BIGINT NOT NULL,
    "contributions" JSONB NOT NULL,
    "contributionsTotal" BIGINT NOT NULL,
    "timbre" BIGINT NOT NULL,
    "primeTTC" BIGINT NOT NULL,
    "assietteCommission" BIGINT NOT NULL,
    "regleFiscaleVersion" TEXT NOT NULL,
    "montantEncaisse" BIGINT NOT NULL DEFAULT 0,
    "statut" "StatutQuittance" NOT NULL DEFAULT 'EMISE',

    CONSTRAINT "Quittance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DossierArt11" (
    "id" UUID NOT NULL,
    "quittanceId" UUID NOT NULL,
    "etat" "EtatArt11" NOT NULL,
    "dateConstatImpaye" DATE,
    "lrarNumeroEnvoi" TEXT,
    "lrarDateEnvoi" DATE,
    "lrarAdresseSnapshot" JSONB,
    "lrarLangue" "Langue",
    "lrarDocumentId" UUID,
    "lrarDateAR" DATE,
    "dateFinDelaiSuspension" DATE,
    "dateEffetSuspension" DATE,
    "dateResiliablePartir" DATE,
    "parametresVersion" TEXT NOT NULL,

    CONSTRAINT "DossierArt11_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvenementArt11" (
    "id" BIGSERIAL NOT NULL,
    "dossierId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "etatAvant" "EtatArt11" NOT NULL,
    "etatApres" "EtatArt11" NOT NULL,
    "auteurId" UUID,
    "horodatage" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvenementArt11_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Encaissement" (
    "id" UUID NOT NULL,
    "quittanceId" UUID NOT NULL,
    "mode" "ModePaiement" NOT NULL,
    "montant" BIGINT NOT NULL,
    "date" DATE NOT NULL,
    "valeurId" UUID,
    "recuNumero" TEXT NOT NULL,
    "saisiPar" UUID NOT NULL,
    "alertePlafondEspeces" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Encaissement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Valeur" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "type" "TypeValeur" NOT NULL,
    "numero" TEXT NOT NULL,
    "banque" TEXT NOT NULL,
    "tireur" TEXT NOT NULL,
    "montant" BIGINT NOT NULL,
    "dateEcheance" DATE NOT NULL,
    "statut" "StatutValeur" NOT NULL DEFAULT 'EN_COFFRE',
    "dateRemise" DATE,
    "dateEncaissement" DATE,
    "dateRejet" DATE,
    "motifRejet" TEXT,

    CONSTRAINT "Valeur_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reversement" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "compagnieId" UUID NOT NULL,
    "periodeDu" DATE NOT NULL,
    "periodeAu" DATE NOT NULL,
    "montantDu" BIGINT NOT NULL,
    "dateLimite" DATE NOT NULL,
    "datePaiement" DATE,
    "statut" TEXT NOT NULL DEFAULT 'A_REVERSER',

    CONSTRAINT "Reversement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LigneReversement" (
    "id" UUID NOT NULL,
    "reversementId" UUID NOT NULL,
    "quittanceId" UUID NOT NULL,
    "montant" BIGINT NOT NULL,

    CONSTRAINT "LigneReversement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BaremeCommission" (
    "id" UUID NOT NULL,
    "compagnieId" UUID NOT NULL,
    "branche" "Branche",
    "typeClient" TEXT,
    "natureActe" "NatureActe",
    "tauxBps" INTEGER NOT NULL,
    "dateEffet" DATE NOT NULL,
    "dateFin" DATE,

    CONSTRAINT "BaremeCommission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Commission" (
    "id" UUID NOT NULL,
    "quittanceId" UUID NOT NULL,
    "baremeLigneId" TEXT,
    "assiette" BIGINT NOT NULL,
    "tauxBps" INTEGER NOT NULL,
    "brute" BIGINT NOT NULL,
    "tauxRasBps" INTEGER NOT NULL,
    "ras" BIGINT NOT NULL,
    "nette" BIGINT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'ATTENDUE',

    CONSTRAINT "Commission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bordereau" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "compagnieId" UUID NOT NULL,
    "periode" TEXT NOT NULL,
    "fichierDocumentId" UUID NOT NULL,
    "importeLe" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "totalRecu" BIGINT NOT NULL,
    "totalAttendu" BIGINT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'A_RAPPROCHER',

    CONSTRAINT "Bordereau_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EcartBordereau" (
    "id" UUID NOT NULL,
    "bordereauId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "quittanceId" UUID,
    "numeroPolice" TEXT NOT NULL,
    "attendu" BIGINT,
    "recu" BIGINT,
    "impact" BIGINT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'OUVERT',

    CONSTRAINT "EcartBordereau_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CertificatRAS" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "compagnieId" UUID NOT NULL,
    "periode" TEXT NOT NULL,
    "montantRAS" BIGINT NOT NULL,
    "documentId" UUID NOT NULL,
    "ecart" BIGINT,

    CONSTRAINT "CertificatRAS_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Apporteur" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "nom" TEXT NOT NULL,
    "tauxRetroBps" INTEGER NOT NULL,

    CONSTRAINT "Apporteur_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Retrocession" (
    "id" UUID NOT NULL,
    "apporteurId" UUID NOT NULL,
    "commissionId" UUID NOT NULL,
    "montant" BIGINT NOT NULL,

    CONSTRAINT "Retrocession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sinistre" (
    "id" UUID NOT NULL,
    "policeId" UUID NOT NULL,
    "numeroCompagnie" TEXT,
    "dateSurvenance" DATE NOT NULL,
    "dateDeclaration" DATE NOT NULL,
    "etape" "EtapeSinistre" NOT NULL DEFAULT 'DECLARATION',
    "conventionIDA" BOOLEAN NOT NULL DEFAULT false,
    "expertNom" TEXT,
    "montantEstime" BIGINT,
    "montantIndemnite" BIGINT,
    "donneesSanteEnc" BYTEA,
    "syntheseIA" TEXT,

    CONSTRAINT "Sinistre_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PieceSinistre" (
    "id" UUID NOT NULL,
    "sinistreId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "obligatoire" BOOLEAN NOT NULL,
    "documentId" UUID,
    "deposeParClient" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PieceSinistre_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LienSuivi" (
    "id" UUID NOT NULL,
    "sinistreId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expireLe" TIMESTAMPTZ(3) NOT NULL,
    "revoqueLe" TIMESTAMPTZ(3),

    CONSTRAINT "LienSuivi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reclamation" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "numeroRegistre" TEXT NOT NULL,
    "dateReception" DATE NOT NULL,
    "canal" TEXT NOT NULL,
    "objet" TEXT NOT NULL,
    "dateLimiteAccuse" DATE NOT NULL,
    "dateLimiteReponse" DATE NOT NULL,
    "reponseMotivee" TEXT,
    "dateReponse" DATE,
    "statut" TEXT NOT NULL DEFAULT 'OUVERTE',

    CONSTRAINT "Reclamation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompteTresorerie" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "nature" "NatureCompte" NOT NULL,
    "libelle" TEXT NOT NULL,
    "rib" TEXT,

    CONSTRAINT "CompteTresorerie_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MouvementTresorerie" (
    "id" UUID NOT NULL,
    "compteId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "sens" "Sens" NOT NULL,
    "montant" BIGINT NOT NULL,
    "categorie" TEXT NOT NULL,
    "pieceRef" TEXT,
    "rapproche" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "MouvementTresorerie_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChargeFixe" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "categorie" TEXT NOT NULL,
    "montant" BIGINT NOT NULL,
    "jourDuMois" INTEGER NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ChargeFixe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "categorie" TEXT NOT NULL,
    "cleStockage" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "taille" INTEGER NOT NULL,
    "ocr" JSONB,
    "conserverJusquau" DATE,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Alerte" (
    "id" UUID NOT NULL,
    "agenceId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "objetType" TEXT NOT NULL,
    "objetId" UUID NOT NULL,
    "seuil" INTEGER,
    "echeance" DATE NOT NULL,
    "score" INTEGER NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'OUVERTE',
    "traiteePar" UUID,
    "traiteeLe" TIMESTAMPTZ(3),

    CONSTRAINT "Alerte_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JourFerie" (
    "date" DATE NOT NULL,
    "libelle" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "confirme" BOOLEAN NOT NULL,

    CONSTRAINT "JourFerie_pkey" PRIMARY KEY ("date")
);

-- CreateTable
CREATE TABLE "ParametreLegal" (
    "id" UUID NOT NULL,
    "cle" TEXT NOT NULL,
    "valeur" JSONB NOT NULL,
    "dateEffet" DATE NOT NULL,
    "dateFin" DATE,
    "source" TEXT NOT NULL,
    "verifie" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ParametreLegal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" BIGSERIAL NOT NULL,
    "agenceId" UUID NOT NULL,
    "acteurId" UUID,
    "acteurRole" TEXT,
    "action" TEXT NOT NULL,
    "entite" TEXT NOT NULL,
    "entiteId" TEXT NOT NULL,
    "champs" TEXT[],
    "avant" JSONB,
    "apres" JSONB,
    "ip" TEXT,
    "userAgent" TEXT,
    "horodatage" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "prevHash" TEXT NOT NULL,
    "hash" TEXT NOT NULL,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Agence_matriculeFiscal_key" ON "Agence"("matriculeFiscal");

-- CreateIndex
CREATE UNIQUE INDEX "Agence_numeroRegistreCGA_key" ON "Agence"("numeroRegistreCGA");

-- CreateIndex
CREATE UNIQUE INDEX "Mandat_agenceId_compagnieId_numeroMandat_key" ON "Mandat"("agenceId", "compagnieId", "numeroMandat");

-- CreateIndex
CREATE UNIQUE INDEX "Compagnie_nom_key" ON "Compagnie"("nom");

-- CreateIndex
CREATE UNIQUE INDEX "Utilisateur_agenceId_email_key" ON "Utilisateur"("agenceId", "email");

-- CreateIndex
CREATE INDEX "Client_agenceId_identifiantUnique_idx" ON "Client"("agenceId", "identifiantUnique");

-- CreateIndex
CREATE UNIQUE INDEX "Client_agenceId_cinHmac_key" ON "Client"("agenceId", "cinHmac");

-- CreateIndex
CREATE INDEX "PieceKyc_dateExpiration_idx" ON "PieceKyc"("dateExpiration");

-- CreateIndex
CREATE INDEX "Police_agenceId_dateEcheance_idx" ON "Police"("agenceId", "dateEcheance");

-- CreateIndex
CREATE UNIQUE INDEX "Police_compagnieId_numero_key" ON "Police"("compagnieId", "numero");

-- CreateIndex
CREATE INDEX "Vehicule_validiteVisiteTechnique_idx" ON "Vehicule"("validiteVisiteTechnique");

-- CreateIndex
CREATE INDEX "Quittance_agenceId_statut_dateEcheance_idx" ON "Quittance"("agenceId", "statut", "dateEcheance");

-- CreateIndex
CREATE UNIQUE INDEX "Quittance_policeId_numero_key" ON "Quittance"("policeId", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "DossierArt11_quittanceId_key" ON "DossierArt11"("quittanceId");

-- CreateIndex
CREATE INDEX "DossierArt11_etat_dateEffetSuspension_idx" ON "DossierArt11"("etat", "dateEffetSuspension");

-- CreateIndex
CREATE UNIQUE INDEX "Encaissement_recuNumero_key" ON "Encaissement"("recuNumero");

-- CreateIndex
CREATE INDEX "Valeur_agenceId_statut_dateEcheance_idx" ON "Valeur"("agenceId", "statut", "dateEcheance");

-- CreateIndex
CREATE UNIQUE INDEX "Commission_quittanceId_key" ON "Commission"("quittanceId");

-- CreateIndex
CREATE INDEX "Sinistre_etape_idx" ON "Sinistre"("etape");

-- CreateIndex
CREATE UNIQUE INDEX "LienSuivi_tokenHash_key" ON "LienSuivi"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "Reclamation_agenceId_numeroRegistre_key" ON "Reclamation"("agenceId", "numeroRegistre");

-- CreateIndex
CREATE INDEX "MouvementTresorerie_compteId_date_idx" ON "MouvementTresorerie"("compteId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Document_cleStockage_key" ON "Document"("cleStockage");

-- CreateIndex
CREATE INDEX "Alerte_agenceId_statut_score_idx" ON "Alerte"("agenceId", "statut", "score");

-- CreateIndex
CREATE UNIQUE INDEX "Alerte_objetType_objetId_type_seuil_key" ON "Alerte"("objetType", "objetId", "type", "seuil");

-- CreateIndex
CREATE UNIQUE INDEX "ParametreLegal_cle_dateEffet_key" ON "ParametreLegal"("cle", "dateEffet");

-- CreateIndex
CREATE UNIQUE INDEX "AuditLog_hash_key" ON "AuditLog"("hash");

-- CreateIndex
CREATE INDEX "AuditLog_agenceId_entite_entiteId_idx" ON "AuditLog"("agenceId", "entite", "entiteId");

-- CreateIndex
CREATE INDEX "AuditLog_agenceId_horodatage_idx" ON "AuditLog"("agenceId", "horodatage");

-- AddForeignKey
ALTER TABLE "Mandat" ADD CONSTRAINT "Mandat_agenceId_fkey" FOREIGN KEY ("agenceId") REFERENCES "Agence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mandat" ADD CONSTRAINT "Mandat_compagnieId_fkey" FOREIGN KEY ("compagnieId") REFERENCES "Compagnie"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControleConformite" ADD CONSTRAINT "ControleConformite_mandatId_fkey" FOREIGN KEY ("mandatId") REFERENCES "Mandat"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Utilisateur" ADD CONSTRAINT "Utilisateur_agenceId_fkey" FOREIGN KEY ("agenceId") REFERENCES "Agence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_agenceId_fkey" FOREIGN KEY ("agenceId") REFERENCES "Agence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistoriqueAdresse" ADD CONSTRAINT "HistoriqueAdresse_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Representant" ADD CONSTRAINT "Representant_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PieceKyc" ADD CONSTRAINT "PieceKyc_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PieceKyc" ADD CONSTRAINT "PieceKyc_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consentement" ADD CONSTRAINT "Consentement_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Police" ADD CONSTRAINT "Police_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Police" ADD CONSTRAINT "Police_compagnieId_fkey" FOREIGN KEY ("compagnieId") REFERENCES "Compagnie"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Avenant" ADD CONSTRAINT "Avenant_policeId_fkey" FOREIGN KEY ("policeId") REFERENCES "Police"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicule" ADD CONSTRAINT "Vehicule_policeId_fkey" FOREIGN KEY ("policeId") REFERENCES "Police"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Adhesion" ADD CONSTRAINT "Adhesion_policeId_fkey" FOREIGN KEY ("policeId") REFERENCES "Police"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quittance" ADD CONSTRAINT "Quittance_policeId_fkey" FOREIGN KEY ("policeId") REFERENCES "Police"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DossierArt11" ADD CONSTRAINT "DossierArt11_quittanceId_fkey" FOREIGN KEY ("quittanceId") REFERENCES "Quittance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvenementArt11" ADD CONSTRAINT "EvenementArt11_dossierId_fkey" FOREIGN KEY ("dossierId") REFERENCES "DossierArt11"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Encaissement" ADD CONSTRAINT "Encaissement_quittanceId_fkey" FOREIGN KEY ("quittanceId") REFERENCES "Quittance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Encaissement" ADD CONSTRAINT "Encaissement_valeurId_fkey" FOREIGN KEY ("valeurId") REFERENCES "Valeur"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LigneReversement" ADD CONSTRAINT "LigneReversement_reversementId_fkey" FOREIGN KEY ("reversementId") REFERENCES "Reversement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LigneReversement" ADD CONSTRAINT "LigneReversement_quittanceId_fkey" FOREIGN KEY ("quittanceId") REFERENCES "Quittance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BaremeCommission" ADD CONSTRAINT "BaremeCommission_compagnieId_fkey" FOREIGN KEY ("compagnieId") REFERENCES "Compagnie"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Commission" ADD CONSTRAINT "Commission_quittanceId_fkey" FOREIGN KEY ("quittanceId") REFERENCES "Quittance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bordereau" ADD CONSTRAINT "Bordereau_compagnieId_fkey" FOREIGN KEY ("compagnieId") REFERENCES "Compagnie"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EcartBordereau" ADD CONSTRAINT "EcartBordereau_bordereauId_fkey" FOREIGN KEY ("bordereauId") REFERENCES "Bordereau"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Retrocession" ADD CONSTRAINT "Retrocession_apporteurId_fkey" FOREIGN KEY ("apporteurId") REFERENCES "Apporteur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Retrocession" ADD CONSTRAINT "Retrocession_commissionId_fkey" FOREIGN KEY ("commissionId") REFERENCES "Commission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sinistre" ADD CONSTRAINT "Sinistre_policeId_fkey" FOREIGN KEY ("policeId") REFERENCES "Police"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PieceSinistre" ADD CONSTRAINT "PieceSinistre_sinistreId_fkey" FOREIGN KEY ("sinistreId") REFERENCES "Sinistre"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LienSuivi" ADD CONSTRAINT "LienSuivi_sinistreId_fkey" FOREIGN KEY ("sinistreId") REFERENCES "Sinistre"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reclamation" ADD CONSTRAINT "Reclamation_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompteTresorerie" ADD CONSTRAINT "CompteTresorerie_agenceId_fkey" FOREIGN KEY ("agenceId") REFERENCES "Agence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MouvementTresorerie" ADD CONSTRAINT "MouvementTresorerie_compteId_fkey" FOREIGN KEY ("compteId") REFERENCES "CompteTresorerie"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
