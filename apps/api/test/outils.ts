import { base32Decoder, totp } from '../src/auth/secrets';
import { MOT_DE_PASSE_DEMO } from '../prisma/seed';

export async function post(base: string, chemin: string, body: unknown, jeton?: string) {
  const r = await fetch(`${base}/api/v1${chemin}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: JSON.stringify(body),
  });
  const t = await r.text();
  let json: any;
  try { json = JSON.parse(t); } catch { json = t; }
  return { status: r.status, body: json };
}

/** Parcours complet de première connexion : mot de passe, enrôlement TOTP, activation. */
export async function connecter(base: string, email: string, motDePasse = MOT_DE_PASSE_DEMO) {
  const c = await post(base, '/auth/connexion', { email, motDePasse });
  if (c.status !== 200) throw new Error(`connexion ${email} : ${c.status} ${JSON.stringify(c.body)}`);
  if (c.body.etape !== 'ENROLEMENT') throw new Error(`étape inattendue ${c.body.etape}`);
  const e = await post(base, '/auth/enrolement', { defi: c.body.defi });
  const secret = base32Decoder(e.body.secret);
  const a = await post(base, '/auth/activation', { defi: c.body.defi, code: totp(secret, Date.now()) });
  if (a.status !== 200) throw new Error(`activation ${email} : ${a.status} ${JSON.stringify(a.body)}`);
  return { session: a.body.session as string, secret, codesSecours: a.body.codesSecours as string[] };
}
