/**
 * Primitives d'authentification sans dépendance externe (node:crypto) :
 * - TOTP RFC 6238 (HMAC-SHA1, 6 chiffres, pas de 30 s) compatible Google Authenticator, Microsoft Authenticator, Aegis…
 * - hachage des mots de passe par scrypt (paramètres encodés dans l'empreinte pour pouvoir les durcir plus tard)
 * - jetons opaques (seule leur empreinte SHA-256 est stockée) et codes de secours.
 */
import { createHash, createHmac, randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encoder(buf: Buffer): string {
  let bits = 0;
  let valeur = 0;
  let sortie = '';
  for (const octet of buf) {
    valeur = ((valeur << 8) | octet) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      sortie += B32[(valeur >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) sortie += B32[(valeur << (5 - bits)) & 31];
  return sortie;
}

export function base32Decoder(s: string): Buffer {
  const propre = s.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let valeur = 0;
  const octets: number[] = [];
  for (const c of propre) {
    const i = B32.indexOf(c);
    if (i < 0) throw new Error('Secret base32 invalide');
    valeur = ((valeur << 5) | i) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      octets.push((valeur >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(octets);
}

export const PAS_TOTP = 30;

export function pasTotp(instantMs: number): number {
  return Math.floor(instantMs / 1000 / PAS_TOTP);
}

/** Code HOTP (RFC 4226) pour un compteur donné. */
export function hotp(secret: Buffer, compteur: number, chiffres = 6): string {
  const c = Buffer.alloc(8);
  c.writeBigUInt64BE(BigInt(compteur));
  const h = createHmac('sha1', secret).update(c).digest();
  const o = h[h.length - 1] & 0x0f;
  const bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(bin % 10 ** chiffres).padStart(chiffres, '0');
}

export function totp(secret: Buffer, instantMs: number, chiffres = 6): string {
  return hotp(secret, pasTotp(instantMs), chiffres);
}

/**
 * Vérifie un code TOTP avec une tolérance de ±1 pas (décalage d'horloge du téléphone).
 * Retourne le pas accepté, ou null. `dernierPas` empêche de rejouer un code déjà utilisé.
 */
export function verifierTotp(secret: Buffer, code: string, instantMs: number, dernierPas: number | null = null, fenetre = 1): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const p = pasTotp(instantMs);
  for (let d = -fenetre; d <= fenetre; d++) {
    const pas = p + d;
    if (dernierPas !== null && pas <= dernierPas) continue;
    if (egal(hotp(secret, pas), code)) return pas;
  }
  return null;
}

export function nouveauSecretTotp(): Buffer {
  return randomBytes(20);
}

export function urlOtpauth(secret: Buffer, compte: string, emetteur = 'Bureau Léger'): string {
  const libelle = encodeURIComponent(`${emetteur}:${compte}`);
  return `otpauth://totp/${libelle}?secret=${base32Encoder(secret)}&issuer=${encodeURIComponent(emetteur)}&algorithm=SHA1&digits=6&period=${PAS_TOTP}`;
}

// --- Mots de passe -----------------------------------------------------------

const SCRYPT = { N: 32768, r: 8, p: 1, longueur: 32 };
const SEL_FACTICE = Buffer.alloc(16).toString('base64url');

function scrypt(mdp: string, sel: Buffer, N: number, r: number, p: number, longueur: number): Promise<Buffer> {
  return new Promise((ok, ko) =>
    scryptCb(mdp.normalize('NFKC'), sel, longueur, { N, r, p, maxmem: 256 * N * r }, (e, k) => (e ? ko(e) : ok(k))),
  );
}

export async function hacherMotDePasse(mdp: string): Promise<string> {
  const sel = randomBytes(16);
  const k = await scrypt(mdp, sel, SCRYPT.N, SCRYPT.r, SCRYPT.p, SCRYPT.longueur);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${sel.toString('base64url')}$${k.toString('base64url')}`;
}

export async function verifierMotDePasse(mdp: string, empreinteMdp: string | null | undefined): Promise<boolean> {
  // Sans empreinte, on calcule quand même un hachage : le temps de réponse ne révèle pas qu'un compte n'existe pas.
  const [algo, N, r, p, sel, k] = (empreinteMdp ?? `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${SEL_FACTICE}$`).split('$');
  if (algo !== 'scrypt') return false;
  const attendu = Buffer.from(k ?? '', 'base64url');
  const calcule = await scrypt(mdp, Buffer.from(sel, 'base64url'), Number(N), Number(r), Number(p), attendu.length || SCRYPT.longueur);
  return !!empreinteMdp && attendu.length === calcule.length && timingSafeEqual(attendu, calcule);
}

/** Politique minimale : 12 caractères, au moins une lettre et un chiffre, pas l'identifiant, pas trop prévisible. */
export function controlerMotDePasse(mdp: string, email?: string): string[] {
  const refus: string[] = [];
  if (mdp.length < 12) refus.push('au moins 12 caractères');
  if (!/[A-Za-zÀ-ÿ؀-ۿ]/.test(mdp) || !/\d/.test(mdp)) refus.push('au moins une lettre et un chiffre');
  const ident = email?.split('@')[0]?.toLowerCase();
  if (ident && ident.length >= 3 && mdp.toLowerCase().includes(ident)) refus.push("ne doit pas contenir l'identifiant");
  if (/^(.)\1+$/.test(mdp) || /^(?:0123456789|azerty|password|motdepasse)/i.test(mdp)) refus.push('trop prévisible');
  return refus;
}

/** Mot de passe provisoire lisible (sans 0/O ni 1/l/I), à transmettre de vive voix. */
export function motDePasseProvisoire(): string {
  const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
  const bloc = () => Array.from({ length: 4 }, () => a[randomInt(a.length)]).join('');
  return `${bloc()}-${bloc()}-${bloc()}-${randomInt(10, 100)}`;
}

// --- Jetons et codes de secours ------------------------------------------------

export function nouveauJeton(): string {
  return randomBytes(32).toString('base64url');
}

export function empreinte(jeton: string): string {
  return createHash('sha256').update(jeton).digest('hex');
}

export function nouveauxCodesSecours(n = 10): string[] {
  const a = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  return Array.from({ length: n }, () => {
    const s = Array.from({ length: 8 }, () => a[randomInt(a.length)]).join('');
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}

export function normaliserCodeSecours(code: string): string {
  return code.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

function egal(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
