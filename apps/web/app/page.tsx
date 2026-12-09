import { redirect } from 'next/navigation';
import Link from 'next/link';
import { appel } from '@/lib/api';
import { textes } from '@/lib/i18n';
import { CANAUX_MESSAGE, dt, heure, STATUTS_MESSAGE } from '@/lib/format';
import { BoutonEnvoi } from './messages/formulaires';

const NIVEAU: Record<string, 'crit' | 'alerte' | 'info'> = {
  ART11_SUSPENSION_IMMINENTE: 'crit', RECLAMATION_DELAI: 'crit', EFFET_REJETE: 'crit', ART11_DECISION: 'crit',
  ART11_LRAR_A_ENVOYER: 'alerte', REVERSEMENT_COMPAGNIE: 'alerte', SINISTRE_DELAI_DEPASSE: 'alerte', ECART_BORDEREAU: 'alerte', KYC_EXPIRE: 'alerte',
};
const BANDE = { crit: 'bg-crit', alerte: 'bg-alerte', info: 'bg-accent' };
const ETIQ: Record<string, string> = {
  ART11_SUSPENSION_IMMINENTE: 'Art. 11', ART11_LRAR_A_ENVOYER: 'Art. 11', ART11_DECISION: 'Art. 11', KYC_EXPIRE: 'KYC', KYC_INCOMPLET: 'KYC',
  RENOUVELLEMENT: 'Renouvellement', VISITE_TECHNIQUE: 'Visite technique', BANQUE_A_TRAITER: 'Banque',
};

