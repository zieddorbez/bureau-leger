import Link from 'next/link';
import { appel } from '@/lib/api';
import { date, dt } from '@/lib/format';
import { Pastille } from '@/lib/ui';
import { BoutonCloturer } from '../banque/formulaires';

const NOMS_MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const libelleMois = (m: string) => `${NOMS_MOIS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const moisPrecedent = () => {
  const auj = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(new Date());
  const [a, m] = auj.split('-').map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
};

export default async function Comptabilite({ searchParams }: { searchParams: Promise<{ mois?: string }> }) {
  const demande = (await searchParams).mois;
  const mois = demande && /^\d{4}-(0[1-9]|1[0-2])$/.test(demande) ? demande : moisPrecedent();
  const [r, clotures, moi] = await Promise.all([appel(`/comptabilite?mois=${mois}`), appel('/comptabilite/clotures'), appel('/auth/moi')]);
  const problemes = r.controles.filter((c: any) => c.problemes.length);
  const enCours = mois >= new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(new Date()).slice(0, 7);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Comptabilité</h1>
          <p className="text-sm text-attenue">Journal de banque du mois en partie double, à transmettre à l’expert-comptable, puis clôture une fois les relevés rapprochés.</p>
        </div>
        <form className="flex items-end gap-2">
          <label className="text-sm">Mois<input name="mois" type="month" defaultValue={mois} className="champ !mt-0" /></label>
          <button className="btn-ghost">Afficher</button>
        </form>
      </div>

      <section className="carte space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Clôture de {libelleMois(mois)}</h2>
          {r.cloture && <Pastille ton="ok">Clôturé le {date(r.cloture.le)}</Pastille>}
        </div>
        <ul className="space-y-1 text-sm">
          {r.controles.map((c: any) => (
            <li key={c.compteId} className="flex flex-wrap items-center gap-2">
              <Pastille ton={c.problemes.length ? 'crit' : 'ok'}>{c.problemes.length ? 'À régler' : 'Prêt'}</Pastille>
              <span className="font-medium">{c.libelle}</span>
              <span className="text-attenue">
                {c.problemes.length ? c.problemes.join(' · ') : c.mouvements ? `${c.mouvements} écriture${c.mouvements > 1 ? 's' : ''}, rapprochement équilibré` : 'aucune écriture ce mois'}
              </span>
              {c.releveId && <Link className="text-accent" href={`/banque/${c.releveId}`}>voir le relevé</Link>}
            </li>
          ))}
        </ul>
        {!r.cloture && moi.role === 'AGENT_TITULAIRE' && (
          enCours
            ? <p className="text-sm text-attenue">Le mois se clôture une fois écoulé.</p>
            : <BoutonCloturer mois={mois} libelle={libelleMois(mois)} possible={problemes.length === 0} />
        )}
        {!r.cloture && moi.role !== 'AGENT_TITULAIRE' && <p className="text-sm text-attenue">La clôture est faite par l’agent titulaire.</p>}
      </section>

      <section className="carte overflow-x-auto p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Balance des comptes · {libelleMois(mois)}</h2>
          <a className="btn" href={`/comptabilite/journal?mois=${mois}`}>Télécharger le journal (CSV)</a>
        </div>
        <table className="mt-2 w-full text-sm">
          <thead><tr className="text-attenue"><th className="py-2 text-start font-medium">Compte</th><th className="py-2 text-start font-medium">Intitulé</th><th className="py-2 text-end font-medium">Débit</th><th className="py-2 text-end font-medium">Crédit</th><th className="py-2 text-end font-medium">Solde</th></tr></thead>
          <tbody>
            {r.balance.map((b: any) => (
              <tr key={b.compte} className="border-t border-trait">
                <td className="num py-1.5">{b.compte}</td><td className="py-1.5">{b.intitule}</td>
                <td className="num py-1.5 text-end">{dt(b.debit)}</td><td className="num py-1.5 text-end">{dt(b.credit)}</td>
                <td className="num py-1.5 text-end">{b.solde >= 0 ? `${dt(b.solde)} D` : `${dt(-b.solde)} C`}</td>
              </tr>
            ))}
            {r.balance.length === 0 && <tr><td colSpan={5} className="py-2 text-attenue">Aucune écriture ce mois.</td></tr>}
            {r.balance.length > 0 && (
              <tr className="border-t-2 border-trait font-semibold"><td className="py-2" colSpan={2}>Total · {r.nbEcritures} écriture{r.nbEcritures > 1 ? 's' : ''}</td><td className="num py-2 text-end">{dt(r.totalDebit)}</td><td className="num py-2 text-end">{dt(r.totalCredit)}</td><td className="py-2 text-end">{r.totalDebit === r.totalCredit ? <Pastille ton="ok">Équilibré</Pastille> : <Pastille ton="crit">Déséquilibré</Pastille>}</td></tr>
            )}
          </tbody>
        </table>
        {r.enAttente > 0 && <p className="mt-2 text-sm text-alerte">{r.enAttente} écriture{r.enAttente > 1 ? 's' : ''} imputée{r.enAttente > 1 ? 's' : ''} au compte d’attente : catégorie sans compte paramétré.</p>}
        <p className="mt-3 text-xs text-attenue">Plan comptable {r.versionPlan && !String(r.versionPlan).includes('defaut') ? `paramétré (${r.versionPlan})` : 'par défaut'} : numéros de comptes indicatifs, inspirés du système comptable des entreprises, à faire valider par votre expert-comptable avant le premier envoi. La retenue à la source sur commissions est comptée le mois où les commissions sont perçues.</p>
      </section>

      {clotures.length > 0 && (
        <section className="carte p-4">
          <h2 className="font-semibold">Mois clôturés</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {clotures.map((c: any) => (
              <li key={c.id} className="flex flex-wrap gap-2">
                <Link className="text-accent" href={`/comptabilite?mois=${c.mois}`}>{libelleMois(c.mois)}</Link>
                <span className="text-attenue">clôturé le {date(c.clotureLe)}</span>
                {c.exportDocumentId && <a className="text-accent" href={`/documents/${c.exportDocumentId}`}>journal archivé</a>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
