import Link from 'next/link';
import { appel } from '@/lib/api';
import { date, dt } from '@/lib/format';
import { Pastille } from '@/lib/ui';
import { FormImportReleve } from './formulaires';

export default async function Banque() {
  const [comptes, releves, moi] = await Promise.all([appel('/banque/comptes'), appel('/banque/releves'), appel('/auth/moi')]);
  const lecture = moi.role === 'COMPTABLE_LECTURE';
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Banque</h1>
          <p className="text-sm text-attenue">Importez le relevé de chaque compte : les lignes sont rapprochées des encaissements, remises de chèques, reversements et charges déjà saisis.</p>
        </div>
        <Link href="/comptabilite" className="btn-ghost">Comptabilité et clôture →</Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {comptes.map((k: any) => (
          <div key={k.id} className={`carte border-s-4 p-4 ${k.nature === 'TIERS' ? 'border-s-alerte' : 'border-s-ok'}`}>
            <div className="text-sm text-attenue">{k.libelle}</div>
            <div className="num text-2xl font-semibold">{dt(k.soldeComptable)}</div>
            <div className="text-xs text-attenue">
              {k.dernierReleve
                ? <>Dernier relevé jusqu’au {date(k.dernierReleve.au)} · solde banque <span className="num">{dt(k.dernierReleve.soldeFin)}</span></>
                : 'Aucun relevé importé'}
              {' · '}{k.nonPointees} écriture{k.nonPointees > 1 ? 's' : ''} non pointée{k.nonPointees > 1 ? 's' : ''}
            </div>
          </div>
        ))}
      </div>

      {!lecture && <FormImportReleve comptes={comptes} />}

      <section className="carte overflow-x-auto p-4">
        <h2 className="font-semibold">Relevés importés</h2>
        <table className="mt-2 w-full text-sm">
          <thead><tr className="text-attenue"><th className="py-2 text-start font-medium">Compte</th><th className="py-2 text-start font-medium">Période</th><th className="py-2 text-end font-medium">Solde de fin</th><th className="py-2 ps-3 text-start font-medium">Rapprochement</th></tr></thead>
          <tbody>
            {releves.map((r: any) => (
              <tr key={r.id} className="border-t border-trait">
                <td className="py-2"><Link className="text-accent" href={`/banque/${r.id}`}>{r.compteLibelle}</Link></td>
                <td className="py-2">du {date(r.du)} au {date(r.au)}</td>
                <td className="num py-2 text-end">{dt(r.soldeFin)}</td>
                <td className="py-2 ps-3">
                  {r.aTraiter === 0
                    ? <Pastille ton="ok">{r.nbLignes} ligne{r.nbLignes > 1 ? 's' : ''} rapprochée{r.nbLignes > 1 ? 's' : ''}</Pastille>
                    : <Pastille ton="alerte">{r.aTraiter} à traiter sur {r.nbLignes}</Pastille>}
                </td>
              </tr>
            ))}
            {releves.length === 0 && <tr><td colSpan={4} className="py-2 text-attenue">Aucun relevé. Exportez le relevé au format CSV depuis la banque en ligne, puis importez-le ci-dessus.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}
