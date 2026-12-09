/**
 * Registre des réclamations clients (Règlement CGA 2023-01).
 *
 * HYPOTHÈSES (paramètres `RECLAMATIONS`, texte du règlement non consulté) : accusé de
 * réception sous 10 jours ouvrables, réponse motivée sous 60 jours calendaires. Le registre
 * est numéroté sans trou par agence et par année, et aucune réclamation n'en est supprimée.
 */

import { addJours, type CalendrierTN, type DateISO } from './calendrier-tn.ts';

export interface ParamsReclamations {
  accuseJoursOuvrables: number;
  reponseJoursCalendaires: number;
}

export const PARAMS_RECLAMATIONS_DEFAUT: ParamsReclamations = { accuseJoursOuvrables: 10, reponseJoursCalendaires: 60 };

export function numeroRegistre(annee: number, rang: number): string {
  if (!Number.isInteger(rang) || rang < 1) throw new RangeError('Rang du registre invalide');
  return `REC-${annee}-${String(rang).padStart(4, '0')}`;
}

/** Vérifie qu'une suite de numéros d'une année est continue (contrôle d'inspection). */
export function trousDuRegistre(numeros: readonly string[], annee: number): number[] {
  const rangs = numeros.filter((n) => n.startsWith(`REC-${annee}-`)).map((n) => Number(n.slice(9))).sort((a, b) => a - b);
  const trous: number[] = [];
  let attendu = 1;
  for (const r of rangs) {
    while (attendu < r) trous.push(attendu++);
    attendu = r + 1;
  }
  return trous;
}

/** Une réclamation reçue un jour non ouvrable est réputée reçue le jour ouvrable suivant. */
export function datesLimitesReclamation(reception: DateISO, cal: CalendrierTN, p: ParamsReclamations = PARAMS_RECLAMATIONS_DEFAUT) {
  const depart = cal.estOuvrable(reception) ? reception : cal.prochainOuvrable(reception);
  return {
    accuse: cal.addOuvrables(depart, p.accuseJoursOuvrables),
    reponse: addJours(reception, p.reponseJoursCalendaires),
  };
}

export type StatutReclamation = 'OUVERTE' | 'ACCUSEE' | 'REPONDUE' | 'CLOTUREE';

/** Une réponse « motivée » : un texte substantiel, pas une formule. */
export function controlerReponse(texte: string | undefined, issue: string | undefined): string[] {
  const refus: string[] = [];
  if (!texte || texte.trim().length < 80) refus.push('Réponse motivée obligatoire (au moins 80 caractères expliquant la position du cabinet)');
  if (!issue || !['FAVORABLE', 'PARTIELLEMENT_FAVORABLE', 'DEFAVORABLE'].includes(issue)) refus.push('Issue obligatoire : favorable, partiellement favorable ou défavorable');
  if (issue === 'DEFAVORABLE' && texte && !/m[ée]diat|recours|CGA/i.test(texte)) refus.push('Réponse défavorable : indiquer les voies de recours (médiation, CGA)');
  return refus;
}

export function echeanceReclamation(statut: StatutReclamation, limites: { accuse: DateISO; reponse: DateISO }): DateISO | null {
  if (statut === 'OUVERTE') return limites.accuse;
  if (statut === 'ACCUSEE') return limites.reponse;
  return null;
}
