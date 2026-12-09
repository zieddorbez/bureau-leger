'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { appel, ErreurApi } from '@/lib/api';

export type Etat = { erreur?: string; info?: string; donnees?: any };

const millimes = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').replace(/\s| /g, '').replace(',', '.');
  if (!/^-?\d+(\.\d{1,3})?$/.test(s)) throw new ErreurApi(400, 'Montant invalide', 'Saisir un montant en DT avec au plus 3 décimales');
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

export async function choisirLangue(form: FormData) {
  (await cookies()).set('langue', form.get('langue') === 'ar' ? 'ar' : 'fr', { path: '/', sameSite: 'lax' });
  revalidatePath('/', 'layout');
}

export async function creerClient(_: Etat, form: FormData): Promise<Etat> {
  const r = await essayer(async () => {
    const f = Object.fromEntries(form) as Record<string, string>;
    const corps = {
      type: 'PERSONNE_PHYSIQUE', nom: f.nom, prenom: f.prenom, nomAr: f.nomAr || undefined, dateNaissance: f.dateNaissance,
      nationalite: f.nationalite || 'TN', cin: f.cin || undefined,
      pieceEtranger: f.nationalite && f.nationalite !== 'TN' ? { type: 'PASSEPORT', numero: f.passeport } : undefined,
      profession: f.profession, telephone: f.telephone, email: f.email || undefined, langueCourrier: f.langueCourrier,
      adresse: { ligne1: f.ligne1, codePostal: f.codePostal, ville: f.ville },
    };
    const { id } = await appel('/clients', { method: 'POST', body: corps });
    return { donnees: { id } };
  });
  if (r.donnees?.id) redirect(`/clients/${r.donnees.id}`);
  return r;
}

export async function simuler(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => ({
    donnees: await appel('/quittances/simulation', { method: 'POST', body: { branche: form.get('branche'), primeNette: millimes(form.get('primeNette')), accessoires: millimes(form.get('accessoires') || '0') } }),
  }));
}

export async function emettreQuittance(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const f = Object.fromEntries(form) as Record<string, string>;
    const q = await appel(`/polices/${f.policeId}/quittances`, { method: 'POST', body: {
      numero: f.numero, natureActe: f.natureActe, dateEcheance: f.dateEcheance, periodeDu: f.periodeDu, periodeAu: f.periodeAu,
      primeNette: millimes(f.primeNette), accessoires: millimes(f.accessoires || '0'),
    } });
    revalidatePath(`/clients/${f.clientId}`);
    return { info: `Quittance ${q.numero} émise : TTC ${(Number(q.primeTTC) / 1000).toFixed(3).replace('.', ',')} DT, commission nette ${(Number(q.commission.nette) / 1000).toFixed(3).replace('.', ',')} DT` };
  });
}

export async function encaisser(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const f = Object.fromEntries(form) as Record<string, string>;
    const r = await appel(`/quittances/${f.quittanceId}/encaissements`, { method: 'POST', body: {
      montant: millimes(f.montant), mode: f.mode, date: f.date,
      valeur: ['CHEQUE', 'TRAITE'].includes(f.mode) ? { numero: f.vNumero, banque: f.vBanque, tireur: f.vTireur, dateEcheance: f.vEcheance || f.date } : undefined,
    } });
    revalidatePath('/', 'layout');
    return { info: `Reçu ${r.recu} · reste dû ${(r.resteDu / 1000).toFixed(3).replace('.', ',')} DT` };
  });
}

export async function genererLettre(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const r = await appel(`/art11/dossiers/${form.get('id')}/lettre`, { method: 'POST', body: { langue: form.get('langue') } });
    revalidatePath(`/art11/${form.get('id')}`);
    return { info: 'Lettre générée et archivée', donnees: { documentId: r.documentId } };
  });
}

export async function enregistrerEnvoi(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    await appel(`/art11/dossiers/${form.get('id')}/envoi`, { method: 'POST', body: { numeroEnvoi: String(form.get('numeroEnvoi')).trim().toUpperCase(), dateEnvoi: form.get('dateEnvoi') } });
    revalidatePath('/', 'layout');
    return { info: 'Envoi enregistré : le décompte de 20 jours a démarré' };
  });
}

export async function decisionArt11(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const action = form.get('action') === 'recouvrement' ? 'recouvrement' : form.get('action') === 'ar' ? 'accuse-reception' : 'resiliation';
    await appel(`/art11/dossiers/${form.get('id')}/${action}`, { method: 'POST', body: form.get('date') ? { date: form.get('date') } : {} });
    revalidatePath('/', 'layout');
    return { info: 'Enregistré' };
  });
}

