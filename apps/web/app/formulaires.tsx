'use client';

import { useActionState, useState } from 'react';
import { formatTND } from '@bureau/core';
import { simuler, emettreQuittance, encaisser, genererLettre, enregistrerEnvoi, decisionArt11, creerClient, importerBordereau, reclamerEcarts, traiterEcart, enregistrerCertificat, preparerReversement, payerReversement, actionValeur, percevoirCommissions, saisirMouvement, ajouterCharge, declarerSinistre, deposerPiece, changerEtapeSinistre, creerLienSuivi, deposerPiecePublic, inscrireReclamation, traiterReclamation, type Etat } from './actions';

function Message({ e }: { e: Etat }) {
  if (e.erreur) return <p role="alert" className="rounded-md border border-crit bg-crit-doux px-3 py-2 text-sm text-crit">{e.erreur}</p>;
  if (e.info) return <p role="status" className="rounded-md border border-ok bg-ok-doux px-3 py-2 text-sm text-ok">{e.info}</p>;
  return null;
}

const aujourdhui = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' }).format(new Date());

export function FormClient() {
  const [e, action, enCours] = useActionState(creerClient, {});
  const [nat, setNat] = useState('TN');
  return (
    <form action={action} className="carte grid gap-3 p-4 sm:grid-cols-2">
      <label className="text-sm">Nom<input name="nom" required className="champ" /></label>
      <label className="text-sm">Prénom<input name="prenom" required className="champ" /></label>
      <label className="text-sm">Nom en arabe (facultatif)<input name="nomAr" dir="rtl" className="champ" /></label>
      <label className="text-sm">Date de naissance<input name="dateNaissance" type="date" required className="champ" /></label>
      <label className="text-sm">Nationalité
        <select name="nationalite" className="champ" value={nat} onChange={(x) => setNat(x.target.value)}><option value="TN">Tunisienne</option><option value="FR">Française</option><option value="DZ">Algérienne</option><option value="LY">Libyenne</option><option value="IT">Italienne</option></select>
      </label>
      {nat === 'TN'
        ? <label className="text-sm">N° CIN (8 chiffres)<input name="cin" inputMode="numeric" pattern="\d{8}" required className="champ num" /></label>
        : <label className="text-sm">N° de passeport<input name="passeport" required className="champ" /></label>}
      <label className="text-sm">Profession<input name="profession" required className="champ" /></label>
      <label className="text-sm">Téléphone<input name="telephone" inputMode="tel" required className="champ num" placeholder="98123456" /></label>
      <label className="text-sm sm:col-span-2">Adresse (dernier domicile connu)<input name="ligne1" required className="champ" /></label>
      <label className="text-sm">Code postal<input name="codePostal" inputMode="numeric" pattern="\d{4}" required className="champ num" /></label>
      <label className="text-sm">Ville<input name="ville" required className="champ" /></label>
      <label className="text-sm">E-mail (facultatif)<input name="email" type="email" className="champ" /></label>
      <label className="text-sm">Langue des courriers<select name="langueCourrier" className="champ"><option value="FR">Français</option><option value="AR">العربية</option></select></label>
      <div className="flex items-center gap-3 sm:col-span-2"><button className="btn" disabled={enCours}>Créer le client</button><Message e={e} /></div>
    </form>
  );
}

