'use client';

import { useActionState, useState } from 'react';
import { formatTND } from '@bureau/core';
import { LIBELLES_CATEGORIES } from '@/lib/format';
import { agirLigne, cloturerMois, importerReleve, relancerRapprochement } from './actions';
import type { Etat } from '../actions';

function Message({ e }: { e: Etat }) {
  if (e.erreur) return <p role="alert" className="rounded-md border border-crit bg-crit-doux px-3 py-2 text-sm text-crit">{e.erreur}</p>;
  if (e.info) return <p role="status" className="rounded-md border border-ok bg-ok-doux px-3 py-2 text-sm text-ok">{e.info}</p>;
  return null;
}

type Compte = { id: string; nature: 'TIERS' | 'PROPRE'; libelle: string };

export function FormImportReleve({ comptes }: { comptes: Compte[] }) {
  const [e, action, enCours] = useActionState(importerReleve, {});
  const [soldes, setSoldes] = useState(false);
  return (
    <form action={action} className="carte grid gap-3 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <label className="text-sm">Compte<select name="compteId" required className="champ">{comptes.map((c) => <option key={c.id} value={c.id}>{c.libelle}</option>)}</select></label>
      <label className="text-sm">Relevé CSV exporté depuis la banque en ligne<input name="fichier" type="file" accept=".csv,text/csv,text/plain" required className="champ" /></label>
      <button className="btn" disabled={enCours}>{enCours ? 'Rapprochement…' : 'Importer et rapprocher'}</button>
      {soldes ? (
        <div className="grid gap-3 sm:col-span-3 sm:grid-cols-2">
          <label className="text-sm">Solde de début imprimé sur le relevé (DT)<input name="soldeDebut" className="champ num" placeholder="10 000,000" /></label>
          <label className="text-sm">Solde de fin (DT)<input name="soldeFin" className="champ num" placeholder="8 668,000" /></label>
        </div>
      ) : (
        <button type="button" className="text-start text-xs text-attenue underline sm:col-span-3" onClick={() => setSoldes(true)}>Le fichier n’a pas de colonne Solde ? Saisir les soldes du relevé</button>
      )}
      <div className="sm:col-span-3"><Message e={e} /></div>
    </form>
  );
}

function Bouton({ ligneId, action, libelle, classe = 'btn-ghost text-sm', extra }: { ligneId: string; action: string; libelle: string; classe?: string; extra?: React.ReactNode }) {
  const [e, agir, enCours] = useActionState(agirLigne, {});
  return (
    <form action={agir} className="inline-flex flex-wrap items-center gap-2">
      <input type="hidden" name="ligneId" value={ligneId} /><input type="hidden" name="action" value={action} />
      {extra}
      <button className={classe} disabled={enCours}>{libelle}</button>
      {e.erreur && <Message e={e} />}
    </form>
  );
}

const CHARGES = ['FRAIS_BANCAIRES', 'AUTRE_CHARGE', 'LOYER', 'SALAIRES', 'CNSS', 'IMPOTS', 'ABONNEMENTS', 'FOURNITURES'];
const PRODUITS = ['COMMISSION_NETTE', 'AUTRE_PRODUIT'];

type Ecriture = { id: string; date: string; sens: string; categorie: string; piece: string | null; montant: number };

