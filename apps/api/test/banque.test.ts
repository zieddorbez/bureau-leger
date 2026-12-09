/**
 * Tranche 6 : relevés bancaires, rapprochement, état de rapprochement, journal comptable et clôture mensuelle.
 * Les dates sont relatives au jour du test, comme les données de démonstration.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'child_process';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { addJours } from '@bureau/core';
import { creerApp } from '../src/main';
import { seed } from '../prisma/seed';
import { aujourdhuiTunis } from '../src/commun/dates';
import { bornesMoisISO } from '../src/banque/banque';
import { connecter, post } from './outils';

let app: INestApplication;
let base: string;
let ids: Awaited<ReturnType<typeof seed>>;
const sys = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
const appli = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
const T = aujourdhuiTunis();
const J = (n: number) => addJours(T, n);
// Mois précédent : entièrement couvert par le relevé de démonstration (J-38 à J-2).
const MOIS = J(-Number(T.slice(8, 10))).slice(0, 7);
const FIN_MOIS = bornesMoisISO(MOIS).fin;
const s: { agent: string; assistant: string; comptable: string } = { agent: '', assistant: '', comptable: '' };
let tiersId = '';
let propreId = '';
let releveId = '';

async function requete(methode: string, chemin: string, jeton: string, body?: unknown) {
  const r = await fetch(`${base}/api/v1${chemin}`, {
    method: methode,
    headers: { authorization: `Bearer ${jeton}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  let json: any;
  try { json = JSON.parse(t); } catch { json = t; }
  return { status: r.status, body: json, type: r.headers.get('content-type') ?? '' };
}
const get = (chemin: string, jeton = s.agent) => requete('GET', chemin, jeton);
const envoyer = (chemin: string, body: unknown = {}, jeton = s.agent) => post(base, chemin, body, jeton);

const dt = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const mt = (m: number) => `${Math.floor(m / 1000)},${String(m % 1000).padStart(3, '0')}`;
/** Relevé au format d'une banque tunisienne : lignes d'en-tête, colonnes Débit/Crédit, solde courant. */
function releveCSV(soldeDebut: number, ops: { date: string; libelle: string; debit?: number; credit?: number }[]) {
  let solde = soldeDebut;
  const lignes = ops.map((o) => {
    solde += (o.credit ?? 0) - (o.debit ?? 0);
    return `${dt(o.date)};${dt(o.date)};${o.libelle};${o.debit ? mt(o.debit) : ''};${o.credit ? mt(o.credit) : ''};${mt(solde)}`;
  });
  return { contenu: ['Banque Démo de Tunisie;;;;;', 'Relevé du compte tiers;;;;;', 'Date opération;Date valeur;Libellé;Débit;Crédit;Solde', ...lignes].join('\n'), soldeFin: solde };
}

const valeurDuRecu = async (recu: string) => (await sys.encaissement.findFirstOrThrow({ where: { recuNumero: recu } })).valeurId!;
const ecritureDuRecu = async (recu: string) => (await sys.mouvementTresorerie.findFirstOrThrow({ where: { pieceRef: recu } })).id;

