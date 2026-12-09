import { NextResponse, type NextRequest } from 'next/server';

const PUBLIQUES = ['/connexion', '/suivi/', '/inscription', '/mot-de-passe-oublie', '/reinitialiser'];

export function middleware(req: NextRequest) {
  const p = req.nextUrl.pathname;
  if (!req.cookies.get('session') && !PUBLIQUES.some((x) => p.startsWith(x))) {
    return NextResponse.redirect(new URL('/connexion', req.url));
  }
  const res = NextResponse.next();
  // En-têtes de sécurité de base (l'API n'est jamais exposée directement au navigateur).
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('X-Content-Type-Options', 'nosniff');
  // Pages portant un jeton dans l'adresse : jamais transmis en Referer.
  res.headers.set('Referrer-Policy', ['/suivi/', '/inscription', '/reinitialiser'].some((x) => p.startsWith(x)) ? 'no-referrer' : 'same-origin');
  return res;
}

export const config = { matcher: ['/((?!_next|favicon.ico).*)'] };
