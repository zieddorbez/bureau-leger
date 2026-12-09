import Link from 'next/link';
import { appel } from '@/lib/api';
import { BRANCHES, date, dt } from '@/lib/format';
import { Pastille } from '@/lib/ui';
import { FormCertificat } from '../formulaires';

const STATUTS: Record<string, { libelle: string; ton: 'ok' | 'alerte' | 'crit' | 'neutre' }> = {
  ATTENDUE: { libelle: 'Attendue', ton: 'neutre' },
  RAPPROCHEE: { libelle: 'Rapprochée', ton: 'ok' },
  ECART: { libelle: 'Écart', ton: 'crit' },
  PERCUE: { libelle: 'Perçue', ton: 'ok' },
};

const moisCourant = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(new Date()).slice(0, 7);

export default async function Commissions({ searchParams }: { searchParams: Promise<{ mois?: string }> }) {
  const mois = (await searchParams).mois ?? moisCourant();
  const [c, certificats, compagnies] = await Promise.all([
    appel(`/commissions?mois=${mois}`), appel<any[]>('/commissions/certificats-ras'), appel<any[]>('/compagnies'),
  ]);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Commissions</h1>
          <p className="text-sm text-attenue">Constatées à l'émission des quittances, confirmées par le bordereau compagnie. Retenue à la source au taux de l'agence : <span className="num">{c.tauxRasBps / 100} %</span>.</p>
        </div>
        <form className="flex items-end gap-2"><label className="text-sm">Mois<input type="month" name="mois" defaultValue={mois} className="champ" /></label><button className="btn-ghost">Afficher</button></form>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="carte p-4"><div className="text-sm text-attenue">Brutes</div><div className="num text-2xl font-semibold">{dt(c.total.brute)}</div></div>
        <div className="carte p-4"><div className="text-sm text-attenue">Retenue à la source</div><div className="num text-2xl font-semibold">{dt(c.total.rasLigneALigne)}</div>
          {c.total.ecartArrondi !== 0 && <div className="text-xs text-attenue">Calcul sur le total : <span className="num">{dt(c.total.rasSurTotal)}</span></div>}</div>
        <div className="carte p-4"><div className="text-sm text-attenue">Nettes à percevoir</div><div className="num text-2xl font-semibold">{dt(c.total.netteLigneALigne)}</div></div>
      </div>

      <section className="carte overflow-x-auto">
        <h2 className="p-4 pb-0 font-semibold">Par compagnie</h2>
        <table className="w-full text-sm">
          <thead><tr className="text-attenue"><th className="p-3 text-start font-medium">Compagnie</th><th className="p-3 text-end font-medium">Quittances</th><th className="p-3 text-end font-medium">Brutes</th><th className="p-3 text-end font-medium">RAS</th><th className="p-3 text-end font-medium">Nettes</th><th className="p-3 text-start font-medium">Rapprochement</th></tr></thead>
          <tbody>
            {c.synthese.map((s: any) => (
              <tr key={s.compagnieId} className="border-t border-trait">
                <td className="p-3 font-semibold">{s.compagnie}</td><td className="num p-3 text-end">{s.nb}</td>
                <td className="num p-3 text-end">{dt(s.brute)}</td><td className="num p-3 text-end">{dt(s.rasLigneALigne)}</td><td className="num p-3 text-end">{dt(s.netteLigneALigne)}</td>
                <td className="space-x-1 p-3">{Object.entries(s.statuts).map(([k, n]) => <Pastille key={k} ton={STATUTS[k]?.ton ?? 'neutre'}>{STATUTS[k]?.libelle ?? k} : {String(n)}</Pastille>)}</td>
              </tr>
            ))}
            {c.synthese.length === 0 && <tr><td colSpan={6} className="p-4 text-attenue">Aucune commission sur ce mois.</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="carte overflow-x-auto">
        <h2 className="p-4 pb-0 font-semibold">Détail des quittances</h2>
        <table className="w-full text-sm">
          <thead><tr className="text-attenue"><th className="p-3 text-start font-medium">Date</th><th className="p-3 text-start font-medium">Quittance</th><th className="p-3 text-start font-medium">Client</th><th className="p-3 text-start font-medium">Branche</th><th className="p-3 text-end font-medium">Assiette</th><th className="p-3 text-end font-medium">Taux</th><th className="p-3 text-end font-medium">Brute</th><th className="p-3 text-end font-medium">RAS</th><th className="p-3 text-end font-medium">Nette</th><th className="p-3 text-start font-medium">Statut</th></tr></thead>
          <tbody>
            {c.lignes.map((l: any) => (
              <tr key={l.id} className="border-t border-trait">
                <td className="p-3">{date(l.date)}</td>
                <td className="p-3">{l.quittance}<div className="text-xs text-attenue">{l.compagnie}</div></td>
                <td className="p-3"><Link className="text-accent" href={`/clients/${l.clientId}`}>{l.client}</Link></td>
                <td className="p-3">{BRANCHES[l.branche] ?? l.branche}{l.natureActe === 'RISTOURNE' || l.natureActe === 'ANNULATION' ? <div className="text-xs text-attenue">Reprise</div> : null}</td>
                <td className="num p-3 text-end">{dt(l.assiette)}</td><td className="num p-3 text-end">{l.tauxBps / 100} %</td>
                <td className="num p-3 text-end">{dt(l.brute)}</td><td className="num p-3 text-end">{dt(l.ras)}</td><td className="num p-3 text-end">{dt(l.nette)}</td>
                <td className="p-3"><Pastille ton={STATUTS[l.statut]?.ton ?? 'neutre'}>{STATUTS[l.statut]?.libelle ?? l.statut}</Pastille>
                  {l.bordereau && <Link className="ms-1 text-xs text-accent" href={`/bordereaux/${l.bordereau.id}`}>bordereau {l.bordereau.periode}</Link>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="carte space-y-3 p-4">
        <h2 className="font-semibold">Certificats de retenue à la source</h2>
        <p className="text-sm text-attenue">Saisir le montant du certificat reçu de la compagnie : il est comparé à la retenue calculée sur les commissions des bordereaux de la période (ligne à ligne ou sur le total).</p>
        <FormCertificat compagnies={compagnies} mois={mois} />
        {certificats.length > 0 && (
          <table className="w-full text-sm">
            <thead><tr className="text-attenue"><th className="py-2 text-start font-medium">Période</th><th className="py-2 text-start font-medium">Compagnie</th><th className="py-2 text-end font-medium">Certifiée</th><th className="py-2 text-end font-medium">Calculée</th><th className="py-2 text-end font-medium">Écart</th><th className="py-2 text-start font-medium" /></tr></thead>
            <tbody>
              {certificats.map((x) => (
                <tr key={x.id} className="border-t border-trait">
                  <td className="py-2">{x.periode}</td><td className="py-2">{x.compagnie}</td>
                  <td className="num py-2 text-end">{dt(x.montantRAS)}</td><td className="num py-2 text-end">{dt(x.rasCalculee)}</td><td className="num py-2 text-end">{dt(x.ecart)}</td>
                  <td className="py-2 ps-3">{x.conforme ? <Pastille ton="ok">Conforme</Pastille> : <Pastille ton="crit">À réclamer</Pastille>} <a className="text-xs text-accent" href={`/documents/${x.documentId}`} target="_blank">pièce</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