export function FormQuittance({ police, clientId }: { police: { id: string; numero: string; branche: string; dateEcheance: string }; clientId: string }) {
  const [sim, actSim] = useActionState(simuler, {});
  const [e, action, enCours] = useActionState(emettreQuittance, {});
  const s = sim.donnees;
  const ech = police.dateEcheance.slice(0, 10);
  return (
    <div className="grid gap-3 md:grid-cols-[1fr_260px]">
      <form action={action} onChange={(ev) => { const f = new FormData(ev.currentTarget); f.set('branche', police.branche); if (f.get('primeNette')) actSim(f); }} className="grid gap-2 sm:grid-cols-3">
        <input type="hidden" name="policeId" value={police.id} /><input type="hidden" name="clientId" value={clientId} />
        <label className="text-sm">N° quittance<input name="numero" required className="champ" defaultValue={`Q-${police.numero}-${ech.slice(0, 4)}`} /></label>
        <label className="text-sm">Nature<select name="natureActe" className="champ" defaultValue="RENOUVELLEMENT"><option>AFFAIRE_NOUVELLE</option><option>RENOUVELLEMENT</option><option>AVENANT</option><option>RISTOURNE</option><option>ANNULATION</option></select></label>
        <label className="text-sm">Échéance<input name="dateEcheance" type="date" required className="champ" defaultValue={ech} /></label>
        <label className="text-sm">Période du<input name="periodeDu" type="date" required className="champ" defaultValue={ech} /></label>
        <label className="text-sm">au<input name="periodeAu" type="date" required className="champ" /></label>
        <span />
        <label className="text-sm">Prime nette (DT)<input name="primeNette" required className="champ num" placeholder="450,000" /></label>
        <label className="text-sm">Accessoires (DT)<input name="accessoires" className="champ num" placeholder="15,000" /></label>
        <div className="flex items-end"><button className="btn w-full" disabled={enCours}>Émettre</button></div>
        <div className="sm:col-span-3"><Message e={e} /></div>
      </form>
      <div className="rounded-md border border-dashed border-trait p-3 text-sm">
        <div className="etiquette mb-1">Décomposition</div>
        {sim.erreur && <p className="text-crit">{sim.erreur}</p>}
        {s ? (
          <dl className="grid grid-cols-2 gap-y-1">
            <dt>Prime nette</dt><dd className="num text-end">{formatTND(s.primeNette)}</dd>
            <dt>Accessoires</dt><dd className="num text-end">{formatTND(s.accessoires)}</dd>
            <dt>TUA {s.tauxTUA / 100} %{!s.tuaVerifiee && ' *'}</dt><dd className="num text-end">{formatTND(s.tua)}</dd>
            {s.contributions.map((c: any) => <div key={c.code} className="contents"><dt>{c.code}</dt><dd className="num text-end">{formatTND(c.montant)}</dd></div>)}
            <dt>Timbre</dt><dd className="num text-end">{formatTND(s.timbre)}</dd>
            <dt className="font-semibold">Prime TTC</dt><dd className="num text-end font-semibold">{formatTND(s.primeTTC)}</dd>
            <dt className="text-attenue">Assiette commission</dt><dd className="num text-end text-attenue">{formatTND(s.assietteCommission)}</dd>
          </dl>
        ) : <p className="text-attenue">Saisissez la prime nette pour voir le calcul.</p>}
        {s && !s.tuaVerifiee && <p className="mt-2 text-xs text-alerte">* Taux à confirmer par l'expert-comptable.</p>}
      </div>
    </div>
  );
}

export function FormEncaissement({ quittanceId, reste }: { quittanceId: string; reste: number }) {
  const [e, action, enCours] = useActionState(encaisser, {});
  const [mode, setMode] = useState('ESPECES');
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="quittanceId" value={quittanceId} />
      <label className="text-sm">Montant (DT)<input name="montant" required className="champ num w-32" defaultValue={(reste / 1000).toFixed(3).replace('.', ',')} /></label>
      <label className="text-sm">Mode<select name="mode" className="champ" value={mode} onChange={(x) => setMode(x.target.value)}>
        <option value="ESPECES">Espèces</option><option value="CHEQUE">Chèque</option><option value="TRAITE">Traite</option><option value="VIREMENT">Virement</option><option value="CARTE">Carte</option><option value="E_DINAR">e-Dinar</option></select></label>
      <label className="text-sm">Date<input name="date" type="date" required className="champ" defaultValue={aujourdhui()} /></label>
      {(mode === 'CHEQUE' || mode === 'TRAITE') && <>
        <label className="text-sm">N°<input name="vNumero" required className="champ w-28" /></label>
        <label className="text-sm">Banque<input name="vBanque" required className="champ w-32" /></label>
        <label className="text-sm">Tireur<input name="vTireur" required className="champ w-36" /></label>
        <label className="text-sm">Échéance<input name="vEcheance" type="date" className="champ" /></label>
      </>}
      <button className="btn" disabled={enCours}>Encaisser</button>
      <div className="basis-full"><Message e={e} /></div>
    </form>
  );
}

