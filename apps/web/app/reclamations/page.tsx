import Link from 'next/link';
import { appel } from '@/lib/api';
import { CANAUX, CATEGORIES_RECLAMATION, date, STATUTS_RECLAMATION } from '@/lib/format';
import { Pastille } from '@/lib/ui';
import { FormReclamation } from '../formulaires';

export default async function Reclamations({ searchParams }: { searchParams: Promise<{ annee?: string }> }) {
  const courante = new Date().getFullYear();
  const a = Number((await searchParams).annee);
  const annee = Number.isInteger(a) && a > 2000 && a <= courante ? a : courante;
  const [rs, clients] = await Promise.all([appel<any[]>(`/reclamations?annee=${annee}`), appel<any[]>('/clients')]);
  const ouvertes = rs.filter((r) => r.statut === 'OUVERTE' || r.statut === 'ACCUSEE');
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Registre des réclamations</h1>
        <p className="text-sm text-attenue">Numérotation continue par année, sans suppression possible. Chaque réclamation reçoit un accusé puis une réponse motivée dans les délais paramétrés.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <form className="flex items-center gap-2"><select name="annee" defaultValue={annee} className="champ !mt-0 w-auto">{[courante, courante - 1, courante - 2].map((x) => <option key={x}>{x}</option>)}</select><button className="btn-ghost">Afficher</button></form>
        <a className="btn-ghost" href={`/reclamations/registre?annee=${annee}`}>Exporter le registre {annee} (CSV)</a>
        <span className="text-sm text-attenue">{rs.length} inscrite{rs.length > 1 ? 's' : ''} · {ouvertes.length} en cours</span>
      </div>

      <div className="carte overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-attenue"><th className="p-3 text-start font-medium">N°</th><th className="p-3 text-start font-medium">Reçue le</th><th className="p-3 text-start font-medium">Client · objet</th><th className="p-3 text-start font-medium">Statut</th><th className="p-3 text-start font-medium">Échéance</th></tr></thead>
          <tbody>
            {rs.map((r) => (
              <tr key={r.id} className="border-t border-trait align-top">
                <td className="num p-3"><Link className="font-semibold text-accent" href={`/reclamations/${r.id}`}>{r.numeroRegistre}</Link></td>
                <td className="p-3">{date(r.dateReception)}<div className="text-xs text-attenue">{CANAUX[r.canal] ?? r.canal}</div></td>
                <td className="p-3"><div className="font-medium">{r.client}</div><div className="text-xs text-attenue">{CATEGORIES_RECLAMATION[r.categorie] ?? r.categorie} · {r.objet}</div></td>
                <td className="p-3"><Pastille ton={STATUTS_RECLAMATION[r.statut]?.ton ?? 'neutre'}>{STATUTS_RECLAMATION[r.statut]?.libelle ?? r.statut}</Pastille></td>
                <td className="p-3">{r.echeance ? <>{date(r.echeance)}<div className={`text-xs ${r.enRetard ? 'text-crit font-semibold' : r.joursRestants <= 5 ? 'text-alerte' : 'text-attenue'}`}>{r.enRetard ? `Dépassée de ${-r.joursRestants} j` : `Dans ${r.joursRestants} j`}</div></> : '—'}</td>
              </tr>
            ))}
            {rs.length === 0 && <tr><td colSpan={5} className="p-4 text-attenue">Aucune réclamation en {annee}.</td></tr>}
          </tbody>
        </table>
      </div>

      <section className="space-y-2">
        <h2 className="font-semibold">Inscrire une réclamation</h2>
        <FormReclamation clients={clients} />
      </section>
    </div>
  );
}
