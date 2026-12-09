/**
 * Automate « Article 11 » — défaut de paiement de prime et suspension de garantie
 * (Code des assurances tunisien, loi n° 92-24 du 9 mars 1992).
 *
 * Machine à états PURE (sans I/O) : (état, événement, paramètres) → nouvel état + effets.
 * Les effets (générer la LRAR, notifier, programmer un job) sont exécutés par les
 * workers BullMQ ; l'automate est ainsi testable unitairement et rejouable depuis
 * le journal d'événements (event sourcing léger, table `art11_evenement`).
 *
 * PARAMÈTRES LÉGAUX (table `parametre_legal`, versionnée) — voir hypotheses-a-verifier.md :
 *  - delaiGraceJours (10)       : délai après l'échéance avant constat d'impayé « Art. 11 ».
 *  - delaiSuspensionJours (20)  : la garantie ne peut être suspendue que 20 jours après la
 *                                 mise en demeure. ✔ exigé par le cahier des charges.
 *  - delaiResiliationJours (10) : faculté de résiliation après la suspension (HYPOTHÈSE).
 *  - pointDepart 'ENVOI'        : le délai court à compter de l'ENVOI de la LRAR (date du
 *                                 dépôt postal attestée par le récépissé), pas de sa réception.
 *  - prorogerSiNonOuvrable (false) : un délai en jours calendaires n'est pas prorogé par défaut.
 *
 * Mode de computation retenu (prudent, opposable) :
 *  - J0 = date de dépôt de la LRAR (non compté) ;
 *  - J+1 … J+20 = délai de 20 jours : la garantie RESTE ACQUISE jusqu'à J+20 à 24h00 ;
 *  - J+21 à 00h00 = suspension effective (« Garantie suspendue (Art. 11) »).
 *  Le statut bascule donc par le job de 00h05 le jour J+21. Un sinistre survenu le jour
 *  J+20 reste couvert. Ne jamais suspendre plus tôt : une suspension prématurée est
 *  inopposable à l'assuré et engage la responsabilité du cabinet.
 */

import { addJours, type CalendrierTN, type DateISO, diffJours, finDelaiCalendaire } from './calendrier-tn.ts';
import type { Branche } from './prime.ts';
import type { Millimes } from './money.ts';

export type EtatArt11 =
  | 'A_JOUR'
  | 'ECHUE_NON_PAYEE' // échéance passée, dans le délai de grâce
  | 'IMPAYE_CONSTATE' // délai de grâce expiré : LRAR à émettre
  | 'MISE_EN_DEMEURE_ENVOYEE' // compte à rebours de 20 jours en cours
  | 'GARANTIE_SUSPENDUE'
  | 'RESILIABLE' // délai de résiliation écoulé : décision agent/compagnie
  | 'RESILIE'
  | 'RECOUVREMENT_FORCE';

export interface ParametresArt11 {
  delaiGraceJours: number;
  delaiSuspensionJours: number;
  delaiResiliationJours: number;
  prorogerSiNonOuvrable: boolean;
}

export const PARAMS_ART11_DEFAUT: Readonly<ParametresArt11> = {
  delaiGraceJours: 10,
  delaiSuspensionJours: 20,
  delaiResiliationJours: 10,
  prorogerSiNonOuvrable: false,
};

export interface Adresse {
  ligne1: string;
  codePostal: string;
  ville: string;
}

export interface LRAR {
  numeroEnvoi: string; // n° du récépissé La Poste Tunisienne
  dateEnvoi: DateISO;
  adresse: Adresse; // instantané de l'adresse au moment de l'envoi
  langue: 'FR' | 'AR';
  documentId: string; // PDF archivé (coffre-fort, hash SHA-256)
  dateAccuseReception?: DateISO;
  retourNonDistribue?: boolean;
}

export interface DossierArt11 {
  quittanceId: string;
  branche: Branche;
  dateEcheance: DateISO;
  montantDu: Millimes;
  montantPaye: Millimes;
  etat: EtatArt11;
  lrar?: LRAR;
  /** Dernier jour où la garantie est acquise (J+20). */
  dateFinDelaiSuspension?: DateISO;
  /** Premier jour sans garantie (J+21). */
  dateEffetSuspension?: DateISO;
  dateResiliablePartir?: DateISO;
  /** Dernier domicile connu à la date de l'envoi (fiche client). */
  dernierDomicileConnu: Adresse;
}

export type EvenementArt11 =
  | { type: 'TICK'; aujourdhui: DateISO } // job quotidien
  | { type: 'LRAR_ENVOYEE'; lrar: LRAR }
  | { type: 'AR_RECU'; date: DateISO }
  | { type: 'PAIEMENT'; date: DateISO; montant: Millimes }
  | { type: 'REJET_EFFET'; date: DateISO; montant: Millimes } // chèque/traite impayé
  | { type: 'RESILIATION_NOTIFIEE'; date: DateISO }
  | { type: 'MISE_EN_RECOUVREMENT'; date: DateISO };