export function ActionsArt11({ id, etat, lettreId }: { id: string; etat: string; lettreId?: string | null }) {
  const [l, actLettre, c1] = useActionState(genererLettre, {});
  const [env, actEnvoi, c2] = useActionState(enregistrerEnvoi, {});
  const [dec, actDec, c3] = useActionState(decisionArt11, {});
  const doc = l.donnees?.documentId ?? lettreId;
  return (
    <div className="space-y-4">
      {(etat === 'IMPAYE_CONSTATE' || etat === 'ECHUE_NON_PAYEE') && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <form action={actLettre}><input type="hidden" name="id" value={id} /><input type="hidden" name="langue" value="FR" /><button className="btn" disabled={c1}>Générer la LRAR (FR)</button></form>
            <form action={actLettre}><input type="hidden" name="id" value={id} /><input type="hidden" name="langue" value="AR" /><button className="btn-ghost" disabled={c1}>توليد الرسالة (AR)</button></form>
            {doc && <a className="btn-ghost" href={`/documents/${doc}`} target="_blank">Ouvrir la lettre à imprimer</a>}
          </div>
          <Message e={l} />
          {doc && (
            <form action={actEnvoi} className="flex flex-wrap items-end gap-2 rounded-md border border-trait p-3">
              <input type="hidden" name="id" value={id} />
              <label className="text-sm">N° du recommandé<input name="numeroEnvoi" required placeholder="RR123456789TN" className="champ num w-44" /></label>
              <label className="text-sm">Date de dépôt à La Poste<input name="dateEnvoi" type="date" required defaultValue={aujourdhui()} className="champ" /></label>
              <button className="btn" disabled={c2}>Enregistrer l'envoi</button>
            </form>
          )}
        </>
      )}
      {etat === 'MISE_EN_DEMEURE_ENVOYEE' && (
        <form action={actDec} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="ar" />
          <label className="text-sm">Accusé de réception reçu le<input name="date" type="date" required className="champ" defaultValue={aujourdhui()} /></label>
          <button className="btn-ghost" disabled={c3}>Archiver l'AR</button>
        </form>
      )}
      {(etat === 'RESILIABLE' || etat === 'GARANTIE_SUSPENDUE') && (
        <div className="flex flex-wrap gap-2">
          {etat === 'RESILIABLE' && <form action={actDec}><input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="resiliation" /><button className="btn" disabled={c3}>Résilier le contrat</button></form>}
          <form action={actDec}><input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="recouvrement" /><button className="btn-ghost" disabled={c3}>Mettre en recouvrement forcé</button></form>
        </div>
      )}
      <Message e={env} />
      <Message e={dec} />
    </div>
  );
}

type Compagnie = { id: string; nom: string };

export function FormImportBordereau({ compagnies, mois }: { compagnies: Compagnie[]; mois: string }) {
  const [e, action, enCours] = useActionState(importerBordereau, {});
  return (
    <form action={action} className="carte grid gap-3 p-4 sm:grid-cols-[1fr_160px_1fr_auto] sm:items-end">
      <label className="text-sm">Compagnie<select name="compagnieId" required className="champ">{compagnies.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}</select></label>
      <label className="text-sm">Période<input name="periode" type="month" required defaultValue={mois} className="champ" /></label>
      <label className="text-sm">Fichier CSV exporté par la compagnie<input name="fichier" type="file" accept=".csv,text/csv" required className="champ" /></label>
      <button className="btn" disabled={enCours}>{enCours ? 'Rapprochement…' : 'Importer et rapprocher'}</button>
      <div className="sm:col-span-4"><Message e={e} /></div>
    </form>
  );
}

