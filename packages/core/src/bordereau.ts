/**
 * Rapprochement automatique bordereau compagnie ↔ quittances du bureau.
 *
 * Entrée : lignes normalisées issues de l'import Excel/CSV/PDF (le parseur de chaque
 * compagnie produit ce format pivot) + quittances émises/encaissées par le bureau.
 * Sortie : appariements + liste typée des écarts, triée par impact financier.
 */

import type { Bps, Millimes } from './money.ts';
import { applyRate } from './money.ts';
import type { NatureActe } from './commissions.ts';

export interface LigneBordereau {
  numeroQuittance?: string;
  numeroPolice: string;
  dateEcheance?: string;
  natureActe: NatureActe;
  primeNette: Millimes;
  commission: Millimes;
  taux?: Bps; // si le bordereau l'indique
}

export interface QuittanceBureau {
  id: string;
  numeroQuittance: string;
  numeroPolice: string;
  dateEcheance: string;
  natureActe: NatureActe;
  primeNette: Millimes;
  tauxAttendu: Bps;
  commissionAttendue: Millimes;
  /** true si une annulation/ristourne est documentée au bureau (avenant, lettre…). */
  annulationJustifiee?: boolean;
  /** Seules les quittances encaissées / reversées sont attendues sur le bordereau. */
  attendueSurBordereau: boolean;
}

export type TypeEcart =
  | 'COMMISSION_MANQUANTE' // quittance attendue absente du bordereau
  | 'LIGNE_INCONNUE' // ligne de bordereau sans quittance au bureau
  | 'TAUX_ERRONE'
  | 'ASSIETTE_DIFFERENTE' // prime nette différente
  | 'MONTANT_COMMISSION' // écart de montant à taux/assiette identiques (arrondi hors tolérance)
  | 'ANNULATION_NON_JUSTIFIEE'
  | 'DOUBLON';

export interface Ecart {
  type: TypeEcart;
  /** Quittance du bureau concernée, si l'écart a pu être rattaché. */
  quittanceId?: string;
  numeroQuittance?: string;
  numeroPolice: string;
  attendu?: Millimes;
  recu?: Millimes;
  /** Impact sur la commission de l'agent (négatif = manque à gagner). */
  impact: Millimes;
  detail: string;
}

export interface ResultatRapprochement {
  apparies: number;
  /** Couples (index de ligne du bordereau, quittance du bureau) appariés. */
  appariements: { ligne: number; quittanceId: string; avecEcart: boolean }[];
  ecarts: Ecart[];
  totalAttendu: Millimes;
  totalRecu: Millimes;
}

/** Normalise un numéro : majuscules, sans espaces/tirets/slashs ni zéros de tête. */
export function normaliserNumero(s: string): string {
  return s.toUpperCase().replace(/[\s\-/._]/g, '').replace(/^0+(?=\d)/, '');
}

