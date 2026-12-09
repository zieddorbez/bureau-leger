import Link from 'next/link';
import { FormConfirmation } from '../formulaires';

// Le lien n'est consommé qu'au clic : un antivirus ou un aperçu de messagerie qui ouvre la page ne crée rien.
export default async function Confirmer({ searchParams }: { searchParams: Promise<{ jeton?: string }> }) {
  const { jeton } = await searchParams;
  return (
    <div className="mx-auto max-w-md space-y-4 pt-10">
      <h1 className="text-2xl font-bold">Confirmer l’inscription</h1>
      {jeton && /^[A-Za-z0-9_-]{43}$/.test(jeton)
        ? <FormConfirmation jeton={jeton} />
        : <p className="text-sm">Lien incomplet. Copiez le lien entier depuis le courriel, ou <Link className="text-accent" href="/inscription">recommencez l’inscription</Link>.</p>}
    </div>
  );
}
