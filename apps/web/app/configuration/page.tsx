import Link from 'next/link';
import { appel } from '@/lib/api';
import { BRANCHES, date } from '@/lib/format';
import { Pastille } from '@/lib/ui';
import { BoutonTerminer, FormBareme, FormCompte, FormMandat, FormProfil } from './formulaires';

const pct = (bps: number) => `${String(bps / 100).replace('.', ',')} %`;

function Section({ numero, titre, faite, obligatoire, children }: { numero: number; titre: string; faite: boolean; obligatoire: boolean; children: React.ReactNode }) {
  return (
    <section className="carte space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold ${faite ? 'bg-ok-doux text-ok' : 'bg-accent-doux text-accent'}`}>{faite ? '✓' : numero}</span>
        <h2 className="font-semibold">{titre}</h2>
        {!obligatoire && <span className="text-xs text-attenue">facultatif</span>}
      </div>
      {children}
    </section>
  );
}

export default async function Configuration() {
  const [e, compagnies, moi] = await Promise.all([appel('/configuration'), appel('/configuration/compagnies'), appel('/auth/moi')]);
  const lecture = moi.role !== 'AGENT_TITULAIRE';
  const etape = (code: string) => e.etapes.find((x: any) => x.code === code);
  const actifs = e.mandats.filter((m: any) => m.statut !== 'RESILIE');
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{e.statut === 'ACTIVE' ? 'Paramètres du cabinet' : 'Démarrage du cabinet'}</h1>
        <p className="text-sm text-attenue">
          {e.statut === 'ACTIVE'
            ? `Cabinet actif depuis le ${date(e.configureeLe)}. Les modifications de mandats et de taux s’appliquent aux prochaines quittances.`
            : 'Trois étapes obligatoires avant d’émettre la première quittance : le profil, vos mandats et leurs taux de commission.'}
        </p>
      </div>

      {e.statut !== 'ACTIVE' && (
        <ol className="carte grid gap-2 p-4 text-sm sm:grid-cols-5">
          {e.etapes.map((x: any) => (
            <li key={x.code} className="flex items-start gap-2">
              <Pastille ton={x.faite ? 'ok' : x.obligatoire ? 'alerte' : 'neutre'}>{x.faite ? 'Fait' : x.obligatoire ? 'À faire' : 'Facultatif'}</Pastille>
              <span>{x.titre}</span>
            </li>
          ))}
        </ol>
      )}

      <Section numero={1} titre="Profil du cabinet" faite={etape('PROFIL').faite} obligatoire>
        <FormProfil p={e.profil} lecture={lecture} />
      </Section>

      <Section numero={2} titre="Compagnies mandantes et taux de commission" faite={etape('MANDATS').faite && etape('BAREMES').faite} obligatoire>
        <p className="text-sm text-attenue">Un mandat d’agent général par compagnie (Art. 69-70 du Code des assurances). Les taux servent à calculer la commission de chaque quittance et à contrôler les bordereaux.</p>
        {e.mandats.map((m: any) => (
          <div key={m.id} className="space-y-2 border-t border-trait pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{m.compagnie}</span>
              <span className="text-sm text-attenue">mandat <span className="num">{m.numeroMandat}</span> depuis le {date(m.dateEffet)} · reversement sous {m.delaiReversementJ} j{m.compensationCommissions ? ' · commissions compensées' : ''}</span>
              {m.statut !== 'ACTIF' && <Pastille ton="neutre">{m.statut === 'RESILIE' ? 'Résilié' : 'Suspendu'}</Pastille>}
              {m.statut !== 'RESILIE' && m.bareme.length === 0 && <Pastille ton="alerte">Taux à saisir</Pastille>}
            </div>
            {lecture || m.statut === 'RESILIE'
              ? <p className="text-sm">{m.bareme.map((b: any) => `${b.branche ? BRANCHES[b.branche] ?? b.branche : 'Général'} ${pct(b.tauxBps)}`).join(' · ') || 'Aucun taux'}</p>
              : <FormBareme mandatId={m.id} bareme={m.bareme} dateEffet={m.dateEffet} />}
          </div>
        ))}
        {!lecture && (
          <details open={actifs.length === 0} className="border-t border-trait pt-3">
            <summary className="cursor-pointer text-sm font-semibold text-accent">Ajouter un mandat</summary>
            <div className="pt-3"><FormMandat compagnies={compagnies} dejaPrises={actifs.map((m: any) => m.compagnieId)} /></div>
          </details>
        )}
      </Section>

      <Section numero={3} titre="Comptes bancaires" faite={etape('COMPTES').faite} obligatoire={false}>
        <p className="text-sm text-attenue">Le compte tiers reçoit les primes, qui appartiennent aux compagnies jusqu’au reversement ; le compte propre reçoit les commissions et paie les charges du cabinet.</p>
        {e.comptes.map((k: any) => <div key={k.id} className="border-t border-trait pt-3"><FormCompte k={k} lecture={lecture} /></div>)}
      </Section>

      <Section numero={4} titre="Équipe" faite={etape('EQUIPE').faite} obligatoire={false}>
        <p className="text-sm">{etape('EQUIPE').detail}. {!lecture && <Link className="text-accent" href="/equipe">Gérer l’équipe →</Link>}</p>
      </Section>

      {e.statut !== 'ACTIVE' && !lecture && (
        <section className="carte space-y-2 p-4">
          <h2 className="font-semibold">Prêt à travailler ?</h2>
          {!e.pret && <p className="text-sm text-attenue">Restent à faire : {e.etapes.filter((x: any) => x.obligatoire && !x.faite).map((x: any) => x.titre.toLowerCase()).join(', ')}.</p>}
          <BoutonTerminer pret={e.pret} />
        </section>
      )}
    </div>
  );
}
