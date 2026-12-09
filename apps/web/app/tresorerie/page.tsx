import Link from 'next/link';
import { appel } from '@/lib/api';
import { date, dt } from '@/lib/format';
import { Pastille } from '@/lib/ui';
import { ActionsValeur, BoutonPreparerReversement, FormCharge, FormMouvement, FormPerception, FormVirement } from '../formulaires';

const CATEGORIES: Record<string, string> = {
  PRIME_ENCAISSEE: 'Prime encaissée', REVERSEMENT: 'Reversement compagnie', REJET_EFFET: 'Effet rejeté', COMMISSION_COMPENSEE: 'Commission compensée',
  REMBOURSEMENT_CLIENT: 'Remboursement client', COMMISSION_NETTE: 'Commissions nettes', LOYER: 'Loyer', SALAIRES: 'Salaires', CNSS: 'CNSS',
  IMPOTS: 'Impôts et taxes', ABONNEMENTS: 'Abonnements', FOURNITURES: 'Fournitures', AUTRE_CHARGE: 'Autre charge', AUTRE_PRODUIT: 'Autre produit',
};
const VALEURS: Record<string, { libelle: string; ton: 'ok' | 'alerte' | 'crit' | 'neutre' }> = {
  EN_COFFRE: { libelle: 'En coffre', ton: 'neutre' }, REMIS_ENCAISSEMENT: { libelle: 'Remis en banque', ton: 'alerte' },
  ENCAISSE: { libelle: 'Encaissé', ton: 'ok' }, REJETE: { libelle: 'Rejeté', ton: 'crit' },
};

