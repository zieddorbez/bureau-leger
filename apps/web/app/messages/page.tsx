import Link from 'next/link';
import { appel } from '@/lib/api';
import { CANAUX_MESSAGE, heure, MODELES_MESSAGE, STATUTS_MESSAGE } from '@/lib/format';
import { Pastille } from '@/lib/ui';
import { BoutonRelances, FormReglages } from './formulaires';

export default async function Messages({ searchParams }: { searchParams: Promise<{ statut?: string; page?: string }> }) {
  const { statut, page } = await searchParams;
  const q = new URLSearchParams({ ...(statut ? { statut } : {}), ...(page ? { page } : {}) });
  const [moi, j, r] = await Promise.all([appel('/auth/moi'), appel(`/messages?${q}`), appel('/messages/parametres')]);
  const titulaire = moi.role === 'AGENT_TITULAIRE';
  const mois = (canal: string) => j.mois.filter((x: any) => x.canal === canal);
  const total = (canal: string, champ: 'nb' | 'segments') => mois(canal).filter((x: any) => x.statut !== 'NON_CONFIGURE').reduce((s: number, x: any) => s + x[champ], 0);
  const simules = j.mois.filter((x: any) => x.statut === 'NON_CONFIGURE').reduce((s: number, x: any) => s + x.nb, 0);
  const pageCourante = Number(page) || 1;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header>
        <h1 className="text-2xl font-bold">Messages aux clients</h1>
        <p className="text-attenue">Relances par SMS et WhatsApp, envoyées seulement aux clients qui l’ont accepté pour ce canal.</p>
      </header>

      {(!r.fournisseurs.SMS || !r.fournisseurs.WHATSAPP) && (
        <p className="rounded-md border border-alerte bg-alerte-doux px-3 py-2 text-sm text-alerte">
          {!r.fournisseurs.SMS && !r.fournisseurs.WHATSAPP ? 'Aucun fournisseur n’est branché' : !r.fournisseurs.SMS ? 'Le fournisseur SMS n’est pas branché' : 'WhatsApp n’est pas branché'} sur cette installation :
          les messages concernés sont préparés et journalisés, mais pas envoyés (« Simulé »). Le branchement se fait côté plateforme (voir le README).
        </p>
      )}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="carte p-3"><div className="etiquette">SMS ce mois-ci</div><div className="num mt-1 text-xl font-semibold">{total('SMS', 'nb')}</div><div className="text-xs text-attenue"><span className="num">{total('SMS', 'segments')}</span> SMS facturés</div></div>
        <div className="carte p-3"><div className="etiquette">WhatsApp ce mois-ci</div><div className="num mt-1 text-xl font-semibold">{total('WHATSAPP', 'nb')}</div></div>
        <div className="carte p-3"><div className="etiquette">Simulés (non envoyés)</div><div className="num mt-1 text-xl font-semibold">{simules}</div></div>
        <div className="carte p-3"><div className="etiquette">Relances automatiques</div><div className="mt-1 text-xl font-semibold">{r.actif ? 'Actives' : 'Arrêtées'}</div><div className="text-xs text-attenue">chaque jour ouvrable, {r.delais.heureDebut} h-{r.delais.heureFin} h</div></div>
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
        <section className="carte min-w-0 p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Journal des envois <span className="font-normal text-attenue">({j.total})</span></h2>
            <nav className="flex flex-wrap gap-1 text-sm">
              {[['', 'Tous'], ['ECHEC', 'Échecs'], ['NON_CONFIGURE', 'Simulés'], ['DELIVRE', 'Délivrés']].map(([v, l]) => (
                <Link key={v} href={v ? `/messages?statut=${v}` : '/messages'} className={`rounded px-2 py-1 ${(statut ?? '') === v ? 'bg-accent-doux text-accent' : 'text-attenue hover:bg-accent-doux'}`}>{l}</Link>
              ))}
            </nav>
          </div>
          {j.messages.length === 0 && <p className="text-sm text-attenue">Aucun message.</p>}
          <ul className="divide-y divide-trait">
            {j.messages.map((m: any) => (
              <li key={m.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-semibold">{m.client ? <Link className="hover:underline" href={`/clients/${m.client.id}`}>{m.client.libelle}</Link> : m.destinataire}</span>
                  <span className="flex flex-wrap items-center gap-2 text-attenue">
                    <span>{CANAUX_MESSAGE[m.canal]} · {MODELES_MESSAGE[m.modele] ?? m.modele}{m.automatique ? ' · automatique' : ''}</span>
                    <span className="num">{heure(m.creeLe)}</span>
                    <Pastille ton={STATUTS_MESSAGE[m.statut]?.ton ?? 'neutre'}>{STATUTS_MESSAGE[m.statut]?.libelle ?? m.statut}</Pastille>
                  </span>
                </div>
                <p dir="auto" className="mt-1 whitespace-pre-line break-words text-sm">{m.texte}</p>
                <div className="text-xs text-attenue"><span className="num">{m.destinataire}</span>{m.canal === 'SMS' && <> · <span className="num">{m.segments}</span> SMS</>}{m.erreur && <span className="text-crit"> · {m.erreur}</span>}</div>
              </li>
            ))}
          </ul>
          {j.total > 50 && (
            <div className="mt-2 flex justify-between text-sm">
              {pageCourante > 1 ? <Link className="text-accent" href={`/messages?${new URLSearchParams({ ...(statut ? { statut } : {}), page: String(pageCourante - 1) })}`}>← Plus récents</Link> : <span />}
              {pageCourante * 50 < j.total && <Link className="text-accent" href={`/messages?${new URLSearchParams({ ...(statut ? { statut } : {}), page: String(pageCourante + 1) })}`}>Plus anciens →</Link>}
            </div>
          )}
        </section>

        <aside className="space-y-5">
          <section className="carte p-4">
            <h2 className="mb-2 font-semibold">Réponses des clients</h2>
            {j.reponses.length === 0 && <p className="text-sm text-attenue">Aucune réponse reçue.</p>}
            <ul className="space-y-2 text-sm">
              {j.reponses.map((x: any) => (
                <li key={x.id} className="border-t border-trait pt-2 first:border-t-0 first:pt-0">
                  <div className="flex justify-between gap-2"><span className="num">{x.de}</span><span className="num text-xs text-attenue">{heure(x.recuLe)}</span></div>
                  <p dir="auto">{x.texte}</p>
                  {x.arret && <Pastille ton="alerte">STOP : plus aucun {CANAUX_MESSAGE[x.canal]} à ce numéro</Pastille>}
                </li>
              ))}
            </ul>
          </section>
          <section className="carte space-y-3 p-4">
            <h2 className="font-semibold">Réglages des relances</h2>
            <FormReglages r={r} lecture={!titulaire} />
            {titulaire && <div className="border-t border-trait pt-3"><BoutonRelances /></div>}
            <p className="text-xs text-attenue">Un SMS de relance ne remplace pas la mise en demeure par lettre recommandée de l’Article 11 : dès qu’elle est envoyée, les relances automatiques s’arrêtent pour cette quittance.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
