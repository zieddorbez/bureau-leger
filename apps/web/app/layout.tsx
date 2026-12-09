import './globals.css';
import type { Metadata } from 'next';
import Link from 'next/link';
import { langue, textes } from '@/lib/i18n';
import { appel, jetonSession } from '@/lib/api';
import { choisirLangue } from './actions';
import { seDeconnecter } from './actions-auth';

export const metadata: Metadata = { title: 'Bureau Léger', description: "Gestion de cabinet d'agent général d'assurance" };

export default async function Racine({ children }: { children: React.ReactNode }) {
  const l = await langue();
  const t = await textes();
  // Le cadre ne redirige jamais : une session expirée est gérée par la page elle-même.
  const moi = (await jetonSession()) ? await appel('/auth/moi', { redirection: false }).catch(() => undefined) : undefined;
  const connecte = !!moi && !moi.doitChangerMotDePasse;
  return (
    <html lang={l} dir={l === 'ar' ? 'rtl' : 'ltr'}>
      <head>
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Sans+Arabic:wght@400;600&family=IBM+Plex+Mono:wght@500&display=swap" />
      </head>
      <body className="min-h-screen">
        <div className="grid min-h-screen md:grid-cols-[220px_1fr]">
          <nav className="flex gap-1 overflow-x-auto border-b border-trait bg-surface p-3 md:flex-col md:border-b-0 md:border-e md:p-4">
            <div className="px-2 pb-3 text-lg font-bold">{t.marque}</div>
            {connecte && moi.agence?.statut === 'EN_CONFIGURATION' && (
              <Link className="rounded bg-accent-doux px-2 py-2 font-semibold text-accent" href="/configuration">{t.nav.demarrage}</Link>
            )}
            {connecte && moi.agence?.statut !== 'EN_CONFIGURATION' && (
              <>
                <Link className="rounded px-2 py-2 text-attenue hover:bg-accent-doux hover:text-accent" href="/">{t.nav.jour}</Link>
                <Link className="rounded px-2 py-2 text-attenue hover:bg-accent-doux hover:text-accent" href="/clients">{t.nav.clients}</Link>
                <Link className="rounded px-2 py-2 text-attenue hover:bg-accent-doux hover:text-accent" href="/art11">{t.nav.art11}</Link>
                <Link className="rounded px-2 py-2 text-attenue hover:bg-accent-doux hover:text-accent" href="/sinistres">{t.nav.sinistres}</Link>
                <Link className="rounded px-2 py-2 text-attenue hover:bg-accent-doux hover:text-accent" href="/reclamations">{t.nav.reclamations}</Link>
                <Link className="rounded px-2 py-2 text-attenue hover:bg-accent-doux hover:text-accent" href="/commissions">{t.nav.commissions}</Link>
                <Link className="rounded px-2 py-2 text-attenue hover:bg-accent-doux hover:text-accent" href="/bordereaux">{t.nav.bordereaux}</Link>
                <Link className="rounded px-2 py-2 text-attenue hover:bg-accent-doux hover:text-accent" href="/tresorerie">{t.nav.tresorerie}</Link>
                <Link className="rounded px-2 py-2 text-attenue hover:bg-accent-doux hover:text-accent" href="/banque">{t.nav.banque}</Link>
                <Link className="rounded px-2 py-2 text-attenue hover:bg-accent-doux hover:text-accent" href="/comptabilite">{t.nav.comptabilite}</Link>
                <Link className="rounded px-2 py-2 text-attenue hover:bg-accent-doux hover:text-accent" href="/messages">{t.nav.messages}</Link>
                {moi.role === 'AGENT_TITULAIRE' && <Link className="rounded px-2 py-2 text-attenue hover:bg-accent-doux hover:text-accent" href="/equipe">{t.nav.equipe}</Link>}
                <Link className="rounded px-2 py-2 text-attenue hover:bg-accent-doux hover:text-accent" href="/configuration">{t.nav.parametres}</Link>
              </>
            )}
            <div className="flex gap-2 px-2 pt-4 md:mt-auto">
              <form action={choisirLangue}><input type="hidden" name="langue" value="fr" /><button className={l === 'fr' ? 'btn' : 'btn-ghost'}>FR</button></form>
              <form action={choisirLangue}><input type="hidden" name="langue" value="ar" /><button className={l === 'ar' ? 'btn' : 'btn-ghost'}>عربي</button></form>
            </div>
            {moi && (
              <div className="flex flex-col gap-1 px-2 pt-2 text-xs text-attenue">
                <Link className="underline" href="/compte">{moi.nom} · {t.nav.compte}</Link>
                <form action={seDeconnecter}><button className="underline">{t.deconnexion}</button></form>
              </div>
            )}
          </nav>
          <main className="min-w-0 px-4 py-5 md:px-8">{children}</main>
        </div>
      </body>
    </html>
  );
}
