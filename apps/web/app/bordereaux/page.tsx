import Link from 'next/link';
import { appel } from '@/lib/api';
import { date, dt } from '@/lib/format';
import { Pastille } from '@/lib/ui';
import { FormImportBordereau } from '../formulaires';

const moisCourant = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(new Date()).slice(0, 7);

export default async function Bordereaux() {
  const [bordereaux, compagnies] = await Promise.all([appel<any[]>('/bordereaux'), appel<any[]>('/compagnies')]);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Bordereaux de commissions</h1>
        <p className="text-sm text-attenue">Importez le CSV envoyé par la compagnie : chaque ligne est rapprochée de vos quittances, et chaque écart est typé et chiffré. Les en-têtes usuels sont reconnus automatiquement.</p>
      </div>
      <FormImportBordereau compagnies={compagnies} mois={moisCourant()} />
      <div className="carte overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-attenue"><th className="p-3 text-start font-medium">Période</th><th className="p-3 text-start font-medium">Compagnie</th><th className="p-3 text-start font-medium">Importé le</th><th className="p-3 text-end font-medium">Lignes</th><th className="p-3 text-end font-medium">Reçu</th><th className="p-3 text-end font-medium">Attendu</th><th className="p-3 text-start font-medium">Écarts ouverts</th></tr></thead>
          <tbody>
            {bordereaux.map((b) => (
              <tr key={b.id} className="border-t border-trait">
                <td className="p-3"><Link className="font-semibold text-accent" href={`/bordereaux/${b.id}`}>{b.periode}</Link></td>
                <td className="p-3">{b.compagnie}</td><td className="p-3">{date(b.importeLe)}</td>
                <td className="num p-3 text-end">{b.apparies}/{b.nbLignes}</td>
                <td className="num p-3 text-end">{dt(b.totalRecu)}</td><td className="num p-3 text-end">{dt(b.totalAttendu)}</td>
                <td className="p-3">{b.ecartsOuverts ? <Pastille ton={b.impactOuvert < 0 ? 'crit' : 'alerte'}>{b.ecartsOuverts} · {dt(b.impactOuvert)}</Pastille> : <Pastille ton="ok">Rapproché</Pastille>}</td>
              </tr>
            ))}
            {bordereaux.length === 0 && <tr><td colSpan={7} className="p-4 text-attenue">Aucun bordereau importé. Fichier d'exemple : docs/exemples/bordereau-compagnie-demo-a.csv</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
