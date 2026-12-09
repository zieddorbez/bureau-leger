import Link from 'next/link';
import { appel } from '@/lib/api';

export default async function Clients({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const clients = await appel<any[]>(`/clients${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Clients</h1>
        <Link className="btn" href="/clients/nouveau">Nouveau client</Link>
      </div>
      <form className="flex gap-2"><input name="q" defaultValue={q} placeholder="Nom, raison sociale ou n° CIN exact" className="champ max-w-md" /><button className="btn-ghost">Rechercher</button></form>
      <div className="carte overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-start text-attenue"><th className="p-3 text-start font-medium">Client</th><th className="p-3 text-start font-medium">Type</th><th className="p-3 text-start font-medium">Ville</th><th className="p-3 text-end font-medium">Polices</th></tr></thead>
          <tbody>
            {clients.map((c) => (
              <tr key={c.id} className="border-t border-trait">
                <td className="p-3"><Link className="font-semibold text-accent" href={`/clients/${c.id}`}>{c.libelle}</Link></td>
                <td className="p-3">{c.type === 'PERSONNE_MORALE' ? 'Entreprise' : 'Particulier'}</td>
                <td className="p-3">{c.adresse?.ville}</td>
                <td className="num p-3 text-end">{c.nbPolices}</td>
              </tr>
            ))}
            {clients.length === 0 && <tr><td colSpan={4} className="p-4 text-attenue">Aucun client trouvé.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
