# 3. API REST et workflows automatisés

Base : `/api/v1` · JSON · montants en **millimes (entiers)** dans l'API, formatés seulement à
l'affichage · dates `AAAA-MM-JJ` · pagination `?cursor=&limit=` · erreurs RFC 7807.
Chaque requête porte l'agence via le JWT ; un intercepteur écrit l'`AuditLog`.
Les opérations sensibles exigent un en-tête `Idempotency-Key`.

## 3.1 Endpoints principaux

### Authentification et utilisateurs
| Méthode | Route | Rôles | Description |
|---|---|---|---|
| POST | `/auth/login` | public | E-mail + mot de passe → défi 2FA |
| POST | `/auth/2fa/verify` | public | TOTP → JWT (15 min) + refresh |
| GET | `/me/action-du-jour` | agent, assistant | **Tableau de bord** : 5 à 10 actions priorisées + KPI |

### Clients et KYC
| Méthode | Route | Description |
|---|---|---|
| POST | `/clients` | Création (physique/morale) — contrôle des champs KYC obligatoires selon le type |
| GET | `/clients/:id` | Fiche 360° (polices, quittances, sinistres, échanges, alertes) |
| POST | `/ocr/extractions` | Upload CIN / carte grise / visite technique / permis / RNE → job OCR, renvoie `extractionId` |
| GET | `/ocr/extractions/:id` | Champs extraits + score de confiance (pré-remplissage) |
| POST | `/clients/:id/pieces-kyc` | Valide une extraction et archive la pièce (date d'expiration → alerte) |
| POST | `/clients/:id/consentements` | Consentement INPDP (données de santé…) avec preuve |
| GET | `/clients/:id/kyc/statut` | Complétude KYC, pièces expirées, niveau de risque LBC/FT |

### Polices et quittances
| Méthode | Route | Description |
|---|---|---|
| POST | `/polices` | Souscription (déclaration de risque versionnée, Art. 7-8) |
| POST | `/polices/:id/avenants` | Avenant (re-déclaration du risque si besoin) |
| POST | `/quittances/simulation` | Décomposition prime nette → TTC (appel `decomposerPrime`) |
| POST | `/polices/:id/quittances` | Émission (décomposition figée + version des paramètres fiscaux) |
| POST | `/quittances/:id/encaissements` | Encaissement (mode, valeur, alerte plafond espèces) → reçu FR/AR |
| GET | `/polices/:id/attestation` | Attestation / carte verte — **refusée si `GARANTIE_SUSPENDUE`** |

### Article 11 et recouvrement
| Méthode | Route | Description |
|---|---|---|
| GET | `/art11/dossiers?etat=` | Dossiers par état, avec compte à rebours |
| POST | `/art11/dossiers/:id/lrar` | Génère la mise en demeure FR/AR (PDF) pour l'adresse figée |
| POST | `/art11/dossiers/:id/lrar/envoi` | Enregistre n° de récépissé + date d'envoi → démarre les 20 jours |
| POST | `/art11/dossiers/:id/accuse-reception` | Archive l'AR (ne modifie pas le décompte) |
| POST | `/art11/dossiers/:id/resiliation` | Agent titulaire uniquement, état `RESILIABLE` |
| POST | `/art11/dossiers/:id/recouvrement` | Passage en recouvrement forcé |
| GET | `/recouvrement/balance-agee?par=client|branche` | Balance 0-30 / 31-60 / >60 j |
| POST | `/recouvrement/scenarios` | Scénarios de relance (canaux, délais, modèles FR/AR) |
| GET/PATCH | `/valeurs` · `/valeurs/:id` | Chèques/traites : remise, encaissement, **rejet** (déclenche `REJET_EFFET`) |
| GET | `/reversements/a-faire` | Primes encaissées à reverser par compagnie + date limite |
| POST | `/reversements` | Génère le bordereau de reversement |

### Sinistres et portail
| Méthode | Route | Description |
|---|---|---|
| POST | `/sinistres` | Ouverture guidée ; renvoie la checklist de pièces selon la branche |
| PATCH | `/sinistres/:id/etape` | Transition de workflow (Déclaration → … → Clôture) |
| POST | `/sinistres/:id/lien-suivi` | Crée un lien self-service (jeton 32 octets, haché, 30 j) + envoi SMS/WhatsApp |
| GET | `/portail/s/:token` | Vue client : étape, pièces manquantes (sans authentification forte, données minimales) |
| POST | `/portail/s/:token/pieces` | Dépôt de pièce par l'assuré (antivirus + OCR) |

### Commissions, bordereaux, trésorerie
| Méthode | Route | Description |
|---|---|---|
| CRUD | `/baremes` | Barèmes par compagnie/branche/type client/nature d'acte, datés |
| POST | `/bordereaux/import` | Upload Excel/CSV/PDF → job de parsing + rapprochement |
| GET | `/bordereaux/:id/ecarts` | Écarts typés et chiffrés |
| POST | `/bordereaux/:id/ecarts/:ecartId/reclamation` | Courrier de réclamation pré-rempli |
| POST | `/certificats-ras` | Saisie/upload d'un certificat de RAS → contrôle |
| GET | `/tresorerie/comptes/:nature/solde` | Solde TIERS / PROPRE (jamais agrégés) |
| GET | `/tresorerie/previsionnel?horizon=30|60|90` | Prévisionnel |
| GET | `/exports/comptable?mois=AAAA-MM&format=xlsx|csv` | Export pour l'expert-comptable |

### Réclamations, paramètres, audit
| Méthode | Route | Description |
|---|---|---|
| POST | `/reclamations` | Inscription au registre (numéro continu) + calcul des dates limites |
| POST | `/reclamations/:id/reponse` | Réponse motivée + pièces |
| CRUD | `/parametres-legaux` | Taux TUA, RAS, délais, plafond espèces (versionnés, source obligatoire) |
| CRUD | `/jours-feries` | Confirmation des fêtes religieuses |
| GET | `/audit?entite=&id=` | Journal d'accès (agent titulaire) |

## 3.2 Files de jobs (BullMQ) et planification

Fuseau : **Africa/Tunis**. Tous les jobs sont **idempotents** (clé unique en base, `jobId`
déterministe), rejouables et journalisés.

| Heure | Job (queue) | Ce qu'il fait | Travail humain supprimé |
|---|---|---|---|
| 00:05 | `art11.tick` | Pour chaque dossier non clos : `transitionArt11(TICK)`, exécute les effets (suspension J+21, alertes J-7/3/1, résiliable) | Suivi manuel des délais au calendrier papier |
| 00:15 | `quittances.echeances` | Crée les dossiers Art. 11 pour les quittances échues non payées | Pointage des impayés |
| 00:30 | `alertes.seuils` | J-30/15/7/1 : renouvellements, visites techniques, pièces KYC, mandats/RC pro, effets en portefeuille, réclamations | Relecture quotidienne des échéanciers |
| 00:45 | `action-du-jour.build` | Calcule et fige le top 10 priorisé de chaque utilisateur | Tri matinal |
| 01:00 | `audit.verify-chain` | Vérifie le chaînage SHA-256 de l'audit | — (contrôle de conformité) |
| 02:00 | `backup.verify` | Contrôle la sauvegarde de la nuit | — |
| 08:30 (jours ouvrables) | `relances.envoi` | Scénarios SMS/WhatsApp/e-mail FR/AR avec montant TND et n° de quittance | Appels et SMS de relance |
| 09:00 (jours ouvrables) | `valeurs.a-remettre` | Liste des chèques/traites arrivant à échéance à remettre en banque | Tri du coffre |
| 09:00 | `sinistres.sla` | Relance expert/gestionnaire compagnie si seuil dépassé | Suivi des dossiers par téléphone |
| 09:00 | `reversements.echeance` | Alerte si reversement compagnie dû sous 5 jours | Retards et écarts de caisse |
| Événement | `ocr.extract` | OCR des pièces téléversées | Saisie manuelle |
| Événement | `bordereau.import` | Parsing + `rapprocher()` + écarts | Pointage ligne à ligne |
| Événement | `courrier.pdf` | LRAR, reçus, réclamations en FR/AR | Mise en forme Word |
| Événement | `valeur.rejet` | Rejet bancaire → `REJET_EFFET` → impayé rouvert, blocage, alerte critique | Ressaisie |
| 1er du mois 06:00 | `exports.comptables` | Export du mois précédent, envoyé au comptable | Préparation de pièces |

Les relances et envois ne partent **jamais** les jours fériés ni le week-end (`CalendrierTN`) ;
un envoi programmé un jour non ouvrable est reporté au jour ouvrable suivant. Les alertes de
**préavis** sont au contraire avancées au jour ouvrable précédent.

Politique de reprise : 5 tentatives, backoff exponentiel (1 min → 1 h), puis file `dead-letter`
qui crée elle-même une alerte « Action du Jour ».

## 3.3 Séquence type : impayé → suspension

```
J+11 00:15  quittances.echeances  → DossierArt11 ECHUE→IMPAYE_CONSTATE, alerte « LRAR à envoyer »
J+11 08:00  Agent : clic « Générer LRAR » → PDF FR/AR (adresse figée) → impression
J+11        Agent/assistant : saisie n° récépissé La Poste → MISE_EN_DEMEURE_ENVOYEE (J0)
J0+13..19   relances.envoi : SMS/WhatsApp « suspension le JJ/MM/AAAA », lien de paiement
J0+20 00:05 art11.tick : alerte CRITIQUE J-1
J0+21 00:05 art11.tick : GARANTIE_SUSPENDUE → attestations bloquées, compagnie notifiée
J0+31 00:05 art11.tick : RESILIABLE → décision agent (résilier / recouvrement forcé)
```
