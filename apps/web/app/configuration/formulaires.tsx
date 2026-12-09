'use client';

import { useActionState, useState } from 'react';
import { BRANCHES } from '@/lib/format';
import { ajouterMandat, enregistrerBareme, enregistrerCompte, enregistrerProfil, terminerDemarrage } from './actions';
import type { Etat } from '../actions';

function Message({ e }: { e: Etat }) {
  if (e.erreur) return <p role="alert" className="rounded-md border border-crit bg-crit-doux px-3 py-2 text-sm text-crit">{e.erreur}</p>;
  if (e.info) return <p role="status" className="rounded-md border border-ok bg-ok-doux px-3 py-2 text-sm text-ok">{e.info}</p>;
  return null;
}
const pct = (bps: number) => String(bps / 100).replace('.', ',');

export function FormProfil({ p, lecture }: { p: any; lecture: boolean }) {
  const [e, action, enCours] = useActionState(enregistrerProfil, {});
  // Liste contrôlée : React réinitialise le formulaire après l'envoi, une liste non contrôlée reviendrait à « Choisir… ».
  const [regime, setRegime] = useState(p.regimeFiscal === 'A_CONFIRMER' ? '' : p.regimeFiscal);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <fieldset disabled={lecture} className="contents">
        <label className="text-sm sm:col-span-2">Raison sociale<input name="raisonSociale" required defaultValue={p.raisonSociale} className="champ" /></label>
        <div className="text-sm text-attenue sm:col-span-2">Matricule fiscal <span className="num">{p.matriculeFiscal}</span> · registre CGA <span className="num">{p.numeroRegistreCGA}</span> (non modifiables)</div>
        <label className="text-sm sm:col-span-2">Adresse<input name="ligne1" required defaultValue={p.adresse?.ligne1} className="champ" /></label>
        <label className="text-sm">Code postal<input name="codePostal" required pattern="\d{4}" defaultValue={p.adresse?.codePostal} className="champ num" /></label>
        <label className="text-sm">Ville<input name="ville" required defaultValue={p.adresse?.ville} className="champ" /></label>
        <label className="text-sm">Téléphone<input name="telephone" required defaultValue={p.telephone ?? ''} className="champ num" /></label>
        <label className="text-sm">E-mail du cabinet<input name="emailContact" type="email" defaultValue={p.emailContact ?? ''} className="champ" /></label>
        <label className="text-sm">Régime fiscal
          <select name="regimeFiscal" value={regime} onChange={(ev) => setRegime(ev.target.value)} required className="champ">
            <option value="" disabled>Choisir…</option><option value="REEL">Régime réel</option><option value="FORFAITAIRE">Régime forfaitaire</option>
          </select>
        </label>
        <label className="text-sm">Retenue à la source sur commissions (%)<input name="tauxRas" required defaultValue={pct(p.tauxRasBps)} className="champ num" /></label>
        <p className="text-xs text-attenue sm:col-span-2">Le taux de retenue dépend de votre situation fiscale : faites-le confirmer par votre expert-comptable (15 % par défaut, valeur non vérifiée).</p>
        {!lecture && <div className="sm:col-span-2"><button className="btn" disabled={enCours}>Enregistrer le profil</button></div>}
      </fieldset>
      <div className="sm:col-span-2"><Message e={e} /></div>
    </form>
  );
}

