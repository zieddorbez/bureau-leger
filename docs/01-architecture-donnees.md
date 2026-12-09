# 1. Architecture système et modèle de données

## 1.1 Vue d'ensemble

```
┌──────────────────────────── Navigateur (ordinateur / tablette) ────────────────────────────┐
│ Next.js 15 (App Router, TypeScript) · Tailwind · shadcn/ui · next-intl (FR / AR + RTL)      │
│  ├─ Back-office agent / assistant / comptable        ├─ Portail client (lien sinistre)      │
└───────────────┬─────────────────────────────────────────────────────┬─────────────────────┘
                │ HTTPS (TLS 1.3) · JWT court + refresh · 2FA TOTP       │ jeton opaque signé
┌───────────────▼─────────────────────────────────────────────────────▼─────────────────────┐
│ API NestJS (TypeScript)  — modules : clients-kyc · polices · quittances · art11 · sinistres │
│   recouvrement · commissions · bordereaux · tresorerie · reclamations · alertes · documents │
│   Guards RBAC (CASL) · Interceptor d'audit (Art. 19 Loi 2004-63) · Validation Zod           │
│   ▲ importe @cabinet/core-metier (règles pures, testées : money, prime, article11, …)       │
└───────┬──────────────────┬───────────────────┬──────────────────┬──────────────────────────┘
        │                  │                   │                  │
┌───────▼───────┐  ┌───────▼───────┐  ┌────────▼────────┐  ┌──────▼──────────────────────────┐
│ PostgreSQL 16 │  │ Redis 7       │  │ Stockage S3-     │  │ Workers BullMQ                  │
│ RLS multi-    │  │ BullMQ queues │  │ compatible chiffré│  │ cron · relances · OCR · PDF ·   │
│ agence, audit │  │ cache, verrous│  │ (SSE-KMS)        │  │ import bordereaux · IA          │
│ immuable      │  └───────────────┘  └──────────────────┘  └──────┬──────────────────────────┘
└───────────────┘                                                  │
                         Passerelles : SMS (opérateur tunisien) · WhatsApp Business API ·
                         e-mail (SMTP) · OCR (moteur auto-hébergé) · LLM (voir 1.5)
```

**Principe clé :** toutes les règles qui engagent la responsabilité du cabinet (montants, délais
légaux, transitions Art. 11, commissions) vivent dans un paquet **pur et sans I/O**
(`core/`, livré avec ses tests). L'API et les workers ne font qu'orchestrer : ils lisent la base,
appellent la règle, persistent le résultat et exécutent les effets retournés.

## 1.2 Choix techniques

| Sujet | Choix | Raison |
|---|---|---|
| Backend | **NestJS** (plutôt que FastAPI) | Un seul langage (TypeScript) partagé avec le front et le paquet de règles ; BullMQ natif. |
| ORM | Prisma 5 + SQL brut pour RLS, triggers et audit | Schéma lisible ; les contraintes critiques restent en SQL. |
| Montants | `BIGINT` en millimes | Aucun flottant ; somme exacte des composantes de quittance. |
| Dates légales | `DATE` (date civile Africa/Tunis) | Les délais légaux se comptent en jours, pas en heures UTC. |
| Multi-tenant | 1 base, `agence_id` + **Row Level Security** | Isolation forte, une seule infra à sauvegarder. |
| Files | BullMQ (Redis) | Jobs répétables (cron), retries exponentiels, idempotence par `jobId`. |
| Documents | S3-compatible (MinIO ou fournisseur local) + SSE-KMS | Hébergement en Tunisie (Loi 2004-63, transferts hors territoire). |
| PDF / courriers | Gabarits HTML → PDF (Gotenberg/Chromium), polices arabes embarquées | LRAR FR/AR identiques à l'impression. |

## 1.3 Sécurité et conformité INPDP (Loi organique 2004-63)

