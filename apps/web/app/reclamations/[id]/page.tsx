import Link from 'next/link';
import { appel } from '@/lib/api';
import { CANAUX, CATEGORIES_RECLAMATION, date, ISSUES, STATUTS_RECLAMATION } from '@/lib/format';
import { Pastille } from '@/lib/ui';
import { ActionsReclamation } from '../../formulaires';

export default async function Reclamation({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await appel(`/reclamations/${id}`);
  const st = STATUTS_RECLAMATION[r.statut] ?? { libelle: r.statut, ton: 'neutre' as const };
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <Link href="/reclamations" className="text-sm text-accent">← Registre</Link>
        <h1 className="text-2xl font-bold"><span className="num">{r.numeroRegistre}</span> <Pastille ton={st.ton}>{st.libelle}</Pastille></h1>
        <p className="text-sm text-attenue"><Link className="text-accent" href={`/clients/${r.client.id}`}>{r.client.libelle}</Link> · reçue le {date(r.dateReception)} ({CANAUX[r.canal] ?? r.canal}) · {CATEGORIES_RECLAMATION[r.categorie] ?? r.categorie}{r.client.langueCourrier === 'AR' ? ' · courriers en arabe' : ''}</p>
      </div>

      <div className="carte p-4"><div className="text-sm text-attenue">Objet</div><p>{r.objet}</p>{r.sinistreId && <Link className="text-sm text-accent" href={`/sinistres/${r.sinistreId}`}>Dossier sinistre lié</Link>}</div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="carte p-4">
          <div className="text-sm text-attenue">Accusé de réception</div>
          {r.dateAccuse ? <div>Envoyé le {date(r.dateAccuse)}{r.accuseDocumentId && <> · <a className="text-accent" href={`/documents/${r.accuseDocumentId}`} target="_blank">courrier</a></>}</div> : <div>À envoyer avant le <strong>{date(r.dateLimiteAccuse)}</strong></div>}
        </div>
        <div className="carte p-4">
          <div className="text-sm text-attenue">Réponse motivée</div>
          {r.dateReponse ? <div>Envoyée le {date(r.dateReponse)} · {ISSUES[r.issue] ?? r.issue}{r.reponseDocumentId && <> · <a className="text-accent" href={`/documents/${r.reponseDocumentId}`} target="_blank">courrier</a></>}</div> : <div>À envoyer avant le <strong>{date(r.dateLimiteReponse)}</strong></div>}
        </div>
      </div>

      {r.reponseMotivee && <div className="carte p-4"><div className="text-sm text-attenue">Texte de la réponse</div><p className="whitespace-pre-line text-sm">{r.reponseMotivee}</p></div>}

      {r.statut !== 'CLOTUREE' && <section className="carte p-4"><ActionsReclamation id={r.id} statut={r.statut} /></section>}
    </div>
  );
}
