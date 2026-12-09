# 5. Plan de tests unitaires et de conformité légale

## 5.1 Stratégie

| Niveau | Outil | Portée | Bloquant en CI |
|---|---|---|---|
| Unitaires règles métier | `node:test` (paquet `core`) | Calculs, délais, automate, rapprochement | Oui, 100 % des tests |
| Propriétés (invariants) | boucles déterministes (puis `fast-check`) | Somme TTC, symétrie ristourne, répartition | Oui |
| Intégration API | Jest + Testcontainers (PostgreSQL, Redis) | RLS, RBAC, audit, idempotence des jobs | Oui |
| Contrats d'import | Fichiers bordereaux anonymisés par compagnie | Parseurs Excel/CSV/PDF | Oui |
| Bout en bout | Playwright (FR et AR, 1280 px et 820 px) | Parcours Action du Jour, LRAR, encaissement | Oui (parcours critiques) |
| Sécurité | ZAP baseline, `npm audit`, revue RBAC | OWASP Top 10, données de santé | Oui (sévérité haute) |
| Recette conformité | Checklist signée par l'agent + expert-comptable | Paramètres légaux, gabarits LRAR | Avant chaque mise en production |

**Couverture minimale** : 100 % des branches de `article11.ts`, `prime.ts`, `commissions.ts`,
`bordereau.ts` ; 90 % sur le reste du paquet `core`.

Les tests marqués ✅ existent déjà dans `core/test` (**49 tests, tous verts**, `npm test`).

## 5.2 Matrice de conformité

### A. Code des assurances

| Réf. | Exigence | Cas de test | Statut |
|---|---|---|---|
| Art. 11 | Constat d'impayé après le délai de grâce | Échéance 01/03 : à jour le 01/03, échue le 02/03, impayé constaté le 12/03 | ✅ |
| Art. 11 | Mise en demeure par LRAR au dernier domicile connu | Refus si adresse ≠ fiche client ; tolérance casse/espaces | ✅ |
| Art. 11 | Mise en demeure postérieure à l'échéance, preuve d'envoi | Refus si date ≤ échéance ou sans n° de récépissé / PDF | ✅ |
| Art. 11 | Suspension 20 jours après l'envoi | LRAR 12/03 → couvert le 01/04, suspendu le 02/04 | ✅ |
| Art. 11 | Point de départ = envoi, pas réception | AR reçu le 18/03 ne décale pas la suspension | ✅ |
| Art. 11 | Fin de délai un jour férié | 27/11/2026 + 20 j = 17/12 (férié) : pas de prorogation par défaut, 18/12 si paramétré | ✅ |
| Art. 11 | Résiliation seulement après le délai | Refus le 05/04 ; résiliable le 12/04 | ✅ (délai de 10 j : hypothèse) |
| Art. 11 | Paiement partiel n'arrête pas la procédure | 300 DT sur 535,300 → suspension maintenue | ✅ |
| Art. 11 | Paiement total : remise en vigueur | Après suspension → `A_JOUR`, attestations débloquées, compagnie notifiée | ✅ |
| Art. 11 | Non applicable à l'assurance vie | Exception levée | ✅ |
| Art. 11 | Idempotence du job quotidien | Double TICK : aucun effet en double | ✅ |
| Art. 11 | Attestation refusée pendant la suspension | `GET /polices/:id/attestation` → 409 | Intégration |
| Art. 7-8 | Traçabilité de la déclaration de risque | Toute modification crée une version signée horodatée ; l'ancienne reste lisible | Intégration |
| Art. 8 | Délai de déclaration de sinistre | Alerte si `dateDeclaration − dateSurvenance` > délai paramétré par branche | Unitaire à écrire |
| Art. 69-70 | Mandat et inscription CGA | Pas d'émission de quittance sans mandat actif pour la compagnie | Intégration |

### B. Réglementation CGA

| Réf. | Exigence | Cas de test |
|---|---|---|
| Règl. 1/19 | Suivi de conformité de l'intermédiaire | Alertes J-30/15/7/1 sur RC pro, garantie financière, déclarations |
| Règl. 2019-02 (LBC/FT) | KYC complet avant souscription | Personne physique sans CIN/pièce valide → 422 ; personne morale sans RNE/dirigeants/procuration → 422 |
| Règl. 2019-02 | Copie des pièces archivée, alerte d'expiration | Pièce sans `documentId` refusée ; CIN expirée → action KYC (test `alertes`) |
| Règl. 2019-02 | Vigilance renforcée | PPE ou risque élevé → validation par l'agent titulaire obligatoire |
| Règl. 2023-01 | Registre des réclamations | Numérotation continue sans trou ; réponse motivée obligatoire avant clôture ; alertes sur délais |
| Règl. 03/2022 | Contrats collectifs | Changement d'intermédiaire tracé à la demande de l'adhérent |