- **Chiffrement en transit** : TLS 1.3 partout, HSTS ; mTLS entre API et workers.
- **Chiffrement au repos** : disques chiffrés + chiffrement **colonne** pour CIN et données de santé
  (`Bytes` chiffré par clé d'enveloppe KMS ; recherche par empreinte HMAC `cinHmac`).
- **Données de santé** : lecture conditionnée à un `Consentement{finalite:'DONNEES_SANTE', accorde:true}`
  non retiré (guard dédié) ; chaque lecture est journalisée.
- **Journal d'audit (art. 19)** : table `AuditLog` en INSERT seul (`REVOKE UPDATE, DELETE`),
  chaînage SHA-256 `hash = sha256(prevHash ‖ ligne)` vérifié chaque nuit ; les **lectures** de
  fiches sensibles sont aussi tracées (interceptor NestJS).
- **Localisation** : hébergement et sauvegardes en Tunisie ; tout transfert (LLM, OCR SaaS,
  WhatsApp) passe par un registre des transferts et une autorisation INPDP le cas échéant.
  Par défaut : OCR et LLM **auto-hébergés**, ou données pseudonymisées avant envoi.
- **Sauvegardes** : `pg_basebackup` + WAL archivés chiffrés, quotidien complet, rétention 30 j,
  test de restauration mensuel automatisé.
- **RBAC** :

| Ressource | Agent titulaire | Assistant polyvalent | Comptable (lecture) | Client portail |
|---|---|---|---|---|
| Clients / KYC | CRUD | CRU (pas de suppression) | Lecture sans pièces | Sa fiche |
| Données de santé | Lecture si consentement | Lecture si consentement | ✗ | Ses pièces |
| Quittances / encaissements | CRUD | CRU | Lecture | Ses quittances |
| Art. 11 : envoyer LRAR | ✓ | ✓ (validation agent paramétrable) | ✗ | ✗ |
| Art. 11 : résilier | ✓ | ✗ | ✗ | ✗ |
| Barèmes, paramètres légaux | ✓ | ✗ | Lecture | ✗ |
| Trésorerie / exports | ✓ | Lecture | Lecture + export | ✗ |
| Journal d'audit | Lecture | ✗ | ✗ | ✗ |

2FA TOTP obligatoire pour tous les rôles internes ; OTP SMS pour le portail client.

## 1.4 Modèle de données

Le schéma complet est dans [`prisma/schema.prisma`](../prisma/schema.prisma) (validé par `prisma validate`).

```
Agence ─┬─ Mandat ── Compagnie ─┬─ BaremeCommission
        │     └─ ControleConformite (CGA 1/19)    ├─ Bordereau ── EcartBordereau
        ├─ Utilisateur (Role)                       └─ Police
        ├─ Client ─┬─ PieceKyc ── Document          
        │          ├─ Representant / HistoriqueAdresse / Consentement
        │          ├─ Reclamation (CGA 2023-01)
        │          └─ Police ─┬─ Avenant · Vehicule · Adhesion (CGA 03/2022)
        │                     ├─ Sinistre ── PieceSinistre · LienSuivi
        │                     └─ Quittance ─┬─ DossierArt11 ── EvenementArt11 (append-only)
        │                                   ├─ Encaissement ── Valeur (chèque/traite)
        │                                   ├─ Commission ── Retrocession ── Apporteur
        │                                   └─ LigneReversement ── Reversement
        └─ CompteTresorerie (TIERS | PROPRE) ── MouvementTresorerie
Transverse : Alerte · JourFerie · ParametreLegal (versionné) · AuditLog (chaîné)
```

### Contraintes SQL à ajouter en migration manuelle (hors Prisma)

```sql
-- Montants cohérents sur la quittance (contributionsTotal = somme du JSON, alimentée par l'API)
ALTER TABLE "Quittance" ADD CONSTRAINT quittance_ttc_coherent
  CHECK ("primeTTC" = "primeNette" + "accessoires" + "tua" + "contributionsTotal" + "timbre");

-- Séparation stricte des flux : un mouvement TIERS ne peut avoir pour catégorie une charge
CREATE FUNCTION chk_flux_tiers() RETURNS trigger AS $$
BEGIN
  IF (SELECT nature FROM "CompteTresorerie" WHERE id = NEW."compteId") = 'TIERS_PRIMES_COMPAGNIE'
     AND NEW.categorie NOT IN ('PRIME_ENCAISSEE','REVERSEMENT','REMBOURSEMENT_CLIENT','REJET_EFFET',
                               'COMMISSION_COMPENSEE') THEN
    RAISE EXCEPTION 'Catégorie % interdite sur le compte tiers', NEW.categorie;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Audit immuable
REVOKE UPDATE, DELETE, TRUNCATE ON "AuditLog" FROM app_user;
REVOKE UPDATE, DELETE, TRUNCATE ON "EvenementArt11" FROM app_user;

-- RLS
ALTER TABLE "Client" ENABLE ROW LEVEL SECURITY;
CREATE POLICY agence_isolation ON "Client"
  USING ("agenceId" = current_setting('app.agence_id')::uuid);
```

### Règle d'or de trésorerie

| Compte | Entrées | Sorties | Ce que l'agent voit |
|---|---|---|---|
| **TIERS – Primes compagnie** | Encaissements clients (TTC) | Reversements compagnie, remboursements | « Argent qui n'est pas à moi » + dette envers chaque compagnie |
| **PROPRE – Agence** | Commissions **nettes** de RAS | Loyer, CNSS, salaires, télécom, fournitures, impôts | Chiffre d'affaires réel et résultat |

Si le mandat autorise la compensation (l'agent retient sa commission sur le reversement), le
système génère **deux** écritures liées (`COMMISSION_COMPENSEE` au débit du compte tiers, crédit
du compte propre) : la séparation reste lisible.

## 1.5 Intelligence artificielle et OCR

- **OCR** : CIN (recto/verso, arabe + latin), carte grise, visite technique, permis, extrait RNE,
  bordereaux PDF. Chaque champ extrait porte un score de confiance : au-dessous de 90 %, le champ
  est surligné pour validation humaine ; rien n'est enregistré sans un clic de validation.
- **LLM** : brouillons de courriers (FR/AR), synthèse de dossier sinistre, réponse type aux
  réclamations. L'IA **ne décide jamais** d'une transition légale (suspension, résiliation) :
  celles-ci viennent exclusivement de l'automate déterministe.