before(async () => {
  if (!process.env.DATABASE_URL?.includes('_test')) throw new Error('Refus : les tests exigent une base dont le nom contient _test');
  execSync('npx prisma migrate reset --force --skip-seed --skip-generate', { stdio: 'ignore', env: process.env });
  ids = await seed(T);
  app = await creerApp();
  await app.listen(0);
  base = (await app.getUrl()).replace('[::1]', 'localhost');
  s.agent = (await connecter(base, 'agent@demo.tn')).session;
  s.assistant = (await connecter(base, 'assistant@demo.tn')).session;
  s.comptable = (await connecter(base, 'comptable@demo.tn')).session;
  const comptes = (await get('/banque/comptes')).body;
  tiersId = comptes.find((k: any) => k.nature === 'TIERS').id;
  propreId = comptes.find((k: any) => k.nature === 'PROPRE').id;
  // Deux chèques du coffre sont remis à la banque ensemble (bordereau de remise du J-4).
  for (const recu of ['R-2026-00004', 'R-2026-00005']) {
    const r = await requete('PATCH', `/valeurs/${await valeurDuRecu(recu)}`, s.agent, { action: 'REMETTRE', date: J(-4) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
});
after(async () => { await new Promise((r) => setTimeout(r, 300)); await app?.close(); await sys.$disconnect(); await appli.$disconnect(); });

// Relevé du compte tiers du J-65 au J-1. Solde d'ouverture 0 : les opérations antérieures sont soldées.
const OPS = [
  { date: J(-38), libelle: 'VERSEMENT CHEQUE 1234567', credit: 2_262_400 },       // écriture datée de la remise de l'an dernier : à pointer à la main
  { date: J(-8), libelle: 'REMISE CHQ N 1 BORD 201', credit: 212_800 },           // montant et date
  { date: J(-3), libelle: 'REMISE CHQ N 2 BORD 207', credit: 1_131_200 },         // remise groupée de deux chèques
  { date: J(-2), libelle: 'CHEQUE IMPAYE 1234567 PROVISION', debit: 212_800 },    // rejet du chèque
  { date: FIN_MOIS, libelle: 'FRAIS TENUE DE COMPTE', debit: 15_000 },             // à enregistrer depuis le relevé
].sort((a, b) => a.date.localeCompare(b.date));

describe('Import du relevé', () => {
  test('relevé dont les soldes ne se suivent pas : refusé', async () => {
    const { contenu } = releveCSV(0, OPS);
    const r = await envoyer('/banque/releves', { compteId: tiersId, contenu, soldeDebut: 0, soldeFin: 999_000 });
    assert.equal(r.status, 422);
    assert.equal(r.body.title, 'Relevé incomplet');
  });

  test('import, archivage du fichier et rapprochement automatique', async () => {
    const { contenu, soldeFin } = releveCSV(0, OPS);
    const r = await envoyer('/banque/releves', { compteId: tiersId, nomFichier: 'releve.csv', contenu });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    releveId = r.body.id;
    assert.equal(r.body.soldeDebut, 0);
    assert.equal(r.body.soldeFin, soldeFin);
    assert.equal(r.body.lignes.length, 5);
    const doc = await sys.document.findUniqueOrThrow({ where: { id: r.body.fichierDocumentId } });
    assert.equal(doc.categorie, 'RELEVE_BANCAIRE');

    const par = (montant: number, sens: string) => r.body.lignes.find((l: any) => l.montant === montant && l.sens === sens);
    assert.equal(par(212_800, 'CREDIT').statut, 'RAPPROCHEE');
    assert.equal(par(212_800, 'DEBIT').statut, 'RAPPROCHEE');
    const remise = par(1_131_200, 'CREDIT');
    assert.equal(remise.statut, 'RAPPROCHEE');
    assert.equal(remise.motif, 'Remise de chèques du même jour');
    assert.equal(remise.ecritures.length, 2);
    assert.equal(par(2_262_400, 'CREDIT').statut, 'NON_RAPPROCHEE');
    const frais = par(15_000, 'DEBIT');
    assert.equal(frais.statut, 'NON_RAPPROCHEE');
    assert.equal(frais.suggestion.categorie, 'FRAIS_BANCAIRES');

    // Le crédit en banque prouve l'encaissement des chèques remis.
    for (const recu of ['R-2026-00004', 'R-2026-00005']) {
      const v = await sys.valeur.findUniqueOrThrow({ where: { id: await valeurDuRecu(recu) } });
      assert.equal(v.statut, 'ENCAISSE');
    }
    // Le chèque resté au coffre est « en transit » dans l'état de rapprochement.
    assert.ok(r.body.etat.enTransit.some((e: any) => e.piece === 'R-2026-00002'));
  });

  test('même fichier deux fois : 409 ; période déjà couverte : 409 ; rupture de solde : 422', async () => {
    const { contenu } = releveCSV(0, OPS);
    assert.equal((await envoyer('/banque/releves', { compteId: tiersId, contenu })).status, 409);
    const chevauche = releveCSV(3_378_600, [{ date: J(-2), libelle: 'VIR RECU', credit: 1_000 }]);
    const a = await envoyer('/banque/releves', { compteId: tiersId, contenu: chevauche.contenu });
    assert.equal(a.status, 409);
    assert.equal(a.body.title, 'Période déjà couverte');
    const rupture = releveCSV(3_000_000, [{ date: T, libelle: 'VIR RECU', credit: 1_000 }]);
    const b = await envoyer('/banque/releves', { compteId: tiersId, contenu: rupture.contenu });
    assert.equal(b.status, 422);
    assert.equal(b.body.title, 'Rupture de continuité');
  });

  test('liste et comptes', async () => {
    const l = (await get('/banque/releves')).body;
    assert.equal(l.length, 1);
    assert.equal(l[0].aTraiter, 2);
    const k = (await get('/banque/comptes')).body.find((x: any) => x.id === tiersId);
    assert.equal(k.dernierReleve.id, releveId);
  });
});

describe('Rapprochement manuel', () => {
  let ligneVersement = '';
  let ligneFrais = '';
  let ligneRemise = '';
  before(async () => {
    const d = (await get(`/banque/releves/${releveId}`)).body;
    ligneVersement = d.lignes.find((l: any) => l.montant === 2_262_400).id;
    ligneFrais = d.lignes.find((l: any) => l.montant === 15_000).id;
    ligneRemise = d.lignes.find((l: any) => l.montant === 1_131_200).id;
  });

  test('la clôture est refusée tant que des lignes restent à traiter', async () => {
    const c = (await get(`/comptabilite?mois=${MOIS}`)).body.controles.find((x: any) => x.compteId === tiersId);
    assert.ok(c.problemes.some((p: string) => /ligne/.test(p)), JSON.stringify(c));
    const r = await envoyer('/comptabilite/clotures', { mois: MOIS });
    assert.equal(r.status, 422);
    assert.equal(r.body.title, 'Clôture impossible');
  });

  test('pointage : montant différent ou sens différent refusés, puis pointage exact', async () => {
    const autre = await ecritureDuRecu('R-2026-00002');
    const faux = await envoyer(`/banque/lignes/${ligneVersement}/pointage`, { ecritureIds: [autre] });
    assert.equal(faux.status, 422);
    assert.equal(faux.body.title, 'Montants différents');
    const rejet = (await sys.mouvementTresorerie.findFirstOrThrow({ where: { compteId: tiersId, categorie: 'REJET_EFFET' } })).id;
    assert.equal((await envoyer(`/banque/lignes/${ligneVersement}/pointage`, { ecritureIds: [rejet] })).body.title, 'Sens différent');
    const ok = await envoyer(`/banque/lignes/${ligneVersement}/pointage`, { ecritureIds: [await ecritureDuRecu('R-2026-00006')] });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.lignes.find((l: any) => l.id === ligneVersement).statut, 'RAPPROCHEE');
  });

  test('dépointage puis nouveau rapprochement automatique ; rien à confirmer sur une ligne rapprochée', async () => {
    const d = await envoyer(`/banque/lignes/${ligneRemise}/depointage`);
    assert.equal(d.body.lignes.find((l: any) => l.id === ligneRemise).statut, 'NON_RAPPROCHEE');
    const a = await envoyer(`/banque/releves/${releveId}/rapprochement`);
    assert.equal(a.body.lignes.find((l: any) => l.id === ligneRemise).statut, 'RAPPROCHEE');
    assert.equal((await envoyer(`/banque/lignes/${ligneRemise}/confirmation`)).status, 409);
  });

  test('frais bancaires : seule catégorie admise sur le compte tiers, écriture créée et pointée', async () => {
    const loyer = await envoyer(`/banque/lignes/${ligneFrais}/ecriture`, { categorie: 'LOYER' });
    assert.equal(loyer.status, 422);
    assert.equal(loyer.body.title, 'Catégorie interdite sur le compte tiers');
    const ok = await envoyer(`/banque/lignes/${ligneFrais}/ecriture`, { categorie: 'FRAIS_BANCAIRES' });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const l = ok.body.lignes.find((x: any) => x.id === ligneFrais);
    assert.equal(l.statut, 'RAPPROCHEE');
    assert.equal(l.ecritures[0].categorie, 'FRAIS_BANCAIRES');
    assert.equal((await envoyer(`/banque/lignes/${ligneFrais}/ecriture`, { categorie: 'FRAIS_BANCAIRES' })).status, 409);
  });

  test('état de rapprochement équilibré : seul le chèque au coffre reste en transit', async () => {
    const d = (await get(`/banque/releves/${releveId}`)).body;
    assert.ok(d.lignes.every((l: any) => l.statut === 'RAPPROCHEE'));
    assert.equal(d.etat.ecart, 0, JSON.stringify(d.etat));
    assert.equal(d.etat.ecartOuverture, 0);
    assert.equal(d.etat.creditsEnTransit, 10_808_000);
    assert.equal(d.etat.soldeBanque, 3_378_600);
  });
});

describe('Comptabilité et clôture', () => {
  test('journal du mois équilibré et export CSV pour l’expert-comptable', async () => {
    const r = (await get(`/comptabilite?mois=${MOIS}`)).body;
    assert.equal(r.totalDebit, r.totalCredit);
    assert.ok(r.balance.some((b: any) => b.compte === '5321'), JSON.stringify(r.balance));
    const csv = await get(`/comptabilite/journal.csv?mois=${MOIS}`);
    assert.equal(csv.status, 200);
    assert.match(csv.type, /text\/csv/);
    assert.match(csv.body, /5321/);
    assert.equal((await get('/comptabilite?mois=2026-13')).status, 400);
  });

  test('le comptable lit mais ne clôture pas ; l’assistant non plus ; le mois en cours ne se clôture pas', async () => {
    assert.equal((await get(`/comptabilite?mois=${MOIS}`, s.comptable)).status, 200);
    assert.equal((await get('/banque/releves', s.comptable)).status, 200);
    assert.equal((await envoyer('/comptabilite/clotures', { mois: MOIS }, s.comptable)).status, 403);
    assert.equal((await envoyer('/comptabilite/clotures', { mois: MOIS }, s.assistant)).status, 403);
    assert.equal((await envoyer(`/banque/releves/${releveId}/rapprochement`, {}, s.comptable)).status, 403);
    const r = await envoyer('/comptabilite/clotures', { mois: T.slice(0, 7) });
    assert.equal(r.status, 422);
    assert.equal(r.body.title, 'Mois non terminé');
  });

  test('clôture du mois : export archivé, puis plus aucune écriture possible dans ce mois', async () => {
    const r = await envoyer('/comptabilite/clotures', { mois: MOIS });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const doc = await sys.document.findUniqueOrThrow({ where: { id: r.body.exportDocumentId } });
    assert.equal(doc.categorie, 'EXPORT_COMPTABLE');
    assert.equal((await envoyer('/comptabilite/clotures', { mois: MOIS })).status, 409);
    assert.equal((await get('/comptabilite/clotures')).body.length, 1);

    const m = await envoyer('/tresorerie/mouvements', { date: FIN_MOIS, sens: 'DEBIT', montant: 10_000, categorie: 'FOURNITURES', libelle: 'Ramette oubliée' });
    assert.equal(m.status, 409, JSON.stringify(m.body));
    assert.equal(m.body.title, 'Période clôturée');
    // Le mois suivant reste ouvert.
    assert.equal((await envoyer('/tresorerie/mouvements', { date: T, sens: 'DEBIT', montant: 10_000, categorie: 'FOURNITURES', libelle: 'Ramette' })).status, 201);
    // Même le propriétaire du schéma ne peut pas modifier une écriture du mois clôturé.
    const e = await sys.mouvementTresorerie.findFirstOrThrow({ where: { compteId: tiersId, categorie: 'FRAIS_BANCAIRES' } });
    await assert.rejects(sys.mouvementTresorerie.update({ where: { id: e.id }, data: { montant: 1n } }), /clôturé/);
    void propreId;
  });

  test('le contenu d’une ligne de relevé est immuable et cloisonné par agence', async () => {
    const l = await sys.ligneReleve.findFirstOrThrow({ where: { releveId } });
    await assert.rejects(sys.ligneReleve.update({ where: { id: l.id }, data: { montant: 1n } }), /non modifiable/);
    // Sans contexte d'agence, le rôle applicatif ne voit aucun relevé.
    assert.equal(await appli.releveBancaire.count(), 0);
    assert.equal(await appli.ligneReleve.count(), 0);
    assert.equal(await appli.periodeCloturee.count(), 0);
    void ids;
  });
});