function Mouvements({ titre, lignes }: { titre: string; lignes: any[] }) {
  return (
    <div className="carte overflow-x-auto p-4">
      <h3 className="font-semibold">{titre}</h3>
      <table className="mt-2 w-full text-sm">
        <tbody>
          {lignes.map((m) => (
            <tr key={m.id} className="border-t border-trait">
              <td className="py-1.5 pe-2">{date(m.date)}</td>
              <td className="py-1.5">{CATEGORIES[m.categorie] ?? m.categorie}<div className="text-xs text-attenue">{m.pieceRef}</div></td>
              <td className={`num py-1.5 text-end ${m.sens === 'DEBIT' ? 'text-crit' : 'text-ok'}`}>{m.sens === 'DEBIT' ? '− ' : '+ '}{dt(m.montant)}</td>
            </tr>
          ))}
          {lignes.length === 0 && <tr><td className="py-2 text-attenue">Aucun mouvement.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export default async function Tresorerie({ searchParams }: { searchParams: Promise<{ horizon?: string }> }) {
  const horizon = ['30', '60', '90'].includes((await searchParams).horizon ?? '') ? (await searchParams).horizon! : '90';
  const t = await appel(`/tresorerie?horizon=${horizon}`);
  const enAttente = t.reversements.filter((r: any) => r.statut === 'A_REVERSER');
  const payes = t.reversements.filter((r: any) => r.statut === 'PAYE').slice(0, 5);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Trésorerie</h1>
        <p className="text-sm text-attenue">Deux poches strictement séparées : les primes encaissées appartiennent aux compagnies jusqu'au reversement ; seul le compte propre finance le cabinet.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="carte border-s-4 border-s-alerte p-4">
          <div className="text-sm text-attenue">Compte tiers · primes dues aux compagnies</div>
          <div className="num text-2xl font-semibold">{dt(t.soldes.TIERS)}</div>
          <div className="text-xs text-attenue">Ne finance jamais les charges du cabinet</div>
        </div>
        <div className="carte border-s-4 border-s-ok p-4">
          <div className="text-sm text-attenue">Compte propre · commissions et charges</div>
          <div className={`num text-2xl font-semibold ${t.soldes.PROPRE < 0 ? 'text-crit' : ''}`}>{dt(t.soldes.PROPRE)}</div>
          <div className="text-xs text-attenue">Point bas prévu : <span className="num">{dt(t.projection.pointBasPropre.solde)}</span> le {date(t.projection.pointBasPropre.date)}</div>
        </div>
      </div>

      {t.projection.alertes.map((a: string) => <p key={a} role="alert" className="rounded-md border border-crit bg-crit-doux px-3 py-2 text-sm text-crit">{a}</p>)}

      <section className="carte space-y-3 p-4">
        <h2 className="font-semibold">Reversements aux compagnies</h2>
        {t.aReverser.length === 0 && enAttente.length === 0 && <p className="text-sm text-attenue">Rien à reverser.</p>}
        {t.aReverser.map((a: any) => (
          <div key={a.compagnieId} className="flex flex-wrap items-center justify-between gap-3 border-t border-trait pt-3 first:border-t-0 first:pt-0">
            <div>
              <div className="font-semibold">{a.compagnie} <Pastille ton={a.joursRestants < 0 ? 'crit' : a.joursRestants <= 5 ? 'alerte' : 'neutre'}>{a.joursRestants < 0 ? `En retard de ${-a.joursRestants} j` : `Limite dans ${a.joursRestants} j`}</Pastille></div>
              <div className="text-sm text-attenue">{a.nbEncaissements} encaissement{a.nbEncaissements > 1 ? 's' : ''} depuis le {date(a.plusAncien)} · limite {date(a.dateLimite)}
                {a.compensation && <> · commissions compensées <span className="num">{dt(a.commissionsCompensees)}</span></>}</div>
            </div>
            <div className="flex items-center gap-3"><span className="num text-lg font-semibold">{dt(a.net)}</span><BoutonPreparerReversement compagnieId={a.compagnieId} /></div>
          </div>
        ))}
        {enAttente.map((r: any) => (
          <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-trait pt-3">
            <div>
              <div className="font-semibold">{r.compagnie} · état du {date(r.periodeAu)} <Pastille ton="alerte">Virement à faire avant le {date(r.dateLimite)}</Pastille></div>
              <div className="text-sm text-attenue">{r.nbLignes} encaissement{r.nbLignes > 1 ? 's' : ''} · brut <span className="num">{dt(r.montantBrut)}</span>
                {Number(r.commissionsCompensees) > 0 && <> · compensé <span className="num">{dt(r.commissionsCompensees)}</span></>} · <a className="text-accent" href={`/documents/${r.documentId}`} target="_blank">état</a></div>
            </div>
            <div className="flex items-center gap-3"><span className="num text-lg font-semibold">{dt(r.montantDu)}</span><FormVirement id={r.id} /></div>
          </div>
        ))}
        {payes.length > 0 && <p className="border-t border-trait pt-3 text-xs text-attenue">Derniers virements : {payes.map((r: any) => `${r.compagnie} ${dt(r.montantDu)} le ${date(r.datePaiement)} (${r.reference})`).join(' · ')}</p>}
      </section>

      <section className="carte overflow-x-auto p-4">
        <h2 className="font-semibold">Chèques et traites</h2>
        <table className="mt-2 w-full text-sm">
          <thead><tr className="text-attenue"><th className="py-2 text-start font-medium">Échéance</th><th className="py-2 text-start font-medium">Tireur · client</th><th className="py-2 text-start font-medium">N° · banque</th><th className="py-2 text-end font-medium">Montant</th><th className="py-2 ps-3 text-start font-medium">Statut</th><th className="py-2 text-start font-medium">Action</th></tr></thead>
          <tbody>
            {t.valeurs.map((v: any) => (
              <tr key={v.id} className="border-t border-trait align-top">
                <td className="py-2">{date(v.dateEcheance)}{v.aRemettre && <div><Pastille ton="alerte">À remettre</Pastille></div>}</td>
                <td className="py-2">{v.tireur}<div className="text-xs text-attenue">{v.clientId ? <Link className="text-accent" href={`/clients/${v.clientId}`}>{v.client}</Link> : v.client} · {v.quittance}</div></td>
                <td className="py-2">{v.type === 'CHEQUE' ? 'Chèque' : 'Traite'} {v.numero}<div className="text-xs text-attenue">{v.banque}</div></td>
                <td className="num py-2 text-end">{dt(v.montant)}</td>
                <td className="py-2 ps-3"><Pastille ton={VALEURS[v.statut]?.ton ?? 'neutre'}>{VALEURS[v.statut]?.libelle ?? v.statut}</Pastille>{v.motifRejet && <div className="text-xs text-crit">{v.motifRejet}</div>}</td>
                <td className="py-2"><ActionsValeur id={v.id} statut={v.statut} /></td>
              </tr>
            ))}
            {t.valeurs.length === 0 && <tr><td colSpan={6} className="py-2 text-attenue">Aucun effet en portefeuille.</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="carte space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Prévisionnel</h2>
          <div className="flex gap-1">{['30', '60', '90'].map((h) => <Link key={h} href={`/tresorerie?horizon=${h}`} className={h === horizon ? 'btn' : 'btn-ghost'}>{h} j</Link>)}</div>
        </div>
        <table className="w-full text-sm">
          <thead><tr className="text-attenue"><th className="py-2 text-start font-medium">Horizon</th><th className="py-2 text-end font-medium">Compte tiers</th><th className="py-2 text-end font-medium">Compte propre</th></tr></thead>
          <tbody>
            <tr className="border-t border-trait"><td className="py-2">Aujourd'hui</td><td className="num py-2 text-end">{dt(t.soldes.TIERS)}</td><td className="num py-2 text-end">{dt(t.soldes.PROPRE)}</td></tr>
            {t.projection.jalons.map((j: any) => (
              <tr key={j.jours} className="border-t border-trait"><td className="py-2">J+{j.jours} · {date(j.date)}</td><td className="num py-2 text-end">{dt(j.TIERS)}</td><td className={`num py-2 text-end ${j.PROPRE < 0 ? 'text-crit' : ''}`}>{dt(j.PROPRE)}</td></tr>
            ))}
          </tbody>
        </table>
        <details className="text-sm"><summary className="cursor-pointer text-accent">Flux pris en compte ({t.fluxPrevus.length})</summary>
          <table className="mt-2 w-full">
            <tbody>{t.fluxPrevus.map((f: any, i: number) => (
              <tr key={i} className="border-t border-trait"><td className="py-1">{date(f.date)}</td><td className="py-1">{f.libelle}</td><td className="py-1 text-attenue">{f.poche === 'TIERS' ? 'Tiers' : 'Propre'}</td><td className={`num py-1 text-end ${f.montant < 0 ? 'text-crit' : 'text-ok'}`}>{dt(f.montant)}</td></tr>
            ))}</tbody>
          </table>
          <p className="mt-2 text-xs text-attenue">Hypothèses : commissions payées 30 jours après la fin du mois du bordereau (60 jours si le bordereau n'est pas encore reçu) ; reversement à la date limite du mandat. Les primes non encaissées ne sont pas comptées (prudence).</p>
        </details>
      </section>

      {t.bordereauxNonPercus.length > 0 && (
        <section className="carte space-y-2 p-4">
          <h2 className="font-semibold">Commissions à percevoir</h2>
          {t.bordereauxNonPercus.map((b: any) => (
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-trait pt-2 first:border-t-0 first:pt-0">
              <div><Link className="font-semibold text-accent" href={`/bordereaux/${b.id}`}>{b.compagnie} · {b.periode}</Link><div className="text-xs text-attenue">Nettes attendues <span className="num">{dt(b.netteAttendue)}</span></div></div>
              <FormPerception id={b.id} attendu={b.netteAttendue} />
            </div>
          ))}
        </section>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <Mouvements titre="Derniers mouvements · compte tiers" lignes={t.mouvements.TIERS} />
        <Mouvements titre="Derniers mouvements · compte propre" lignes={t.mouvements.PROPRE} />
      </div>

      <section className="carte space-y-3 p-4">
        <h2 className="font-semibold">Dépense ou recette du cabinet</h2>
        <FormMouvement />
      </section>

      <section className="carte space-y-3 p-4">
        <h2 className="font-semibold">Charges fixes mensuelles</h2>
        <table className="w-full text-sm">
          <tbody>{t.charges.map((c: any) => (
            <tr key={c.id} className="border-t border-trait first:border-t-0"><td className="py-1.5">{c.libelle || c.categorie}</td><td className="py-1.5 text-attenue">le {c.jourDuMois} de chaque mois</td><td className="num py-1.5 text-end">{dt(c.montant)}</td><td className="py-1.5 ps-3">{c.actif ? <Pastille ton="ok">Active</Pastille> : <Pastille ton="neutre">Suspendue</Pastille>}</td></tr>
          ))}</tbody>
        </table>
        <FormCharge />
      </section>
    </div>
  );
}