export async function importerBordereau(_: Etat, form: FormData): Promise<Etat> {
  const r = await essayer(async () => {
    const fichier = form.get('fichier');
    if (!(fichier instanceof File) || fichier.size === 0) return { erreur: 'Choisir le fichier CSV du bordereau' };
    const b = await appel('/bordereaux', { method: 'POST', body: {
      compagnieId: form.get('compagnieId'), periode: form.get('periode'), nomFichier: fichier.name, contenu: await fichier.text(),
    } });
    return { donnees: { id: b.id } };
  });
  if (r.donnees?.id) {
    revalidatePath('/', 'layout');
    redirect(`/bordereaux/${r.donnees.id}`);
  }
  return r;
}

export async function reclamerEcarts(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const r = await appel(`/bordereaux/${form.get('id')}/reclamation`, { method: 'POST', body: {} });
    revalidatePath('/', 'layout');
    return { info: `Courrier de réclamation prêt (${r.nbEcarts} écart${r.nbEcarts > 1 ? 's' : ''})`, donnees: { documentId: r.documentId } };
  });
}

export async function traiterEcart(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    await appel(`/bordereaux/${form.get('bordereauId')}/ecarts/${form.get('ecartId')}`, { method: 'PATCH', body: {
      statut: form.get('statut'), commentaire: String(form.get('commentaire') ?? '').trim() || undefined,
    } });
    revalidatePath('/', 'layout');
    return { info: 'Écart mis à jour' };
  });
}

export async function enregistrerCertificat(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const fichier = form.get('fichier');
    if (!(fichier instanceof File) || fichier.size === 0) return { erreur: 'Joindre le certificat (PDF ou photo)' };
    const r = await appel('/commissions/certificats-ras', { method: 'POST', body: {
      compagnieId: form.get('compagnieId'), periode: form.get('periode'), montantRAS: millimes(form.get('montantRAS')),
      fichier: { nom: fichier.name, mime: fichier.type, contenuBase64: Buffer.from(await fichier.arrayBuffer()).toString('base64') },
    } });
    revalidatePath('/', 'layout');
    return r.conforme ? { info: r.message } : { erreur: r.message };
  });
}

export async function preparerReversement(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const r = await appel('/reversements', { method: 'POST', body: { compagnieId: form.get('compagnieId') } });
    revalidatePath('/', 'layout');
    return { info: `État de reversement prêt : ${(Number(r.montantDu) / 1000).toFixed(3).replace('.', ',')} DT à virer`, donnees: { documentId: r.documentId } };
  });
}

export async function payerReversement(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    await appel(`/reversements/${form.get('id')}/paiement`, { method: 'POST', body: { date: form.get('date'), reference: String(form.get('reference') ?? '').trim() } });
    revalidatePath('/', 'layout');
    return { info: 'Virement enregistré : compte tiers débité' };
  });
}

export async function actionValeur(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const r = await appel(`/valeurs/${form.get('id')}`, { method: 'PATCH', body: { action: form.get('action'), date: form.get('date'), motif: String(form.get('motif') ?? '').trim() || undefined } });
    revalidatePath('/', 'layout');
    return r.avertissement ? { erreur: r.avertissement } : { info: 'Enregistré' };
  });
}

export async function percevoirCommissions(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const r = await appel(`/bordereaux/${form.get('id')}/perception`, { method: 'POST', body: { date: form.get('date'), montant: millimes(form.get('montant')), reference: String(form.get('reference') ?? '').trim() } });
    revalidatePath('/', 'layout');
    return r.ecart === 0 ? { info: r.message } : { erreur: r.message };
  });
}

export async function saisirMouvement(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const categorie = String(form.get('categorie'));
    await appel('/tresorerie/mouvements', { method: 'POST', body: {
      date: form.get('date'), sens: categorie === 'AUTRE_PRODUIT' ? 'CREDIT' : 'DEBIT', montant: millimes(form.get('montant')), categorie, libelle: String(form.get('libelle') ?? '').trim(),
    } });
    revalidatePath('/tresorerie');
    return { info: 'Mouvement enregistré sur le compte propre' };
  });
}