### C. Fiscalité

| Réf. | Exigence | Cas de test | Statut |
|---|---|---|---|
| TUA | Taux par branche | Auto 12 % : 465,000 → 55,800 ; transport 6 % ; vie, export, décennale, agricole : 0 avec motif | ✅ |
| TUA | Assiette = prime nette + accessoires | Ventilation 450,000 + 15,000 → TTC 535,300 (FGA et timbre fictifs) | ✅ |
| TUA | Exonération au contrat | Attestation d'export → TUA 0 | ✅ |
| TUA | Versionnement | Une quittance garde la version de paramètres de sa date d'émission | Intégration |
| Commission | Assiette hors TUA/timbres/fonds | `assietteCommission` = prime nette (+ accessoires si mandat) | ✅ |
| Art. 52 IRPP/IS | RAS 15 % | 67,500 → RAS 10,125 → nette 57,375 ; reprise négative symétrique | ✅ |
| Art. 52 | Certificat de RAS | Écart d'arrondi ligne à ligne / total toléré ; écart réel signalé | ✅ |
| Monnaie | 3 décimales, arrondi | Arithmétique entière, demi vers l'extérieur, `1 250,500 DT` | ✅ |
| Espèces | Plafond légal | Alerte à partir du plafond paramétré | ✅ (seuil à confirmer) |

### D. Protection des données (Loi organique 2004-63)

| Réf. | Exigence | Cas de test |
|---|---|---|
| Art. 62 | Consentement pour données de santé | Lecture `donneesSanteEnc` sans consentement actif → 403 ; retrait du consentement → accès coupé immédiatement |
| Art. 19 | Journalisation des accès | Chaque GET d'une fiche client crée une ligne d'audit (acteur, champs, horodatage) |
| Art. 19 | Journal inaltérable | `UPDATE`/`DELETE` sur `AuditLog` refusés par la base ; altération d'une ligne détectée par la vérification du chaînage |
| Sécurité | Chiffrement | CIN et santé illisibles en base brute ; TLS 1.3 obligatoire ; restauration de sauvegarde testée |
| Art. 90 (transferts) | Pas de transfert hors Tunisie | Test de configuration : aucun endpoint OCR/LLM externe sans drapeau d'autorisation |
| RBAC | Moindre privilège | Matrice rôle × endpoint générée et testée exhaustivement (comptable ne peut rien écrire, portail ne voit que son dossier) |

### E. Calendrier et alertes

| Exigence | Cas de test | Statut |
|---|---|---|
| Jours fériés civils (dont 17/12, plus 14/01) | Liste fixe | ✅ |
| Fêtes religieuses paramétrables, statut « à confirmer » | Table 2026 | ✅ |
| Week-end samedi/dimanche | 28-29/11/2026 non ouvrables | ✅ |
| Bissextile, fin de mois | 15/02/2028 + 20 = 06/03 ; 15/02/2027 + 20 = 07/03 | ✅ |
| Alertes J-30/15/7/1 | Avancées au jour ouvrable précédent si férié/week-end | ✅ |
| Balance âgée | Bornes 30/31 et 60/61 jours | ✅ |
| Priorisation | Risque juridique > montant commercial | ✅ |

### F. Rapprochement de bordereaux

| Cas | Statut |
|---|---|
| Normalisation des numéros (`q-0001` = `Q0001`) | ✅ |
| Commission manquante, taux erroné, assiette différente, ligne inconnue, annulation non justifiée, doublon | ✅ |
| Appariement de secours police + échéance + nature | ✅ |
| Tolérance d'un millime | ✅ |
| Annulation justifiée : aucun écart | ✅ |

## 5.3 Recette avant production

1. L'expert-comptable valide la table `ParametreLegal` (TUA, timbre, FGA, RAS, plafond espèces) et la signe.
2. Un juriste valide le texte des LRAR FR/AR et les paramètres Art. 11 (grâce, 20 j, résiliation, remise en vigueur).
3. Chaque compagnie mandante fournit 3 bordereaux réels anonymisés : 100 % des lignes doivent s'apparier ou produire un écart explicable.
4. Test de restauration complète de la base sur environnement isolé.
5. Revue RBAC et audit par un tiers avant l'ouverture du portail client.
