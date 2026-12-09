import { FormClient } from '../../formulaires';

export default function NouveauClient() {
  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <h1 className="text-2xl font-bold">Nouveau client (particulier)</h1>
      <p className="text-sm text-attenue">Champs exigés par le Règlement CGA n° 2019-02 (KYC). La copie de la pièce d'identité sera demandée ensuite ; la saisie par OCR arrive dans la tranche suivante.</p>
      <FormClient />
    </div>
  );
}
