'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { appel, ErreurApi } from '@/lib/api';
import type { Etat } from '../actions';

const millimesOptionnel = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').replace(/\s| /g, '').replace(',', '.');
  if (!s) return undefined;
  if (!/^-?\d+(\.\d{1,3})?$/.test(s)) throw new ErreurApi(400, 'Montant invalide', 'Saisir un solde en DT avec au plus 3 décimales');
  const [e, d = ''] = s.replace('-', '').split('.');
  return (s.startsWith('-') ? -1 : 1) * (Number(e) * 1000 + Number(d.padEnd(3, '0')));
};

async function essayer(f: () => Promise<Etat>): Promise<Etat> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof ErreurApi) return { erreur: e.lisible };
    throw e;
  }
}

export async function importerReleve(_: Etat, form: FormData): Promise<Etat> {
  const r = await essayer(async () => {
    const fichier = form.get('fichier');
    if (!(fichier instanceof File) || fichier.size === 0) return { erreur: 'Choisir le fichier CSV exporté depuis la banque en ligne' };
    const releve = await appel('/banque/releves', { method: 'POST', body: {
      compteId: form.get('compteId'), nomFichier: fichier.name, contenu: await fichier.text(),
      soldeDebut: millimesOptionnel(form.get('soldeDebut')), soldeFin: millimesOptionnel(form.get('soldeFin')),
    } });
    return { donnees: { id: releve.id } };
  });
  if (r.donnees?.id) {
    revalidatePath('/', 'layout');
    redirect(`/banque/${r.donnees.id}`);
  }
  return r;
}

/** Actions sur une ligne de relevé : confirmation, dépointage, pointage manuel, écriture créée depuis la ligne. */
export async function agirLigne(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const id = String(form.get('ligneId'));
    const action = String(form.get('action'));
    if (action === 'confirmer') await appel(`/banque/lignes/${id}/confirmation`, { method: 'POST', body: {} });
    else if (action === 'depointer') await appel(`/banque/lignes/${id}/depointage`, { method: 'POST', body: {} });
    else if (action === 'pointer') {
      const ecritureIds = form.getAll('ecritureId').map(String);
      if (!ecritureIds.length) return { erreur: 'Cocher les écritures qui correspondent à cette ligne' };
      await appel(`/banque/lignes/${id}/pointage`, { method: 'POST', body: { ecritureIds } });
    } else if (action === 'ecriture') await appel(`/banque/lignes/${id}/ecriture`, { method: 'POST', body: { categorie: form.get('categorie') } });
    revalidatePath('/', 'layout');
    return { info: 'Enregistré' };
  });
}

export async function relancerRapprochement(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const avant = await appel(`/banque/releves/${form.get('id')}`);
    const apres = await appel(`/banque/releves/${form.get('id')}/rapprochement`, { method: 'POST', body: {} });
    const ouvertes = (d: any) => d.lignes.filter((l: any) => l.statut === 'NON_RAPPROCHEE').length;
    revalidatePath('/', 'layout');
    const n = ouvertes(avant) - ouvertes(apres);
    return n > 0 ? { info: `${n} ligne${n > 1 ? 's' : ''} rapprochée${n > 1 ? 's' : ''}` } : { info: 'Aucune nouvelle correspondance trouvée' };
  });
}

export async function cloturerMois(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    await appel('/comptabilite/clotures', { method: 'POST', body: { mois: form.get('mois') } });
    revalidatePath('/', 'layout');
    return { info: 'Mois clôturé : le journal est archivé et les écritures du mois sont figées' };
  });
}
