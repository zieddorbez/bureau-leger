import { API, entetesAuth, jetonSession } from '@/lib/api';

/** Export CSV du registre des réclamations (proxy authentifié par le cookie). */
export async function GET(req: Request) {
  const annee = new URL(req.url).searchParams.get('annee') ?? '';
  const jeton = await jetonSession();
  const r = await fetch(`${API}/reclamations/registre.csv?annee=${encodeURIComponent(annee)}`, { headers: entetesAuth(jeton), cache: 'no-store' });
  return new Response(await r.arrayBuffer(), {
    status: r.status,
    headers: { 'content-type': r.headers.get('content-type') ?? 'text/csv', 'content-disposition': `attachment; filename="registre-reclamations-${annee}.csv"` },
  });
}
