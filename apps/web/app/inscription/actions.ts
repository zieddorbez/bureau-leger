'use server';

import { appel, ErreurApi } from '@/lib/api';
import type { Etat } from '../actions';

async function essayer(f: () => Promise<Etat>): Promise<Etat> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof ErreurApi) return { erreur: e.lisible };
    throw e;
  }
}
const texte = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

export async function inscrire(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    if (texte(form, 'motDePasse') !== texte(form, 'confirmation')) return { erreur: 'Les deux mots de passe ne sont pas identiques' };
    const r = await appel('/inscription', { method: 'POST', anonyme: true, body: {
      cabinet: {
        raisonSociale: texte(form, 'raisonSociale'), matriculeFiscal: texte(form, 'matriculeFiscal'), numeroRegistreCGA: texte(form, 'numeroRegistreCGA'),
        adresse: { ligne1: texte(form, 'ligne1'), codePostal: texte(form, 'codePostal'), ville: texte(form, 'ville') }, telephone: texte(form, 'telephone'),
      },
      agent: { nom: texte(form, 'nom'), email: texte(form, 'email'), motDePasse: texte(form, 'motDePasse') },
      cgu: form.get('cgu') === 'on',
    } });
    return { info: r.message, donnees: { envoye: true } };
  });
}

export async function confirmerInscription(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const r = await appel('/inscription/confirmation', { method: 'POST', anonyme: true, body: { jeton: form.get('jeton') } });
    return { info: `L’espace de ${r.cabinet} est créé.`, donnees: { email: r.email } };
  });
}

export async function demanderReinitialisation(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const r = await appel('/auth/mot-de-passe-oublie', { method: 'POST', anonyme: true, body: { email: texte(form, 'email') } });
    return { info: r.message, donnees: { envoye: true } };
  });
}

export async function reinitialiserMotDePasse(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    if (texte(form, 'motDePasse') !== texte(form, 'confirmation')) return { erreur: 'Les deux mots de passe ne sont pas identiques' };
    await appel('/auth/reinitialisation', { method: 'POST', anonyme: true, body: { jeton: form.get('jeton'), motDePasse: texte(form, 'motDePasse') } });
    return { info: 'Mot de passe changé. Toutes vos sessions ont été fermées.', donnees: { ok: true } };
  });
}
