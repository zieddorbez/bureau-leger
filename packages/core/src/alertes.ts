/**
 * « Zero-Miss Engine » : seuils d'alerte J-X, balance âgée et priorisation
 * du tableau de bord « Action du Jour ».
 */

import { type CalendrierTN, type DateISO, diffJours } from './calendrier-tn.ts';
import type { Millimes } from './money.ts';

export const SEUILS_DEFAUT = [30, 15, 7, 1] as const;

/**
 * Retourne le seuil franchi AUJOURD'HUI (ou undefined).
 * Si le jour du seuil tombe un jour non ouvrable, l'alerte est avancée au dernier
 * jour ouvrable précédent (on prévient plus tôt, jamais plus tard).
 * Idempotent : le job quotidien peut être rejoué sans doublon (clé = objet+seuil).
 */
export function seuilDuJour(
  echeance: DateISO,
  aujourdhui: DateISO,
  cal: CalendrierTN,
  seuils: readonly number[] = SEUILS_DEFAUT,
): number | undefined {
  for (const s of seuils) {
    const jourTheorique = addJ(echeance, -s);
    const jourEnvoi = cal.precedentOuvrable(jourTheorique);
    if (jourEnvoi === aujourdhui) return s;
  }
  return undefined;
}

function addJ(d: DateISO, n: number): DateISO {
  const t = Date.parse(`${d}T00:00:00Z`) + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

export type Tranche = '0-30' | '31-60' | '>60';

export function trancheAnciennete(dateEcheance: DateISO, aujourdhui: DateISO): Tranche | undefined {
  const j = diffJours(dateEcheance, aujourdhui);
  if (j < 0) return undefined; // pas encore échu
  if (j <= 30) return '0-30';
  if (j <= 60) return '31-60';
  return '>60';
}

export interface Impaye {
  clientId: string;
  branche: string;
  dateEcheance: DateISO;
  reste: Millimes;
}

export function balanceAgee(impayes: readonly Impaye[], aujourdhui: DateISO) {
  const tot: Record<Tranche, Millimes> = { '0-30': 0, '31-60': 0, '>60': 0 };
  for (const i of impayes) {
    const t = trancheAnciennete(i.dateEcheance, aujourdhui);
    if (t && i.reste > 0) tot[t] += i.reste;
  }
  return { ...tot, total: tot['0-30'] + tot['31-60'] + tot['>60'] };
}

export type TypeAction =
  | 'ART11_SUSPENSION_IMMINENTE'
  | 'ART11_LRAR_A_ENVOYER'
  | 'ART11_DECISION'
  | 'EFFET_REJETE'
  | 'RECLAMATION_DELAI'
  | 'SINISTRE_DELAI_DEPASSE'
  | 'ECART_BORDEREAU'
  | 'BANQUE_A_TRAITER'
  | 'REVERSEMENT_COMPAGNIE'
  | 'RENOUVELLEMENT'
  | 'KYC_EXPIRE'
  | 'KYC_INCOMPLET'
  | 'VISITE_TECHNIQUE';

/** Poids réglementaire : un risque juridique passe avant un risque commercial. */
const POIDS: Record<TypeAction, number> = {
  ART11_SUSPENSION_IMMINENTE: 100,
  RECLAMATION_DELAI: 90,
  ART11_LRAR_A_ENVOYER: 85,
  ART11_DECISION: 82,
  EFFET_REJETE: 80,
  REVERSEMENT_COMPAGNIE: 75,
  SINISTRE_DELAI_DEPASSE: 70,
  KYC_EXPIRE: 60,
  KYC_INCOMPLET: 55,
  ECART_BORDEREAU: 50,
  BANQUE_A_TRAITER: 45,
  RENOUVELLEMENT: 40,
  VISITE_TECHNIQUE: 30,
};

export interface ActionCandidate {
  id: string;
  type: TypeAction;
  echeance: DateISO;
  montant?: Millimes;
}

/**
 * Score = poids réglementaire + urgence (jours restants) + enjeu financier (log).
 * Retourne les N actions les plus prioritaires (5 à 10 sur le tableau de bord).
 */
export function prioriser(actions: readonly ActionCandidate[], aujourdhui: DateISO, n = 10): Array<ActionCandidate & { score: number }> {
  return actions
    .map((a) => {
      const jours = diffJours(aujourdhui, a.echeance);
      const urgence = jours <= 0 ? 50 : Math.max(0, 40 - jours * 3);
      const enjeu = a.montant ? Math.min(20, Math.round(Math.log10(Math.max(1, a.montant / 1000)) * 5)) : 0;
      return { ...a, score: POIDS[a.type] + urgence + enjeu };
    })
    .sort((x, y) => y.score - x.score || x.echeance.localeCompare(y.echeance))
    .slice(0, n);
}
