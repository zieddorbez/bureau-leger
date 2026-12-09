import Link from 'next/link';
import { appel } from '@/lib/api';
import { date, dt, ETATS_ART11 } from '@/lib/format';
import { Pastille } from '@/lib/ui';
import { ActionsArt11, FormEncaissement } from '../../formulaires';

const EVTS: Record<string, string> = { TICK: 'Contrôle quotidien', LRAR_ENVOYEE: 'Mise en demeure envoyée (LRAR)', AR_RECU: 'Accusé de réception archivé', PAIEMENT: 'Paiement', REJET_EFFET: 'Effet rejeté', RESILIATION_NOTIFIEE: 'Résiliation', MISE_EN_RECOUVREMENT: 'Recouvrement forcé' };

export default async function DossierArt11({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const x = await appel(`/art11/dossiers/${id}`);
  const e = ETATS_ART11[x.etat];
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="space-y-1">
        <Link href="/art11" className="text-sm text-accent">← Article 11</Link>
        <h1 className="text-2xl font-bold">{x.client.libelle} · police {x.police.numero}</h1>
        <div className="flex flex-wrap items-center gap-2"><Pastille ton={e.ton}>{e.libelle}</Pastille>
          <span className="text-sm">Quittance {x.quittanceNumero} · échéance {date(x.dateEcheance)} · reste dû <b className="num">{dt(x.resteDu)}</b></span></div>
      </header>

      <section className="grid gap-3 sm:grid-cols-3">
        <div className="carte p-3"><div className="etiquette">LRAR envoyée le</div><div className="mt-1 font-semibold">{x.lrar ? date(x.lrar.dateEnvoi) : '—'}</div><div className="num text-xs text-attenue">{x.lrar?.numeroEnvoi}</div></div>
        <div className="carte p-3"><div className="etiquette">Dernier jour couvert (J+20)</div><div className="mt-1 font-semibold">{date(x.dateFinDelaiSuspension)}</div></div>
        <div className="carte p-3"><div className="etiquette">Suspension effective (J+21)</div><div className={`mt-1 font-semibold ${x.joursAvantSuspension != null && x.joursAvantSuspension <= 1 ? 'text-crit' : ''}`}>{date(x.dateEffetSuspension)}{x.joursAvantSuspension != null && ` · dans ${x.joursAvantSuspension} j`}</div></div>
      </section>

      <section className="carte space-y-3 p-4">
        <h2 className="font-semibold">Actions</h2>
        <p className="text-sm text-attenue">Adresse de la mise en demeure (dernier domicile connu) : {x.client.adresse.ligne1}, {x.client.adresse.codePostal} {x.client.adresse.ville}</p>
        <ActionsArt11 id={x.id} etat={x.etat} lettreId={x.lettreGenereeId} />
        {x.resteDu > 0 && !['RESILIE'].includes(x.etat) && <div className="border-t border-trait pt-3"><div className="etiquette mb-2">Encaisser</div><FormEncaissement quittanceId={x.quittanceId} reste={x.resteDu} /></div>}
      </section>

      <section className="carte p-4">
        <h2 className="mb-2 font-semibold">Journal des transitions (inaltérable)</h2>
        <ol className="space-y-1 text-sm">
          {x.evenements.map((ev: any) => (
            <li key={ev.id} className="flex flex-wrap gap-2 border-t border-trait pt-1 first:border-t-0">
              <span className="num text-attenue">{new Date(ev.horodatage).toLocaleString('fr-TN', { timeZone: 'Africa/Tunis' })}</span>
              <span>{EVTS[ev.type] ?? ev.type}{ev.type === 'TICK' && ` du ${date(ev.payload.aujourdhui)}`}{ev.type === 'PAIEMENT' && ` de ${dt(ev.payload.montant)}`}</span>
              <span className="text-attenue">{ETATS_ART11[ev.etatAvant].libelle} → <b>{ETATS_ART11[ev.etatApres].libelle}</b></span>
              <span className="text-attenue">{ev.auteurId ? '(utilisateur)' : '(automate)'}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
