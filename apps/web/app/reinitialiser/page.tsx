import Link from 'next/link';
import { FormReinitialisation } from '../inscription/formulaires';

export default async function Reinitialiser({ searchParams }: { searchParams: Promise<{ jeton?: string }> }) {
  const { jeton } = await searchParams;
  return (
    <div className="mx-auto max-w-sm space-y-4 pt-10">
      <h1 className="text-2xl font-bold">Nouveau mot de passe</h1>
      {jeton && /^[A-Za-z0-9_-]{43}$/.test(jeton)
        ? <FormReinitialisation jeton={jeton} />
        : <p className="text-sm">Lien incomplet ou expiré. <Link className="text-accent" href="/mot-de-passe-oublie">Demander un nouveau lien</Link>.</p>}
    </div>
  );
}
