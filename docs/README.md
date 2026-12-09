# Bureau Léger : SaaS de gestion de cabinet d'Agent Général d'Assurance (Tunisie)

Dossier de conception prêt pour l'implémentation.

| # | Livrable | Fichier |
|---|---|---|
| 1 | Architecture système et modèle de données | [docs/01-architecture-donnees.md](01-architecture-donnees.md) · [prisma/schema.prisma](../apps/api/prisma/schema.prisma) (validé par `prisma validate`) |
| 2 | Règles métier critiques (TypeScript testable) | [docs/02-regles-metier.md](02-regles-metier.md) · [core/src](../packages/core/src) · [core/test](../packages/core/test) |
| 3 | Plan d'API REST et workflows cron/queues | [docs/03-api-workflows.md](03-api-workflows.md) |
| 4 | Maquette du tableau de bord « Action du Jour » | [docs/04-maquette-action-du-jour.md](04-maquette-action-du-jour.md) · [maquette/action-du-jour.html](../maquette/action-du-jour.html) · [maquette en ligne](https://claude.ai/artifact/KnrzZQ2HAFuCNtzVCXfUiJ) |
| 5 | Plan de tests unitaires et de conformité | [docs/05-plan-tests-conformite.md](05-plan-tests-conformite.md) |

## Lancer les tests

```bash
cd core
npm test            # Node ≥ 22.6, aucune dépendance : 49 tests
npm i -D typescript@5.8.3 @types/node@22 && npm run typecheck
```

## Hypothèses juridiques et fiscales à faire valider

Les règles sont codées comme **paramètres versionnés** (table `ParametreLegal`) et non comme
constantes, précisément parce que les points ci-dessous n'ont pas pu être vérifiés sur le texte
officiel (JORT) pendant la conception. Rien ici ne remplace l'avis d'un juriste ou d'un expert-comptable.

| # | Point | Valeur retenue | Niveau de certitude | À vérifier auprès de |
|---|---|---|---|---|
| 1 | Art. 11 : délai de 20 jours après mise en demeure | 20 jours calendaires | Conforme au cahier des charges ; texte tunisien non relu directement | Texte consolidé du Code des assurances |
| 2 | Art. 11 : point de départ | Date d'**envoi** de la LRAR | Usage dominant en droit comparé (texte français équivalent) ; non vérifié sur le texte tunisien | Juriste |
| 3 | Art. 11 : délai de grâce avant constat | 10 jours après l'échéance | Hypothèse (structure du texte comparé) | Juriste / compagnie |
| 4 | Art. 11 : faculté de résiliation | 10 jours après la suspension | Hypothèse | Juriste |
| 5 | Art. 11 : jour férié en fin de délai | Pas de prorogation (paramètre) | Hypothèse prudente | Juriste |
| 6 | Art. 11 : remise en vigueur après paiement | Le lendemain du paiement | Hypothèse ; heure exacte selon conditions générales | Conditions générales des compagnies |
| 7 | TUA 12 % (auto, maladie, dommages aux biens, facultés terrestres) ; 6 % autres transports | LF 2018, art. 43 (loi n° 2017-66) | Source presse spécialisée (Atlas Magazine, 2018), pas le texte ; taux 2026 non confirmés | Expert-comptable |
| 8 | TUA incendie et RC générale | 12 % | Présumé (« dommages aux biens » / taux général) | Expert-comptable |
| 9 | Exonérations TUA : vie, export, agricole, construction/RC décennale, assistance/voyage | 0 % | Citées par la presse ; le cahier des charges parle d'« assurance obligatoire construction à usage d'habitation », périmètre plus étroit que « RC décennale » | Code des droits d'enregistrement et de timbre |
| 10 | Assiette TUA = prime nette + accessoires | — | Hypothèse usuelle | Compagnie mandante |
| 11 | FGA et autres fonds, timbre | **Non renseignés** (valeurs fictives dans les tests) | Inconnu | Compagnie / expert-comptable |
| 12 | RAS sur commissions | 15 %, paramétrable par agence | Selon cahier des charges ; un taux réduit peut s'appliquer selon le régime fiscal | Expert-comptable |
| 13 | Plafond de paiement en espèces | 5 000,000 DT | Hypothèse | Expert-comptable |
| 14 | Jours fériés religieux 2026 | Aïd el-Fitr 20-22/03, Aïd el-Idha 27-28/05, Ras El Am El Hijri 16/06, Mouled 25/08 | Calendrier **prévisionnel** publié fin 2025 (Business News) | Annonces officielles (table modifiable) |
| 15 | Délais de réponse aux réclamations (Règl. CGA 2023-01) | Paramètres non renseignés | Texte non consulté | Règlement CGA |

Sources consultées : [Atlas Magazine – augmentation de la TUA](https://atlas-mag.net/fr/articles/augmentation-de-la-taxe-unique-sur-les-assurances-en-tunisie),
[Business News – jours fériés 2026](https://businessnews.com.tn/2025/12/29/calendrier-officiel-des-jours-feries-2026-en-tunisie/1380768/).
