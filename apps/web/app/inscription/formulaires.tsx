'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { confirmerInscription, demanderReinitialisation, inscrire, reinitialiserMotDePasse } from './actions';
import type { Etat } from '../actions';

function Message({ e }: { e: Etat }) {
  if (e.erreur) return <p role="alert" className="rounded-md border border-crit bg-crit-doux px-3 py-2 text-sm text-crit">{e.erreur}</p>;
  if (e.info) return <p role="status" className="rounded-md border border-ok bg-ok-doux px-3 py-2 text-sm text-ok">{e.info}</p>;
  return null;
}

const REGLE_MDP = 'Au moins 12 caractères, avec des lettres et au moins un chiffre.';

export function FormInscription() {
  const [e, action, enCours] = useActionState(inscrire, {});
  if (e.donnees?.envoye) {
    return (
      <div className="carte space-y-3 p-5">
        <h2 className="text-lg font-semibold">Vérifiez votre boîte de réception</h2>
        <p className="text-sm">{e.info}</p>
        <p className="text-sm text-attenue">Rien reçu après quelques minutes ? Vérifiez le dossier « courrier indésirable », puis recommencez si besoin.</p>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-5">
      <fieldset className="carte grid gap-3 p-4 sm:grid-cols-2">
        <legend className="px-1 font-semibold">Le cabinet</legend>
        <label className="text-sm sm:col-span-2">Raison sociale<input name="raisonSociale" required minLength={3} className="champ" placeholder="Cabinet Ben Ali Assurances" /></label>
        <label className="text-sm">Matricule fiscal<input name="matriculeFiscal" required className="champ num" placeholder="1234567/A/M/000" /></label>
        <label className="text-sm">N° d’inscription au registre du CGA<input name="numeroRegistreCGA" required className="champ num" /></label>
        <label className="text-sm sm:col-span-2">Adresse<input name="ligne1" required className="champ" placeholder="15 avenue Habib Bourguiba" /></label>
        <label className="text-sm">Code postal<input name="codePostal" required inputMode="numeric" pattern="\d{4}" className="champ num" placeholder="1001" /></label>
        <label className="text-sm">Ville<input name="ville" required className="champ" placeholder="Tunis" /></label>
        <label className="text-sm">Téléphone du cabinet<input name="telephone" required inputMode="tel" className="champ num" placeholder="71 000 000" /></label>
      </fieldset>
      <fieldset className="carte grid gap-3 p-4 sm:grid-cols-2">
        <legend className="px-1 font-semibold">L’agent général titulaire</legend>
        <label className="text-sm">Nom et prénom<input name="nom" required minLength={3} className="champ" autoComplete="name" /></label>
        <label className="text-sm">Adresse e-mail (identifiant de connexion)<input name="email" type="email" required className="champ" autoComplete="email" /></label>
        <label className="text-sm">Mot de passe<input name="motDePasse" type="password" required minLength={12} className="champ" autoComplete="new-password" /></label>
        <label className="text-sm">Confirmer le mot de passe<input name="confirmation" type="password" required minLength={12} className="champ" autoComplete="new-password" /></label>
        <p className="text-xs text-attenue sm:col-span-2">{REGLE_MDP} À la première connexion, vous activerez un code à 6 chiffres sur votre téléphone.</p>
      </fieldset>
      <label className="flex items-start gap-2 text-sm">
        <input name="cgu" type="checkbox" required className="mt-1" />
        <span>J’accepte les conditions d’utilisation et le traitement des données de mes clients pour le compte du cabinet, qui en reste responsable.</span>
      </label>
      <Message e={e} />
      <button className="btn w-full sm:w-auto" disabled={enCours}>{enCours ? 'Envoi…' : 'Créer l’espace du cabinet'}</button>
    </form>
  );
}

export function FormConfirmation({ jeton }: { jeton: string }) {
  const [e, action, enCours] = useActionState(confirmerInscription, {});
  if (e.donnees?.email) {
    return (
      <div className="carte space-y-3 p-5">
        <Message e={e} />
        <p className="text-sm">Connectez-vous avec <strong>{e.donnees.email}</strong> et votre mot de passe. Vous activerez ensuite la double authentification, puis l’assistant de démarrage vous guidera : compagnies, taux de commission, comptes bancaires.</p>
        <Link href="/connexion" className="btn">Se connecter</Link>
      </div>
    );
  }
  return (
    <form action={action} className="carte space-y-3 p-5">
      <input type="hidden" name="jeton" value={jeton} />
      <p className="text-sm">Votre adresse est vérifiée en confirmant ci-dessous. L’espace du cabinet sera alors créé.</p>
      <Message e={e} />
      <button className="btn" disabled={enCours}>{enCours ? 'Création…' : 'Confirmer et créer l’espace'}</button>
    </form>
  );
}

export function FormOubli() {
  const [e, action, enCours] = useActionState(demanderReinitialisation, {});
  if (e.donnees?.envoye) return <div className="carte p-5"><Message e={e} /></div>;
  return (
    <form action={action} className="space-y-3">
      <label className="block text-sm">Adresse e-mail<input name="email" type="email" required className="champ" autoComplete="email" /></label>
      <Message e={e} />
      <button className="btn w-full" disabled={enCours}>Recevoir un lien</button>
    </form>
  );
}

export function FormReinitialisation({ jeton }: { jeton: string }) {
  const [e, action, enCours] = useActionState(reinitialiserMotDePasse, {});
  if (e.donnees?.ok) {
    return (
      <div className="carte space-y-3 p-5">
        <Message e={e} />
        <p className="text-sm">Le code à 6 chiffres de votre application vous sera demandé comme d’habitude.</p>
        <Link href="/connexion" className="btn">Se connecter</Link>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="jeton" value={jeton} />
      <label className="block text-sm">Nouveau mot de passe<input name="motDePasse" type="password" required minLength={12} className="champ" autoComplete="new-password" /></label>
      <label className="block text-sm">Confirmer<input name="confirmation" type="password" required minLength={12} className="champ" autoComplete="new-password" /></label>
      <p className="text-xs text-attenue">{REGLE_MDP}</p>
      <Message e={e} />
      <button className="btn w-full" disabled={enCours}>Changer le mot de passe</button>
    </form>
  );
}
