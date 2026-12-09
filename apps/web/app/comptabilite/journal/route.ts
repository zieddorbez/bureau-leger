import { API, entetesAuth, jetonSession } from '@/lib/api';

/** Téléchargement du journal du mois (CSV) via le serveur web : la session reste dans le cookie httpOnly. */
export async function GET(req: Request) {
  const mois = new URL(req.url).searchParams.get('mois') ?? '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mois)) return new Response('Mois invalide', { status: 400 });
  const r = await fetch(`${API}/comptabilite/journal.csv?mois=${mois}`, { headers: entetesAuth(await jetonSession()), cache: 'no-store' });
  if (!r.ok) return new Response(await r.text(), { status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'text/plain' } });
  return new Response(await r.arrayBuffer(), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="journal-banque-${mois}.csv"` },
  });
}