export function rapprocher(
  bordereau: readonly LigneBordereau[],
  quittances: readonly QuittanceBureau[],
  opts: { toleranceMillimes?: number } = {},
): ResultatRapprochement {
  const tol = opts.toleranceMillimes ?? 1;
  const ecarts: Ecart[] = [];
  const parNumero = new Map<string, QuittanceBureau>();
  const parPoliceEcheance = new Map<string, QuittanceBureau[]>();
  for (const q of quittances) {
    parNumero.set(normaliserNumero(q.numeroQuittance), q);
    const k = `${normaliserNumero(q.numeroPolice)}|${q.dateEcheance}|${q.natureActe}`;
    parPoliceEcheance.set(k, [...(parPoliceEcheance.get(k) ?? []), q]);
  }
  const utilisees = new Set<string>();
  let apparies = 0;
  const appariements: ResultatRapprochement['appariements'] = [];

  for (const [index, l] of bordereau.entries()) {
    let q: QuittanceBureau | undefined;
    if (l.numeroQuittance) q = parNumero.get(normaliserNumero(l.numeroQuittance));
    if (!q && l.dateEcheance) {
      const cands = parPoliceEcheance.get(`${normaliserNumero(l.numeroPolice)}|${l.dateEcheance}|${l.natureActe}`) ?? [];
      q = cands.find((c) => !utilisees.has(c.id));
    }

    const estReprise = l.natureActe === 'ANNULATION' || l.natureActe === 'RISTOURNE' || l.commission < 0;

    if (!q) {
      ecarts.push({
        type: estReprise ? 'ANNULATION_NON_JUSTIFIEE' : 'LIGNE_INCONNUE',
        numeroQuittance: l.numeroQuittance,
        numeroPolice: l.numeroPolice,
        recu: l.commission,
        impact: estReprise ? l.commission : 0,
        detail: estReprise
          ? 'Reprise de commission sans annulation correspondante au bureau'
          : 'Ligne absente des quittances du bureau (à créer ou à contester)',
      });
      continue;
    }
    if (utilisees.has(q.id)) {
      ecarts.push({
        type: 'DOUBLON',
        quittanceId: q.id,
        numeroQuittance: q.numeroQuittance,
        numeroPolice: q.numeroPolice,
        recu: l.commission,
        impact: 0,
        detail: 'Quittance présente plusieurs fois sur le bordereau',
      });
      continue;
    }
    utilisees.add(q.id);
    apparies++;
    const appariement = { ligne: index, quittanceId: q.id, avecEcart: true };
    appariements.push(appariement);

    if (estReprise && !q.annulationJustifiee) {
      ecarts.push({
        type: 'ANNULATION_NON_JUSTIFIEE',
        quittanceId: q.id,
        numeroQuittance: q.numeroQuittance,
        numeroPolice: q.numeroPolice,
        recu: l.commission,
        impact: l.commission,
        detail: 'Annulation/ristourne sans pièce justificative au dossier',
      });
      continue;
    }

    const ecartCommission = l.commission - q.commissionAttendue;
    if (Math.abs(ecartCommission) <= tol) {
      appariement.avecEcart = false;
      continue;
    }

    if (l.primeNette !== q.primeNette) {
      ecarts.push({
        type: 'ASSIETTE_DIFFERENTE',
        quittanceId: q.id,
        numeroQuittance: q.numeroQuittance,
        numeroPolice: q.numeroPolice,
        attendu: q.primeNette,
        recu: l.primeNette,
        impact: ecartCommission,
        detail: 'Prime nette différente : vérifier avenant, TUA/accessoires inclus à tort dans l’assiette',
      });
    } else {
      const tauxRecu = l.taux ?? tauxImplicite(l.primeNette, l.commission);
      const commissionAuTauxRecu = applyRate(l.primeNette, tauxRecu);
      const memeMontantQueTauxRecu = Math.abs(commissionAuTauxRecu - l.commission) <= tol;
      ecarts.push({
        type: tauxRecu !== q.tauxAttendu && memeMontantQueTauxRecu ? 'TAUX_ERRONE' : 'MONTANT_COMMISSION',
        quittanceId: q.id,
        numeroQuittance: q.numeroQuittance,
        numeroPolice: q.numeroPolice,
        attendu: q.commissionAttendue,
        recu: l.commission,
        impact: ecartCommission,
        detail: `Taux attendu ${q.tauxAttendu / 100} %, taux constaté ${tauxRecu / 100} %`,
      });
    }
  }

  for (const q of quittances) {
    if (q.attendueSurBordereau && !utilisees.has(q.id)) {
      ecarts.push({
        type: 'COMMISSION_MANQUANTE',
        quittanceId: q.id,
        numeroQuittance: q.numeroQuittance,
        numeroPolice: q.numeroPolice,
        attendu: q.commissionAttendue,
        impact: -q.commissionAttendue,
        detail: 'Quittance encaissée/reversée absente du bordereau',
      });
    }
  }

  ecarts.sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
  return {
    apparies,
    appariements,
    ecarts,
    totalAttendu: quittances.filter((q) => q.attendueSurBordereau).reduce((s, q) => s + q.commissionAttendue, 0),
    totalRecu: bordereau.reduce((s, l) => s + l.commission, 0),
  };
}

/** Taux implicite arrondi au point de base (bps). */
export function tauxImplicite(assiette: Millimes, commission: Millimes): Bps {
  if (assiette === 0) return 0;
  return Math.round((commission * 10_000) / assiette);
}
