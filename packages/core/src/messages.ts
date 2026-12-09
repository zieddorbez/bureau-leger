/**
 * Relances clients par SMS et WhatsApp : numéros mobiles tunisiens, modèles FR/AR,
 * comptage des segments SMS, choix du canal selon le consentement et détection des
 * demandes d'arrêt (STOP).
 *
 * HYPOTHÈSES À VALIDER (non vérifiées, paramétrables) :
 * - Préfixes mobiles tunisiens : 2, 4, 5, 9 (fixes : 3, 7). Ils peuvent évoluer avec les plans
 *   de numérotation de l'INT ; `PREFIXES_MOBILES_TN` est un paramètre.
 * - Consentement : un message de relance n'est envoyé qu'au client qui l'a accepté pour ce canal
 *   (prudence au regard de la loi organique n° 2004-63 sur les données personnelles et de l'INPDP).
 * - Un SMS de relance d'impayé ne remplace jamais la mise en demeure par lettre recommandée (Art. 11).
 * - Les textes arabes sont des propositions à faire relire par le cabinet.
 */

import type { DateISO } from './calendrier-tn.ts';

export type Canal = 'SMS' | 'WHATSAPP';
export type LangueMessage = 'FR' | 'AR';

export const PREFIXES_MOBILES_TN = ['2', '4', '5', '9'] as const;

export interface NumeroNormalise {
  /** Format international E.164, ex. +21622123456. */
  e164: string;
  mobile: boolean;
  pays: 'TN' | 'AUTRE';
}

/**
 * Normalise un numéro saisi librement (« 22 123 456 », « +216 22-123-456 », « 0021622123456 »).
 * Un numéro étranger doit être saisi avec son indicatif (+33…). Retourne null si illisible.
 */
export function normaliserTelephone(saisie: string | null | undefined, prefixes: readonly string[] = PREFIXES_MOBILES_TN): NumeroNormalise | null {
  if (!saisie) return null;
  let s = saisie.trim().replace(/[\s.\-()/]/g, '');
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  if (/^216\d{8}$/.test(s)) s = `+${s}`;
  if (/^\d{8}$/.test(s)) s = `+216${s}`;
  if (s.startsWith('+216')) {
    const local = s.slice(4);
    if (!/^\d{8}$/.test(local)) return null;
    return { e164: s, mobile: prefixes.includes(local[0]!), pays: 'TN' };
  }
  // Numéro étranger : E.164, 8 à 15 chiffres. On le suppose mobile (WhatsApp, diaspora).
  if (/^\+[1-9]\d{7,14}$/.test(s)) return { e164: s, mobile: true, pays: 'AUTRE' };
  return null;
}

/** Affichage lisible : +216 22 123 456. */
export function formatTelephone(e164: string): string {
  const m = /^\+216(\d{2})(\d{3})(\d{3})$/.exec(e164);
  return m ? `+216 ${m[1]} ${m[2]} ${m[3]}` : e164;
}

// Alphabet GSM 03.38 (table de base et extension, l'extension compte double).
const GSM_BASE = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà',
);
const GSM_EXT = new Set('^{}\\[~]|€\f');

export interface Segments {
  encodage: 'GSM-7' | 'UCS-2';
  caracteres: number;
  segments: number;
  /** Caractères restants dans le dernier segment. */
  restants: number;
}

/**
 * Nombre de SMS facturés pour un texte : 160 caractères en GSM-7 (153 par segment au-delà),
 * 70 en UCS-2 (67 par segment). Un seul caractère hors alphabet GSM (arabe, « ê », emoji)
 * fait basculer tout le message en UCS-2.
 */
