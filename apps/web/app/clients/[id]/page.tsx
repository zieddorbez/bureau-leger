import Link from 'next/link';
import { appel } from '@/lib/api';
import { BRANCHES, CANAUX_MESSAGE, date, dt, ETATS_ART11, heure, MODELES_MESSAGE, SOURCES_CONSENTEMENT, STATUTS_MESSAGE } from '@/lib/format';
import { FormConsentement, FormMessageLibre } from '../../messages/formulaires';
import { Pastille } from '@/lib/ui';
import { FormEncaissement, FormQuittance } from '../../formulaires';

export default async function FicheClient({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [c, moi, consent, msgs] = await Promise.all([appel(`/clients/${id}`), appel('/auth/moi'), appel(`/messages/consentements/${id}`), appel(`/messages?clientId=${id}`)]);
  const lecture = moi.role === 'COMPTABLE_LECTURE';
  const adr = c.adresse;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{c.libelle} {c.nomAr && <span dir="rtl" className="ms-2 font-normal text-attenue">{c.nomAr}</span>}</h1>
          <p className="text-attenue">{c.type === 'PERSONNE_MORALE' ? `${c.formeJuridique} · ${c.natureActivite} · RNE/MF ${c.identifiantUnique}` : `${c.profession ?? ''} · pièce ${c.identifiantMasque ?? '—'}`}</p>
          <p className="text-sm">{adr.ligne1}, {adr.codePostal} {adr.ville} · <span className="num">{c.telephone}</span></p>
        </div>
        <div className="carte max-w-sm p-3 text-sm">
          <div className="etiquette mb-1">Conformité KYC</div>
          {c.kyc.complet ? <Pastille ton="ok">Dossier complet</Pastille> : <Pastille ton="alerte">À compléter</Pastille>}
          {[...c.kyc.manquantes.map((m: string) => `Pièce manquante : ${m}`), ...c.kyc.expirees].map((m: string) => <div key={m} className="mt-1 text-alerte">{m}</div>)}
          {c.niveauRisqueLBC === 'ELEVE' && <div className="mt-1 text-crit">Vigilance renforcée (risque élevé / PPE)</div>}
        </div>
      </header>

      <section className="carte grid gap-4 p-4 lg:grid-cols-[1fr_1.2fr]">
        <div className="space-y-3">
          <h2 className="font-semibold">SMS et WhatsApp</h2>
          {(['SMS', 'WHATSAPP'] as const).map((canal) => {
            const x = consent[canal];
            return (
              <div key={canal} className="space-y-1 border-t border-trait pt-2 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="w-20 font-semibold">{CANAUX_MESSAGE[canal]}</span>
                  <Pastille ton={x.etat === 'ACCORDE' ? 'ok' : x.etat === 'RETIRE' ? 'crit' : 'neutre'}>{x.etat === 'ACCORDE' ? 'Accepte les relances' : x.etat === 'RETIRE' ? 'Refuse les relances' : 'Pas encore demandé'}</Pastille>
                  {x.depuis && <span className="text-xs text-attenue">{SOURCES_CONSENTEMENT[x.source] ?? x.source}, le <span className="num">{heure(x.depuis)}</span></span>}
                </div>
                <FormConsentement clientId={c.id} canal={canal} libelle={CANAUX_MESSAGE[canal]} etat={x.etat} lecture={lecture} />
              </div>
            );
          })}
          <p className="text-xs text-attenue">Numéro utilisé : <span className="num">{c.whatsapp || c.telephone}</span>{c.whatsapp ? ' (WhatsApp)' : ''}. Langue des messages : {c.langueCourrier === 'AR' ? 'arabe' : 'français'}.</p>
          {!lecture && <details className="rounded-md bg-fond p-3"><summary className="cursor-pointer text-sm font-semibold text-accent">Écrire au client</summary><div className="pt-3"><FormMessageLibre clientId={c.id} cabinet={moi.agence?.raisonSociale ?? ''} langue={c.langueCourrier === 'AR' ? 'AR' : 'FR'} /></div></details>}
        </div>
        <div className="min-w-0">
          <h3 className="etiquette mb-1">Derniers messages</h3>
          {msgs.messages.length === 0 && <p className="text-sm text-attenue">Aucun message envoyé.</p>}
          <ul className="divide-y divide-trait text-sm">
            {msgs.messages.slice(0, 5).map((m: any) => (
              <li key={m.id} className="py-2">
                <div className="flex flex-wrap justify-between gap-2 text-xs text-attenue"><span>{CANAUX_MESSAGE[m.canal]} · {MODELES_MESSAGE[m.modele] ?? m.modele} · <span className="num">{heure(m.creeLe)}</span></span><Pastille ton={STATUTS_MESSAGE[m.statut]?.ton ?? 'neutre'}>{STATUTS_MESSAGE[m.statut]?.libelle ?? m.statut}</Pastille></div>
                <p dir="auto" className="break-words">{m.texte}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {c.polices.map((p: any) => (
        <section key={p.id} className="carte space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Police {p.numero} · {BRANCHES[p.branche] ?? p.branche} · {p.compagnie.nom}</h2>
            <div className="flex items-center gap-2 text-sm">
              <span>du {date(p.dateEffet)} au {date(p.dateEcheance)}</span>
              <Pastille ton={p.statut === 'EN_VIGUEUR' ? 'ok' : p.statut === 'SUSPENDUE_ART11' ? 'crit' : 'neutre'}>{p.statut === 'SUSPENDUE_ART11' ? 'Suspendue (Art. 11)' : p.statut.replace('_', ' ').toLowerCase()}</Pastille>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-attenue">
                <th className="p-2 text-start font-medium">Quittance</th><th className="p-2 text-start font-medium">Échéance</th>
                <th className="p-2 text-end font-medium">Prime nette</th><th className="p-2 text-end font-medium">TUA</th><th className="p-2 text-end font-medium">TTC</th>
                <th className="p-2 text-end font-medium">Reste dû</th><th className="p-2 text-end font-medium">Commission nette</th><th className="p-2 text-start font-medium">Art. 11</th>
              </tr></thead>
              <tbody>
                {p.quittances.map((q: any) => (
                  <tr key={q.id} className="border-t border-trait align-top">
                    <td className="p-2">{q.numero}<div className="text-xs text-attenue">{q.natureActe.toLowerCase().replace('_', ' ')}</div></td>
                    <td className="p-2">{date(q.dateEcheance)}</td>
                    <td className="num p-2 text-end">{dt(q.primeNette)}</td>
                    <td className="num p-2 text-end">{dt(q.tua)}<div className="text-xs text-attenue">{q.tauxTuaBps / 100} %</div></td>
                    <td className="num p-2 text-end font-semibold">{dt(q.primeTTC)}</td>
                    <td className="num p-2 text-end">{dt(q.resteDu)}</td>
                    <td className="num p-2 text-end">{dt(q.commission?.nette)}<div className="text-xs text-attenue">RAS {dt(q.commission?.ras)}</div></td>
                    <td className="p-2">{q.dossierArt11 ? <Link href={`/art11/${q.dossierArt11.id}`}><Pastille ton={ETATS_ART11[q.dossierArt11.etat].ton}>{ETATS_ART11[q.dossierArt11.etat].libelle}</Pastille></Link> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {p.quittances.filter((q: any) => q.resteDu > 0 && q.statut !== 'ANNULEE').map((q: any) => (
            <div key={q.id} className="rounded-md bg-fond p-3"><div className="etiquette mb-2">Encaisser la quittance {q.numero}</div><FormEncaissement quittanceId={q.id} reste={q.resteDu} /></div>
          ))}
          {p.statut !== 'RESILIEE' && (
            <details className="rounded-md bg-fond p-3"><summary className="cursor-pointer text-sm font-semibold text-accent">Émettre une quittance</summary>
              <div className="pt-3"><FormQuittance police={p} clientId={c.id} /></div></details>
          )}
        </section>
      ))}
      {c.polices.length === 0 && <p className="carte p-4 text-attenue">Aucune police pour ce client.</p>}
    </div>
  );
}
