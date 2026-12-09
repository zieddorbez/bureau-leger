/**
 * Monnaie TND en millimes (1 DT = 1 000 millimes).
 *
 * Règle d'or : AUCUN montant n'est stocké ni calculé en virgule flottante.
 * Tous les montants sont des entiers (millimes). En base : BIGINT (ou NUMERIC(18,3)
 * côté SQL si l'on veut lire des DT directement, mais l'application manipule des entiers).
 *
 * Les taux sont exprimés en « points de base » (bps) : 1 % = 100 bps, 12 % = 1 200 bps,
 * 12,5 % = 1 250 bps. Si un barème exige une précision plus fine (ex. 7,125 %),
 * passer à une échelle de 1/100 000 via TAUX_ECHELLE (voir applyRate).
 */

export type Millimes = number;
/** Taux en points de base (1 % = 100). */
export type Bps = number;

export const MILLIMES_PAR_DT = 1000;
export const BPS_100_POURCENT = 10_000;

function assertSafeInt(n: number, label: string): void {
  if (!Number.isSafeInteger(n)) {
    throw new RangeError(`${label} doit être un entier sûr (millimes), reçu ${n}`);
  }
}

/**
 * Applique un taux à une assiette, arrondi au millime le plus proche,
 * « demi vers l'extérieur » (0,5 millime → 1 millime ; -0,5 → -1) : symétrique
 * pour que la ristourne d'une prime soit exactement l'opposé de la prime.
 * Calcul 100 % entier : aucune erreur de flottant possible.
 */
export function applyRate(assiette: Millimes, taux: Bps): Millimes {
  assertSafeInt(assiette, 'assiette');
  assertSafeInt(taux, 'taux');
  const produit = BigInt(assiette) * BigInt(taux);
  const den = BigInt(BPS_100_POURCENT);
  const signe = produit < 0n ? -1n : 1n;
  const abs = produit * signe;
  const arrondi = (abs * 2n + den) / (den * 2n); // = floor(abs/den + 1/2)
  return Number(arrondi * signe);
}

/**
 * Convertit une saisie utilisateur en millimes.
 * Accepte : "1 250,500", "1250.5", "1 250,5 DT", "-12,000", 1250.5 (number : déconseillé).
 * Refuse plus de 3 décimales (le millime est l'unité minimale).
 */
export function parseTND(input: string | number): Millimes {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) throw new RangeError('Montant invalide');
    return parseTND(input.toFixed(3));
  }
  const s = input
    .replace(/\s| | /g, '')
    .replace(/(DT|TND|د\.ت)$/i, '')
    .trim();
  const m = /^(-)?(\d+)(?:[.,](\d{1,3}))?$/.exec(s);
  if (!m) throw new RangeError(`Montant TND invalide : « ${input} »`);
  const [, neg, ent, dec = ''] = m;
  const millimes = Number(ent) * MILLIMES_PAR_DT + Number(dec.padEnd(3, '0'));
  assertSafeInt(millimes, 'montant');
  return neg ? -millimes : millimes;
}

/**
 * Formate en « 1 250,500 DT » (espace fine insécable comme séparateur de milliers,
 * virgule décimale, toujours 3 décimales).
 * locale 'ar' : chiffres occidentaux conservés (usage courant des documents
 * administratifs tunisiens), suffixe « د.ت ».
 */
export function formatTND(m: Millimes, locale: 'fr' | 'ar' = 'fr'): string {
  assertSafeInt(m, 'montant');
  const neg = m < 0;
  const abs = Math.abs(m);
  const dt = Math.floor(abs / MILLIMES_PAR_DT);
  const mil = String(abs % MILLIMES_PAR_DT).padStart(3, '0');
  const ent = String(dt).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const corps = `${neg ? '-' : ''}${ent},${mil}`;
  return locale === 'ar' ? `${corps} د.ت` : `${corps} DT`;
}

/**
 * Répartit un montant en n fractions entières dont la somme est EXACTEMENT le total
 * (le reliquat de millimes est porté sur la/les première(s) fraction(s)).
 * Utilisé pour le fractionnement des primes (chèques postdatés, traites).
 */
export function repartir(total: Millimes, n: number): Millimes[] {
  assertSafeInt(total, 'total');
  if (!Number.isInteger(n) || n < 1) throw new RangeError('n doit être ≥ 1');
  const signe = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const base = Math.floor(abs / n);
  const reste = abs - base * n;
  return Array.from({ length: n }, (_, i) => signe * (base + (i < reste ? 1 : 0)));
}

export function somme(valeurs: readonly Millimes[]): Millimes {
  let s = 0;
  for (const v of valeurs) {
    assertSafeInt(v, 'valeur');
    s += v;
  }
  assertSafeInt(s, 'somme');
  return s;
}

/**
 * Contrôle du plafond légal de paiement en espèces.
 * HYPOTHÈSE À VÉRIFIER : plafond paramétrable, valeur par défaut 5 000,000 DT
 * (limitation des règlements en espèces introduite par les lois de finances ;
 * le seuil exact et son champ d'application doivent être confirmés par
 * l'expert-comptable avant mise en production).
 */
export const PLAFOND_ESPECES_DEFAUT: Millimes = 5_000_000;

export function depassePlafondEspeces(
  montant: Millimes,
  plafond: Millimes = PLAFOND_ESPECES_DEFAUT,
): boolean {
  return Math.abs(montant) >= plafond;
}
