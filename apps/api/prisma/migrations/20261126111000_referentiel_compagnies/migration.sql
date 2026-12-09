-- Référentiel indicatif des compagnies d'assurance opérant en Tunisie, proposé à l'inscription d'un cabinet.
-- Liste à vérifier auprès du CGA (dénominations, fusions récentes) ; un cabinet peut ajouter une compagnie absente.
INSERT INTO "Compagnie" ("id", "nom") VALUES
  (gen_random_uuid(), 'AMI Assurances'),
  (gen_random_uuid(), 'Assurances BIAT'),
  (gen_random_uuid(), 'Astrée Assurances'),
  (gen_random_uuid(), 'At-Takafulia'),
  (gen_random_uuid(), 'Attijari Assurance'),
  (gen_random_uuid(), 'BH Assurance'),
  (gen_random_uuid(), 'CARTE Assurances'),
  (gen_random_uuid(), 'COMAR Assurances'),
  (gen_random_uuid(), 'CTAMA'),
  (gen_random_uuid(), 'El Amana Takaful'),
  (gen_random_uuid(), 'GAT Assurances'),
  (gen_random_uuid(), 'Lloyd Assurances'),
  (gen_random_uuid(), 'MAE Assurances'),
  (gen_random_uuid(), 'Maghrebia Assurances'),
  (gen_random_uuid(), 'STAR Assurances'),
  (gen_random_uuid(), 'Zitouna Takaful')
ON CONFLICT ("nom") DO NOTHING;
