'use client';

import { useActionState, useState } from 'react';
import { rendreMessage, segmentsSMS } from '@bureau/core';
import { changerConsentement, enregistrerReglages, envoyerMessage, lancerRelances } from './actions';
import type { Etat } from '../actions';

function Message({ e }: { e: Etat }) {
  if (e.erreur) return <p role="alert" className="rounded-md border border-crit bg-crit-doux px-3 py-2 text-sm text-crit">{e.erreur}</p>;
  if (e.info) return <p role="status" className="rounded-md border border-ok bg-ok-doux px-3 py-2 text-sm text-ok">{e.info}</p>;
  return null;
}

/** Bouton « Prévenir le client » d'une carte de l'Action du Jour : envoie le modèle adapté à l'objet. */
export function BoutonEnvoi({ envoi, libelle }: { envoi: { clientId: string; objetType: string; objetId: string }; libelle: string }) {
  const [e, action, enCours] = useActionState(envoyerMessage, {});
  if (e.donnees?.ok) return <div className="max-w-xs text-xs"><Message e={e} /></div>;
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="clientId" value={envoi.clientId} />
      <input type="hidden" name="objetType" value={envoi.objetType} />
      <input type="hidden" name="objetId" value={envoi.objetId} />
      <button className="btn" disabled={enCours}>{enCours ? 'Envoi…' : libelle}</button>
      {e.erreur && <p role="alert" className="max-w-xs text-xs text-crit">{e.erreur}</p>}
    </form>
  );
}

export function FormConsentement({ clientId, canal, libelle, etat, lecture }: { clientId: string; canal: string; libelle: string; etat: string; lecture: boolean }) {
  const [e, action, enCours] = useActionState(changerConsentement, {});
  const accorde = etat === 'ACCORDE';
  if (lecture) return null;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="clientId" value={clientId} />
      <input type="hidden" name="canal" value={canal} />
      <input type="hidden" name="accorde" value={accorde ? 'non' : 'oui'} />
      {!accorde && (
        <select name="source" aria-label={`Preuve de l’accord ${libelle}`} defaultValue="ORAL_AGENCE" className="champ !mt-0 !w-auto text-sm">
          <option value="ORAL_AGENCE">Accord oral au guichet</option>
          <option value="SIGNATURE_PAPIER">Autorisation signée</option>
          <option value="DEMANDE_CLIENT">Demande du client</option>
        </select>
      )}
      {accorde && <input type="hidden" name="source" value="DEMANDE_CLIENT" />}
      <button className={accorde ? 'btn-ghost text-sm' : 'btn text-sm'} disabled={enCours}>{accorde ? `Retirer l’accord ${libelle}` : `Enregistrer l’accord ${libelle}`}</button>
      <Message e={e} />
    </form>
  );
}

export function FormMessageLibre({ clientId, cabinet, langue }: { clientId: string; cabinet: string; langue: 'FR' | 'AR' }) {
  const [e, action, enCours] = useActionState(envoyerMessage, {});
  const [texte, setTexte] = useState('');
  // Texte réellement envoyé par SMS : nom du cabinet, message adapté à l'alphabet GSM, mention STOP.
  const complet = texte.trim() ? rendreMessage('LIBRE', langue, { cabinet, texte }, 'SMS') : '';
  const s = segmentsSMS(complet);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="clientId" value={clientId} />
      <input type="hidden" name="modele" value="LIBRE" />
      <label className="block text-sm">Message
        <textarea name="texte" required minLength={3} maxLength={600} rows={3} value={texte} onChange={(ev) => setTexte(ev.target.value)} className="champ" placeholder="Votre attestation est prête, vous pouvez passer la retirer au bureau." />
      </label>
      <p className="text-xs text-attenue">Le nom du cabinet est ajouté au début et, par SMS, la mention STOP à la fin.{complet && <> Par SMS : <span className="num">{s.caracteres}</span> caractères ({s.encodage === 'UCS-2' ? 'texte arabe : 70 par SMS' : '160 par SMS'}), soit <span className="num">{s.segments}</span> SMS facturé{s.segments > 1 ? 's' : ''}.</>}</p>
      <div className="flex flex-wrap items-center gap-2">
        <select name="canal" defaultValue="" aria-label="Canal" className="champ !mt-0 !w-auto text-sm">
          <option value="">Canal préféré du cabinet</option><option value="SMS">SMS</option><option value="WHATSAPP">WhatsApp</option>
        </select>
        <button className="btn text-sm" disabled={enCours || texte.trim().length < 3}>Envoyer</button>
      </div>
      <Message e={e} />
    </form>
  );
}

