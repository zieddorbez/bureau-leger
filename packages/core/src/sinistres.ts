/**
 * Sinistres : délai de déclaration, pièces à fournir, enchaînement des étapes et relances.
 *
 * HYPOTHÈSES (paramètres `SINISTRES`, non vérifiées sur le texte du Code des assurances) :
 * délai de déclaration de 5 jours ouvrables (2 pour le vol), à compter du jour où l'assuré
 * a eu connaissance du sinistre. Une déclaration tardive n'est PAS rejetée : elle est signalée,
 * car la déchéance éventuelle relève du contrat et de la compagnie, pas du cabinet.
 */

import { diffJours, type CalendrierTN, type DateISO } from './calendrier-tn.ts';
import type { Branche } from './prime.ts';

export type NatureSinistre = 'ACCIDENT' | 'VOL' | 'INCENDIE' | 'DEGAT_EAUX' | 'BRIS_GLACE' | 'MALADIE' | 'RESPONSABILITE' | 'AUTRE';
export type EtapeSinistre = 'DECLARATION' | 'DESIGNATION_EXPERT' | 'EXPERTISE_DEVIS' | 'RECOURS_IDA' | 'VALIDATION_INDEMNITE' | 'REGLEMENT' | 'CLOTURE';

export interface ParamsSinistres {
  delaiDeclarationJoursOuvrables: Partial<Record<NatureSinistre, number>> & { defaut: number };
  /** Jours ouvrables sans mouvement au-delà desquels le dossier doit être relancé. */
  slaJoursOuvrables: Record<Exclude<EtapeSinistre, 'CLOTURE'>, number>;
}

export const PARAMS_SINISTRES_DEFAUT: ParamsSinistres = {
  delaiDeclarationJoursOuvrables: { defaut: 5, VOL: 2 },
  slaJoursOuvrables: { DECLARATION: 3, DESIGNATION_EXPERT: 5, EXPERTISE_DEVIS: 15, RECOURS_IDA: 30, VALIDATION_INDEMNITE: 10, REGLEMENT: 10 },
};

export interface ControleDeclaration {
  dateLimite: DateISO;
  horsDelai: boolean;
  joursOuvrablesRetard: number;
}

export function controlerDeclaration(
  survenance: DateISO, declaration: DateISO, nature: NatureSinistre, cal: CalendrierTN, p: ParamsSinistres = PARAMS_SINISTRES_DEFAUT,
): ControleDeclaration {
  if (declaration < survenance) throw new RangeError('La déclaration ne peut pas précéder le sinistre');
  const delai = p.delaiDeclarationJoursOuvrables[nature] ?? p.delaiDeclarationJoursOuvrables.defaut;
  const dateLimite = cal.addOuvrables(survenance, delai);
  const horsDelai = declaration > dateLimite;
  return { dateLimite, horsDelai, joursOuvrablesRetard: horsDelai ? cal.ouvrablesEntre(dateLimite, declaration) : 0 };
}

export interface PieceRequise { code: string; libelle: string; obligatoire: boolean }

const P = (code: string, libelle: string, obligatoire = true): PieceRequise => ({ code, libelle, obligatoire });

/** Pièces à réunir selon la branche et la nature (liste de travail du cabinet, ajustable par compagnie). */
export function piecesRequises(branche: Branche, nature: NatureSinistre, opts: { corporel?: boolean; tiers?: boolean } = {}): PieceRequise[] {
  const auto = branche.startsWith('AUTO');
  const l: PieceRequise[] = [];
  if (auto) {
    l.push(P('PERMIS', 'Permis de conduire du conducteur'), P('CARTE_GRISE', 'Carte grise du véhicule'));
    if (nature === 'VOL') l.push(P('PV_PLAINTE', 'Récépissé de plainte (police / garde nationale)'), P('CLES', 'Jeux de clés remis'));
    else if (nature === 'BRIS_GLACE') l.push(P('FACTURE_VITRAGE', 'Devis ou facture du vitrage'), P('PHOTOS', 'Photos', false));
    else {
      l.push(opts.tiers === false ? P('DECLARATION_SIGNEE', 'Déclaration signée de l’assuré') : P('CONSTAT_AMIABLE', 'Constat amiable signé des deux parties'));
      l.push(P('PHOTOS', 'Photos des dégâts', false), P('DEVIS', 'Devis du garagiste', false));
    }
    if (opts.corporel) l.push(P('PV_POLICE', 'Procès-verbal de police'), P('CERTIFICAT_MEDICAL', 'Certificat médical initial'));
    return l;
  }
  if (branche === 'SANTE_GROUPE') return [P('BULLETIN_SOINS', 'Bulletin de soins rempli'), P('ORDONNANCE', 'Ordonnance'), P('FACTURES', 'Factures et justificatifs de paiement')];
  if (nature === 'VOL') l.push(P('PV_PLAINTE', 'Récépissé de plainte'), P('INVENTAIRE', 'État des biens volés avec justificatifs de valeur'));
  else if (nature === 'INCENDIE') l.push(P('PV_PROTECTION_CIVILE', 'Rapport de la protection civile'), P('INVENTAIRE', 'État des pertes'));
  else if (nature === 'DEGAT_EAUX') l.push(P('CONSTAT_DEGAT_EAUX', 'Constat amiable dégât des eaux'), P('DEVIS', 'Devis de réparation'));
  else if (nature === 'RESPONSABILITE') l.push(P('RECLAMATION_TIERS', 'Réclamation écrite du tiers lésé'));
  else l.push(P('DECLARATION_SIGNEE', 'Déclaration circonstanciée signée'));
  l.push(P('PHOTOS', 'Photos', false));
  return l;
}

