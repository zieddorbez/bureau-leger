'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { appel, ErreurApi } from '@/lib/api';
import type { Etat } from '../actions';

async function essayer(f: () => Promise<Etat>): Promise<Etat> {
  try {
    const r = await f();
    revalidatePath('/', 'layout');
    return r;
  } catch (e) {
    if (e instanceof ErreurApi) return { erreur: e.lisible };
    throw e;
  }
}
const texte = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
/** Taux saisi en pourcentage (« 12,5 ») → points de base (1250). */
const bps = (v: string) => {
  const s = v.replace(',', '.').replace('%', '').trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(s)) throw new ErreurApi(400, 'Taux invalide', `« ${v} » : saisir un pourcentage, par exemple 12 ou 12,5`);
  return Math.round(Number(s) * 100);
};

export async function enregistrerProfil(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    await appel('/configuration/profil', { method: 'PATCH', body: {
      raisonSociale: texte(form, 'raisonSociale'), telephone: texte(form, 'telephone'), emailContact: texte(form, 'emailContact') || undefined,
      adresse: { ligne1: texte(form, 'ligne1'), codePostal: texte(form, 'codePostal'), ville: texte(form, 'ville') },
      regimeFiscal: texte(form, 'regimeFiscal'), tauxRasBps: bps(texte(form, 'tauxRas')),
    } });
    return { info: 'Profil enregistré' };
  });
}

export async function ajouterMandat(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const choix = texte(form, 'compagnieId');
    await appel('/configuration/mandats', { method: 'POST', body: {
      compagnieId: choix && choix !== 'AUTRE' ? choix : undefined, nouvelleCompagnie: choix === 'AUTRE' ? texte(form, 'nouvelleCompagnie') : undefined,
      numeroMandat: texte(form, 'numeroMandat'), dateEffet: texte(form, 'dateEffet'), delaiReversementJ: Number(texte(form, 'delaiReversementJ') || 30),
      compensationCommissions: form.get('compensationCommissions') === 'on', accessoiresCommissionnes: form.get('accessoiresCommissionnes') === 'on',
    } });
    return { info: 'Mandat ajouté : saisissez maintenant ses taux de commission' };
  });
}

export async function enregistrerBareme(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const branches = form.getAll('branche').map(String);
    const taux = form.getAll('taux').map(String);
    const lignes = [{ tauxBps: bps(texte(form, 'tauxGeneral')) }];
    branches.forEach((b, i) => { if (b && taux[i]?.trim()) lignes.push({ branche: b, tauxBps: bps(taux[i]) } as any); });
    await appel(`/configuration/mandats/${form.get('mandatId')}/bareme`, { method: 'PUT', body: { dateEffet: texte(form, 'dateEffet'), lignes } });
    return { info: 'Taux enregistrés' };
  });
}

export async function enregistrerCompte(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const r = await appel(`/configuration/comptes/${form.get('id')}`, { method: 'PATCH', body: { libelle: texte(form, 'libelle'), rib: texte(form, 'rib') || null } });
    const k = r.comptes.find((x: any) => x.id === form.get('id'));
    return k?.ribCleValide === false ? { erreur: 'RIB enregistré, mais sa clé ne correspond pas : vérifiez les chiffres sur votre relevé.' } : { info: 'Compte enregistré' };
  });
}

export async function terminerDemarrage(_: Etat): Promise<Etat> {
  const r = await essayer(async () => {
    await appel('/configuration/terminer', { method: 'POST', body: {} });
    return { donnees: { ok: true } };
  });
  if (r.donnees?.ok) redirect('/');
  return r;
}
