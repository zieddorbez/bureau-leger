import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';

export const API = process.env.API_URL ?? 'http://localhost:4000/api/v1';
export const COOKIE_SESSION = 'session';

export class ErreurApi extends Error {
  constructor(public status: number, public titre: string, public detail: unknown) {
    super(titre);
  }
  /** Message lisible pour l'utilisateur (détail Zod aplati). */
  get lisible(): string {
    if (Array.isArray(this.detail)) return this.detail.map((d: any) => (d.champ ? `${d.champ} : ${d.message}` : d.message)).join(' · ');
    return typeof this.detail === 'string' && this.detail !== 'MOT_DE_PASSE_A_CHANGER' ? this.detail : this.titre;
  }
}

/** Jeton de session : uniquement dans un cookie httpOnly, jamais exposé au JavaScript du navigateur. */
export async function jetonSession(): Promise<string | undefined> {
  return (await cookies()).get(COOKIE_SESSION)?.value;
}

export function entetesAuth(jeton?: string): Record<string, string> {
  return jeton ? { authorization: `Bearer ${jeton}` } : {};
}

/** Adresse du visiteur, transmise à l'API (limitation des formulaires publics, journal d'audit). */
async function entetesOrigine(): Promise<Record<string, string>> {
  const h = await headers();
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || '';
  const ua = h.get('user-agent') ?? '';
  return { ...(ip ? { 'x-forwarded-for': ip } : {}), ...(ua ? { 'user-agent': ua } : {}) };
}

type Options = { method?: string; body?: unknown; anonyme?: boolean; redirection?: boolean };

/**
 * Appel de l'API depuis le serveur Next. Session expirée → page de connexion ;
 * mot de passe provisoire → page « Mon compte ». `anonyme` pour les étapes de connexion.
 */
export async function appel<T = any>(chemin: string, init: Options = {}): Promise<T> {
  const jeton = init.anonyme ? undefined : await jetonSession();
  const res = await fetch(`${API}${chemin}`, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(await entetesOrigine()), ...entetesAuth(jeton) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: 'no-store',
  });
  const texte = await res.text();
  const corps = texte ? (res.headers.get('content-type')?.includes('json') ? JSON.parse(texte) : texte) : undefined;
  if (!res.ok) {
    if (!init.anonyme && init.redirection !== false) {
      if (res.status === 401) redirect('/connexion?expire=1');
      if (res.status === 403 && corps?.detail === 'MOT_DE_PASSE_A_CHANGER') redirect('/compte?changer=1');
    }
    throw new ErreurApi(res.status, corps?.title ?? `Erreur ${res.status}`, corps?.detail);
  }
  return corps as T;
}