export default async function ActionDuJour({ searchParams }: { searchParams: Promise<{ tout?: string }> }) {
  const { tout } = await searchParams;
  const t = await textes();
  const [moi, j, art11] = await Promise.all([appel('/auth/moi'), appel(`/me/action-du-jour${tout ? '?limite=50' : ''}`), appel<any[]>('/art11/dossiers?etat=MISE_EN_DEMEURE_ENVOYEE')]);
  // Cabinet tout juste inscrit : l'assistant de démarrage passe avant le tableau de bord.
  if (moi.agence?.statut === 'EN_CONFIGURATION') redirect('/configuration');
  const i = j.indicateurs;
  const b = i.balanceAgee;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t.bonjour(moi.nom, j.actions.length)}</h1>
          <p className="text-attenue">{new Intl.DateTimeFormat('fr-TN', { dateStyle: 'full', timeZone: 'Africa/Tunis' }).format(new Date())} · {t.sousTitre}</p>
        </div>
        {process.env.NODE_ENV !== 'production' && <span className="rounded bg-alerte-doux px-2 py-1 text-xs text-alerte">{t.demo}</span>}
      </header>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="carte border-accent bg-accent-doux p-3"><div className="etiquette">{t.kTiers}</div><div className="num mt-1 text-xl font-semibold">{dt(i.compteTiersAReverser)}</div></div>
        <div className="carte p-3"><div className="etiquette">{t.kCom}</div><div className="num mt-1 text-xl font-semibold">{dt(i.commissionsMois.nette)}</div>
          <div className="text-xs text-attenue">{t.kBrutes} <span className="num">{dt(i.commissionsMois.brute)}</span> · RAS <span className="num">{dt(i.commissionsMois.ras)}</span></div></div>
        <div className="carte p-3"><div className="etiquette">{t.kImpayes}</div><div className="num mt-1 text-xl font-semibold">{dt(b.total)}</div>
          <div className="mt-2 flex h-1.5 gap-0.5 overflow-hidden rounded">
            {b.total > 0 && <><span className="bg-accent" style={{ flex: b['0-30'] }} /><span className="bg-alerte" style={{ flex: b['31-60'] }} /><span className="bg-crit" style={{ flex: b['>60'] }} /></>}
          </div>
          <div className="mt-1 text-xs text-attenue">0-30 j <span className="num">{dt(b['0-30'])}</span> · 31-60 j <span className="num">{dt(b['31-60'])}</span> · &gt;60 j <span className="num">{dt(b['>60'])}</span></div></div>
        <div className="carte p-3"><div className="etiquette">{t.kArt11}</div><div className="num mt-1 text-xl font-semibold">{i.dossiersArt11Actifs}</div></div>
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
        <section className="min-w-0">
          <h2 className="mb-2 flex justify-between gap-2 font-semibold">{t.priorisees}<span className="text-sm font-normal text-attenue">{t.triees}</span></h2>
          {j.actions.length === 0 && <p className="carte p-4 text-attenue">{t.rien}</p>}
          <ol className="space-y-2">
            {j.actions.map((a: any, k: number) => {
              const n = NIVEAU[a.type] ?? 'info';
              return (
                <li key={a.id} className="carte grid grid-cols-[4px_minmax(0,1fr)] items-center gap-3 overflow-hidden pe-3 sm:grid-cols-[4px_24px_minmax(0,1fr)_auto]">
                  <span className={`self-stretch ${BANDE[n]}`} />
                  <span className="num hidden text-center text-sm text-attenue sm:block">{k + 1}</span>
                  <div className="min-w-0 py-3">
                    <div className="font-semibold"><span className="me-2 rounded bg-accent-doux px-1.5 py-0.5 text-xs text-accent">{ETIQ[a.type] ?? a.type}</span>{a.titre}</div>
                    <div className="text-sm text-attenue">{a.detail}</div>
                    {a.dernierMessage && <div className="text-xs text-attenue">Dernier message : {CANAUX_MESSAGE[a.dernierMessage.canal]} le <span className="num">{heure(a.dernierMessage.le)}</span> ({(STATUTS_MESSAGE[a.dernierMessage.statut]?.libelle ?? a.dernierMessage.statut).toLowerCase()})</div>}
                  </div>
                  <div className="col-start-2 flex flex-wrap items-start gap-2 pb-3 sm:col-start-auto sm:pb-0">
                    {a.boutons.filter((b: any) => b.code === 'MESSAGE' && b.envoi && moi.role !== 'COMPTABLE_LECTURE').map((b: any) => <BoutonEnvoi key={b.envoi.objetId} envoi={b.envoi} libelle={b.libelle} />)}
                    {(() => {
                      const autre = a.boutons.find((b: any) => b.code !== 'MESSAGE');
                      const msg = a.boutons.some((b: any) => b.code === 'MESSAGE');
                      return <Link className={msg ? 'btn-ghost' : 'btn'} href={a.lien}>{autre?.libelle ?? 'Ouvrir'}</Link>;
                    })()}
                  </div>
                </li>
              );
            })}
          </ol>
          {j.totalCandidates > j.actions.length && <Link href="/?tout=1" className="mt-3 inline-block text-sm text-accent hover:underline">Voir les {j.totalCandidates - j.actions.length} autres actions</Link>}
          {tout && <Link href="/" className="mt-3 inline-block text-sm text-accent hover:underline">Revenir aux 10 prioritaires</Link>}
        </section>
        <aside className="carte h-fit p-4">
          <h2 className="mb-2 font-semibold">{t.rebours}</h2>
          {art11.length === 0 && <p className="text-sm text-attenue">—</p>}
          {art11.map((x) => {
            const ecoule = 21 - (x.joursAvantSuspension ?? 21);
            return (
              <Link key={x.id} href={`/art11/${x.id}`} className="block border-t border-trait py-2 first:border-t-0">
                <div className="flex justify-between gap-2"><span className="font-semibold">{x.client.libelle}</span>
                  <span className={`num font-semibold ${x.joursAvantSuspension <= 1 ? 'text-crit' : x.joursAvantSuspension <= 7 ? 'text-alerte' : ''}`}>{x.joursAvantSuspension} {t.jours}</span></div>
                <div className="text-xs text-attenue">{x.police.numero} · <span className="num">{dt(x.resteDu)}</span></div>
                <div className="mt-1 grid grid-cols-[repeat(21,1fr)] gap-0.5" aria-hidden>
                  {Array.from({ length: 21 }, (_, n) => <i key={n} className={`h-1.5 rounded-sm ${n < ecoule ? 'bg-accent' : n === 20 ? 'bg-crit' : 'bg-trait'}`} />)}
                </div>
              </Link>
            );
          })}
        </aside>
      </div>
    </div>
  );
}
