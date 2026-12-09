import { formatDateFR, formatTND } from '@bureau/core';

export const dt = (m: number | string | null | undefined) => (m == null ? '—' : formatTND(Number(m)));
/** Accepte "AAAA-MM-JJ" ou un horodatage ISO renvoyé par l'API. */
export const date = (d: string | null | undefined) => (d ? formatDateFR(d.slice(0, 10)) : '—');

export const ETATS_ART11: Record<string, { libelle: string; ton: 'ok' | 'alerte' | 'crit' | 'neutre' }> = {
  A_JOUR: { libelle: 'À jour', ton: 'ok' },
  ECHUE_NON_PAYEE: { libelle: 'Échue, délai de grâce', ton: 'alerte' },
  IMPAYE_CONSTATE: { libelle: 'Impayé constaté · LRAR à envoyer', ton: 'alerte' },
  MISE_EN_DEMEURE_ENVOYEE: { libelle: 'Mise en demeure envoyée', ton: 'alerte' },
  GARANTIE_SUSPENDUE: { libelle: 'Garantie suspendue (Art. 11)', ton: 'crit' },
  RESILIABLE: { libelle: 'Résiliable · décision requise', ton: 'crit' },
  RESILIE: { libelle: 'Résilié', ton: 'neutre' },
  RECOUVREMENT_FORCE: { libelle: 'Recouvrement forcé', ton: 'neutre' },
};

export const BRANCHES: Record<string, string> = {
  AUTO_RC: 'Auto RC', AUTO_TOUS_RISQUES: 'Auto tous risques', AUTO_FLOTTE: 'Auto flotte', SANTE_GROUPE: 'Santé groupe', MRH: 'Multirisque habitation',
  MR_PRO: 'Multirisque pro', INCENDIE: 'Incendie', TRANSPORT_FACULTES_TERRESTRES: 'Transport terrestre', TRANSPORT_MARITIME_AERIEN: 'Transport maritime/aérien',
  TRANSPORT_MARCHANDISES_EXPORT: 'Marchandises export', VIE_EPARGNE: 'Vie / épargne', RC_DECENNALE: 'RC décennale', AGRICOLE: 'Agricole', ASSISTANCE_VOYAGE: 'Assistance voyage', RC_GENERALE: 'RC générale',
};

export const NATURES_SINISTRE: Record<string, string> = { ACCIDENT: 'Accident', VOL: 'Vol', INCENDIE: 'Incendie', DEGAT_EAUX: 'Dégât des eaux', BRIS_GLACE: 'Bris de glace', MALADIE: 'Maladie / soins', RESPONSABILITE: 'Responsabilité civile', AUTRE: 'Autre' };
export const ETAPES_SINISTRE: Record<string, string> = { DECLARATION: 'Déclaration', DESIGNATION_EXPERT: 'Désignation de l’expert', EXPERTISE_DEVIS: 'Expertise / devis', RECOURS_IDA: 'Recours IDA', VALIDATION_INDEMNITE: 'Validation de l’indemnité', REGLEMENT: 'Règlement', CLOTURE: 'Clôturé' };
export const ORDRE_ETAPES = ['DECLARATION', 'DESIGNATION_EXPERT', 'EXPERTISE_DEVIS', 'RECOURS_IDA', 'VALIDATION_INDEMNITE', 'REGLEMENT', 'CLOTURE'];
export const STATUTS_RECLAMATION: Record<string, { libelle: string; ton: 'ok' | 'alerte' | 'crit' | 'neutre' }> = {
  OUVERTE: { libelle: 'À accuser', ton: 'alerte' }, ACCUSEE: { libelle: 'Réponse à faire', ton: 'alerte' },
  REPONDUE: { libelle: 'Répondue', ton: 'neutre' }, CLOTUREE: { libelle: 'Clôturée', ton: 'ok' },
};
export const CANAUX: Record<string, string> = { GUICHET: 'Guichet', TELEPHONE: 'Téléphone', COURRIER: 'Courrier', EMAIL: 'E-mail', WHATSAPP: 'WhatsApp', COMPAGNIE: 'Via la compagnie' };
export const CATEGORIES_RECLAMATION: Record<string, string> = { SINISTRE: 'Sinistre', PRIME_ENCAISSEMENT: 'Prime / encaissement', CONTRAT: 'Contrat', QUALITE_SERVICE: 'Qualité de service', AUTRE: 'Autre' };
export const ISSUES: Record<string, string> = { FAVORABLE: 'Favorable', PARTIELLEMENT_FAVORABLE: 'Partiellement favorable', DEFAVORABLE: 'Défavorable' };

/** Catégories d’écritures saisissables depuis un relevé bancaire. */
export const LIBELLES_CATEGORIES: Record<string, string> = {
  FRAIS_BANCAIRES: 'Frais bancaires', AUTRE_CHARGE: 'Autre charge', AUTRE_PRODUIT: 'Autre produit', LOYER: 'Loyer', SALAIRES: 'Salaires', CNSS: 'CNSS',
  IMPOTS: 'Impôts et taxes', ABONNEMENTS: 'Abonnements', FOURNITURES: 'Fournitures', COMMISSION_NETTE: 'Commissions perçues',
};

// Relances SMS / WhatsApp (tranche 8).
export const MODELES_MESSAGE: Record<string, string> = {
  RENOUVELLEMENT: 'Renouvellement', IMPAYE: 'Prime impayée', PIECES_SINISTRE: 'Pièces de sinistre', VISITE_TECHNIQUE: 'Visite technique', EFFET_REJETE: 'Chèque / traite rejeté', LIBRE: 'Message libre',
};
export const STATUTS_MESSAGE: Record<string, { libelle: string; ton: 'ok' | 'alerte' | 'crit' | 'neutre' }> = {
  EN_ATTENTE: { libelle: 'En attente', ton: 'neutre' }, ENVOYE: { libelle: 'Envoyé', ton: 'neutre' }, DELIVRE: { libelle: 'Délivré', ton: 'ok' },
  LU: { libelle: 'Lu', ton: 'ok' }, ECHEC: { libelle: 'Échec', ton: 'crit' }, NON_CONFIGURE: { libelle: 'Simulé (non envoyé)', ton: 'alerte' },
};
export const CANAUX_MESSAGE: Record<string, string> = { SMS: 'SMS', WHATSAPP: 'WhatsApp' };
export const SOURCES_CONSENTEMENT: Record<string, string> = {
  ORAL_AGENCE: 'Accord oral au guichet', SIGNATURE_PAPIER: 'Autorisation signée', FORMULAIRE: 'Formulaire en ligne', DEMANDE_CLIENT: 'Demande du client', REPONSE_STOP: 'Réponse STOP du client',
};
export const heure = (d: string | null | undefined) => (d ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Tunis' }).format(new Date(d)) : '—');