export function segmentsSMS(texte: string): Segments {
  const car = [...texte];
  const gsm = car.every((c) => GSM_BASE.has(c) || GSM_EXT.has(c));
  if (gsm) {
    const n = car.reduce((s, c) => s + (GSM_EXT.has(c) ? 2 : 1), 0);
    const seg = n <= 160 ? 1 : Math.ceil(n / 153);
    return { encodage: 'GSM-7', caracteres: n, segments: seg, restants: (seg === 1 ? 160 : seg * 153) - n };
  }
  // UCS-2 compte en unités de 16 bits (un emoji en vaut deux).
  const n = texte.length;
  const seg = n <= 70 ? 1 : Math.ceil(n / 67);
  return { encodage: 'UCS-2', caracteres: n, segments: seg, restants: (seg === 1 ? 70 : seg * 67) - n };
}

export type CodeModele = 'RENOUVELLEMENT' | 'IMPAYE' | 'PIECES_SINISTRE' | 'VISITE_TECHNIQUE' | 'EFFET_REJETE' | 'LIBRE';

export interface Modele {
  code: CodeModele;
  libelle: string;
  /** Variables attendues, dans l'ordre (l'ordre sert aussi aux modèles WhatsApp approuvés {{1}}, {{2}}…). */
  variables: readonly string[];
  FR: string;
  AR: string;
}

/**
 * Modèles par défaut. Le nom du cabinet ouvre chaque message (le client doit savoir qui écrit) et
 * la mention d'arrêt le ferme. Les modèles WhatsApp doivent être déclarés à l'identique chez Meta.
 */
export const MODELES: Record<CodeModele, Modele> = {
  RENOUVELLEMENT: {
    code: 'RENOUVELLEMENT', libelle: 'Renouvellement de contrat',
    variables: ['cabinet', 'police', 'date', 'telephone'],
    FR: '{cabinet} : votre contrat n° {police} expire le {date}. Pour le renouveler, appelez le {telephone}.',
    AR: '{cabinet}: ينتهي عقد التأمين عدد {police} بتاريخ {date}. يرجى الاتصال بنا على الرقم {telephone} لتجديده.',
  },
  IMPAYE: {
    code: 'IMPAYE', libelle: 'Prime échue non payée',
    variables: ['cabinet', 'police', 'montant', 'date', 'telephone'],
    FR: '{cabinet} : la prime de votre contrat n° {police} ({montant}) est due depuis le {date}. Merci de la régler ou de nous appeler au {telephone}.',
    AR: '{cabinet}: قسط عقد التأمين عدد {police} ({montant}) مستحق منذ {date}. يرجى خلاصه أو الاتصال بنا على الرقم {telephone}.',
  },
  PIECES_SINISTRE: {
    code: 'PIECES_SINISTRE', libelle: 'Pièces de sinistre à fournir',
    variables: ['cabinet', 'police', 'nombre', 'lien'],
    FR: '{cabinet} : pour votre sinistre (contrat n° {police}), il manque {nombre} pièce(s). Déposez-les ici : {lien}',
    AR: '{cabinet}: ملف الحادث (عقد عدد {police}) تنقصه {nombre} وثيقة. يمكنكم إرسالها عبر الرابط: {lien}',
  },
  VISITE_TECHNIQUE: {
    code: 'VISITE_TECHNIQUE', libelle: 'Visite technique',
    variables: ['cabinet', 'immatriculation', 'date'],
    FR: '{cabinet} : la visite technique du véhicule {immatriculation} expire le {date}. Pensez à la renouveler.',
    AR: '{cabinet}: تنتهي صلاحية الفحص الفني للعربة {immatriculation} بتاريخ {date}. يرجى تجديده في الإبان.',
  },
  EFFET_REJETE: {
    code: 'EFFET_REJETE', libelle: 'Chèque ou traite rejeté',
    variables: ['cabinet', 'numero', 'montant', 'telephone'],
    FR: '{cabinet} : votre règlement n° {numero} de {montant} nous a été retourné impayé. Merci de nous appeler au {telephone}.',
    AR: '{cabinet}: تم إرجاع خلاصكم عدد {numero} بمبلغ {montant} دون استخلاص. يرجى الاتصال بنا على الرقم {telephone}.',
  },
  LIBRE: {
    code: 'LIBRE', libelle: 'Message libre',
    variables: ['cabinet', 'texte'],
    FR: '{cabinet} : {texte}',
    AR: '{cabinet}: {texte}',
  },
};

