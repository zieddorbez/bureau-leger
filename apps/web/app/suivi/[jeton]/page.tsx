import { appel, ErreurApi } from '@/lib/api';
import { date, ETAPES_SINISTRE, NATURES_SINISTRE, ORDRE_ETAPES } from '@/lib/format';
import { FormPiece } from '../../formulaires';

export const metadata = { robots: { index: false, follow: false } };

export default async function Suivi({ params }: { params: Promise<{ jeton: string }> }) {
  const { jeton } = await params;
  let s: any;
  try {
    s = await appel(`/public/suivi/${encodeURIComponent(jeton)}`, { anonyme: true });
  } catch (e) {
    const msg = e instanceof ErreurApi ? e.lisible : 'Service indisponible';
    return <div className="mx-auto max-w-md p-4"><h1 className="text-xl font-bold">Suivi de sinistre</h1><p className="mt-3 rounded-md border border-alerte bg-alerte-doux px-3 py-2 text-sm text-alerte">{msg}</p></div>;
  }
  const rang = ORDRE_ETAPES.indexOf(s.etape);
  const manquantes = s.pieces.filter((p: any) => p.obligatoire && !p.recue).length;
  return (
    <div className="mx-auto max-w-md space-y-4">
      <div>
        <div className="text-sm text-attenue">{s.agence.nom}</div>
        <h1 className="text-xl font-bold">Votre sinistre : {(NATURES_SINISTRE[s.nature] ?? s.nature).toLowerCase()} du {date(s.dateSurvenance)}</h1>
        <p className="text-sm text-attenue">Contrat {s.police} · {s.compagnie}</p>
      </div>
      <div className="carte p-4">
        <div className="text-sm text-attenue">Étape actuelle</div>
        <div className="text-lg font-semibold">{ETAPES_SINISTRE[s.etape]}</div>
        <div className="mt-2 h-2 rounded bg-accent-doux"><div className="h-2 rounded bg-accent" style={{ width: `${Math.round(((rang + 1) / ORDRE_ETAPES.length) * 100)}%` }} /></div>
      </div>
      <div className="carte space-y-3 p-4">
        <h2 className="font-semibold">Documents à fournir</h2>
        {manquantes === 0 ? <p className="text-sm text-ok">Nous avons reçu tous les documents obligatoires. Merci.</p> : <p className="text-sm">Il manque {manquantes} document{manquantes > 1 ? 's' : ''}. Vous pouvez les photographier directement.</p>}
        <ul className="space-y-3">
          {s.pieces.map((p: any) => (
            <li key={p.id} className="space-y-1 border-t border-trait pt-3 first:border-t-0 first:pt-0">
              <div className="font-medium">{p.recue ? '✓ ' : ''}{p.libelle}{!p.obligatoire && <span className="text-xs text-attenue"> (si disponible)</span>}</div>
              {p.recue ? <div className="text-xs text-ok">Reçu</div> : <FormPiece jeton={jeton} pieceId={p.id} />}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-xs text-attenue">Ce lien est personnel. Pour toute question, contactez votre agence.</p>
    </div>
  );
}