export async function ajouterCharge(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    await appel('/tresorerie/charges', { method: 'POST', body: {
      categorie: form.get('categorie'), libelle: String(form.get('libelle') ?? '').trim(), montant: millimes(form.get('montant')), jourDuMois: Number(form.get('jourDuMois')),
    } });
    revalidatePath('/tresorerie');
    return { info: 'Charge ajoutée au prévisionnel' };
  });
}

async function fichierBase64(f: FormDataEntryValue | null) {
  if (!(f instanceof File) || f.size === 0) throw new ErreurApi(400, 'Fichier manquant', 'Choisir un fichier (PDF ou photo)');
  return { nom: f.name, mime: f.type, contenuBase64: Buffer.from(await f.arrayBuffer()).toString('base64') };
}

export async function declarerSinistre(_: Etat, form: FormData): Promise<Etat> {
  const r = await essayer(async () => {
    const f = Object.fromEntries(form) as Record<string, string>;
    const s = await appel('/sinistres', { method: 'POST', body: {
      policeId: f.policeId, nature: f.nature, dateSurvenance: f.dateSurvenance, dateDeclaration: f.dateDeclaration || undefined,
      lieu: f.lieu || undefined, circonstances: f.circonstances, corporel: f.corporel === 'on', tiersImplique: f.tiersImplique === 'on', conventionIDA: f.conventionIDA === 'on',
      montantEstime: f.montantEstime ? millimes(f.montantEstime) : undefined,
    } });
    return { donnees: { id: s.id } };
  });
  if (r.donnees?.id) { revalidatePath('/', 'layout'); redirect(`/sinistres/${r.donnees.id}`); }
  return r;
}

export async function deposerPiece(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    await appel(`/sinistres/${form.get('sinistreId')}/pieces/${form.get('pieceId')}`, { method: 'POST', body: await fichierBase64(form.get('fichier')) });
    revalidatePath(`/sinistres/${form.get('sinistreId')}`);
    return { info: 'Pièce enregistrée' };
  });
}

export async function changerEtapeSinistre(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const f = Object.fromEntries(form) as Record<string, string>;
    await appel(`/sinistres/${f.id}/etape`, { method: 'PATCH', body: {
      vers: f.vers, expertNom: f.expertNom || undefined, numeroCompagnie: f.numeroCompagnie || undefined,
      montantIndemnite: f.montantIndemnite ? millimes(f.montantIndemnite) : undefined, motif: f.motif || undefined,
    } });
    revalidatePath('/', 'layout');
    return { info: 'Étape enregistrée' };
  });
}

export async function creerLienSuivi(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const r = await appel(`/sinistres/${form.get('id')}/lien-suivi`, { method: 'POST', body: {} });
    return { info: 'Lien créé : copiez-le maintenant, il ne sera plus affiché.', donnees: { chemin: r.chemin } };
  });
}

export async function deposerPiecePublic(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    await appel(`/public/suivi/${form.get('jeton')}/pieces/${form.get('pieceId')}`, { method: 'POST', anonyme: true, body: await fichierBase64(form.get('fichier')) });
    revalidatePath(`/suivi/${form.get('jeton')}`);
    return { info: 'Merci, document reçu.' };
  });
}

export async function inscrireReclamation(_: Etat, form: FormData): Promise<Etat> {
  const r = await essayer(async () => {
    const f = Object.fromEntries(form) as Record<string, string>;
    const x = await appel('/reclamations', { method: 'POST', body: { clientId: f.clientId, dateReception: f.dateReception, canal: f.canal, categorie: f.categorie, objet: f.objet } });
    return { donnees: { id: x.id } };
  });
  if (r.donnees?.id) { revalidatePath('/', 'layout'); redirect(`/reclamations/${r.donnees.id}`); }
  return r;
}

export async function traiterReclamation(_: Etat, form: FormData): Promise<Etat> {
  return essayer(async () => {
    const id = form.get('id');
    const action = String(form.get('action'));
    if (action === 'accuse') await appel(`/reclamations/${id}/accuse`, { method: 'POST', body: {} });
    else if (action === 'cloture') await appel(`/reclamations/${id}/cloture`, { method: 'POST', body: {} });
    else await appel(`/reclamations/${id}/reponse`, { method: 'POST', body: { reponse: String(form.get('reponse') ?? ''), issue: form.get('issue') || undefined } });
    revalidatePath('/', 'layout');
    return { info: action === 'accuse' ? 'Accusé de réception généré' : action === 'cloture' ? 'Réclamation clôturée' : 'Réponse motivée enregistrée' };
  });
}