export function BoutonReclamer({ id, nb }: { id: string; nb: number }) {
  const [e, action, enCours] = useActionState(reclamerEcarts, {});
  return (
    <div className="flex flex-wrap items-center gap-3">
      {nb > 0 && <form action={action}><input type="hidden" name="id" value={id} /><button className="btn" disabled={enCours}>Réclamer les {nb} écart{nb > 1 ? 's' : ''} défavorable{nb > 1 ? 's' : ''}</button></form>}
      <Message e={e} />
      {e.donnees?.documentId && <a className="btn-ghost" href={`/documents/${e.donnees.documentId}`} target="_blank">Ouvrir le courrier</a>}
    </div>
  );
}

export function FormEcart({ bordereauId, ecartId, statut }: { bordereauId: string; ecartId: string; statut: string }) {
  const [e, action, enCours] = useActionState(traiterEcart, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="bordereauId" value={bordereauId} /><input type="hidden" name="ecartId" value={ecartId} />
      <select name="statut" defaultValue={statut === 'REGLE' || statut === 'ACCEPTE' ? statut : 'REGLE'} className="champ !mt-0 w-auto py-1 text-sm">
        <option value="REGLE">Régularisé</option><option value="ACCEPTE">Accepté (abandon)</option><option value="OUVERT">Rouvrir</option>
      </select>
      <input name="commentaire" placeholder="Motif" className="champ !mt-0 w-40 py-1 text-sm" />
      <button className="btn-ghost text-sm" disabled={enCours}>Valider</button>
      <Message e={e} />
    </form>
  );
}

export function FormCertificat({ compagnies, mois }: { compagnies: Compagnie[]; mois: string }) {
  const [e, action, enCours] = useActionState(enregistrerCertificat, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_140px_140px_1fr_auto] sm:items-end">
      <label className="text-sm">Compagnie<select name="compagnieId" required className="champ">{compagnies.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}</select></label>
      <label className="text-sm">Période<input name="periode" required defaultValue={mois} pattern="\d{4}(-\d{2})?" className="champ num" /></label>
      <label className="text-sm">RAS certifiée (DT)<input name="montantRAS" required className="champ num" placeholder="177,600" /></label>
      <label className="text-sm">Certificat (PDF, photo)<input name="fichier" type="file" accept="application/pdf,image/jpeg,image/png" required className="champ" /></label>
      <button className="btn" disabled={enCours}>Contrôler</button>
      <div className="sm:col-span-5"><Message e={e} /></div>
    </form>
  );
}

export function BoutonPreparerReversement({ compagnieId }: { compagnieId: string }) {
  const [e, action, enCours] = useActionState(preparerReversement, {});
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form action={action}><input type="hidden" name="compagnieId" value={compagnieId} /><button className="btn" disabled={enCours}>Préparer l'état</button></form>
      <Message e={e} />
      {e.donnees?.documentId && <a className="btn-ghost" href={`/documents/${e.donnees.documentId}`} target="_blank">Ouvrir l'état</a>}
    </div>
  );
}

export function FormVirement({ id }: { id: string }) {
  const [e, action, enCours] = useActionState(payerReversement, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input name="date" type="date" required defaultValue={aujourdhui()} className="champ !mt-0 w-auto py-1 text-sm" />
      <input name="reference" required placeholder="Réf. du virement" className="champ !mt-0 w-36 py-1 text-sm" />
      <button className="btn text-sm" disabled={enCours}>Virement effectué</button>
      <Message e={e} />
    </form>
  );
}

