/**
 * Trésorerie « deux poches » : le compte TIERS (primes encaissées pour le compte des
 * compagnies, à reverser) et le compte PROPRE (commissions nettes, charges du cabinet)
 * ne sont jamais agrégés. Ce module calcule les reversements et le prévisionnel.
 */

import type { Millimes } from './money.ts';
import { somme } from './money.ts';
import { addJours, diffJours, type CalendrierTN, type DateISO } from './calendrier-tn.ts';

export type Poche = 'TIERS' | 'PROPRE';

/** Bornes du mois civil contenant `d`. */
export function moisDe(d: DateISO): { du: DateISO; au: DateISO; mois: string } {
  const [a, m] = d.split('-').map(Number);
  const fin = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { du: `${a}-${mm}-01`, au: `${a}-${mm}-${String(fin).padStart(2, '0')}`, mois: `${a}-${mm}` };
}

/**
 * Date limite de reversement : fin de période + délai contractuel du mandat.
 * HYPOTHÈSE prudente : si la date tombe un jour non ouvrable, on AVANCE au jour ouvrable
 * précédent (un virement ne part pas un dimanche). Le délai réel est fixé par chaque mandat.
 */
export function dateLimiteReversement(finPeriode: DateISO, delaiJours: number, cal: CalendrierTN): DateISO {
  const d = addJours(finPeriode, delaiJours);
  return cal.estOuvrable(d) ? d : cal.precedentOuvrable(d);
}

export interface LigneAReverser {
  encaissementId: string;
  quittanceId: string;
  montant: Millimes; // part de prime encaissée (TTC)
  /** Commission nette de la quittance, si la quittance est soldée et sa commission pas encore perçue. */
  commissionNetteCompensable?: Millimes;
}

/**
 * Compose un reversement. Avec compensation (clause du mandat), l'agent retient sa commission
 * nette sur les primes reversées : HYPOTHÈSE à faire confirmer par chaque compagnie (certaines
 * imposent le reversement brut et paient les commissions sur bordereau).
 */
export function composerReversement(lignes: readonly LigneAReverser[], compensation: boolean) {
  const brut = somme(lignes.map((l) => l.montant));
  const quittancesVues = new Set<string>();
  let commissions = 0;
  if (compensation) {
    for (const l of lignes) {
      if (l.commissionNetteCompensable === undefined || quittancesVues.has(l.quittanceId)) continue;
      quittancesVues.add(l.quittanceId);
      commissions += l.commissionNetteCompensable;
    }
  }
  return { brut, commissionsCompensees: commissions, net: brut - commissions, quittancesCompensees: [...quittancesVues] };
}

/** Dates d'une charge mensuelle (jour du mois borné à la fin du mois : 31 → 28/29/30). */
export function occurrencesMensuelles(jourDuMois: number, du: DateISO, au: DateISO): DateISO[] {
  if (jourDuMois < 1 || jourDuMois > 31) throw new RangeError('Jour du mois entre 1 et 31');
  const out: DateISO[] = [];
  let curseur = moisDe(du);
  for (let i = 0; i < 36 && curseur.du <= au; i++) {
    const jourMax = Number(curseur.au.slice(8));
    const d = `${curseur.mois}-${String(Math.min(jourDuMois, jourMax)).padStart(2, '0')}`;
    if (d >= du && d <= au) out.push(d);
    curseur = moisDe(addJours(curseur.au, 1));
  }
  return out;
}

export interface FluxPrevu {
  date: DateISO;
  poche: Poche;
  montant: Millimes; // signé : + entrée, − sortie
  libelle: string;
}

export interface Projection {
  horizon: number;
  /** Solde projeté à J+30, J+60, J+90 (bornés à l'horizon). */
  jalons: { jours: number; date: DateISO; TIERS: Millimes; PROPRE: Millimes }[];
  /** Point bas du compte propre sur l'horizon. */
  pointBasPropre: { date: DateISO; solde: Millimes };
  /** Flux en retard (date passée) : comptés aujourd'hui, à traiter en priorité. */
  enRetard: FluxPrevu[];
  alertes: string[];
}

/**
 * Projection jour par jour des deux poches, sans jamais les agréger.
 * Un flux dont la date est passée (reversement en retard…) est compté aujourd'hui.
 */
export function projeter(soldes: Record<Poche, Millimes>, flux: readonly FluxPrevu[], aujourdhui: DateISO, horizon = 90): Projection {
  const fin = addJours(aujourdhui, horizon);
  const parJour = new Map<DateISO, FluxPrevu[]>();
  const enRetard: FluxPrevu[] = [];
  for (const f of flux) {
    if (f.date > fin) continue;
    const d = f.date < aujourdhui ? aujourdhui : f.date;
    if (f.date < aujourdhui) enRetard.push(f);
    parJour.set(d, [...(parJour.get(d) ?? []), f]);
  }
  const s = { ...soldes };
  const jalons: Projection['jalons'] = [];
  let pointBas = { date: aujourdhui, solde: s.PROPRE };
  const alertes: string[] = [];
  let tiersNegatifSignale = false;
  for (let j = 0; j <= horizon; j++) {
    const d = addJours(aujourdhui, j);
    for (const f of parJour.get(d) ?? []) s[f.poche] += f.montant;
    if (s.PROPRE < pointBas.solde) pointBas = { date: d, solde: s.PROPRE };
    if (s.TIERS < 0 && !tiersNegatifSignale) {
      tiersNegatifSignale = true;
      alertes.push(`Compte tiers insuffisant le ${d} : les reversements dépassent les primes encaissées (vérifier les chèques en coffre et les rejets)`);
    }
    if (j === 30 || j === 60 || j === 90 || (j === horizon && ![30, 60, 90].includes(j))) jalons.push({ jours: j, date: d, TIERS: s.TIERS, PROPRE: s.PROPRE });
  }
  if (pointBas.solde < 0) alertes.push(`Compte propre négatif prévu le ${pointBas.date} : les charges dépassent les commissions attendues`);
  return { horizon, jalons, pointBasPropre: pointBas, enRetard, alertes };
}

/** Jours restants avant une échéance (négatif = en retard). */
export const joursAvant = (echeance: DateISO, aujourdhui: DateISO) => diffJours(aujourdhui, echeance);
