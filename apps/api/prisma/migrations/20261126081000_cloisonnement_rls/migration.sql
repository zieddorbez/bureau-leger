-- =============================================================================
--  Cloisonnement des données par agence : Row Level Security PostgreSQL.
--  L'API se connecte avec le rôle bureau_app (ni superutilisateur, ni BYPASSRLS) et fixe,
--  au début de chaque transaction, app.agence_id = agence de l'utilisateur authentifié.
--  Sans cette variable, aucune ligne n'est visible : un oubli de filtre dans le code
--  ne peut plus exposer les données d'un autre cabinet.
--  Le propriétaire du schéma (migrations, seed, tâches système) n'est pas soumis aux politiques.
-- =============================================================================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bureau_app') THEN
    CREATE ROLE bureau_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;
-- En local : ALTER ROLE bureau_app LOGIN PASSWORD '...';  (voir README)

CREATE OR REPLACE FUNCTION app_agence() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.agence_id', true), '')::uuid $$;

GRANT USAGE ON SCHEMA public TO bureau_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO bureau_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO bureau_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO bureau_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO bureau_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO bureau_app;

-- Historique des migrations et secrets d'authentification : jamais accessibles au rôle applicatif.
REVOKE ALL ON "_prisma_migrations", "DefiConnexion", "CodeSecours" FROM bureau_app;
-- Référentiels communs à toutes les agences : lecture seule.
REVOKE INSERT, UPDATE, DELETE ON "Compagnie", "BaremeCommission", "ParametreLegal", "JourFerie" FROM bureau_app;

-- Agence : chaque cabinet ne voit que sa propre fiche.
ALTER TABLE "Agence" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Agence" USING ("id" = app_agence()) WITH CHECK ("id" = app_agence());

-- Tables portant agenceId.
ALTER TABLE "Alerte" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Alerte" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "Apporteur" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Apporteur" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "AuditLog" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "Bordereau" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Bordereau" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "CertificatRAS" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "CertificatRAS" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "ChargeFixe" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "ChargeFixe" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "Client" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Client" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "CompteTresorerie" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "CompteTresorerie" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "Document" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Document" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "Mandat" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Mandat" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "Police" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Police" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "Quittance" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Quittance" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "Reclamation" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Reclamation" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "Reversement" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Reversement" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "Utilisateur" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Utilisateur" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());
ALTER TABLE "Valeur" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Valeur" USING ("agenceId" = app_agence()) WITH CHECK ("agenceId" = app_agence());

