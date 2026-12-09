import { appel } from '@/lib/api';
import { seDeconnecter, revoquerSession } from '../actions-auth';
import { FormMotDePasse } from '../formulaires-auth';

const ROLES: Record<string, string> = { AGENT_TITULAIRE: 'Agent titulaire', ASSISTANT_POLYVALENT: 'Assistant polyvalent', COMPTABLE_LECTURE: 'Comptable (lecture seule)' };
const heure = (d: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Tunis', dateStyle: 'short', timeStyle: 'short' }).format(new Date(d));
const appareil = (ua?: string | null) => {
  if (!ua) return 'Appareil inconnu';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Autre';
  const nav = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Navigateur';
  return `${nav} sur ${os}`;
};

export default async function Compte({ searchParams }: { searchParams: Promise<{ changer?: string; codes?: string }> }) {
  const { changer, codes } = await searchParams;
  const [moi, sessions] = await Promise.all([appel('/auth/moi'), appel<any[]>('/auth/sessions')]);
  const imposer = changer === '1' || moi.doitChangerMotDePasse;
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Mon compte</h1>
        <p className="text-sm text-attenue">{moi.nom} · {moi.email} · {ROLES[moi.role] ?? moi.role} · {moi.agence.raisonSociale}</p>
      </div>

      {imposer && moi.doitChangerMotDePasse && <p role="alert" className="rounded-md border border-alerte bg-alerte-doux px-3 py-2 text-sm text-alerte">Votre mot de passe est provisoire. Choisissez votre mot de passe personnel pour accéder au cabinet.</p>}
      {(codes === '1' || moi.codesSecoursRestants <= 2) && <p role="alert" className="rounded-md border border-alerte bg-alerte-doux px-3 py-2 text-sm text-alerte">Il vous reste {moi.codesSecoursRestants} code{moi.codesSecoursRestants > 1 ? 's' : ''} de secours. Demandez à l’agent titulaire de réinitialiser votre accès pour en obtenir de nouveaux.</p>}

      <section className="carte space-y-3 p-4">
        <h2 className="font-semibold">Mot de passe</h2>
        <FormMotDePasse />
      </section>

      <section className="carte space-y-3 p-4">
        <h2 className="font-semibold">Sessions ouvertes</h2>
        <p className="text-sm text-attenue">Une session se ferme après 2 heures sans activité et au plus tard 12 heures après la connexion. Fermez celles que vous ne reconnaissez pas.</p>
        <ul className="space-y-2">
          {sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-trait pt-2 text-sm first:border-t-0 first:pt-0">
              <div><div className="font-medium">{appareil(s.userAgent)}{s.courante && <span className="ms-2 text-xs text-ok">(cette session)</span>}</div><div className="text-xs text-attenue">Ouverte le {heure(s.creeLe)} · dernière activité {heure(s.derniereActivite)}{s.ip ? ` · ${s.ip}` : ''}</div></div>
              {!s.courante && <form action={revoquerSession}><input type="hidden" name="id" value={s.id} /><button className="btn-ghost text-sm">Fermer</button></form>}
            </li>
          ))}
        </ul>
      </section>

      <form action={seDeconnecter}><button className="btn-ghost">Se déconnecter</button></form>
    </div>
  );
}
