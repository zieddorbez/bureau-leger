import Link from 'next/link';
import { cookies } from 'next/headers';
import QRCode from 'qrcode';
import { appel, ErreurApi } from '@/lib/api';
import { FormActivation } from '../../formulaires-auth';

export default async function Activation() {
  const defi = (await cookies()).get('defi')?.value;
  let infos: { email: string; secret: string; otpauth: string } | undefined;
  let erreur: string | undefined;
  if (defi) {
    try {
      infos = await appel('/auth/enrolement', { method: 'POST', anonyme: true, body: { defi } });
    } catch (e) {
      erreur = e instanceof ErreurApi ? e.lisible : 'Service indisponible';
    }
  }
  if (!infos) {
    return <div className="mx-auto max-w-sm pt-10 text-sm">{erreur ?? 'Étape expirée.'} <Link className="text-accent" href="/connexion">Recommencer la connexion</Link></div>;
  }
  const qr = await QRCode.toString(infos.otpauth, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  return (
    <div className="mx-auto max-w-md space-y-4 pt-6">
      <div>
        <h1 className="text-2xl font-bold">Activer le code à 6 chiffres</h1>
        <p className="text-sm text-attenue">Obligatoire pour tous les comptes du cabinet : un mot de passe seul ne suffit pas à protéger les données des assurés.</p>
      </div>
      <ol className="carte space-y-4 p-5 text-sm">
        <li><strong>1.</strong> Installez une application d’authentification sur votre téléphone : Google Authenticator, Microsoft Authenticator ou Aegis.</li>
        <li className="space-y-2">
          <div><strong>2.</strong> Dans l’application, ajoutez un compte en scannant ce code :</div>
          <div className="mx-auto w-48 rounded bg-white p-2" aria-label="QR code d’activation" dangerouslySetInnerHTML={{ __html: qr }} />
          <details className="text-attenue"><summary className="cursor-pointer">Impossible de scanner ? Saisir la clé à la main</summary><div className="mt-1">Compte : {infos.email}<br />Clé : <span className="num select-all">{infos.secret}</span> (basée sur le temps)</div></details>
        </li>
        <li><strong>3.</strong> Saisissez le code affiché par l’application pour confirmer.<div className="mt-2"><FormActivation /></div></li>
      </ol>
    </div>
  );
}
