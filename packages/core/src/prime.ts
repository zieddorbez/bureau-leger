/**
 * Décomposition d'une quittance de prime :
 *   Prime Nette + Accessoires (coût de police) = Prime Hors Taxes (assiette TUA)
 *   + TUA + Contributions aux fonds (FGA…) + Timbre = Prime TTC
 *
 * Tous les montants en millimes, tous les taux en bps.
 *
 * ⚠ Les taux et assiettes sont des PARAMÈTRES (table `regle_fiscale` versionnée par
 * date d'effet) et non des constantes codées en dur. Les valeurs par défaut
 * ci-dessous reflètent l'art. 43 de la loi de finances 2018 (loi n° 2017-66) tel
 * que rapporté par la presse spécialisée ; elles doivent être validées par
 * l'expert-comptable / la compagnie mandante avant production
 * (voir docs/hypotheses-a-verifier.md).
 */

import { applyRate, type Bps, type Millimes, somme } from './money.ts';

export type Branche =
  | 'AUTO_RC'
  | 'AUTO_TOUS_RISQUES'
  | 'AUTO_FLOTTE'
  | 'SANTE_GROUPE'
  | 'MRH'
  | 'MR_PRO'
  | 'INCENDIE'
  | 'TRANSPORT_FACULTES_TERRESTRES'
  | 'TRANSPORT_MARITIME_AERIEN'
  | 'TRANSPORT_MARCHANDISES_EXPORT'
  | 'VIE_EPARGNE'
  | 'RC_DECENNALE'
  | 'AGRICOLE'
  | 'ASSISTANCE_VOYAGE'
  | 'RC_GENERALE';

export interface RegleTUA {
  taux: Bps;
  exoneration?: string; // motif légal si taux = 0
  /** true si la source a été vérifiée sur un texte ; false = hypothèse. */
  verifie: boolean;
}

/** Barème TUA par défaut (LF 2018, art. 43 — à confirmer sur le texte en vigueur). */
export const TUA_DEFAUT: Readonly<Record<Branche, RegleTUA>> = {
  AUTO_RC: { taux: 1200, verifie: true },
  AUTO_TOUS_RISQUES: { taux: 1200, verifie: true },
  AUTO_FLOTTE: { taux: 1200, verifie: true },
  SANTE_GROUPE: { taux: 1200, verifie: true },
  MRH: { taux: 1200, verifie: true },
  MR_PRO: { taux: 1200, verifie: true },
  INCENDIE: { taux: 1200, verifie: false }, // « dommages aux biens » : incendie présumé inclus
  TRANSPORT_FACULTES_TERRESTRES: { taux: 1200, verifie: true },
  TRANSPORT_MARITIME_AERIEN: { taux: 600, verifie: false }, // « autres contrats transport » 6 %
  TRANSPORT_MARCHANDISES_EXPORT: { taux: 0, exoneration: 'Marchandises destinées à l’exportation', verifie: true },
  VIE_EPARGNE: { taux: 0, exoneration: 'Assurance vie / capitalisation', verifie: true },
  RC_DECENNALE: { taux: 0, exoneration: 'Construction / RC décennale', verifie: false },
  AGRICOLE: { taux: 0, exoneration: 'Risques agricoles (et pêche)', verifie: false },
  ASSISTANCE_VOYAGE: { taux: 0, exoneration: 'Assistance aux personnes / voyage', verifie: false },
  RC_GENERALE: { taux: 1200, verifie: false }, // « autres risques » : taux général présumé
};

export interface Contribution {
  code: string; // ex. 'FGA'
  libelle: string;
  taux: Bps;
  /** Base de calcul de la contribution. */
  assiette: 'PRIME_NETTE' | 'PRIME_HT';
  /** Branches concernées (ex. FGA : branches auto uniquement). */
  branches: readonly Branche[];
}

export interface EntreeQuittance {
  branche: Branche;
  primeNette: Millimes;
  accessoires: Millimes; // coût de police / frais d'avenant
  /** Timbre fiscal fixe par quittance (paramètre). */
  timbre?: Millimes;
  contributions?: readonly Contribution[];
  /** Barème TUA (permet d'injecter la version en vigueur à la date d'effet). */
  baremeTUA?: Readonly<Record<Branche, RegleTUA>>;
  /** Exonération spécifique au contrat (ex. attestation d'exportation). */
  exonerationContrat?: string;
  /** Les accessoires sont-ils commissionnés selon le mandat ? (défaut : non) */
  accessoiresCommissionnes?: boolean;
}