export function ActionsValeur({ id, statut }: { id: string; statut: string }) {
  const [e, action, enCours] = useActionState(actionValeur, {});
  const [rejet, setRejet] = useState(false);
  if (statut === 'REJETE' || statut === 'ENCAISSE') return <Message e={e} />;
  const cachés = <><input type="hidden" name="id" value={id} /><input type="hidden" name="date" value={aujourdhui()} /></>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {statut === 'EN_COFFRE' && <form action={action}>{cachés}<input type="hidden" name="action" value="REMETTRE" /><button className="btn-ghost text-sm" disabled={enCours}>Remis en banque</button></form>}
      {statut === 'REMIS_ENCAISSEMENT' && <form action={action}>{cachés}<input type="hidden" name="action" value="ENCAISSER" /><button className="btn-ghost text-sm" disabled={enCours}>Encaissé</button></form>}
      {rejet
        ? <form action={action} className="flex flex-wrap items-center gap-2">{cachés}<input type="hidden" name="action" value="REJETER" /><input name="motif" required placeholder="Motif du rejet" className="champ !mt-0 w-40 py-1 text-sm" /><button className="btn text-sm" disabled={enCours}>Confirmer le rejet</button></form>
        : <button type="button" className="text-sm text-crit underline" onClick={() => setRejet(true)}>Rejeté…</button>}
      <Message e={e} />
    </div>
  );
}

export function FormPerception({ id, attendu }: { id: string; attendu: number }) {
  const [e, action, enCours] = useActionState(percevoirCommissions, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="date" value={aujourdhui()} />
      <input name="montant" required defaultValue={formatTND(attendu).replace(' DT', '')} className="champ num !mt-0 w-32 py-1 text-sm" />
      <input name="reference" required placeholder="Réf. du virement" className="champ !mt-0 w-36 py-1 text-sm" />
      <button className="btn-ghost text-sm" disabled={enCours}>Commissions reçues</button>
      <Message e={e} />
    </form>
  );
}

const CATEGORIES = { LOYER: 'Loyer', SALAIRES: 'Salaires', CNSS: 'CNSS', IMPOTS: 'Impôts et taxes', ABONNEMENTS: 'Abonnements', FOURNITURES: 'Fournitures', AUTRE_CHARGE: 'Autre charge', AUTRE_PRODUIT: 'Autre produit' };

export function FormMouvement() {
  const [e, action, enCours] = useActionState(saisirMouvement, {});
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-[140px_1fr_1fr_120px_auto] sm:items-end">
      <label className="text-sm">Date<input name="date" type="date" required defaultValue={aujourdhui()} className="champ" /></label>
      <label className="text-sm">Catégorie<select name="categorie" className="champ">{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="text-sm">Libellé<input name="libelle" required className="champ" /></label>
      <label className="text-sm">Montant (DT)<input name="montant" required className="champ num" /></label>
      <button className="btn" disabled={enCours}>Enregistrer</button>
      <div className="sm:col-span-5"><Message e={e} /></div>
    </form>
  );
}

export function FormCharge() {
  const [e, action, enCours] = useActionState(ajouterCharge, {});
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-[1fr_1fr_120px_90px_auto] sm:items-end">
      <label className="text-sm">Catégorie<select name="categorie" className="champ">{Object.entries(CATEGORIES).filter(([k]) => k !== 'AUTRE_PRODUIT').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="text-sm">Libellé<input name="libelle" required className="champ" /></label>
      <label className="text-sm">Montant (DT)<input name="montant" required className="champ num" /></label>
      <label className="text-sm">Jour<input name="jourDuMois" type="number" min={1} max={31} required defaultValue={5} className="champ num" /></label>
      <button className="btn-ghost" disabled={enCours}>Ajouter</button>
      <div className="sm:col-span-5"><Message e={e} /></div>
    </form>
  );
}

const NATURES: Record<string, string> = { ACCIDENT: 'Accident', VOL: 'Vol', INCENDIE: 'Incendie', DEGAT_EAUX: 'Dégât des eaux', BRIS_GLACE: 'Bris de glace', MALADIE: 'Maladie / soins', RESPONSABILITE: 'Responsabilité civile', AUTRE: 'Autre' };

