import { createHmac, timingSafeEqual } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { MODELES, type Canal, type CodeModele, type LangueMessage } from '@bureau/core';

/**
 * Fournisseurs d'envoi. Aucun n'est imposé : la plateforme choisit selon les variables d'environnement.
 * - SMS : Twilio (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_SMS_FROM = nom d'expéditeur ou n° ou MG…).
 *   Un agrégateur tunisien peut être branché plus tard sur la même interface.
 * - WhatsApp : API WhatsApp Cloud de Meta (META_WA_TOKEN, META_WA_PHONE_ID, META_WA_APP_SECRET,
 *   META_WA_VERIFY_TOKEN). Hors fenêtre de 24 h après un message du client, Meta n'accepte que des
 *   modèles approuvés : chaque modèle de relance doit être déclaré chez Meta sous le nom
 *   `bl_<code>` (ex. bl_renouvellement) en fr et ar, avec les variables {{1}}, {{2}}… dans l'ordre
 *   de `MODELES[code].variables`. META_WA_MODELES (JSON) permet d'autres noms.
 * Sans configuration (développement), le message est seulement journalisé : statut NON_CONFIGURE.
 */
export interface Envoi {
  canal: Canal;
  a: string; // E.164
  texte: string;
  modele: CodeModele;
  langue: LangueMessage;
  variables: Record<string, string>;
}

export interface ResultatEnvoi {
  fournisseur: string;
  statut: 'ENVOYE' | 'ECHEC' | 'NON_CONFIGURE';
  idFournisseur?: string;
  erreur?: string;
}

/** Adresse publique de l'API (pour les accusés de livraison des fournisseurs). */
export const URL_API = (process.env.URL_API_PUBLIQUE ?? 'http://localhost:4000').replace(/\/$/, '');

const env = (k: string) => process.env[k] || undefined;
const log = new Logger('Messages');

export function fournisseurConfigure(canal: Canal): string | null {
  if (canal === 'SMS') return env('TWILIO_ACCOUNT_SID') && env('TWILIO_AUTH_TOKEN') && env('TWILIO_SMS_FROM') ? 'TWILIO' : null;
  return env('META_WA_TOKEN') && env('META_WA_PHONE_ID') ? 'META' : null;
}

export async function envoyerVersFournisseur(e: Envoi): Promise<ResultatEnvoi> {
  const f = fournisseurConfigure(e.canal);
  if (!f) {
    log.log(`(${e.canal} non configuré) à ${e.a.slice(0, -3)}*** : ${e.texte.slice(0, 60)}…`);
    return { fournisseur: 'JOURNAL', statut: 'NON_CONFIGURE' };
  }
  try {
    return f === 'TWILIO' ? await twilio(e) : await meta(e);
  } catch (x) {
    return { fournisseur: f, statut: 'ECHEC', erreur: (x as Error).message.slice(0, 500) };
  }
}

async function twilio(e: Envoi): Promise<ResultatEnvoi> {
  const sid = env('TWILIO_ACCOUNT_SID')!;
  const from = env('TWILIO_SMS_FROM')!;
  const corps = new URLSearchParams({ To: e.a, Body: e.texte, StatusCallback: `${URL_API}/api/v1/webhooks/twilio` });
  corps.set(from.startsWith('MG') ? 'MessagingServiceSid' : 'From', from);
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${sid}:${env('TWILIO_AUTH_TOKEN')}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: corps,
    signal: AbortSignal.timeout(15_000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) return { fournisseur: 'TWILIO', statut: 'ECHEC', erreur: `${r.status} ${j.code ?? ''} ${j.message ?? ''}`.trim() };
  return { fournisseur: 'TWILIO', statut: 'ENVOYE', idFournisseur: j.sid };
}

export function nomModeleMeta(code: CodeModele): string {
  let noms: Record<string, string> = {};
  try { noms = JSON.parse(env('META_WA_MODELES') ?? '{}'); } catch { /* valeur par défaut */ }
  return noms[code] ?? `bl_${code.toLowerCase()}`;
}

/** Corps de la requête Meta : modèle approuvé (relances) ou texte libre (réponse dans la fenêtre de 24 h). */
export function corpsMeta(e: Envoi) {
  const to = e.a.replace(/^\+/, '');
  if (e.modele === 'LIBRE') return { messaging_product: 'whatsapp', to, type: 'text', text: { body: e.texte } };
  return {
    messaging_product: 'whatsapp', to, type: 'template',
    template: {
      name: nomModeleMeta(e.modele),
      language: { code: e.langue === 'AR' ? 'ar' : 'fr' },
      components: [{ type: 'body', parameters: MODELES[e.modele].variables.map((v) => ({ type: 'text', text: e.variables[v] ?? '' })) }],
    },
  };
}

async function meta(e: Envoi): Promise<ResultatEnvoi> {
  const version = env('META_WA_VERSION') ?? 'v21.0';
  const r = await fetch(`https://graph.facebook.com/${version}/${env('META_WA_PHONE_ID')}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('META_WA_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpsMeta(e)),
    signal: AbortSignal.timeout(15_000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) return { fournisseur: 'META', statut: 'ECHEC', erreur: `${r.status} ${j.error?.code ?? ''} ${j.error?.message ?? ''}`.trim() };
  return { fournisseur: 'META', statut: 'ENVOYE', idFournisseur: j.messages?.[0]?.id };
}

// ---------------------------------------------------------------------------
//  Signatures des webhooks
// ---------------------------------------------------------------------------

function egal(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Twilio : base64(HMAC-SHA1(jeton, URL + paramètres POST triés « cléValeur »)). */
export function signatureTwilio(jeton: string, url: string, params: Record<string, string>): string {
  const donnees = url + Object.keys(params).sort().map((k) => k + params[k]).join('');
  return createHmac('sha1', jeton).update(donnees, 'utf8').digest('base64');
}

export function verifierTwilio(entete: string | undefined, url: string, params: Record<string, string>): boolean {
  const jeton = env('TWILIO_AUTH_TOKEN');
  return !!jeton && !!entete && egal(entete, signatureTwilio(jeton, url, params));
}

/** Meta : en-tête X-Hub-Signature-256 = « sha256= » + HMAC-SHA256(secret de l'application, corps brut). */
export function signatureMeta(secret: string, brut: Buffer): string {
  return `sha256=${createHmac('sha256', secret).update(brut).digest('hex')}`;
}

export function verifierMeta(entete: string | undefined, brut: Buffer | undefined): boolean {
  const secret = env('META_WA_APP_SECRET');
  return !!secret && !!entete && !!brut && egal(entete, signatureMeta(secret, brut));
}

/** Statuts des fournisseurs ramenés aux nôtres. */
export function statutDepuisFournisseur(s: string): 'ENVOYE' | 'DELIVRE' | 'LU' | 'ECHEC' | null {
  switch (s.toLowerCase()) {
    case 'queued': case 'accepted': case 'sending': case 'sent': return 'ENVOYE';
    case 'delivered': return 'DELIVRE';
    case 'read': return 'LU';
    case 'failed': case 'undelivered': return 'ECHEC';
    default: return null;
  }
}
