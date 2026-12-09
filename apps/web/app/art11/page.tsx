import Link from 'next/link';
import { appel } from '@/lib/api';
import { date, dt, ETATS_ART11 } from '@/lib/format';
import { Pastille } from '@/lib/ui';

export default async function Art11() {
  const dossiers = await appel<any[]>('/art11/dossiers');
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <h1 className="text-2xl font-bold">Défauts de paiement · Article 11</h1>
      <p className="text-sm text-attenue">Les 20 jours courent à partir de l'envoi de la lettre recommandée. La garantie reste acquise jusqu'à la fin du 20e jour ; la suspension prend effet le 21e jour.</p>
      <div className="carte overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-attenue"><th className="p-3 text-start font-medium">Client</th><th className="p-3 text-start font-medium">Police</th><th className="p-3 text-start font-medium">État</th><th className="p-3 text-end font-medium">Reste dû</th><th className="p-3 text-start font-medium">LRAR</th><th className="p-3 text-start font-medium">Suspension</th></tr></thead>
          <tbody>
            {dossiers.map((x) => (
              <tr key={x.id} className="border-t border-trait">
                <td className="p-3"><Link className="font-semibold text-accent" href={`/art11/${x.id}`}>{x.client.libelle}</Link></td>
                <td className="p-3">{x.police.numero}</td>
                <td className="p-3"><Pastille ton={ETATS_ART11[x.etat].ton}>{ETATS_ART11[x.etat].libelle}</Pastille></td>
                <td className="num p-3 text-end">{dt(x.resteDu)}</td>
                <td className="p-3">{x.lrar ? `${date(x.lrar.dateEnvoi)} · ${x.lrar.numeroEnvoi}` : '—'}</td>
                <td className="p-3">{x.dateEffetSuspension ? <>{date(x.dateEffetSuspension)}{x.joursAvantSuspension != null && <span className="num ms-1 text-attenue">(J-{x.joursAvantSuspension})</span>}</> : '—'}</td>
              </tr>
            ))}
            {dossiers.length === 0 && <tr><td colSpan={6} className="p-4 text-attenue">Aucun impayé en cours.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
