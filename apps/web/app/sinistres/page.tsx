import Link from 'next/link';
import { appel } from '@/lib/api';
import { date, ETAPES_SINISTRE, NATURES_SINISTRE } from '@/lib/format';
import { Pastille } from '@/lib/ui';
import { FormSinistre } from '../formulaires';

export default async function Sinistres({ searchParams }: { searchParams: Promise<{ tous?: string }> }) {
  const tous = (await searchParams).tous === '1';
  const [sinistres, polices] = await Promise.all([appel<any[]>(`/sinistres${tous ? '' : '?ouverts=1'}`), appel<any[]>('/polices')]);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Sinistres</h1>
        <p className="text-sm text-attenue">Chaque dossier suit ses étapes avec un délai de relance ; la couverture est vérifiée au regard de l’Article 11 à la date du sinistre.</p>
      </div>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{tous ? 'Tous les dossiers' : 'Dossiers ouverts'} ({sinistres.length})</h2>
          <Link className="text-sm text-accent" href={tous ? '/sinistres' : '/sinistres?tous=1'}>{tous ? 'Voir les ouverts seulement' : 'Voir aussi les clôturés'}</Link>
        </div>
        <div className="carte overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-attenue"><th className="p-3 text-start font-medium">Assuré · police</th><th className="p-3 text-start font-medium">Nature</th><th className="p-3 text-start font-medium">Survenu le</th><th className="p-3 text-start font-medium">Étape</th><th className="p-3 text-start font-medium">Alertes</th></tr></thead>
            <tbody>
              {sinistres.map((s) => (
                <tr key={s.id} className="border-t border-trait align-top">
                  <td className="p-3"><Link className="font-semibold text-accent" href={`/sinistres/${s.id}`}>{s.client.libelle}</Link><div className="text-xs text-attenue">{s.police.numero} · {s.police.compagnie}</div></td>
                  <td className="p-3">{NATURES_SINISTRE[s.nature] ?? s.nature}</td>
                  <td className="p-3">{date(s.dateSurvenance)}</td>
                  <td className="p-3">{ETAPES_SINISTRE[s.etape]}{s.relance && <div className="text-xs text-attenue">depuis {s.relance.joursOuvrables} j ouvr. (seuil {s.relance.seuil})</div>}</td>
                  <td className="space-x-1 space-y-1 p-3">
                    {s.alerteCouverture && <Pastille ton="crit">Couverture</Pastille>}
                    {s.declarationHorsDelai && <Pastille ton="alerte">Déclaré hors délai</Pastille>}
                    {s.piecesManquantes > 0 && <Pastille ton="alerte">{s.piecesManquantes} pièce{s.piecesManquantes > 1 ? 's' : ''} manquante{s.piecesManquantes > 1 ? 's' : ''}</Pastille>}
                    {s.relance?.due && <Pastille ton="crit">À relancer</Pastille>}
                  </td>
                </tr>
              ))}
              {sinistres.length === 0 && <tr><td colSpan={5} className="p-4 text-attenue">Aucun dossier.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Déclarer un sinistre</h2>
        <FormSinistre polices={polices} />
      </section>
    </div>
  );
}
