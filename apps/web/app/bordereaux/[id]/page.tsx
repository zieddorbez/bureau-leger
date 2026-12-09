import Link from 'next/link';
import { appel } from '@/lib/api';
import { date, dt } from '@/lib/format';
import { Pastille } from '@/lib/ui';
import { BoutonReclamer, FormEcart } from '../../formulaires';

const STATUTS: Record<string, { libelle: string; ton: 'ok' | 'alerte' | 'crit' | 'neutre' }> = {
  OUVERT: { libelle: 'Ouvert', ton: 'crit' },
  RECLAME: { libelle: 'Réclamé', ton: 'alerte' },
  REGLE: { libelle: 'Régularisé', ton: 'ok' },
  ACCEPTE: { libelle: 'Accepté', ton: 'neutre' },
};

export default async function Bordereau({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await appel(`/bordereaux/${id}`);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <Link href="/bordereaux" className="text-sm text-accent">← Bordereaux</Link>
        <h1 className="text-2xl font-bold">{b.compagnie} · {b.periode}</h1>
        <p className="text-sm text-attenue">Importé le {date(b.importeLe)} · {b.apparies} ligne{b.apparies > 1 ? 's' : ''} appariée{b.apparies > 1 ? 's' : ''} sur {b.nbLignes} · <a className="text-accent" href={`/documents/${b.fichierDocumentId}`} target="_blank">fichier d'origine</a></p>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <div className="carte p-4"><div className="text-sm text-attenue">Commissions reçues</div><div className="num text-xl font-semibold">{dt(b.totalRecu)}</div></div>
        <div className="carte p-4"><div className="text-sm text-attenue">Attendues</div><div className="num text-xl font-semibold">{dt(b.totalAttendu)}</div></div>
        <div className="carte p-4"><div className="text-sm text-attenue">Écarts ouverts</div><div className="num text-xl font-semibold">{b.synthese.ecartsOuverts}</div></div>
        <div className="carte p-4"><div className="text-sm text-attenue">Manque à gagner</div><div className="num text-xl font-semibold text-crit">{dt(b.synthese.manqueAGagner)}</div></div>
      </div>

      <BoutonReclamer id={b.id} nb={b.synthese.aReclamer} />

      {b.rejets.length > 0 && (
        <div className="carte border-alerte p-4 text-sm">
          <h2 className="font-semibold">Lignes illisibles ({b.rejets.length})</h2>
          <ul className="mt-2 list-disc ps-5">{b.rejets.map((r: any) => <li key={r.ligne}>Ligne {r.ligne} : {r.message}</li>)}</ul>
        </div>
      )}

      <div className="carte overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-attenue"><th className="p-3 text-start font-medium">Écart</th><th className="p-3 text-start font-medium">Police · quittance</th><th className="p-3 text-end font-medium">Attendu</th><th className="p-3 text-end font-medium">Reçu</th><th className="p-3 text-end font-medium">Impact</th><th className="p-3 text-start font-medium">Statut</th><th className="p-3 text-start font-medium">Traitement</th></tr></thead>
          <tbody>
            {b.ecarts.map((e: any) => (
              <tr key={e.id} className="border-t border-trait align-top">
                <td className="p-3"><div className="font-semibold">{e.libelle}</div><div className="text-xs text-attenue">{e.detail}</div></td>
                <td className="p-3">{e.numeroPolice}<div className="text-xs text-attenue">{e.numeroQuittance ?? '—'}</div></td>
                <td className="num p-3 text-end">{dt(e.attendu)}</td><td className="num p-3 text-end">{dt(e.recu)}</td>
                <td className={`num p-3 text-end font-semibold ${Number(e.impact) < 0 ? 'text-crit' : ''}`}>{dt(e.impact)}</td>
                <td className="p-3"><Pastille ton={STATUTS[e.statut]?.ton ?? 'neutre'}>{STATUTS[e.statut]?.libelle ?? e.statut}</Pastille>
                  {e.reclamationDocumentId && <a className="ms-1 text-xs text-accent" href={`/documents/${e.reclamationDocumentId}`} target="_blank">courrier</a>}
                  {e.commentaire && <div className="text-xs text-attenue">{e.commentaire}</div>}</td>
                <td className="p-3"><FormEcart bordereauId={b.id} ecartId={e.id} statut={e.statut} /></td>
              </tr>
            ))}
            {b.ecarts.length === 0 && <tr><td colSpan={7} className="p-4 text-attenue">Aucun écart : bordereau entièrement rapproché.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
