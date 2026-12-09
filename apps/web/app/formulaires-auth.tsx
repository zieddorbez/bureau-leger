'use client';

import { useActionState, useState } from 'react';
import { actionMembre, activerDoubleFacteur, codesNotes, ajouterMembre, changerMotDePasse, seConnecter, validerCode } from './actions-auth';
import type { Etat } from './actions';

function Message({ e }: { e: Etat }) {
  if (e.erreur) return <p role="alert" className="rounded-md border border-crit bg-crit-doux px-3 py-2 text-sm text-crit">{e.erreur}</p>;
  if (e.info) return <p role="status" className="rounded-md border border-ok bg-ok-doux px-3 py-2 text-sm text-ok">{e.info}</p>;
  return null;
}

export function FormConnexion() {
  const [e, action, enCours] = useActionState(seConnecter, {});
  return (
    <form action={action} className="carte space-y-3 p-5">
      <label className="block text-sm">Adresse e-mail<input name="email" type="email" required autoComplete="username" autoFocus className="champ" /></label>
      <label className="block text-sm">Mot de passe<input name="motDePasse" type="password" required autoComplete="current-password" className="champ" /></label>
      <Message e={e} />
      <button className="btn w-full" disabled={enCours}>{enCours ? 'Vérification…' : 'Continuer'}</button>
    </form>
  );
}

export function FormCode() {
  const [e, action, enCours] = useActionState(validerCode, {});
  const [secours, setSecours] = useState(false);
  return (
    <form action={action} className="carte space-y-3 p-5">
      {secours ? (
        <label className="block text-sm">Code de secours<input name="code" required autoComplete="off" placeholder="XXXX-XXXX" className="champ num uppercase tracking-widest" /></label>
      ) : (
        <label className="block text-sm">Code à 6 chiffres affiché par votre application<input name="code" required inputMode="numeric" pattern="[0-9 ]{6,7}" maxLength={7} autoComplete="one-time-code" autoFocus className="champ num text-center text-2xl tracking-[0.4em]" /></label>
      )}
      <Message e={e} />
      <button className="btn w-full" disabled={enCours}>{enCours ? 'Vérification…' : 'Se connecter'}</button>
      <button type="button" className="text-sm text-accent" onClick={() => setSecours(!secours)}>{secours ? 'Utiliser le code de l’application' : 'Téléphone indisponible ? Utiliser un code de secours'}</button>
    </form>
  );
}

export function FormActivation() {
  const [e, action, enCours] = useActionState(activerDoubleFacteur, {});
  return (
    <form action={action} className="space-y-3">
      <label className="block text-sm">Code à 6 chiffres affiché maintenant<input name="code" required inputMode="numeric" pattern="[0-9 ]{6,7}" maxLength={7} autoComplete="one-time-code" className="champ num text-center text-2xl tracking-[0.4em]" /></label>
      <Message e={e} />
      <button className="btn w-full" disabled={enCours}>{enCours ? 'Vérification…' : 'Activer et se connecter'}</button>
    </form>
  );
}

export function FormMotDePasse() {
  const [e, action, enCours] = useActionState(changerMotDePasse, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-3">
      <label className="text-sm">Mot de passe actuel<input name="actuel" type="password" required autoComplete="current-password" className="champ" /></label>
      <label className="text-sm">Nouveau (12 caractères min.)<input name="nouveau" type="password" required minLength={12} autoComplete="new-password" className="champ" /></label>
      <label className="text-sm">Confirmation<input name="confirmation" type="password" required minLength={12} autoComplete="new-password" className="champ" /></label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-3"><button className="btn" disabled={enCours}>Changer le mot de passe</button><Message e={e} /></div>
    </form>
  );
}

function Provisoire({ d }: { d: { motDePasseProvisoire: string; message: string; email?: string } }) {
  return (
    <div role="status" className="space-y-1 rounded-md border border-alerte bg-alerte-doux p-3 text-sm">
      {d.email && <div>Identifiant : <strong>{d.email}</strong></div>}
      <div>Mot de passe provisoire : <strong className="num select-all text-base">{d.motDePasseProvisoire}</strong></div>
      <div className="text-attenue">{d.message}</div>
    </div>
  );
}

export function FormMembre() {
  const [e, action, enCours] = useActionState(ajouterMembre, {});
  return (
    <div className="space-y-3">
      <form action={action} className="carte grid gap-3 p-4 sm:grid-cols-4">
        <label className="text-sm">Nom<input name="nom" required minLength={2} className="champ" /></label>
        <label className="text-sm">E-mail<input name="email" type="email" required className="champ" /></label>
        <label className="text-sm">Rôle<select name="role" className="champ"><option value="ASSISTANT_POLYVALENT">Assistant polyvalent</option><option value="COMPTABLE_LECTURE">Comptable (lecture seule)</option></select></label>
        <div className="flex items-end"><button className="btn w-full" disabled={enCours}>Ajouter</button></div>
        <div className="sm:col-span-4"><Message e={e} /></div>
      </form>
      {e.donnees?.motDePasseProvisoire && <Provisoire d={e.donnees} />}
    </div>
  );
}

export function ActionsMembre({ id, actif }: { id: string; actif: boolean }) {
  const [e, action, enCours] = useActionState(actionMembre, {});
  const bouton = (a: string, libelle: string, confirmer?: string) => (
    <form action={action} onSubmit={(ev) => { if (confirmer && !window.confirm(confirmer)) ev.preventDefault(); }}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="action" value={a} />
      <button className="btn-ghost text-sm" disabled={enCours}>{libelle}</button>
    </form>
  );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap justify-end gap-2">
        {actif ? bouton('reinitialiser', 'Réinitialiser l’accès', 'Nouveau mot de passe provisoire et code à 6 chiffres à réactiver. Continuer ?') : null}
        {actif ? bouton('desactiver', 'Couper l’accès', 'Le membre sera déconnecté immédiatement. Continuer ?') : bouton('reactiver', 'Rétablir l’accès')}
      </div>
      <Message e={e} />
      {e.donnees?.motDePasseProvisoire && <Provisoire d={e.donnees} />}
    </div>
  );
}

export function CodesSecours({ codes, suite }: { codes: string[]; suite: string }) {
  return (
    <div className="carte space-y-3 p-5">
      <h2 className="font-semibold">Code à 6 chiffres activé. Notez vos codes de secours</h2>
      <p className="text-sm text-attenue">Chaque code permet une seule connexion si votre téléphone est perdu ou indisponible. Ils ne seront plus affichés : imprimez-les ou rangez-les hors de l’ordinateur.</p>
      <ul className="num grid grid-cols-2 gap-2 rounded-md bg-accent-doux p-3 text-center text-lg">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-ghost" onClick={() => navigator.clipboard?.writeText(codes.join('\n'))}>Copier</button>
        <button type="button" className="btn-ghost" onClick={() => window.print()}>Imprimer</button>
        <form action={codesNotes}><input type="hidden" name="suite" value={suite} /><button className="btn">J’ai noté mes codes, continuer</button></form>
      </div>
    </div>
  );
}