export type Effet =
  | { type: 'GENERER_LRAR'; quittanceId: string; dateLimiteConseillee: DateISO }
  | { type: 'ALERTE'; niveau: 'INFO' | 'URGENT' | 'CRITIQUE'; code: string; message: string }
  | { type: 'NOTIFIER_COMPAGNIE'; code: 'SUSPENSION' | 'REMISE_EN_VIGUEUR' | 'RESILIATION' }
  | { type: 'BLOQUER_ATTESTATIONS' } // pas de carte verte / attestation pendant la suspension
  | { type: 'DEBLOQUER_ATTESTATIONS' };

export interface Transition {
  dossier: DossierArt11;
  effets: Effet[];
}

export class ErreurArt11 extends Error {}

function adressesEgales(a: Adresse, b: Adresse): boolean {
  const n = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  return n(a.ligne1) === n(b.ligne1) && n(a.codePostal) === n(b.codePostal) && n(a.ville) === n(b.ville);
}

export function resteDu(d: DossierArt11): Millimes {
  return d.montantDu - d.montantPaye;
}

/** Jours restants avant suspension (pour le compte à rebours de l'interface). */
export function joursAvantSuspension(d: DossierArt11, aujourdhui: DateISO): number | undefined {
  if (d.etat !== 'MISE_EN_DEMEURE_ENVOYEE' || !d.dateEffetSuspension) return undefined;
  return diffJours(aujourdhui, d.dateEffetSuspension);
}

