/**
 * Moteur de barèmes de commissions + calcul fiscal (retenue à la source).
 *
 *   Commission brute = Assiette (prime nette, hors TUA / timbre / fonds / accessoires
 *                      non commissionnés) × Taux du barème
 *   Retenue à la source (RAS) = Commission brute × 15 % (Art. 52 Code IRPP/IS) — paramétrable
 *   Commission nette à percevoir = Brute − RAS
 *
 * Signe : une annulation / ristourne génère une commission NÉGATIVE (reprise de
 * commission) calculée au même taux que l'acte d'origine.
 */

import { applyRate, type Bps, type Millimes, somme } from './money.ts';
import type { Branche } from './prime.ts';
import type { DateISO } from './calendrier-tn.ts';

export type TypeClient = 'PARTICULIER' | 'ENTREPRISE' | 'FLOTTE';
export type NatureActe = 'AFFAIRE_NOUVELLE' | 'RENOUVELLEMENT' | 'AVENANT' | 'ANNULATION' | 'RISTOURNE';

/** Taux de RAS par défaut. HYPOTHÈSE : 15 % comme demandé ; un taux réduit peut
 *  s'appliquer selon le régime fiscal de l'agent → paramètre par agence. */
export const TAUX_RAS_DEFAUT: Bps = 1500;

export interface LigneBareme {
  id: string;
  compagnieId: string;
  /** Champs optionnels = joker (« toutes branches », « tous types »…). */
  branche?: Branche;
  typeClient?: TypeClient;
  natureActe?: NatureActe;
  taux: Bps;
  dateEffet: DateISO;
  dateFin?: DateISO;
}

export interface CleBareme {
  compagnieId: string;
  branche: Branche;
  typeClient: TypeClient;
  natureActe: NatureActe;
  dateActe: DateISO;
}

/**
 * Sélectionne la ligne de barème la PLUS SPÉCIFIQUE en vigueur à la date de l'acte.
 * Annulation / ristourne : si aucune ligne dédiée, on reprend le taux de l'affaire
 * d'origine (passé via `tauxActeOrigine`).
 * En cas d'égalité de spécificité, la date d'effet la plus récente l'emporte ;
 * une égalité persistante est une erreur de paramétrage (levée d'exception).
 */
export function trouverTaux(bareme: readonly LigneBareme[], cle: CleBareme, tauxActeOrigine?: Bps): { taux: Bps; ligneId: string } {
  const candidates = bareme
    .filter(
      (l) =>
        l.compagnieId === cle.compagnieId &&
        (l.branche === undefined || l.branche === cle.branche) &&
        (l.typeClient === undefined || l.typeClient === cle.typeClient) &&
        (l.natureActe === undefined || l.natureActe === cle.natureActe) &&
        l.dateEffet <= cle.dateActe &&
        (l.dateFin === undefined || cle.dateActe <= l.dateFin),
    )
    .map((l) => ({
      l,
      score: (l.branche ? 4 : 0) + (l.natureActe ? 2 : 0) + (l.typeClient ? 1 : 0),
    }))
    .sort((a, b) => b.score - a.score || b.l.dateEffet.localeCompare(a.l.dateEffet));

  const estReprise = cle.natureActe === 'ANNULATION' || cle.natureActe === 'RISTOURNE';
  const meilleure = candidates[0];
  if (estReprise && tauxActeOrigine !== undefined && (!meilleure || !meilleure.l.natureActe)) {
    return { taux: tauxActeOrigine, ligneId: 'TAUX_ACTE_ORIGINE' };
  }
  if (!meilleure) throw new Error(`Aucun barème pour ${JSON.stringify(cle)}`);
  const second = candidates[1];
  if (second && second.score === meilleure.score && second.l.dateEffet === meilleure.l.dateEffet) {
    throw new Error(`Barème ambigu : ${meilleure.l.id} / ${second.l.id}`);
  }
  return { taux: meilleure.l.taux, ligneId: meilleure.l.id };
}

export interface CalculCommission {
  assiette: Millimes;
  taux: Bps;
  brute: Millimes;
  tauxRAS: Bps;
  ras: Millimes;
  nette: Millimes;
}

export function calculerCommission(
  assiette: Millimes,
  taux: Bps,
  natureActe: NatureActe,
  tauxRAS: Bps = TAUX_RAS_DEFAUT,
): CalculCommission {
  const estReprise = natureActe === 'ANNULATION' || natureActe === 'RISTOURNE';
  // Une reprise porte toujours une assiette négative, quel que soit le signe saisi.
  const a = estReprise ? -Math.abs(assiette) : assiette;
  const brute = applyRate(a, taux);
  const ras = applyRate(brute, tauxRAS);
  return { assiette: a, taux, brute, tauxRAS, ras, nette: brute - ras };
}

/**
 * Agrégat mensuel (rapprochement avec le certificat de retenue à la source).
 * La compagnie peut calculer la RAS ligne à ligne OU sur le total : l'écart
 * d'arrondi entre les deux méthodes est exposé pour éviter de faux écarts.
 */
export function totaliserPeriode(lignes: readonly CalculCommission[], tauxRAS: Bps = TAUX_RAS_DEFAUT) {
  const brute = somme(lignes.map((l) => l.brute));
  const rasLigneALigne = somme(lignes.map((l) => l.ras));
  const rasSurTotal = applyRate(brute, tauxRAS);
  return {
    brute,
    rasLigneALigne,
    rasSurTotal,
    ecartArrondi: rasLigneALigne - rasSurTotal,
    netteLigneALigne: brute - rasLigneALigne,
    netteSurTotal: brute - rasSurTotal,
  };
}

/** Rapprochement avec le certificat de RAS (mensuel/annuel) émis par la compagnie. */
export function controlerCertificatRAS(
  rasCalculee: { rasLigneALigne: Millimes; rasSurTotal: Millimes },
  rasCertificat: Millimes,
  toleranceMillimes = 0,
): { conforme: boolean; ecart: Millimes } {
  const e1 = rasCertificat - rasCalculee.rasLigneALigne;
  const e2 = rasCertificat - rasCalculee.rasSurTotal;
  const ecart = Math.abs(e1) <= Math.abs(e2) ? e1 : e2;
  return { conforme: Math.abs(ecart) <= toleranceMillimes, ecart };
}

/** Rétrocession à un apporteur / sous-agent (calculée sur la commission BRUTE de l'agent). */
export function retrocession(commissionBrute: Millimes, tauxRetro: Bps): Millimes {
  return applyRate(commissionBrute, tauxRetro);
}