export function FormSinistre({ polices }: { polices: { id: string; numero: string; client: string; compagnie: string; statut: string }[] }) {
  const [e, action, enCours] = useActionState(declarerSinistre, {});
  return (
    <form action={action} className="carte grid gap-3 p-4 sm:grid-cols-2">
      <label className="text-sm sm:col-span-2">Police<select name="policeId" required className="champ">{polices.map((p) => <option key={p.id} value={p.id}>{p.client} · {p.numero} · {p.compagnie}{p.statut !== 'EN_VIGUEUR' ? ` (${p.statut})` : ''}</option>)}</select></label>
      <label className="text-sm">Nature<select name="nature" className="champ">{Object.entries(NATURES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="text-sm">Lieu<input name="lieu" className="champ" /></label>
      <label className="text-sm">Date du sinistre<input name="dateSurvenance" type="date" required max={aujourdhui()} className="champ" /></label>
      <label className="text-sm">Date de déclaration<input name="dateDeclaration" type="date" defaultValue={aujourdhui()} className="champ" /></label>
      <label className="text-sm sm:col-span-2">Circonstances<textarea name="circonstances" required minLength={10} rows={3} className="champ" /></label>
      <label className="text-sm">Estimation des dégâts (DT)<input name="montantEstime" className="champ num" /></label>
      <div className="flex flex-wrap items-end gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" name="tiersImplique" defaultChecked /> Tiers impliqué</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="corporel" /> Dommage corporel</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="conventionIDA" /> Convention IDA</label>
      </div>
      <div className="flex items-center gap-3 sm:col-span-2"><button className="btn" disabled={enCours}>Déclarer</button><Message e={e} /></div>
    </form>
  );
}

export function FormPiece({ sinistreId, pieceId, jeton }: { sinistreId?: string; pieceId: string; jeton?: string }) {
  const [e, action, enCours] = useActionState(jeton ? deposerPiecePublic : deposerPiece, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      {jeton ? <input type="hidden" name="jeton" value={jeton} /> : <input type="hidden" name="sinistreId" value={sinistreId} />}
      <input type="hidden" name="pieceId" value={pieceId} />
      <input name="fichier" type="file" accept="application/pdf,image/jpeg,image/png" capture="environment" required className="max-w-[220px] text-xs" />
      <button className="btn-ghost text-sm" disabled={enCours}>{enCours ? 'Envoi…' : 'Envoyer'}</button>
      <Message e={e} />
    </form>
  );
}

const LIBELLES_ETAPES: Record<string, string> = { DECLARATION: 'Déclaration', DESIGNATION_EXPERT: 'Désignation de l’expert', EXPERTISE_DEVIS: 'Expertise / devis', RECOURS_IDA: 'Recours IDA', VALIDATION_INDEMNITE: 'Validation de l’indemnité', REGLEMENT: 'Règlement', CLOTURE: 'Clôture' };

export function FormEtape({ id, possibles }: { id: string; possibles: string[] }) {
  const [e, action, enCours] = useActionState(changerEtapeSinistre, {});
  const [vers, setVers] = useState(possibles[0] ?? '');
  if (!possibles.length) return null;
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <input type="hidden" name="id" value={id} />
      <label className="text-sm">Passer à<select name="vers" value={vers} onChange={(x) => setVers(x.target.value)} className="champ">{possibles.map((p) => <option key={p} value={p}>{LIBELLES_ETAPES[p]}</option>)}</select></label>
      {vers === 'DESIGNATION_EXPERT' && <label className="text-sm">Expert désigné<input name="expertNom" required className="champ" /></label>}
      {vers === 'VALIDATION_INDEMNITE' && <label className="text-sm">Indemnité proposée (DT)<input name="montantIndemnite" required className="champ num" /></label>}
      {vers === 'CLOTURE' && <label className="text-sm">Motif de clôture<input name="motif" className="champ" /></label>}
      {!['DESIGNATION_EXPERT', 'VALIDATION_INDEMNITE', 'CLOTURE'].includes(vers) && <label className="text-sm">N° sinistre compagnie<input name="numeroCompagnie" className="champ" /></label>}
      <button className="btn" disabled={enCours}>Valider</button>
      <div className="sm:col-span-3"><Message e={e} /></div>
    </form>
  );
}

export function BoutonLienSuivi({ id }: { id: string }) {
  const [e, action, enCours] = useActionState(creerLienSuivi, {});
  const url = e.donnees?.chemin && typeof window !== 'undefined' ? `${window.location.origin}${e.donnees.chemin}` : e.donnees?.chemin;
  return (
    <div className="space-y-2">
      <form action={action}><input type="hidden" name="id" value={id} /><button className="btn-ghost" disabled={enCours}>Créer un lien de suivi pour le client</button></form>
      <Message e={e} />
      {url && <input readOnly value={url} onFocus={(x) => x.currentTarget.select()} className="champ num text-xs" />}
    </div>
  );
}

export function FormReclamation({ clients }: { clients: { id: string; libelle: string }[] }) {
  const [e, action, enCours] = useActionState(inscrireReclamation, {});
  return (
    <form action={action} className="carte grid gap-3 p-4 sm:grid-cols-4">
      <label className="text-sm sm:col-span-2">Client<select name="clientId" required className="champ">{clients.map((c) => <option key={c.id} value={c.id}>{c.libelle}</option>)}</select></label>
      <label className="text-sm">Reçue le<input name="dateReception" type="date" required defaultValue={aujourdhui()} max={aujourdhui()} className="champ" /></label>
      <label className="text-sm">Canal<select name="canal" className="champ"><option value="GUICHET">Guichet</option><option value="TELEPHONE">Téléphone</option><option value="COURRIER">Courrier</option><option value="EMAIL">E-mail</option><option value="WHATSAPP">WhatsApp</option><option value="COMPAGNIE">Transmise par la compagnie</option></select></label>
      <label className="text-sm">Catégorie<select name="categorie" className="champ"><option value="SINISTRE">Sinistre</option><option value="PRIME_ENCAISSEMENT">Prime / encaissement</option><option value="CONTRAT">Contrat</option><option value="QUALITE_SERVICE">Qualité de service</option><option value="AUTRE">Autre</option></select></label>
      <label className="text-sm sm:col-span-3">Objet de la réclamation<input name="objet" required minLength={10} className="champ" /></label>
      <div className="flex items-center gap-3 sm:col-span-4"><button className="btn" disabled={enCours}>Inscrire au registre</button><Message e={e} /></div>
    </form>
  );
}

export function ActionsReclamation({ id, statut }: { id: string; statut: string }) {
  const [e, action, enCours] = useActionState(traiterReclamation, {});
  return (
    <div className="space-y-3">
      {statut === 'OUVERTE' && <form action={action}><input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="accuse" /><button className="btn" disabled={enCours}>Générer l’accusé de réception</button></form>}
      {(statut === 'OUVERTE' || statut === 'ACCUSEE') && (
        <form action={action} className="grid gap-2">
          <input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="reponse" />
          <label className="text-sm">Réponse motivée (réservée à l’agent titulaire)<textarea name="reponse" required rows={6} className="champ" placeholder="Exposer les vérifications faites, la position du cabinet et, si elle est défavorable, les voies de recours (médiation, CGA)." /></label>
          <div className="flex flex-wrap items-center gap-2">
            <select name="issue" required className="champ !mt-0 w-auto"><option value="">Issue…</option><option value="FAVORABLE">Favorable</option><option value="PARTIELLEMENT_FAVORABLE">Partiellement favorable</option><option value="DEFAVORABLE">Défavorable</option></select>
            <button className="btn" disabled={enCours}>Envoyer la réponse</button>
          </div>
        </form>
      )}
      {statut === 'REPONDUE' && <form action={action}><input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="cloture" /><button className="btn-ghost" disabled={enCours}>Clôturer</button></form>}
      <Message e={e} />
    </div>
  );
}