/** Actions d'une ligne de relevé selon son statut. */
export function ActionsLigne({ ligne, compte, libres, lecture }: {
  ligne: { id: string; statut: string; sens: string; montant: number; suggestion?: { categorie?: string; message: string } };
  compte: 'TIERS' | 'PROPRE'; libres: Ecriture[]; lecture: boolean;
}) {
  const [pointage, setPointage] = useState(false);
  if (lecture) return null;
  if (ligne.statut === 'RAPPROCHEE') return <Bouton ligneId={ligne.id} action="depointer" libelle="Dépointer" classe="text-xs text-attenue underline" />;
  if (ligne.statut === 'A_CONFIRMER') {
    return (
      <div className="flex flex-wrap gap-2">
        <Bouton ligneId={ligne.id} action="confirmer" libelle="Confirmer" classe="btn text-sm" />
        <Bouton ligneId={ligne.id} action="depointer" libelle="Ce n’est pas ça" />
      </div>
    );
  }
  const candidates = libres.filter((e) => e.sens === ligne.sens);
  const categories = compte === 'TIERS' ? (ligne.sens === 'DEBIT' ? ['FRAIS_BANCAIRES'] : []) : ligne.sens === 'DEBIT' ? CHARGES : PRODUITS;
  const proposee = ligne.suggestion?.categorie && categories.includes(ligne.suggestion.categorie) ? ligne.suggestion.categorie : categories[0];
  return (
    <div className="space-y-2">
      {ligne.suggestion && <p className="text-xs text-attenue">{ligne.suggestion.message}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {categories.length > 0 && (
          <Bouton ligneId={ligne.id} action="ecriture" libelle="Enregistrer l’écriture"
            extra={<select name="categorie" defaultValue={proposee} className="champ !mt-0 w-auto py-1 text-sm">{categories.map((c) => <option key={c} value={c}>{LIBELLES_CATEGORIES[c]}</option>)}</select>} />
        )}
        {candidates.length > 0 && <button type="button" className="btn-ghost text-sm" onClick={() => setPointage(!pointage)}>Pointer à la main…</button>}
      </div>
      {pointage && <FormPointage ligne={ligne} candidates={candidates} />}
    </div>
  );
}

function FormPointage({ ligne, candidates }: { ligne: { id: string; montant: number }; candidates: Ecriture[] }) {
  const [e, agir, enCours] = useActionState(agirLigne, {});
  const [coches, setCoches] = useState<string[]>([]);
  const total = candidates.filter((x) => coches.includes(x.id)).reduce((s, x) => s + x.montant, 0);
  return (
    <form action={agir} className="space-y-1 rounded-md border border-trait p-2">
      <input type="hidden" name="ligneId" value={ligne.id} /><input type="hidden" name="action" value="pointer" />
      <div className="max-h-48 overflow-y-auto">
        {candidates.map((x) => (
          <label key={x.id} className="flex items-center gap-2 py-0.5 text-sm">
            <input type="checkbox" name="ecritureId" value={x.id} checked={coches.includes(x.id)} onChange={(ev) => setCoches(ev.target.checked ? [...coches, x.id] : coches.filter((c) => c !== x.id))} />
            <span className="text-attenue">{x.date.split('-').reverse().join('/')}</span>
            <span className="min-w-0 flex-1 truncate">{x.piece ?? LIBELLES_CATEGORIES[x.categorie] ?? x.categorie}</span>
            <span className="num">{formatTND(x.montant)}</span>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-trait pt-2 text-sm">
        <span>Total coché <span className={`num font-semibold ${total === ligne.montant ? 'text-ok' : ''}`}>{formatTND(total)}</span> / <span className="num">{formatTND(ligne.montant)}</span></span>
        <button className="btn text-sm" disabled={enCours || total !== ligne.montant}>Pointer</button>
      </div>
      <Message e={e} />
    </form>
  );
}

export function BoutonRapprocher({ id }: { id: string }) {
  const [e, action, enCours] = useActionState(relancerRapprochement, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <button className="btn-ghost text-sm" disabled={enCours}>Relancer le rapprochement automatique</button>
      <Message e={e} />
    </form>
  );
}

export function BoutonCloturer({ mois, libelle, possible }: { mois: string; libelle: string; possible: boolean }) {
  const [e, action, enCours] = useActionState(cloturerMois, {});
  const [confirme, setConfirme] = useState(false);
  return (
    <div className="space-y-2">
      {!confirme
        ? <button type="button" className="btn" disabled={!possible} onClick={() => setConfirme(true)}>Clôturer {libelle}</button>
        : (
          <form action={action} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="mois" value={mois} />
            <span className="text-sm">Après clôture, plus aucune écriture de ce mois ne pourra être ajoutée ni modifiée.</span>
            <button className="btn" disabled={enCours}>Confirmer la clôture</button>
            <button type="button" className="btn-ghost" onClick={() => setConfirme(false)}>Annuler</button>
          </form>
        )}
      <Message e={e} />
    </div>
  );
}
