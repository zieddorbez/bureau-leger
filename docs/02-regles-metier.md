# 2. Règles métier critiques

Le code est dans [`core/src`](../core/src), les tests dans [`core/test`](../core/test).
Exécution : `cd core && npm test` (Node ≥ 22.6, aucune dépendance) — **49 tests, tous verts** ;
`npm run typecheck` passe en mode `strict`.

| Fichier | Rôle |
|---|---|
| `money.ts` | Millimes entiers, taux en bps, arrondi, format « 1 250,500 DT », répartition exacte, plafond espèces |
| `calendrier-tn.ts` | Jours fériés tunisiens, jours ouvrables, délais calendaires, JJ/MM/AAAA |
| `prime.ts` | Décomposition Prime nette / Accessoires / TUA / Fonds / Timbre / TTC + calcul inverse |
| `article11.ts` | Automate de défaut de paiement (machine à états pure) |
| `commissions.ts` | Moteur de barèmes, brute / RAS 15 % / nette, certificats RAS, rétrocessions |
| `bordereau.ts` | Rapprochement ligne à ligne et typage des écarts |
| `alertes.ts` | Seuils J-30/15/7/1, balance âgée, priorisation « Action du Jour » |

## 2.1 Monnaie : règles transverses

- Unité de calcul : **le millime** (entier). Taux en **points de base** (12 % = 1 200 bps).
- `applyRate(assiette, taux)` : calcul en `BigInt`, **arrondi au millime le plus proche, demi vers
  l'extérieur** (0,5 → 1 ; −0,5 → −1). Une ristourne est donc toujours l'opposé exact de la prime.
- Chaque composante est arrondie **une seule fois**, puis le TTC est la **somme** des composantes
  arrondies : `TTC = HT + TUA + Σ fonds + timbre` est vrai au millime près par construction.
- Fractionnement (chèques postdatés, traites) : `repartir(total, n)` porte le reliquat de millimes
  sur les premières fractions ; la somme est exactement le total.

## 2.2 Décomposition de prime

```
Prime HT (assiette TUA)   = Prime nette + Accessoires (coût de police)
TUA                       = arrondi(Prime HT × taux TUA de la branche)   // 0 si exonéré
Contribution fonds (FGA…) = arrondi(Assiette × taux)   // branches concernées seulement
Timbre                    = droit fixe (paramètre), 0 sur une ristourne
Prime TTC                 = Prime HT + TUA + Σ contributions + Timbre
Assiette de commission    = Prime nette  (+ accessoires si le mandat les commissionne)
```

Barème TUA par défaut (`TUA_DEFAUT`, paramétrable et versionné par date d'effet) :

| Branche | Taux | Statut de la source |
|---|---|---|
| Auto (RC, tous risques, flotte), santé/maladie, MRH, MR Pro, facultés terrestres | 12 % | LF 2018 art. 43, rapporté par Atlas Magazine |
| Incendie | 12 % | Présumé inclus dans « dommages aux biens » ⚠ |
| Autres contrats transport (maritime, aérien) | 6 % | LF 2018 ; périmètre exact ambigu ⚠ |
| RC générale / autres risques | 12 % | Hypothèse « taux général » ⚠ |
| Vie / capitalisation, marchandises à l'export | 0 % (exonéré) | LF 2018 |
| RC décennale / construction, agricole, assistance-voyage | 0 % (exonéré) | Citées comme exonérées par la presse ; texte à confirmer ⚠ |

Exemple testé (valeurs FGA et timbre **fictives**) : prime nette 450,000 + accessoires 15,000 →
HT 465,000 ; TUA 12 % = 55,800 ; FGA (3 % fictif) 13,500 ; timbre (fictif) 1,000 →
**TTC 535,300 DT** ; assiette de commission 450,000.

`primeNetteDepuisTTC()` résout l'opération inverse (bordereau ne donnant que le TTC) et
vérifie qu'elle reproduit le TTC exact, sinon lève une erreur (paramètres incohérents).

## 2.3 Automate de l'Article 11

### États et transitions

```
          échéance dépassée            délai de grâce (10 j) expiré
 A_JOUR ───────────────────▶ ECHUE_NON_PAYEE ──────────────────▶ IMPAYE_CONSTATE
   ▲  ▲                                                     │ effet : GENERER_LRAR
   │  │ paiement total                                      │ (FR/AR, dernier domicile connu)
   │  └─────────────────────────────────────┐               ▼ LRAR_ENVOYEE (n° récépissé + PDF)
   │                                        │      MISE_EN_DEMEURE_ENVOYEE
   │   paiement total                       │      J0 = date d'envoi · J+20 = dernier jour couvert
   │   (remise en vigueur,                  │      alertes J-7, J-3, J-1
   │    déblocage attestations)             │               │ TICK du jour J+21 (00h05)
   │                                        │               ▼
   └──────────────────────────────── GARANTIE_SUSPENDUE  (effets : bloquer attestations,
                                            │               notifier compagnie, alerte critique)
                                            │ suspension + 10 j
                                            ▼
                                       RESILIABLE ──▶ RESILIE            (décision de l'agent)
                                            └──────▶ RECOUVREMENT_FORCE
```

### Mode de computation des 20 jours (choix prudent)

1. **Point de départ** : la date d'**envoi** de la LRAR (dépôt postal, prouvé par le n° de
   récépissé), et non la date de réception. L'accusé de réception est archivé mais ne décale pas
   le décompte (testé).
