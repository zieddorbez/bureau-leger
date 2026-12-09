import { isAbsolute } from 'node:path';

/**
 * Contrôle de la configuration avant le démarrage. En production, une erreur bloque le démarrage :
 * mieux vaut un service qui refuse de démarrer qu'un service qui tourne sans cloisonnement,
 * avec des clés de démonstration ou avec des liens « http://localhost » dans les courriels.
 */
export interface Diagnostic { erreurs: string[]; avertissements: string[] }

const HEX32 = /^[0-9a-f]{64}$/i;

function utilisateurDe(url: string | undefined): string | null {
  if (!url) return null;
  try { return decodeURIComponent(new URL(url).username) || null; } catch { return null; }
}

export function verifierConfiguration(env: NodeJS.ProcessEnv = process.env): Diagnostic {
  const erreurs: string[] = [];
  const avertissements: string[] = [];
  const prod = env.NODE_ENV === 'production';
  const signaler = (m: string) => (prod ? erreurs : avertissements).push(m);

  if (!env.DATABASE_URL) erreurs.push('DATABASE_URL manquante (rôle applicatif bureau_app)');
  const app = utilisateurDe(env.DATABASE_URL);
  const proprio = utilisateurDe(env.DIRECT_URL);
  if (env.DATABASE_URL && !env.DIRECT_URL) signaler('DIRECT_URL manquante (propriétaire du schéma : migrations, tâches système)');
  if (app && proprio && app === proprio) signaler(`DATABASE_URL et DIRECT_URL utilisent le même compte « ${app} » : le cloisonnement entre cabinets (RLS) serait contourné`);
  if (app && app !== 'bureau_app') avertissements.push(`DATABASE_URL utilise le compte « ${app} » au lieu de bureau_app : vérifier qu'il est soumis au cloisonnement`);

  const k1 = env.CLE_CHIFFREMENT_HEX ?? '';
  const k2 = env.CLE_HMAC_HEX ?? '';
  if (!HEX32.test(k1) || !HEX32.test(k2)) erreurs.push('CLE_CHIFFREMENT_HEX et CLE_HMAC_HEX : 64 caractères hexadécimaux chacune (openssl rand -hex 32)');
  else {
    if (k1.toLowerCase() === k2.toLowerCase()) signaler('CLE_CHIFFREMENT_HEX et CLE_HMAC_HEX doivent être différentes');
    if (/^(.)\1+$/.test(k1) || /^(.)\1+$/.test(k2)) signaler('Clé de chiffrement manifestement factice (un seul caractère répété)');
  }

  const web = env.URL_WEB ?? '';
  if (prod && !/^https:\/\/[^/]+/.test(web)) erreurs.push('URL_WEB doit être l’adresse publique en https:// (liens des courriels et des SMS)');
  if (prod && (!env.STOCKAGE_DIR || !isAbsolute(env.STOCKAGE_DIR))) erreurs.push('STOCKAGE_DIR doit être un chemin absolu sur un volume persistant (lettres, pièces, relevés)');
  if (prod && (env.TRUST_PROXY ?? 'loopback') === 'loopback') avertissements.push('TRUST_PROXY vaut « loopback » : derrière Docker, l’adresse des visiteurs ne sera pas reconnue (utiliser « uniquelocal »)');
  if (!env.SMTP_URL) signaler('SMTP_URL absente : aucun lien d’inscription ni de mot de passe oublié ne peut partir par courriel');

  const sms = env.TWILIO_ACCOUNT_SID || env.META_WA_TOKEN;
  if (sms && !/^https:\/\//.test(env.URL_API_PUBLIQUE ?? '')) signaler('URL_API_PUBLIQUE (https://) est nécessaire aux accusés de livraison SMS/WhatsApp');
  if (env.META_WA_TOKEN && !env.META_WA_APP_SECRET) signaler('META_WA_APP_SECRET manquant : les webhooks WhatsApp seraient tous refusés');
  if (env.TWILIO_ACCOUNT_SID && !env.TWILIO_AUTH_TOKEN) signaler('TWILIO_AUTH_TOKEN manquant');
  if (!sms) avertissements.push('Aucun fournisseur SMS/WhatsApp : les messages seront journalisés sans envoi');

  return { erreurs, avertissements };
}

/** Écrit le diagnostic et arrête le processus s'il y a des erreurs. */
export function exigerConfiguration(journal: (m: string) => void = console.error): void {
  const d = verifierConfiguration();
  for (const a of d.avertissements) journal(`[configuration] Attention : ${a}`);
  for (const e of d.erreurs) journal(`[configuration] ERREUR : ${e}`);
  if (d.erreurs.length) {
    journal(`[configuration] Démarrage refusé (${d.erreurs.length} erreur${d.erreurs.length > 1 ? 's' : ''}). Voir docs/mise-en-ligne.md.`);
    process.exit(1);
  }
}