export function transitionArt11(
  dossier: DossierArt11,
  ev: EvenementArt11,
  cal: CalendrierTN,
  p: ParametresArt11 = PARAMS_ART11_DEFAUT,
): Transition {
  if (dossier.branche === 'VIE_EPARGNE') {
    // La suspension/résiliation pour non-paiement ne s'applique pas à l'assurance vie :
    // régime propre (réduction / rachat). HYPOTHÈSE alignée sur le droit comparé — à confirmer.
    throw new ErreurArt11('Automate Art. 11 non applicable à la branche Vie/Épargne');
  }
  const d: DossierArt11 = { ...dossier };
  const effets: Effet[] = [];

  switch (ev.type) {
    case 'TICK': {
      const t = ev.aujourdhui;
      if (d.etat === 'A_JOUR' && resteDu(d) > 0 && diffJours(d.dateEcheance, t) > 0) {
        d.etat = 'ECHUE_NON_PAYEE';
      }
      if (d.etat === 'ECHUE_NON_PAYEE' && diffJours(d.dateEcheance, t) > p.delaiGraceJours) {
        d.etat = 'IMPAYE_CONSTATE';
        effets.push({
          type: 'GENERER_LRAR',
          quittanceId: d.quittanceId,
          dateLimiteConseillee: cal.prochainOuvrable(t),
        });
        effets.push({
          type: 'ALERTE',
          niveau: 'URGENT',
          code: 'ART11_LRAR_A_ENVOYER',
          message: 'Impayé constaté : mise en demeure LRAR à envoyer',
        });
      }
      if (d.etat === 'MISE_EN_DEMEURE_ENVOYEE' && d.dateEffetSuspension) {
        const restant = diffJours(t, d.dateEffetSuspension);
        if (restant <= 0) {
          d.etat = 'GARANTIE_SUSPENDUE';
          d.dateResiliablePartir = addJours(d.dateEffetSuspension, p.delaiResiliationJours);
          effets.push({ type: 'BLOQUER_ATTESTATIONS' });
          effets.push({ type: 'NOTIFIER_COMPAGNIE', code: 'SUSPENSION' });
          effets.push({
            type: 'ALERTE',
            niveau: 'CRITIQUE',
            code: 'ART11_SUSPENDUE',
            message: 'Garantie suspendue (Art. 11)',
          });
        } else if ([7, 3, 1].includes(restant)) {
          effets.push({
            type: 'ALERTE',
            niveau: restant === 1 ? 'CRITIQUE' : 'URGENT',
            code: `ART11_J-${restant}`,
            message: `Suspension dans ${restant} jour(s)`,
          });
        }
      }
      if (d.etat === 'GARANTIE_SUSPENDUE' && d.dateResiliablePartir && diffJours(d.dateResiliablePartir, t) >= 0) {
        d.etat = 'RESILIABLE';
        effets.push({
          type: 'ALERTE',
          niveau: 'URGENT',
          code: 'ART11_RESILIABLE',
          message: 'Contrat résiliable ou à mettre en recouvrement forcé : décision requise',
        });
      }
      break;
    }

    case 'LRAR_ENVOYEE': {
      if (d.etat !== 'IMPAYE_CONSTATE' && d.etat !== 'ECHUE_NON_PAYEE') {
        throw new ErreurArt11(`LRAR impossible depuis l'état ${d.etat}`);
      }
      if (diffJours(d.dateEcheance, ev.lrar.dateEnvoi) <= 0) {
        throw new ErreurArt11("La mise en demeure doit être postérieure à l'échéance");
      }
      if (!adressesEgales(ev.lrar.adresse, d.dernierDomicileConnu)) {
        throw new ErreurArt11("La LRAR doit être adressée au dernier domicile connu de l'assuré");
      }
      if (!ev.lrar.numeroEnvoi.trim() || !ev.lrar.documentId) {
        throw new ErreurArt11('Numéro de récépissé et copie archivée de la LRAR obligatoires');
      }
      d.lrar = ev.lrar;
      d.etat = 'MISE_EN_DEMEURE_ENVOYEE';
      d.dateFinDelaiSuspension = finDelaiCalendaire(
        ev.lrar.dateEnvoi,
        p.delaiSuspensionJours,
        cal,
        p.prorogerSiNonOuvrable,
      );
      d.dateEffetSuspension = addJours(d.dateFinDelaiSuspension, 1);
      break;
    }

    case 'AR_RECU': {
      if (!d.lrar) throw new ErreurArt11('Aucune LRAR envoyée');
      d.lrar = { ...d.lrar, dateAccuseReception: ev.date };
      // Le point de départ reste la date d'ENVOI : l'AR ne modifie pas le décompte.
      break;
    }

    case 'PAIEMENT': {
      if (ev.montant <= 0) throw new ErreurArt11('Montant de paiement invalide');
      d.montantPaye += ev.montant;
      if (resteDu(d) <= 0) {
        const etaitSuspendue = d.etat === 'GARANTIE_SUSPENDUE' || d.etat === 'RESILIABLE';
        if (d.etat === 'RESILIE') {
          effets.push({
            type: 'ALERTE',
            niveau: 'URGENT',
            code: 'ART11_PAIEMENT_APRES_RESILIATION',
            message: 'Paiement reçu sur contrat résilié : remboursement ou nouvelle souscription',
          });
          break;
        }
        d.etat = 'A_JOUR';
        d.dateEffetSuspension = undefined;
        d.dateFinDelaiSuspension = undefined;
        d.dateResiliablePartir = undefined;
        if (etaitSuspendue) {
          // Remise en vigueur : le lendemain du paiement (heure exacte selon conditions générales).
          effets.push({ type: 'DEBLOQUER_ATTESTATIONS' });
          effets.push({ type: 'NOTIFIER_COMPAGNIE', code: 'REMISE_EN_VIGUEUR' });
        }
      }
      // Paiement partiel : l'état ne change pas, le compte à rebours continue.
      break;
    }

    case 'REJET_EFFET': {
      // Chèque/traite revenu impayé : l'encaissement est annulé, l'impayé est rouvert.
      d.montantPaye = Math.max(0, d.montantPaye - ev.montant);
      if (resteDu(d) > 0 && d.etat === 'A_JOUR') {
        d.etat = diffJours(d.dateEcheance, ev.date) > p.delaiGraceJours ? 'IMPAYE_CONSTATE' : 'ECHUE_NON_PAYEE';
        effets.push({
          type: 'ALERTE',
          niveau: 'CRITIQUE',
          code: 'EFFET_REJETE',
          message: 'Effet rejeté : impayé rouvert',
        });
        if (d.etat === 'IMPAYE_CONSTATE') {
          effets.push({ type: 'GENERER_LRAR', quittanceId: d.quittanceId, dateLimiteConseillee: cal.prochainOuvrable(ev.date) });
        }
      }
      break;
    }

    case 'RESILIATION_NOTIFIEE': {
      if (d.etat !== 'RESILIABLE') {
        throw new ErreurArt11(`Résiliation interdite depuis l'état ${d.etat} (délai non écoulé)`);
      }
      d.etat = 'RESILIE';
      effets.push({ type: 'NOTIFIER_COMPAGNIE', code: 'RESILIATION' });
      break;
    }

    case 'MISE_EN_RECOUVREMENT': {
      if (d.etat !== 'RESILIABLE' && d.etat !== 'GARANTIE_SUSPENDUE') {
        throw new ErreurArt11(`Recouvrement forcé impossible depuis l'état ${d.etat}`);
      }
      d.etat = 'RECOUVREMENT_FORCE';
      break;
    }
  }

  return { dossier: d, effets };
}