export interface LigneContribution {
  code: string;
  montant: Millimes;
}

export interface Decomposition {
  primeNette: Millimes;
  accessoires: Millimes;
  primeHT: Millimes;
  tauxTUA: Bps;
  tua: Millimes;
  exoneration?: string;
  contributions: LigneContribution[];
  timbre: Millimes;
  primeTTC: Millimes;
  /** Assiette de commission : prime nette (+ accessoires si le mandat le prévoit). */
  assietteCommission: Millimes;
}

/**
 * Hypothèse de calcul : la TUA porte sur la prime HT (prime nette + accessoires),
 * hors timbre et hors contributions aux fonds. À confirmer selon la pratique
 * de chaque compagnie (paramètre `assiette` des contributions).
 */
export function decomposerPrime(e: EntreeQuittance): Decomposition {
  const bareme = e.baremeTUA ?? TUA_DEFAUT;
  const regle = bareme[e.branche];
  if (!regle) throw new Error(`Branche inconnue : ${e.branche}`);
  if (e.primeNette === 0 && e.accessoires === 0) throw new RangeError('Quittance vide');

  const primeHT = somme([e.primeNette, e.accessoires]);
  const exoneration = e.exonerationContrat ?? regle.exoneration;
  const tauxTUA = e.exonerationContrat ? 0 : regle.taux;
  const tua = applyRate(primeHT, tauxTUA);

  const contributions: LigneContribution[] = (e.contributions ?? [])
    .filter((c) => c.branches.includes(e.branche))
    .map((c) => ({
      code: c.code,
      montant: applyRate(c.assiette === 'PRIME_NETTE' ? e.primeNette : primeHT, c.taux),
    }));

  // Le timbre est un droit fixe : il suit le signe de la quittance (ristourne → pas de timbre).
  const timbre = e.primeNette < 0 ? 0 : (e.timbre ?? 0);
  const primeTTC = somme([primeHT, tua, ...contributions.map((c) => c.montant), timbre]);

  return {
    primeNette: e.primeNette,
    accessoires: e.accessoires,
    primeHT,
    tauxTUA,
    tua,
    exoneration: tauxTUA === 0 ? exoneration : undefined,
    contributions,
    timbre,
    primeTTC,
    assietteCommission: e.accessoiresCommissionnes ? primeHT : e.primeNette,
  };
}

/**
 * Opération inverse : à partir d'un TTC connu (ex. ligne de bordereau ne donnant que
 * le TTC) et des accessoires, retrouve la prime nette au millime près.
 * Recherche autour de l'estimation analytique puis ajustement exact.
 */
export function primeNetteDepuisTTC(
  ttc: Millimes,
  base: Omit<EntreeQuittance, 'primeNette'>,
): Decomposition {
  const bareme = base.baremeTUA ?? TUA_DEFAUT;
  const taux = base.exonerationContrat ? 0 : bareme[base.branche].taux;
  const contribs = (base.contributions ?? []).filter((c) => c.branches.includes(base.branche));
  const cHT = contribs.filter((c) => c.assiette === 'PRIME_HT').reduce((s, c) => s + c.taux, 0);
  const cPN = contribs.filter((c) => c.assiette === 'PRIME_NETTE').reduce((s, c) => s + c.taux, 0);
  const timbre = base.timbre ?? 0;
  // TTC − timbre = (PN + Acc)(1 + tTUA + cHT) + PN·cPN  →  PN = [(TTC − timbre) − Acc(1 + tTUA + cHT)] / (1 + tTUA + cHT + cPN)
  const k = 10_000 + taux + cHT;
  const estim = Math.round(((ttc - timbre) * 10_000 - base.accessoires * k) / (k + cPN));
  for (let delta = 0; delta <= 5; delta++) {
    for (const pn of [estim + delta, estim - delta]) {
      const d = decomposerPrime({ ...base, primeNette: pn });
      if (d.primeTTC === ttc) return d;
    }
  }
  throw new Error(`Aucune prime nette ne reproduit exactement le TTC ${ttc} : paramètres incohérents`);
}
