import { API, entetesAuth, jetonSession } from '@/lib/api';

/** Proxy vers l'API : le navigateur ne connaît jamais l'identifiant utilisateur, seul le cookie httpOnly. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const jeton = await jetonSession();
  const r = await fetch(`${API}/documents/${id}`, { headers: entetesAuth(jeton), cache: 'no-store' });
  return new Response(await r.arrayBuffer(), { status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream' } });
}