export const MENTION_ARRET: Record<LangueMessage, string> = {
  FR: 'Répondez STOP pour arrêter',
  AR: 'أرسل STOP لإيقاف الرسائل',
};

export class ErreurModele extends Error {}

// Caractères français hors alphabet GSM : un seul suffit à faire passer le SMS en UCS-2 (70 caractères au lieu de 160).
const VERS_GSM: Record<string, string> = {
  '’': "'", '‘': "'", '“': '"', '”': '"', '«': '"', '»': '"', '°': 'o', 'ê': 'e', 'ë': 'e', 'â': 'a', 'î': 'i', 'ï': 'i', 'ô': 'o', 'û': 'u',
  'ç': 'c', 'œ': 'oe', 'Œ': 'OE', 'Ê': 'E', 'È': 'E', 'À': 'A', 'Â': 'A', 'Î': 'I', 'Ô': 'O', 'Û': 'U', '–': '-', '—': '-', '…': '...', '\u00a0': ' ', '\u202f': ' ',
};

/** Adapte un texte français à l'alphabet GSM (« n° » devient « no », « ê » devient « e »…) ; l'arabe reste en UCS-2. */
export function versGSM(texte: string): string {
  return [...texte].map((c) => VERS_GSM[c] ?? c).join('');
}

/**
 * Remplit un modèle. Toute variable manquante ou vide est une erreur : un message incomplet
 * (« échéance le  ») ne part jamais. La mention d'arrêt est ajoutée sauf pour WhatsApp,
 * où l'arrêt passe par le blocage du contact ou le mot STOP sans qu'il soit rappelé.
 */
export function rendreMessage(code: CodeModele, langue: LangueMessage, vars: Record<string, string | number | undefined>, canal: Canal = 'SMS'): string {
  const m = MODELES[code];
  for (const v of m.variables) {
    const x = vars[v];
    if (x === undefined || String(x).trim() === '') throw new ErreurModele(`Variable « ${v} » manquante pour le modèle ${m.libelle}`);
  }
  const corps = m[langue].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k]).trim().replace(/\s+/g, ' '));
  if (canal !== 'SMS') return corps;
  const sms = `${corps} ${MENTION_ARRET[langue]}`;
  return langue === 'FR' ? versGSM(sms) : sms;
}

export type Consentement = 'ACCORDE' | 'RETIRE' | 'INCONNU';

export interface ContactClient {
  telephone?: string | null;
  whatsapp?: string | null;
  consentements: Partial<Record<Canal, Consentement>>;
}

export type ChoixCanal =
  | { canal: Canal; numero: string }
  | { canal: null; motif: string };

/**
 * Choisit le canal d'une relance : le canal préféré du cabinet s'il est consenti et joignable,
 * sinon l'autre. Un numéro fixe ne reçoit pas de SMS ; un numéro en liste d'opposition est exclu.
 */
export function choisirCanal(c: ContactClient, prefere: Canal = 'WHATSAPP', opposition: ReadonlySet<string> = new Set()): ChoixCanal {
  const ordre: Canal[] = prefere === 'WHATSAPP' ? ['WHATSAPP', 'SMS'] : ['SMS', 'WHATSAPP'];
  const motifs: string[] = [];
  for (const canal of ordre) {
    const libelle = canal === 'SMS' ? 'SMS' : 'WhatsApp';
    if (c.consentements[canal] !== 'ACCORDE') { motifs.push(`${libelle} : ${c.consentements[canal] === 'RETIRE' ? 'consentement retiré' : 'pas de consentement'}`); continue; }
    const n = normaliserTelephone(canal === 'WHATSAPP' ? (c.whatsapp || c.telephone) : c.telephone);
    if (!n) { motifs.push(`${libelle} : numéro absent ou illisible`); continue; }
    if (canal === 'SMS' && !n.mobile) { motifs.push('SMS : numéro fixe'); continue; }
    if (opposition.has(`${canal}:${n.e164}`)) { motifs.push(`${libelle} : le client a répondu STOP`); continue; }
    return { canal, numero: n.e164 };
  }
  return { canal: null, motif: motifs.join(' · ') };
}