-- Tables rattachées à un parent : visibles si le parent l'est (les politiques du parent s'appliquent dans la sous-requête).
ALTER TABLE "Adhesion" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Adhesion" USING (EXISTS (SELECT 1 FROM "Police" x WHERE x."id" = "Adhesion"."policeId")) WITH CHECK (EXISTS (SELECT 1 FROM "Police" x WHERE x."id" = "Adhesion"."policeId"));
ALTER TABLE "Avenant" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Avenant" USING (EXISTS (SELECT 1 FROM "Police" x WHERE x."id" = "Avenant"."policeId")) WITH CHECK (EXISTS (SELECT 1 FROM "Police" x WHERE x."id" = "Avenant"."policeId"));
ALTER TABLE "Commission" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Commission" USING (EXISTS (SELECT 1 FROM "Quittance" x WHERE x."id" = "Commission"."quittanceId")) WITH CHECK (EXISTS (SELECT 1 FROM "Quittance" x WHERE x."id" = "Commission"."quittanceId"));
ALTER TABLE "Consentement" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Consentement" USING (EXISTS (SELECT 1 FROM "Client" x WHERE x."id" = "Consentement"."clientId")) WITH CHECK (EXISTS (SELECT 1 FROM "Client" x WHERE x."id" = "Consentement"."clientId"));
ALTER TABLE "ControleConformite" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "ControleConformite" USING (EXISTS (SELECT 1 FROM "Mandat" x WHERE x."id" = "ControleConformite"."mandatId")) WITH CHECK (EXISTS (SELECT 1 FROM "Mandat" x WHERE x."id" = "ControleConformite"."mandatId"));
ALTER TABLE "DossierArt11" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "DossierArt11" USING (EXISTS (SELECT 1 FROM "Quittance" x WHERE x."id" = "DossierArt11"."quittanceId")) WITH CHECK (EXISTS (SELECT 1 FROM "Quittance" x WHERE x."id" = "DossierArt11"."quittanceId"));
ALTER TABLE "EcartBordereau" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "EcartBordereau" USING (EXISTS (SELECT 1 FROM "Bordereau" x WHERE x."id" = "EcartBordereau"."bordereauId")) WITH CHECK (EXISTS (SELECT 1 FROM "Bordereau" x WHERE x."id" = "EcartBordereau"."bordereauId"));
ALTER TABLE "Encaissement" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Encaissement" USING (EXISTS (SELECT 1 FROM "Quittance" x WHERE x."id" = "Encaissement"."quittanceId")) WITH CHECK (EXISTS (SELECT 1 FROM "Quittance" x WHERE x."id" = "Encaissement"."quittanceId"));
ALTER TABLE "EvenementArt11" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "EvenementArt11" USING (EXISTS (SELECT 1 FROM "DossierArt11" x WHERE x."id" = "EvenementArt11"."dossierId")) WITH CHECK (EXISTS (SELECT 1 FROM "DossierArt11" x WHERE x."id" = "EvenementArt11"."dossierId"));
ALTER TABLE "EvenementSinistre" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "EvenementSinistre" USING (EXISTS (SELECT 1 FROM "Sinistre" x WHERE x."id" = "EvenementSinistre"."sinistreId")) WITH CHECK (EXISTS (SELECT 1 FROM "Sinistre" x WHERE x."id" = "EvenementSinistre"."sinistreId"));
ALTER TABLE "HistoriqueAdresse" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "HistoriqueAdresse" USING (EXISTS (SELECT 1 FROM "Client" x WHERE x."id" = "HistoriqueAdresse"."clientId")) WITH CHECK (EXISTS (SELECT 1 FROM "Client" x WHERE x."id" = "HistoriqueAdresse"."clientId"));
ALTER TABLE "LienSuivi" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "LienSuivi" USING (EXISTS (SELECT 1 FROM "Sinistre" x WHERE x."id" = "LienSuivi"."sinistreId")) WITH CHECK (EXISTS (SELECT 1 FROM "Sinistre" x WHERE x."id" = "LienSuivi"."sinistreId"));
ALTER TABLE "LigneReversement" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "LigneReversement" USING (EXISTS (SELECT 1 FROM "Reversement" x WHERE x."id" = "LigneReversement"."reversementId")) WITH CHECK (EXISTS (SELECT 1 FROM "Reversement" x WHERE x."id" = "LigneReversement"."reversementId"));
ALTER TABLE "MouvementTresorerie" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "MouvementTresorerie" USING (EXISTS (SELECT 1 FROM "CompteTresorerie" x WHERE x."id" = "MouvementTresorerie"."compteId")) WITH CHECK (EXISTS (SELECT 1 FROM "CompteTresorerie" x WHERE x."id" = "MouvementTresorerie"."compteId"));
ALTER TABLE "PieceKyc" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "PieceKyc" USING (EXISTS (SELECT 1 FROM "Client" x WHERE x."id" = "PieceKyc"."clientId")) WITH CHECK (EXISTS (SELECT 1 FROM "Client" x WHERE x."id" = "PieceKyc"."clientId"));
ALTER TABLE "PieceSinistre" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "PieceSinistre" USING (EXISTS (SELECT 1 FROM "Sinistre" x WHERE x."id" = "PieceSinistre"."sinistreId")) WITH CHECK (EXISTS (SELECT 1 FROM "Sinistre" x WHERE x."id" = "PieceSinistre"."sinistreId"));
ALTER TABLE "Representant" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Representant" USING (EXISTS (SELECT 1 FROM "Client" x WHERE x."id" = "Representant"."clientId")) WITH CHECK (EXISTS (SELECT 1 FROM "Client" x WHERE x."id" = "Representant"."clientId"));
ALTER TABLE "Retrocession" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Retrocession" USING (EXISTS (SELECT 1 FROM "Apporteur" x WHERE x."id" = "Retrocession"."apporteurId")) WITH CHECK (EXISTS (SELECT 1 FROM "Apporteur" x WHERE x."id" = "Retrocession"."apporteurId"));
ALTER TABLE "Sinistre" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Sinistre" USING (EXISTS (SELECT 1 FROM "Police" x WHERE x."id" = "Sinistre"."policeId")) WITH CHECK (EXISTS (SELECT 1 FROM "Police" x WHERE x."id" = "Sinistre"."policeId"));
ALTER TABLE "Vehicule" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Vehicule" USING (EXISTS (SELECT 1 FROM "Police" x WHERE x."id" = "Vehicule"."policeId")) WITH CHECK (EXISTS (SELECT 1 FROM "Police" x WHERE x."id" = "Vehicule"."policeId"));
ALTER TABLE "SessionUtilisateur" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "SessionUtilisateur" USING (EXISTS (SELECT 1 FROM "Utilisateur" x WHERE x."id" = "SessionUtilisateur"."utilisateurId")) WITH CHECK (EXISTS (SELECT 1 FROM "Utilisateur" x WHERE x."id" = "SessionUtilisateur"."utilisateurId"));
