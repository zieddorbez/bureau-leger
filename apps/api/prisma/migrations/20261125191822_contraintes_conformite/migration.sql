-- Contraintes de conformité non exprimables en Prisma.

-- 1. Cohérence de la décomposition de prime (au millime près).
ALTER TABLE "Quittance" ADD CONSTRAINT quittance_ttc_coherent
  CHECK ("primeTTC" = "primeNette" + "accessoires" + "tua" + "contributionsTotal" + "timbre");

-- 2. Montants de trésorerie toujours positifs (le sens porte le signe).
ALTER TABLE "MouvementTresorerie" ADD CONSTRAINT mouvement_montant_positif CHECK ("montant" > 0);

-- 3. Séparation stricte des flux : catégories autorisées sur le compte tiers.
CREATE OR REPLACE FUNCTION chk_flux_tiers() RETURNS trigger AS $$
BEGIN
  IF (SELECT nature FROM "CompteTresorerie" WHERE id = NEW."compteId") = 'TIERS_PRIMES_COMPAGNIE'
     AND NEW.categorie NOT IN ('PRIME_ENCAISSEE','REVERSEMENT','REMBOURSEMENT_CLIENT','REJET_EFFET','COMMISSION_COMPENSEE') THEN
    RAISE EXCEPTION 'Catégorie % interdite sur le compte tiers', NEW.categorie;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_flux_tiers BEFORE INSERT OR UPDATE ON "MouvementTresorerie"
  FOR EACH ROW EXECUTE FUNCTION chk_flux_tiers();

-- 4. Journaux append-only (Loi organique 2004-63, art. 19 ; preuve des transitions Art. 11).
CREATE OR REPLACE FUNCTION interdire_modification() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Table % en écriture seule : % interdit', TG_TABLE_NAME, TG_OP;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_audit_immuable BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION interdire_modification();
CREATE TRIGGER trg_art11_immuable BEFORE UPDATE OR DELETE ON "EvenementArt11"
  FOR EACH ROW EXECUTE FUNCTION interdire_modification();
CREATE TRIGGER trg_audit_truncate BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION interdire_modification();