const MOTS_ARRET = new Set(['STOP', 'ARRET', 'ARRETER', 'DESABONNER', 'DESINSCRIRE', 'UNSUBSCRIBE', 'قف', 'توقف', 'ايقاف', 'الغاء']);

/** Réponse entrante demandant l'arrêt : un seul mot-clé (« Stop », « ARRÊT », « توقف »), ponctuation ignorée. */
export function estDemandeArret(texte: string): boolean {
  const t = texte
    .normalize('NFD').replace(/[̀-ͯ]/g, '') // accents latins
    .replace(/[ً-ٰٟ]/g, '') // voyelles arabes
    .replace(/[إأآ]/g, 'ا')
    .replace(/[\s.!،,;:]+/g, ' ').trim().toUpperCase();
  const mots = t.split(' ');
  if (!MOTS_ARRET.has(mots[0]!)) return false;
  return mots.length === 1 || (mots.length === 2 && ['SMS', 'MSG', 'WHATSAPP', 'MERCI'].includes(mots[1]!));
}

export interface ParamsRelances {
  /** Jours avant l'échéance du contrat. */
  renouvellement: readonly number[];
  /** Jours après l'échéance d'une quittance impayée (avant la procédure Art. 11). */
  impaye: readonly number[];
  /** Jours avant la fin de validité de la visite technique. */
  visiteTechnique: readonly number[];
  /** Intervalle minimal entre deux relances de pièces pour un même sinistre. */
  piecesSinistreTousLesJours: number;
  /** Plage d'envoi des relances automatiques, heure de Tunis [début, fin[. */
  heureDebut: number;
  heureFin: number;
}

export const PARAMS_RELANCES_DEFAUT: ParamsRelances = {
  renouvellement: [30, 7],
  impaye: [3, 10],
  visiteTechnique: [15, 3],
  piecesSinistreTousLesJours: 7,
  heureDebut: 9,
  heureFin: 19,
};

/**
 * Seuil atteint aujourd'hui pour une date de référence. `sens` = -1 : jours AVANT la date
 * (renouvellement, visite) ; +1 : jours APRÈS (impayé). Pour ne rien rater après une
 * interruption du service, un seuil reste « dû » pendant `rattrapage` jours ; la clé de
 * dédoublonnage (objet + seuil) empêche tout second envoi.
 */
export function seuilRelance(reference: DateISO, aujourdhui: DateISO, seuils: readonly number[], sens: -1 | 1, rattrapage = 2): number | undefined {
  const apres = Math.round((Date.parse(`${aujourdhui}T00:00:00Z`) - Date.parse(`${reference}T00:00:00Z`)) / 86_400_000);
  if (sens === -1) {
    const restants = -apres;
    if (restants < 0) return undefined;
    const dus = seuils.filter((s) => restants <= s && restants >= s - rattrapage);
    return dus.length ? Math.min(...dus) : undefined;
  }
  const dus = seuils.filter((s) => apres >= s && apres <= s + rattrapage);
  return dus.length ? Math.max(...dus) : undefined;
}

/** L'heure (0-23, Tunis) et le jour permettent-ils un envoi automatique ? */
export function dansPlageEnvoi(heure: number, ouvrable: boolean, p: Pick<ParamsRelances, 'heureDebut' | 'heureFin'> = PARAMS_RELANCES_DEFAUT): boolean {
  return ouvrable && heure >= p.heureDebut && heure < p.heureFin;
}
