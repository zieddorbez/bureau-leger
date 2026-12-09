import { appel } from '@/lib/api';
import { Pastille } from '@/lib/ui';
import { ActionsMembre, FormMembre } from '../formulaires-auth';

const ROLES: Record<string, string> = { AGENT_TITULAIRE: 'Agent titulaire', ASSISTANT_POLYVALENT: 'Assistant polyvalent', COMPTABLE_LECTURE: 'Comptable (lecture seule)' };
const heure = (d?: string | null) => (d ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Tunis', dateStyle: 'short', timeStyle: 'short' }).format(new Date(d)) : 'jamais');

export default async function Equipe() {
  const moi = await appel('/auth/moi');
  if (moi.role !== 'AGENT_TITULAIRE') {
    return <div className="mx-auto max-w-5xl"><h1 className="text-2xl font-bold">Équipe du cabinet</h1><p className="mt-2 text-sm text-attenue">Réservé à l’agent titulaire.</p></div>;
  }
  const membres = await appel<any[]>('/equipe');
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Équipe du cabinet</h1>
        <p className="text-sm text-attenue">Chaque personne a son propre accès, protégé par un code à 6 chiffres. Ne partagez jamais un compte : le journal d’audit enregistre qui fait quoi.</p>
      </div>
      <div className="carte divide-y divide-trait">
        {membres.map((m) => (
          <div key={m.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
            <div>
              <div className="font-semibold">{m.nom} {m.moi && <span className="text-xs font-normal text-attenue">(vous)</span>}</div>
              <div className="text-sm text-attenue">{m.email} · {ROLES[m.role] ?? m.role}</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {!m.actif && <Pastille ton="crit">Accès coupé</Pastille>}
                {m.actif && !m.totpActif && <Pastille ton="alerte">Code à 6 chiffres non activé</Pastille>}
                {m.actif && m.doitChangerMotDePasse && <Pastille ton="alerte">Mot de passe provisoire</Pastille>}
                {m.verrouille && <Pastille ton="crit">Verrouillé (trop d’essais)</Pastille>}
                <span className="text-xs text-attenue">Dernière connexion : {heure(m.derniereConnexion)}</span>
              </div>
            </div>
            {!m.moi && <ActionsMembre id={m.id} actif={m.actif} />}
          </div>
        ))}
      </div>
      <section className="space-y-2">
        <h2 className="font-semibold">Ajouter un membre</h2>
        <FormMembre />
      </section>
    </div>
  );
}
