import Link from 'next/link';
import { FormOubli } from '../inscription/formulaires';

export default function MotDePasseOublie() {
  return (
    <div className="mx-auto max-w-sm space-y-4 pt-10">
      <div>
        <h1 className="text-2xl font-bold">Mot de passe oublié</h1>
        <p className="text-sm text-attenue">Saisissez votre adresse : un lien valable 30 minutes vous sera envoyé. Téléphone perdu aussi ? Utilisez un code de secours, ou demandez à l’agent titulaire de réinitialiser votre accès.</p>
      </div>
      <FormOubli />
      <p className="text-sm"><Link className="text-accent" href="/connexion">← Retour à la connexion</Link></p>
    </div>
  );
}
