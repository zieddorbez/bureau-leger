# 4. Maquette fonctionnelle : tableau de bord « Action du Jour »

Maquette interactive (FR/AR avec RTL, ordinateur et tablette) :
**https://claude.ai/artifact/KnrzZQ2HAFuCNtzVCXfUiJ** · source : [`maquette/action-du-jour.html`](../maquette/action-du-jour.html).
Les données affichées sont des exemples fictifs.

## 4.1 Principe « Zéro Assistant »

Le tableau de bord n'affiche **que ce qui exige une décision humaine**. Tout le reste (relances,
alertes J-X, rapprochements, transitions Art. 11) tourne la nuit et n'apparaît qu'en compteur
(« Automatisé cette nuit : 37 »). Objectif : **5 à 10 actions, moins de 30 minutes**, chacune
traitable en **un clic** depuis la carte, sans ouvrir de fiche.

```
┌───────────┬───────────────────────────────────────────────────────────────────────────┐
│ NAV       │ Bonjour Mme Ben Salah, 8 actions ce matin          [Exemple] [FR] [عربي] │
│ Action du │ Mercredi 25/11/2026 · 22 min estimées                                      │
│ Jour (8)  ├──────────────┬──────────────┬──────────────┬─────────────────────────────┤
│ Clients   │ COMPTE TIERS │ COMMISSIONS  │ IMPAYÉS      │ AUTOMATISÉ CETTE NUIT       │
│ Polices   │ à reverser   │ nettes (RAS) │ ▇▇▇▅▅▃ 0/31/60│ 37                          │
│ Art. 11(3)├──────────────┴──────────────┴──────┬───────┴─────────────────────────────┤
│ Sinistres │ ACTIONS PRIORISÉES                  │ COMPTE À REBOURS ART. 11            │
│ Commiss.  │ ▌1 [Art.11] Suspension demain …     │ Gharbi Sami      ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▯ 1 j │
│ Trésorerie│   [Relancer WhatsApp] [Encaisser]   │ Bouazizi Rym     ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▯▯▯▯▯▯▯ 6 j │
│           │ ▌2 [Effet rejeté] Chèque rejeté …   ├─────────────────────────────────────┤
│           │   [Mise en demeure FR/AR] [Appeler] │ CHÈQUES ET TRAITES (semaine)        │
│           │ ▌3 [Réclamation] Réponse due …      │ Tireur · Échéance · Montant · Statut│
│           │ …                                   ├─────────────────────────────────────┤
│           │                                     │ ÉCARTS BORDEREAU (−495,000 DT)      │
└───────────┴─────────────────────────────────────┴─────────────────────────────────────┘
```

## 4.2 Composants clés (shadcn/ui)

| Composant | Contenu | Interaction 1 clic | Endpoint |
|---|---|---|---|
| `KpiCompteTiers` | Primes encaissées à reverser, date limite | Ouvre le bordereau de reversement | `GET /tresorerie/comptes/TIERS/solde` |
| `KpiCommissions` | Brutes, RAS, nettes du mois | Détail par compagnie | `GET /commissions?mois=` |
| `KpiBalanceAgee` | Barre empilée 0-30/31-60/>60 | Filtre la liste des impayés | `GET /recouvrement/balance-agee` |
| `ActionCard` | Bande de sévérité, étiquette, titre, contexte chiffré | Bouton principal = action la plus probable ; secondaire = alternative | `POST /actions/:id/executer` |
| `Art11Countdown` | Piste de 21 cases (20 jours + suspension) | Clic → dossier, LRAR, preuve d'envoi | `GET /art11/dossiers?etat=MISE_EN_DEMEURE_ENVOYEE` |
| `ValeursSemaine` | Chèques/traites à remettre, rejetés | « Remis en banque » | `PATCH /valeurs/:id` |
| `EcartsBordereau` | Écarts typés avec impact | « Réclamer » (courrier pré-rempli) | `POST /bordereaux/:id/ecarts/:e/reclamation` |
| `LangToggle` | FR / عربي | Bascule `dir="rtl"`, chiffres et montants restent LTR isolés | — |

## 4.3 Règles d'ergonomie

- **Sévérité encodée deux fois** (couleur + étiquette textuelle), lisible sans couleur.
- Montants en `IBM Plex Mono`, chiffres tabulaires, format `1 250,500 DT`, isolés en `dir="ltr"`
  dans l'interface arabe pour éviter l'inversion des séparateurs.
- Dates `JJ/MM/AAAA` partout, y compris en arabe.
- Cibles tactiles ≥ 40 px (usage tablette au guichet) ; à moins de 560 px, les boutons passent sous le texte.
- Une action traitée reste visible barrée jusqu'au lendemain : l'agent voit ce qui a été fait.
- Ordre = `prioriser()` du paquet `core` : poids réglementaire (Art. 11, réclamations CGA) > effets rejetés >
  reversements > sinistres > KYC > écarts > renouvellements, puis urgence, puis montant.

## 4.4 Autres écrans (à maquetter ensuite)

1. **Fiche client 360°** : en-tête KYC (pièces, expirations, consentements), onglets Polices · Quittances · Sinistres · Échanges · Documents.
2. **Saisie par OCR** : image à gauche, champs pré-remplis à droite avec score de confiance, validation champ par champ.
3. **Dossier Art. 11** : frise des événements (journal immuable), aperçu LRAR FR/AR, saisie du n° de récépissé.
4. **Import de bordereau** : glisser-déposer, aperçu de l'appariement, liste d'écarts actionnables.
5. **Trésorerie** : deux colonnes strictement séparées TIERS / PROPRE, prévisionnel 30/60/90 jours.
