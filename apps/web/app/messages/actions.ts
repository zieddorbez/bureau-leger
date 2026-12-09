'use server';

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
const CANAL: Record<string, string> = { SMS: 'SMS', WHATSAPP: 'WhatsApp' };

export async function envoyerMessage(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const r = await appel('/messages', { method: 'POST', body: {
      clientId: texte(form, 'clientId'), modele: texte(form, 'modele') || undefined,
      objetType: texte(form, 'objetType') || undefined, objetId: texte(form, 'objetId') || undefined,
      texte: texte(form, 'texte') || undefined, canal: texte(form, 'canal') || undefined,
    } });
    const m = r.message;
    if (r.avertissement) return { erreur: r.avertissement };
    return { info: m.statut === 'NON_CONFIGURE' ? `${CANAL[m.canal]} préparé, mais aucun fournisseur n’est configuré : message journalisé sans envoi réel.` : `${CANAL[m.canal]} envoyé au ${m.destinataire}.`, donnees: { ok: true } };
  });
}

export async function changerConsentement(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const accorde = texte(form, 'accorde') === 'oui';
    await appel(`/messages/consentements/${texte(form, 'clientId')}`, { method: 'POST', body: { canal: texte(form, 'canal'), accorde, source: texte(form, 'source') || 'ORAL_AGENCE' } });
    return { info: accorde ? 'Accord enregistré' : 'Retrait enregistré' };
  });
}

const jours = (v: string) => v.split(/[\s,;]+/).filter(Boolean).map(Number);

export async function enregistrerReglages(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const coche = (k: string) => form.get(k) === 'on';
    const liste = (k: string) => {
      const j = jours(texte(form, k));
      if (!j.length || j.some((x) => !Number.isInteger(x) || x < 0 || x > 120)) throw new ErreurApi(400, 'Délais invalides', `« ${texte(form, k)} » : saisir des nombres de jours séparés par des virgules, par exemple 30, 7`);
      return j;
    };
    await appel('/messages/parametres', { method: 'PUT', body: {
      actif: coche('actif'), canalPrefere: texte(form, 'canalPrefere'),
      renouvellement: coche('renouvellement'), impaye: coche('impaye'), visiteTechnique: coche('visiteTechnique'), piecesSinistre: coche('piecesSinistre'),
      delais: {
        renouvellement: liste('dRenouvellement'), impaye: liste('dImpaye'), visiteTechnique: liste('dVisite'),
        piecesSinistreTousLesJours: Number(texte(form, 'dPieces')), heureDebut: Number(texte(form, 'heureDebut')), heureFin: Number(texte(form, 'heureFin')),
      },
    } });
    return { info: 'Réglages enregistrés' };
  });
}

export async function lancerRelances(_: Etat): Promise<Etat> {
  return essayer(async () => {
    const r = await appel('/messages/relances', { method: 'POST', body: {} });
    if (r.horsPlage) return { erreur: 'Hors de la plage d’envoi (jour non ouvrable ou en dehors des heures réglées) : rien n’est parti.' };
    return { info: `${r.envoyes} relance${r.envoyes > 1 ? 's' : ''} envoyée${r.envoyes > 1 ? 's' : ''}${r.dejaFaits ? `, ${r.dejaFaits} déjà faite${r.dejaFaits > 1 ? 's' : ''}` : ''}${r.echecs ? `, ${r.echecs} échec${r.echecs > 1 ? 's' : ''}` : ''}.`, donnees: { sansCanal: r.sansCanal } };
  });
}
