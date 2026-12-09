import Link from 'next/link';
import { appel } from '@/lib/api';
import { date, dt, LIBELLES_CATEGORIES } from '@/lib/format';
import { Pastille } from '@/lib/ui';
import { ActionsLigne, BoutonRapprocher } from '../formulaires';

const STATUTS: Record<string, { libelle: string; ton: 'ok' | 'alerte' | 'crit' | 'neutre' }> = {
  RAPPROCHEE: { libelle: 'Rapprochée', ton: 'ok' }, A_CONFIRMER: { libelle: 'À confirmer', ton: 'alerte' }, NON_RAPPROCHEE: { libelle: 'À traiter', ton: 'crit' },
};
const CATEGORIES: Record<string, string> = {
  ...LIBELLES_CATEGORIES, PRIME_ENCAISSEE: 'Prime encaissée', REVERSEMENT: 'Reversement compagnie', REJET_EFFET: 'Effet rejeté',
  COMMISSION_COMPENSEE: 'Commission compensée', REMBOURSEMENT_CLIENT: 'Remboursement client',
};

function Ligne({ libelle, montant, signe, fort }: { libelle: string; montant: number; signe?: '+' | '−'; fort?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 py-1 ${fort ? 'border-t border-trait font-semibold' : ''}`}>
      <span>{libelle}</span><span className="num">{signe ? `${signe} ` : ''}{dt(montant)}</span>
    </div>
  );
}

export default async function Releve({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [r, moi] = await Promise.all([appel(`/banque/releves/${id}`), appel('/auth/moi')]);
  const lecture = moi.role === 'COMPTABLE_LECTURE';
  const e = r.etat;
  const aTraiter = r.lignes.filter((l: any) => l.statut !== 'RAPPROCHEE').length;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/banque" className="text-sm text-accent">← Banque</Link>
          <h1 className="text-2xl font-bold">{r.compte.libelle}</h1>
          <p className="text-sm text-attenue">Relevé du {date(r.du)} au {date(r.au)} · solde de début <span className="num">{dt(r.soldeDebut)}</span> · solde de fin <span className="num">{dt(r.soldeFin)}</span> · <a className="text-accent" href={`/documents/${r.fichierDocumentId}`} target="_blank">fichier d’origine</a></p>
        </div>
        {!lecture && aTraiter > 0 && <BoutonRapprocher id={r.id} />}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <section className="carte overflow-x-auto p-4">
          <h2 className="font-semibold">{aTraiter === 0 ? 'Toutes les lignes sont rapprochées' : `${aTraiter} ligne${aTraiter > 1 ? 's' : ''} à traiter`}</h2>
          <table className="mt-2 w-full text-sm">
            <thead><tr className="text-attenue"><th className="py-2 text-start font-medium">Date</th><th className="py-2 text-start font-medium">Libellé banque</th><th className="py-2 text-end font-medium">Montant</th><th className="py-2 ps-3 text-start font-medium">Rapprochement</th></tr></thead>
            <tbody>
              {r.lignes.map((l: any) => (
                <tr key={l.id} className="border-t border-trait align-top">
                  <td className="whitespace-nowrap py-2 pe-2">{date(l.date)}</td>
                  <td className="min-w-[11rem] py-2">{l.libelle}{l.reference && <div className="text-xs text-attenue">Réf. {l.reference}</div>}</td>
                  <td className={`num whitespace-nowrap py-2 text-end ${l.sens === 'DEBIT' ? 'text-crit' : 'text-ok'}`}>{l.sens === 'DEBIT' ? '− ' : '+ '}{dt(l.montant)}</td>
                  <td className="space-y-1 py-2 ps-3">
                    <div><Pastille ton={STATUTS[l.statut].ton}>{STATUTS[l.statut].libelle}</Pastille>{l.motif && <span className="ms-2 text-xs text-attenue">{l.motif}</span>}</div>
                    {l.ecritures.map((x: any) => (
                      <div key={x.id} className="text-xs text-attenue">{date(x.date)} · {CATEGORIES[x.categorie] ?? x.categorie}{x.piece && <> · {x.piece}</>} · <span className="num">{dt(x.montant)}</span></div>
                    ))}
                    <ActionsLigne ligne={l} compte={r.compte.nature} libres={r.ecrituresLibres} lecture={lecture} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <aside className="space-y-3">
          <section className="carte p-4 text-sm">
            <h2 className="mb-2 font-semibold">État de rapprochement au {date(r.au)}</h2>
            <Ligne libelle="Solde selon la banque" montant={e.soldeBanque} />
            {e.creditsEnTransit > 0 && <Ligne libelle="Entrées du cabinet pas encore en banque" montant={e.creditsEnTransit} signe="+" />}
            {e.debitsEnTransit > 0 && <Ligne libelle="Sorties du cabinet pas encore en banque" montant={e.debitsEnTransit} signe="−" />}
            {e.creditsBanqueNonEnregistres > 0 && <Ligne libelle="Entrées en banque non enregistrées" montant={e.creditsBanqueNonEnregistres} signe="−" />}
            {e.debitsBanqueNonEnregistres > 0 && <Ligne libelle="Sorties en banque non enregistrées" montant={e.debitsBanqueNonEnregistres} signe="+" />}
            <Ligne libelle="Solde banque ajusté" montant={e.soldeBanqueAjuste} fort />
            <Ligne libelle="Solde selon le cabinet" montant={e.soldeComptable} />
            {e.ecartOuverture !== 0 && <Ligne libelle="Écart repris à l’ouverture" montant={e.ecartOuverture} />}
            <div className={`mt-2 rounded-md px-3 py-2 ${e.ecart === 0 ? 'bg-ok-doux text-ok' : 'bg-crit-doux text-crit'}`}>
              {e.ecart === 0 ? 'Rapprochement équilibré' : <>Écart inexpliqué : <span className="num font-semibold">{dt(e.ecart)}</span></>}
            </div>
          </section>
          {e.enTransit.length > 0 && (
            <section className="carte p-4 text-sm">
              <h2 className="mb-1 font-semibold">Écritures en attente de passage en banque</h2>
              {e.enTransit.map((x: any) => (
                <div key={x.id} className="flex justify-between gap-2 border-t border-trait py-1.5 first:border-t-0">
                  <div>{date(x.date)} · {CATEGORIES[x.categorie] ?? x.categorie}<div className="text-xs text-attenue">{x.piece}{x.ancien && <> · <span className="text-alerte">ancienne : chèque resté au coffre ?</span></>}</div></div>
                  <span className={`num ${x.sens === 'DEBIT' ? 'text-crit' : ''}`}>{x.sens === 'DEBIT' ? '− ' : ''}{dt(x.montant)}</span>
                </div>
              ))}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