2. Le jour de l'envoi **n'est pas compté** ; le délai court de J+1 à J+20 inclus.
3. La garantie reste acquise jusqu'au **J+20 à 24h00**. Le statut « Garantie suspendue (Art. 11) »
   s'applique **à partir de J+21 à 00h00** (job de 00h05). Un sinistre survenu à J+20 est couvert.
4. Délai en **jours calendaires**. Paramètre `prorogerSiNonOuvrable` (désactivé par défaut) pour
   reporter un dernier jour férié au jour ouvrable suivant (testé avec le 17/12/2026).
5. Exemple testé : échéance 01/03/2026 → impayé constaté 12/03 → LRAR envoyée 12/03/2026 →
   dernier jour couvert **01/04/2026** → suspension **02/04/2026** → résiliable 12/04/2026.

> La lecture de « passage à J+20 » du cahier des charges a été interprétée comme « le délai de
> 20 jours expire à la fin de J+20 ». Suspendre dès le matin de J+20 raccourcirait le délai légal
> d'un jour et rendrait la suspension contestable.

### Garde-fous (refus avec `ErreurArt11`, tous testés)

- LRAR uniquement depuis `IMPAYE_CONSTATE` ou `ECHUE_NON_PAYEE`, datée **après** l'échéance.
- Adresse de la LRAR = **dernier domicile connu** (comparaison normalisée avec la fiche client ;
  l'adresse est figée dans le dossier au moment de l'envoi).
- N° de récépissé et copie PDF archivée obligatoires.
- Résiliation refusée tant que l'état n'est pas `RESILIABLE`.
- Branche **Vie / Épargne** exclue (régime propre de réduction/rachat).
- Paiement **partiel** : le compte à rebours continue. Paiement **total** : retour `A_JOUR`.
- **Chèque/traite rejeté** : l'encaissement est annulé, l'impayé est rouvert et une nouvelle LRAR
  est proposée si le délai de grâce est dépassé.
- Idempotence : rejouer le TICK d'un même jour ne produit ni nouvel état ni effet en double.

## 2.4 Commissions et retenue à la source

```
Commission brute  = arrondi(Assiette (prime nette) × taux du barème)
RAS               = arrondi(Commission brute × 15 %)        // taux paramétrable par agence
Commission nette  = Brute − RAS
Annulation / ristourne → assiette forcée négative, même taux que l'acte d'origine
```

Exemple testé : prime nette 450,000 DT, taux 15 % → brute **67,500**, RAS **10,125**, nette **57,375**.

**Sélection du barème** : la ligne la plus spécifique en vigueur à la date de l'acte gagne
(branche = 4 points, nature d'acte = 2, type de client = 1), départage par date d'effet la plus
récente ; deux lignes indiscernables lèvent une erreur « barème ambigu » au lieu de choisir au hasard.

**Certificat de RAS** : la compagnie peut calculer la RAS ligne à ligne ou sur le total mensuel.
`totaliserPeriode()` calcule les deux et `controlerCertificatRAS()` accepte le certificat s'il
correspond à l'une des deux méthodes, ce qui évite de faux écarts d'arrondi.

## 2.5 Rapprochement des bordereaux

1. Import du fichier (parseur propre à chaque compagnie) → format pivot `LigneBordereau`.
2. Appariement par **n° de quittance normalisé** (majuscules, sans tirets/espaces/zéros de tête),
   à défaut par **police + échéance + nature d'acte**.
3. Typage des écarts, triés par impact financier décroissant :

| Type | Détection | Action proposée en 1 clic |
|---|---|---|
| `COMMISSION_MANQUANTE` | Quittance encaissée/reversée absente du bordereau | Réclamation à la compagnie (courrier pré-rempli) |
| `TAUX_ERRONE` | Même assiette, commission = assiette × autre taux | Réclamation avec barème applicable |
| `ASSIETTE_DIFFERENTE` | Prime nette différente | Vérifier avenant / TUA incluse à tort |
| `MONTANT_COMMISSION` | Écart non expliqué par un taux | Contrôle manuel |
| `ANNULATION_NON_JUSTIFIEE` | Reprise de commission sans annulation documentée | Contestation |
| `LIGNE_INCONNUE` | Ligne sans quittance au bureau | Créer la quittance ou contester |
| `DOUBLON` | Quittance présente deux fois | Contestation |

Tolérance d'arrondi par défaut : 1 millime.
