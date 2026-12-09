import Link from 'next/link';
import { appel } from '@/lib/api';
import { date, dt, ETAPES_SINISTRE, NATURES_SINISTRE, ORDRE_ETAPES } from '@/lib/format';
import { Pastille } from '@/lib/ui';
import { BoutonLienSuivi, FormEtape, FormPiece } from '../../formulaires';

function libelleEvenement(e: any, pieces: any[]): string {
  const p = e.payload ?? {};
  switch (e.type) {
    case 'CREATION': return `Déclaration enregistrée${p.alertes?.length ? ` · ${p.alertes.join(' · ')}` : ''}`;
    case 'ETAPE': return `${ETAPES_SINISTRE[p.de] ?? p.de} → ${ETAPES_SINISTRE[p.vers] ?? p.vers}${p.expertNom ? ` (expert : ${p.expertNom})` : ''}${p.motif ? ` · ${p.motif}` : ''}`;
    case 'PIECE': return `Pièce reçue : ${pieces.find((x) => x.code === p.code)?.libelle || p.code}${p.parClient ? ' (déposée par l’assuré)' : ''}`;
    case 'LIEN_SUIVI': return `Lien de suivi créé (valable jusqu’au ${date(p.expireLe)})`;
    default: return e.type;
  }
}

export default async function Sinistre({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await appel(`/sinistres/${id}`);
  const rang = ORDRE_ETAPES.indexOf(s.etape);
  const etapes = ORDRE_ETAPES.filter((e) => e !== 'RECOURS_IDA' || s.conventionIDA);
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <Link href="/sinistres" className="text-sm text-accent">← Sinistres</Link>
        <h1 className="text-2xl font-bold">{NATURES_SINISTRE[s.nature] ?? s.nature} du {date(s.dateSurvenance)}</h1>
        <p className="text-sm text-attenue"><Link className="text-accent" href={`/clients/${s.client.id}`}>{s.client.libelle}</Link> · {s.police.numero} · {s.police.compagnie.nom}{s.lieu ? ` · ${s.lieu}` : ''}{s.numeroCompagnie ? ` · n° compagnie ${s.numeroCompagnie}` : ''}</p>
      </div>

      {s.alerteCouverture && <p role="alert" className="rounded-md border border-crit bg-crit-doux px-3 py-2 text-sm text-crit"><strong>Couverture à vérifier :</strong> {s.alerteCouverture}</p>}
      {s.declarationHorsDelai && <p role="alert" className="rounded-md border border-alerte bg-alerte-doux px-3 py-2 text-sm text-alerte">Déclaration faite le {date(s.dateDeclaration)}, après la date limite du {date(s.dateLimiteDeclaration)}. La compagnie peut opposer la déchéance si le retard lui a causé un préjudice.</p>}

      <ol className="carte flex flex-wrap gap-2 p-4 text-sm">
        {etapes.map((e) => {
          const r = ORDRE_ETAPES.indexOf(e);
          return <li key={e} className={`rounded px-2 py-1 ${r < rang ? 'bg-ok-doux text-ok' : r === rang ? 'bg-accent text-white font-semibold' : 'text-attenue'}`}>{ETAPES_SINISTRE[e]}</li>;
        })}
      </ol>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="carte p-4"><div className="text-sm text-attenue">À cette étape depuis</div><div className="text-xl font-semibold">{s.relance ? `${s.relance.joursOuvrables} j ouvrables` : '—'}</div>{s.relance && <div className="text-xs">{s.relance.due ? <Pastille ton="crit">Relance due (seuil {s.relance.seuil} j)</Pastille> : <span className="text-attenue">Seuil de relance : {s.relance.seuil} j</span>}</div>}</div>
        <div className="carte p-4"><div className="text-sm text-attenue">Estimation</div><div className="num text-xl font-semibold">{dt(s.montantEstime)}</div></div>
        <div className="carte p-4"><div className="text-sm text-attenue">Indemnité</div><div className="num text-xl font-semibold">{dt(s.montantIndemnite)}</div>{s.expertNom && <div className="text-xs text-attenue">Expert : {s.expertNom}</div>}</div>
      </div>

      <section className="carte space-y-3 p-4">
        <h2 className="font-semibold">Pièces du dossier</h2>
        <ul className="space-y-3">
          {s.pieces.map((p: any) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-trait pt-3 first:border-t-0 first:pt-0">
              <div>
                <div className="font-medium">{p.libelle || p.code} {p.obligatoire ? '' : <span className="text-xs text-attenue">(facultative)</span>}</div>
                {p.documentId ? <div className="text-xs text-ok">Reçue le {date(p.deposeLe)}{p.deposeParClient ? ' par l’assuré' : ''} · <a className="text-accent" href={`/documents/${p.documentId}`} target="_blank">voir</a></div> : <div className="text-xs text-alerte">En attente</div>}
              </div>
              {!p.documentId && s.etape !== 'CLOTURE' && <FormPiece sinistreId={s.id} pieceId={p.id} />}
            </li>
          ))}
        </ul>
      </section>

      {s.etapesPossibles.length > 0 && (
        <section className="carte space-y-3 p-4">
          <h2 className="font-semibold">Faire avancer le dossier</h2>
          <FormEtape id={s.id} possibles={s.etapesPossibles} />
        </section>
      )}

      {s.etape !== 'CLOTURE' && (
        <section className="carte space-y-2 p-4">
          <h2 className="font-semibold">Suivi par l’assuré</h2>
          <p className="text-sm text-attenue">Un lien personnel lui permet de voir l’étape et d’envoyer les pièces depuis son téléphone, sans montant ni donnée personnelle. Créer un nouveau lien révoque le précédent.{s.liensSuivi.length > 0 && <> Lien actif jusqu’au {date(s.liensSuivi[0].expireLe)}.</>}</p>
          <BoutonLienSuivi id={s.id} />
        </section>
      )}

      <section className="carte p-4">
        <h2 className="font-semibold">Historique</h2>
        <ol className="mt-2 space-y-1 text-sm">
          {s.evenements.map((e: any) => <li key={e.id} className="flex gap-3"><span className="num shrink-0 text-attenue">{date(e.horodatage)}</span><span>{libelleEvenement(e, s.pieces)}</span></li>)}
        </ol>
      </section>
    </div>
  );
}
