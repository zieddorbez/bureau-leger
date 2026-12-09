import Link from 'next/link';
import { FormConnexion } from '../formulaires-auth';

export default async function Connexion({ searchParams }: { searchParams: Promise<{ expire?: string }> }) {
  const { expire } = await searchParams;
  return (
    <div className="mx-auto max-w-sm space-y-4 pt-10">
      <div>
        <h1 className="text-2xl font-bold">Connexion</h1>
        <p className="text-sm text-attenue">Accès réservé au cabinet. Un code à 6 chiffres vous sera ensuite demandé.</p>
      </div>
      {expire && <p role="status" className="rounded-md border border-alerte bg-alerte-doux px-3 py-2 text-sm text-alerte">Votre session a expiré. Reconnectez-vous.</p>}
      <FormConnexion />
      <div className="flex justify-between text-sm">
        <Link className="text-accent" href="/mot-de-passe-oublie">Mot de passe oublié ?</Link>
        <Link className="text-accent" href="/inscription">Inscrire mon cabinet</Link>
      </div>
      {process.env.NODE_ENV !== 'production' && process.env.MASQUER_DEMO !== '1' && (
        <p className="text-xs text-attenue">Démonstration : agent@demo.tn, assistant@demo.tn ou comptable@demo.tn, mot de passe <span className="num">Demo-Bureau-2026</span>.</p>
      )}
    </div>
  );
}
