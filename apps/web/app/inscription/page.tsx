import Link from 'next/link';
import { FormInscription } from './formulaires';

export default function Inscription() {
  return (
    <div className="mx-auto max-w-2xl space-y-4 pt-6">
      <div>
        <h1 className="text-2xl font-bold">Inscrire mon cabinet</h1>
        <p className="text-sm text-attenue">Pour les agents généraux d’assurance inscrits au registre du CGA. Un lien de confirmation part sur votre adresse e-mail ; l’espace est créé quand vous l’ouvrez.</p>
      </div>
      <FormInscription />
      <p className="text-sm text-attenue">Déjà inscrit ? <Link className="text-accent" href="/connexion">Se connecter</Link></p>
    </div>
  );
}