export function FormReglages({ r, lecture }: { r: any; lecture: boolean }) {
  const [e, action, enCours] = useActionState(enregistrerReglages, {});
  const [canal, setCanal] = useState(r.canalPrefere);
  const D = r.delais;
  const ligne = (nom: string, libelle: string, delai: string, valeur: string, aide: string) => (
    <div className="grid gap-2 border-t border-trait py-2 sm:grid-cols-[1fr_12rem] sm:items-center">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={nom} defaultChecked={r[nom]} /> {libelle}</label>
      <label className="text-xs text-attenue">{aide}<input name={delai} defaultValue={valeur} className="champ num !mt-0.5" /></label>
    </div>
  );
  return (
    <form action={action} className="space-y-3">
      <fieldset disabled={lecture} className="space-y-3">
        <label className="flex items-center gap-2 font-semibold"><input type="checkbox" name="actif" defaultChecked={r.actif} /> Envoyer les relances automatiquement chaque jour ouvrable à 10 h</label>
        <label className="block text-sm">Canal préféré
          <select name="canalPrefere" value={canal} onChange={(ev) => setCanal(ev.target.value)} className="champ !w-auto">
            <option value="WHATSAPP">WhatsApp, puis SMS</option><option value="SMS">SMS, puis WhatsApp</option>
          </select>
        </label>
        <div>
          {ligne('renouvellement', 'Renouvellement de contrat', 'dRenouvellement', D.renouvellement.join(', '), 'Jours avant l’échéance')}
          {ligne('impaye', 'Prime échue non payée (avant la mise en demeure)', 'dImpaye', D.impaye.join(', '), 'Jours après l’échéance')}
          {ligne('visiteTechnique', 'Fin de validité de la visite technique', 'dVisite', D.visiteTechnique.join(', '), 'Jours avant la fin')}
          {ligne('piecesSinistre', 'Pièces de sinistre manquantes (avec le lien de dépôt)', 'dPieces', String(D.piecesSinistreTousLesJours), 'Au plus une fois tous les … jours')}
        </div>
        <div className="flex flex-wrap gap-3">
          <label className="text-sm">Pas avant<input name="heureDebut" type="number" min={6} max={20} defaultValue={D.heureDebut} className="champ num !w-24" /></label>
          <label className="text-sm">Pas après<input name="heureFin" type="number" min={7} max={22} defaultValue={D.heureFin} className="champ num !w-24" /></label>
        </div>
        {!lecture && <button className="btn" disabled={enCours}>Enregistrer les réglages</button>}
      </fieldset>
      <Message e={e} />
    </form>
  );
}

export function BoutonRelances() {
  const [e, action, enCours] = useActionState(lancerRelances, {});
  const sans: { client: string; objet: string; motif: string }[] = e.donnees?.sansCanal ?? [];
  return (
    <form action={action} className="space-y-2">
      <button className="btn-ghost text-sm" disabled={enCours}>{enCours ? 'Envoi en cours…' : 'Lancer les relances du jour maintenant'}</button>
      <Message e={e} />
      {sans.length > 0 && (
        <div className="text-sm">
          <div className="etiquette mb-1">Non relancés ({sans.length})</div>
          <ul className="space-y-1">{sans.map((x, i) => <li key={i}><strong>{x.client || x.objet}</strong>{x.client && ` · ${x.objet}`} : <span className="text-attenue">{x.motif}</span></li>)}</ul>
        </div>
      )}
    </form>
  );
}
