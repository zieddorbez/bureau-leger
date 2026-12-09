'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { appel, COOKIE_SESSION, ErreurApi } from '@/lib/api';
import type { Etat } from './actions';

const COOKIE_DEFI = 'defi';
const COOKIE_CODES = 'codes-secours';
const securise = process.env.NODE_ENV === 'production';

async function essayer(f: () => Promise<Etat>): Promise<Etat> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof ErreurApi) return { erreur: e.lisible };
    throw e;
  }
}

async function poserSession(r: { session: string; expireLe: string }) {
  const c = await cookies();
  c.set(COOKIE_SESSION, r.session, { httpOnly: true, secure: securise, sameSite: 'lax', path: '/', expires: new Date(r.expireLe) });
  c.delete(COOKIE_DEFI);
}

/** Étape 1 : e-mail et mot de passe. */
export async function seConnecter(_: Etat, form: FormData): Promise<Etat> {
  let etape: string | undefined;
  const r = await essayer(async () => {
    const d = await appel('/auth/connexion', { method: 'POST', anonyme: true, body: { email: form.get('email'), motDePasse: form.get('motDePasse') } });
    (await cookies()).set(COOKIE_DEFI, d.defi, { httpOnly: true, secure: securise, sameSite: 'strict', path: '/connexion', maxAge: d.expireDans });
    etape = d.etape;
    return {};
  });
  if (etape) redirect(etape === 'ENROLEMENT' ? '/connexion/activation' : '/connexion/code');
  return r;
}

/** Étape 2 : code à 6 chiffres ou code de secours. */
export async function validerCode(_: Etat, form: FormData): Promise<Etat> {
  let destination: string | undefined;
  const r = await essayer(async () => {
    const defi = (await cookies()).get(COOKIE_DEFI)?.value;
    if (!defi) return { erreur: 'Étape expirée : recommencez la connexion.' };
    const d = await appel('/auth/code', { method: 'POST', anonyme: true, body: { defi, code: form.get('code') } });
    await poserSession(d);
    destination = d.doitChangerMotDePasse ? '/compte?changer=1' : d.codesSecoursRestants <= 2 ? '/compte?codes=1' : '/';
    return {};
  });
  if (destination) redirect(destination);
  return r;
}

/** Premier accès : confirmer l'application d'authentification ; les codes de secours sont affichés une seule fois. */
export async function activerDoubleFacteur(_: Etat, form: FormData): Promise<Etat> {
  let ok = false;
  const r = await essayer(async () => {
    const defi = (await cookies()).get(COOKIE_DEFI)?.value;
    if (!defi) return { erreur: 'Étape expirée : recommencez la connexion.' };
    const d = await appel('/auth/activation', { method: 'POST', anonyme: true, body: { defi, code: form.get('code') } });
    await poserSession(d);
    // Affichage unique des codes : cookie httpOnly de 5 minutes, limité à la page qui les montre.
    (await cookies()).set(COOKIE_CODES, JSON.stringify({ codes: d.codesSecours, suite: d.doitChangerMotDePasse ? '/compte?changer=1' : '/' }), { httpOnly: true, secure: securise, sameSite: 'strict', path: '/connexion/secours', maxAge: 300 });
    ok = true;
    return {};
  });
  if (ok) redirect('/connexion/secours');
  return r;
}

/** Fin de l'affichage des codes de secours. */
export async function codesNotes(form: FormData) {
  (await cookies()).delete({ name: COOKIE_CODES, path: '/connexion/secours' });
  const suite = String(form.get('suite') ?? '/');
  redirect(suite.startsWith('/') && !suite.startsWith('//') ? suite : '/');
}

export async function seDeconnecter() {
  try {
    await appel('/auth/deconnexion', { method: 'POST', redirection: false });
  } catch {
    /* session déjà expirée : rien à révoquer */
  }
  (await cookies()).delete(COOKIE_SESSION);
  redirect('/connexion');
}

export async function changerMotDePasse(_: Etat, form: FormData): Promise<Etat> {
  if (form.get('nouveau') !== form.get('confirmation')) return { erreur: 'Les deux saisies du nouveau mot de passe sont différentes.' };
  const r = await essayer(async () => {
    await appel('/auth/mot-de-passe', { method: 'POST', body: { actuel: form.get('actuel'), nouveau: form.get('nouveau') } });
    return { info: 'Mot de passe changé. Vos autres sessions ont été fermées.' };
  });
  if (r.info) revalidatePath('/', 'layout');
  return r;
}

export async function revoquerSession(form: FormData) {
  await appel(`/auth/sessions/${String(form.get('id'))}`, { method: 'DELETE' });
  revalidatePath('/compte');
}

export async function ajouterMembre(_: Etat, form: FormData): Promise<Etat> {
  const r = await essayer(async () => ({ donnees: await appel('/equipe', { method: 'POST', body: { nom: form.get('nom'), email: form.get('email'), role: form.get('role') } }) }));
  if (r.donnees) revalidatePath('/equipe');
  return r;
}

export async function actionMembre(_: Etat, form: FormData): Promise<Etat> {
  const id = String(form.get('id'));
  const r = await essayer(async () => {
    switch (form.get('action')) {
      case 'desactiver': await appel(`/equipe/${id}`, { method: 'PATCH', body: { actif: false } }); return { info: 'Accès coupé, sessions fermées.' };
      case 'reactiver': await appel(`/equipe/${id}`, { method: 'PATCH', body: { actif: true } }); return { info: 'Accès rétabli.' };
      case 'reinitialiser': return { donnees: await appel(`/equipe/${id}/reinitialisation`, { method: 'POST' }) };
      default: return { erreur: 'Action inconnue' };
    }
  });
  if (!r.erreur) revalidatePath('/equipe');
  return r;
}
