import Link from 'next/link';
import { cookies } from 'next/headers';
import { FormCode } from '../../formulaires-auth';

export default async function Code() {
  const defi = (await cookies()).get('defi')?.value;
  return (
    <div className="mx-auto max-w-sm space-y-4 pt-10">
      <div>
        <h1 className="text-2xl font-bold">Code de vérification</h1>
        <p className="text-sm text-attenue">Ouvrez votre application d’authentification (Google Authenticator, Microsoft Authenticator…) et saisissez le code « Bureau Léger ».</p>
      </div>
      {defi ? <FormCode /> : <p className="text-sm">Étape expirée. <Link className="text-accent" href="/connexion">Recommencer la connexion</Link></p>}
    </div>
  );
}