export function FormMandat({ compagnies, dejaPrises }: { compagnies: { id: string; nom: string }[]; dejaPrises: string[] }) {
  const [e, action, enCours] = useActionState(ajouterMandat, {});
  const [choix, setChoix] = useState('');
  const libres = compagnies.filter((c) => !dejaPrises.includes(c.id));
  return (
    <form action={action} className="grid gap-3 rounded-md border border-trait p-3 sm:grid-cols-2">
      <label className="text-sm">Compagnie
        <select name="compagnieId" required value={choix} onChange={(ev) => setChoix(ev.target.value)} className="champ">
          <option value="" disabled>Choisir…</option>
          {libres.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
          <option value="AUTRE">Autre compagnie…</option>
        </select>
      </label>
      {choix === 'AUTRE' && <label className="text-sm">Nom de la compagnie<input name="nouvelleCompagnie" required minLength={3} className="champ" /></label>}
      <label className="text-sm">N° du mandat<input name="numeroMandat" required className="champ num" /></label>
      <label className="text-sm">Date d’effet<input name="dateEffet" type="date" required className="champ" /></label>
      <label className="text-sm">Délai de reversement des primes (jours)<input name="delaiReversementJ" type="number" min={1} max={120} defaultValue={30} className="champ num" /></label>
      <label className="flex items-center gap-2 text-sm"><input name="compensationCommissions" type="checkbox" /> Commissions retenues sur les reversements</label>
      <label className="flex items-center gap-2 text-sm"><input name="accessoiresCommissionnes" type="checkbox" /> Accessoires commissionnés</label>
      <p className="text-xs text-attenue sm:col-span-2">Délai et compensation selon votre convention de mandat : en cas de doute, vérifiez-la avant de saisir.</p>
      <div className="sm:col-span-2"><button className="btn" disabled={enCours}>Ajouter le mandat</button></div>
      <div className="sm:col-span-2"><Message e={e} /></div>
    </form>
  );
}

export function FormBareme({ mandatId, bareme, dateEffet }: { mandatId: string; bareme: any[]; dateEffet: string }) {
  const [e, action, enCours] = useActionState(enregistrerBareme, {});
  const general = bareme.find((b) => !b.branche && !b.typeClient && !b.natureActe);
  const parBranche = bareme.filter((b) => b.branche && !b.typeClient && !b.natureActe);
  const [lignes, setLignes] = useState<{ branche: string; taux: string }[]>(parBranche.map((b) => ({ branche: b.branche, taux: pct(b.tauxBps) })));
  const autres = bareme.length - (general ? 1 : 0) - parBranche.length;
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="mandatId" value={mandatId} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col text-sm">Taux général (%)<input name="tauxGeneral" required defaultValue={general ? pct(general.tauxBps) : ''} placeholder="12" className="champ num !w-28" /></label>
        <label className="text-sm">Applicable à partir du<input name="dateEffet" type="date" required defaultValue={general?.dateEffet ?? dateEffet} className="champ" /></label>
      </div>
      {lignes.map((l, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <select name="branche" value={l.branche} onChange={(ev) => setLignes(lignes.map((x, j) => (j === i ? { ...x, branche: ev.target.value } : x)))} className="champ !mt-0 !w-auto max-w-[16rem]">
            <option value="">Branche…</option>
            {Object.entries(BRANCHES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input name="taux" value={l.taux} onChange={(ev) => setLignes(lignes.map((x, j) => (j === i ? { ...x, taux: ev.target.value } : x)))} placeholder="%" className="champ num !mt-0 !w-20" />
          <button type="button" className="text-xs text-attenue underline" onClick={() => setLignes(lignes.filter((_, j) => j !== i))}>retirer</button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-ghost text-sm" onClick={() => setLignes([...lignes, { branche: '', taux: '' }])}>+ Taux pour une branche</button>
        <button className="btn text-sm" disabled={enCours}>Enregistrer les taux</button>
      </div>
      {autres > 0 && <p className="text-xs text-alerte">{autres} taux particulier{autres > 1 ? 's' : ''} (type de client ou nature d’acte) seront remplacés par cette saisie.</p>}
      <Message e={e} />
    </form>
  );
}

export function FormCompte({ k, lecture }: { k: any; lecture: boolean }) {
  const [e, action, enCours] = useActionState(enregistrerCompte, {});
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <input type="hidden" name="id" value={k.id} />
      <fieldset disabled={lecture} className="contents">
        <label className="text-sm">Libellé<input name="libelle" required defaultValue={k.libelle} className="champ" /></label>
        <label className="text-sm">RIB (20 chiffres)<input name="rib" defaultValue={k.rib ?? ''} inputMode="numeric" className="champ num" placeholder="08 001 0001234567890 12" /></label>
        {!lecture && <button className="btn-ghost" disabled={enCours}>Enregistrer</button>}
      </fieldset>
      <div className="sm:col-span-3"><Message e={e} /></div>
    </form>
  );
}

export function BoutonTerminer({ pret }: { pret: boolean }) {
  const [e, action, enCours] = useActionState(terminerDemarrage, {});
  return (
    <form action={action} className="space-y-2">
      <button className="btn" disabled={!pret || enCours}>Terminer le démarrage</button>
      <Message e={e} />
    </form>
  );
}