/** Enchaînement autorisé des étapes (une étape sautée doit l'être explicitement). */
export const TRANSITIONS_SINISTRE: Record<EtapeSinistre, EtapeSinistre[]> = {
  DECLARATION: ['DESIGNATION_EXPERT', 'VALIDATION_INDEMNITE', 'CLOTURE'],
  DESIGNATION_EXPERT: ['EXPERTISE_DEVIS', 'CLOTURE'],
  EXPERTISE_DEVIS: ['RECOURS_IDA', 'VALIDATION_INDEMNITE', 'CLOTURE'],
  RECOURS_IDA: ['VALIDATION_INDEMNITE', 'CLOTURE'],
  VALIDATION_INDEMNITE: ['REGLEMENT', 'CLOTURE'],
  REGLEMENT: ['CLOTURE'],
  CLOTURE: [],
};

export interface EtatSinistre {
  etape: EtapeSinistre;
  piecesObligatoiresManquantes: string[];
  expertNom?: string;
  montantIndemnite?: number;
  conventionIDA: boolean;
}

export interface DemandeTransition {
  vers: EtapeSinistre;
  expertNom?: string;
  montantIndemnite?: number;
  motif?: string;
}

/** Contrôle une transition ; renvoie la liste des refus (vide = autorisée). */
export function controlerTransition(s: EtatSinistre, d: DemandeTransition): string[] {
  const refus: string[] = [];
  if (!TRANSITIONS_SINISTRE[s.etape].includes(d.vers)) {
    return [`Passage de ${s.etape} à ${d.vers} non prévu (possibles : ${TRANSITIONS_SINISTRE[s.etape].join(', ') || 'aucune'})`];
  }
  const sansSuite = d.vers === 'CLOTURE' && s.etape !== 'REGLEMENT';
  if (sansSuite && (!d.motif || d.motif.trim().length < 10)) refus.push('Clôture sans règlement : motif détaillé obligatoire');
  if (!sansSuite && s.etape === 'DECLARATION' && s.piecesObligatoiresManquantes.length) {
    refus.push(`Pièces obligatoires manquantes : ${s.piecesObligatoiresManquantes.join(', ')}`);
  }
  if (d.vers === 'DESIGNATION_EXPERT' && !(d.expertNom ?? s.expertNom)) refus.push('Nom de l’expert désigné obligatoire');
  if (d.vers === 'RECOURS_IDA' && !s.conventionIDA) refus.push('Recours IDA réservé aux sinistres relevant de la convention IDA');
  if (d.vers === 'VALIDATION_INDEMNITE' && !((d.montantIndemnite ?? s.montantIndemnite ?? 0) > 0)) refus.push('Montant de l’indemnité proposé obligatoire');
  return refus;
}

/** Relance due si l'étape n'a pas bougé depuis plus que son délai cible (jours ouvrables). */
export function relanceSinistre(
  etape: EtapeSinistre, depuis: DateISO, aujourdhui: DateISO, cal: CalendrierTN, p: ParamsSinistres = PARAMS_SINISTRES_DEFAUT,
): { due: boolean; joursOuvrables: number; seuil: number } | null {
  if (etape === 'CLOTURE') return null;
  const seuil = p.slaJoursOuvrables[etape];
  const n = depuis >= aujourdhui ? 0 : cal.ouvrablesEntre(depuis, aujourdhui);
  return { due: n > seuil, joursOuvrables: n, seuil };
}

/**
 * Couverture à la date du sinistre au regard de l'Article 11 : la garantie est suspendue
 * de la date d'effet de la suspension jusqu'à la remise en vigueur (lendemain du paiement,
 * hypothèse n° 6), ou définitivement en cas de résiliation.
 */
export function couvertureArt11(
  survenance: DateISO,
  periodes: readonly { effetSuspension: DateISO; remiseEnVigueur?: DateISO; resilie?: boolean }[],
): { couvert: boolean; motif?: string } {
  for (const p of periodes) {
    if (survenance < p.effetSuspension) continue;
    if (p.resilie) return { couvert: false, motif: `Contrat résilié pour non-paiement (garantie suspendue depuis le ${p.effetSuspension})` };
    if (!p.remiseEnVigueur || survenance < p.remiseEnVigueur) {
      return { couvert: false, motif: `Garantie suspendue (Art. 11) depuis le ${p.effetSuspension}${p.remiseEnVigueur ? `, remise en vigueur le ${p.remiseEnVigueur}` : ''}` };
    }
  }
  return { couvert: true };
}

export const ageJours = (depuis: DateISO, aujourdhui: DateISO) => diffJours(depuis, aujourdhui);
