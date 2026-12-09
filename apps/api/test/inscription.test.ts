/**
 * Tranche 7 : inscription en libre-service d'un cabinet, démarrage (mandats, barèmes, comptes) et mot de passe oublié.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'child_process';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { cleRIB } from '@bureau/core';
import { creerApp } from '../src/main';
import { seed } from '../prisma/seed';
import { aujourdhuiTunis } from '../src/commun/dates';
import { totp } from '../src/auth/secrets';
import { connecter, post } from './outils';

let app: INestApplication;
let base: string;
const sys = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
const appli = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
const T = aujourdhuiTunis();
const EMAIL = 'nadia.trabelsi@cabinet-exemple.tn';
const MDP = 'Cabinet-Sousse-2026';
const nouveau = { session: '', secret: Buffer.alloc(0), agenceId: '' };
let demoAgenceId = '';

async function requete(methode: string, chemin: string, jeton?: string, body?: unknown) {
  const r = await fetch(`${base}/api/v1${chemin}`, {
    method: methode,
    headers: { ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  let json: any;
  try { json = JSON.parse(t); } catch { json = t; }
  return { status: r.status, body: json };
}
const dernierCourriel = (a: string) => sys.courrielSortant.findFirstOrThrow({ where: { destinataire: a }, orderBy: { creeLe: 'desc' } });
const jetonDe = (texte: string) => /jeton=([A-Za-z0-9_-]{43})/.exec(texte)?.[1] ?? '';

const DEMANDE = {
  cabinet: {
    raisonSociale: 'Cabinet Trabelsi Assurances', matriculeFiscal: '1765432 b / a / m / 000', numeroRegistreCGA: 'CGA-2026-0457',
    adresse: { ligne1: '12 avenue Léopold Senghor', codePostal: '4000', ville: 'Sousse' }, telephone: '73 225 100',
  },
  agent: { nom: 'Nadia Trabelsi', email: EMAIL, motDePasse: MDP },
  cgu: true,
};

before(async () => {
  if (!process.env.DATABASE_URL?.includes('_test')) throw new Error('Refus : les tests exigent une base dont le nom contient _test');
  execSync('npx prisma migrate reset --force --skip-seed --skip-generate', { stdio: 'ignore', env: process.env });
  demoAgenceId = (await seed(T)).agenceId;
  app = await creerApp();
  await app.listen(0);
  base = (await app.getUrl()).replace('[::1]', 'localhost');
});
after(async () => { await new Promise((r) => setTimeout(r, 300)); await app?.close(); await sys.$disconnect(); await appli.$disconnect(); });

describe('Inscription d’un cabinet', () => {
  test('saisies refusées : matricule fiscal, mot de passe faible, conditions non acceptées', async () => {
    const mf = await post(base, '/inscription', { ...DEMANDE, cabinet: { ...DEMANDE.cabinet, matriculeFiscal: '12345678X' } });
    assert.equal(mf.status, 422);
    assert.equal(mf.body.title, 'Matricule fiscal invalide');
    const faible = await post(base, '/inscription', { ...DEMANDE, agent: { ...DEMANDE.agent, motDePasse: 'court1' } });
    assert.equal(faible.status, 422);
    assert.equal((await post(base, '/inscription', { ...DEMANDE, cgu: false })).status, 400);
    assert.equal((await post(base, '/inscription', { ...DEMANDE, cabinet: { ...DEMANDE.cabinet, telephone: '12' } })).status, 400);
  });

  test('demande : rien n’est créé avant la confirmation, le mot de passe n’est gardé que haché', async () => {
    const r = await post(base, '/inscription', DEMANDE);
    assert.equal(r.status, 202);
    assert.equal(await sys.agence.count({ where: { raisonSociale: DEMANDE.cabinet.raisonSociale } }), 0);
    const d = await sys.demandeInscription.findFirstOrThrow({ where: { email: EMAIL } });
    assert.ok(!JSON.stringify(d.donnees).includes(MDP));
    assert.equal((d.donnees as any).cabinet.matriculeFiscal, '1765432/B/A/M/000');
    const c = await dernierCourriel(EMAIL);
    assert.match(c.sujet, /confirmez/);
    assert.equal(c.statut, 'NON_CONFIGURE');
    assert.ok(jetonDe(c.texte));
  });

  test('adresse déjà utilisée ou cabinet déjà inscrit : même réponse, explication par courriel', async () => {
    const a = await post(base, '/inscription', DEMANDE);
    const b = await post(base, '/inscription', { ...DEMANDE, agent: { ...DEMANDE.agent, email: 'agent@demo.tn' } });
    const demo = await sys.agence.findUniqueOrThrow({ where: { id: demoAgenceId } });
    const c = await post(base, '/inscription', { ...DEMANDE, cabinet: { ...DEMANDE.cabinet, numeroRegistreCGA: demo.numeroRegistreCGA }, agent: { ...DEMANDE.agent, email: 'autre@cabinet-exemple.tn' } });
    assert.deepEqual([a.status, b.status, c.status], [202, 202, 202]);
    assert.equal(Object.keys(b.body).sort().join(), Object.keys(a.body).sort().join());
    assert.match((await dernierCourriel('agent@demo.tn')).sujet, /déjà un compte/);
    assert.match((await dernierCourriel('autre@cabinet-exemple.tn')).sujet, /déjà inscrit/);
  });

  test('confirmation : cabinet en configuration, agent titulaire, deux comptes ; lien à usage unique', async () => {
    const jeton = jetonDe((await sys.courrielSortant.findFirstOrThrow({ where: { destinataire: EMAIL, sujet: { contains: 'confirmez' } }, orderBy: { creeLe: 'desc' } })).texte);
    const r = await post(base, '/inscription/confirmation', { jeton });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.email, EMAIL);
    assert.equal((await post(base, '/inscription/confirmation', { jeton })).status, 410);
    const u = await sys.utilisateur.findUniqueOrThrow({ where: { email: EMAIL }, include: { agence: { include: { comptes: true } } } });
    assert.equal(u.role, 'AGENT_TITULAIRE');
    assert.equal(u.agence.statut, 'EN_CONFIGURATION');
    assert.equal(u.agence.comptes.length, 2);
    nouveau.agenceId = u.agenceId;
    // Première connexion : double authentification obligatoire, comme pour tout compte.
    const c = await connecter(base, EMAIL, MDP);
    nouveau.session = c.session;
    nouveau.secret = c.secret;
    const moi = await requete('GET', '/auth/moi', nouveau.session);
    assert.equal(moi.body.agence.statut, 'EN_CONFIGURATION');
    assert.equal(await sys.auditLog.count({ where: { agenceId: u.agenceId, action: 'INSCRIPTION' } }), 1);
  });
});

describe('Démarrage du cabinet', () => {
  let mandatStar = '';
  let mandatNouveau = '';
  test('rien de l’autre cabinet n’est visible ; démarrage incomplet refusé', async () => {
    const e = await requete('GET', '/configuration', nouveau.session);
    assert.equal(e.status, 200);
    assert.equal(e.body.pret, false);
    assert.equal(e.body.mandats.length, 0);
    assert.equal((await requete('GET', '/clients', nouveau.session)).body.length, 0);
    const t = await requete('POST', '/configuration/terminer', nouveau.session);
    assert.equal(t.status, 422);
    assert.match(t.body.detail, /Compagnies mandantes/);
  });

  test('profil et mandats : compagnie du référentiel, compagnie ajoutée, doublon refusé', async () => {
    assert.equal((await requete('PATCH', '/configuration/profil', nouveau.session, { regimeFiscal: 'REEL' })).status, 200);
    const compagnies = (await requete('GET', '/configuration/compagnies', nouveau.session)).body;
    const star = compagnies.find((c: any) => c.nom === 'STAR Assurances');
    assert.ok(star, 'référentiel des compagnies chargé');
    const m = await requete('POST', '/configuration/mandats', nouveau.session, { compagnieId: star.id, numeroMandat: 'AG-STAR-0457', dateEffet: '2024-01-01', delaiReversementJ: 15 });
    assert.equal(m.status, 201, JSON.stringify(m.body));
    mandatStar = m.body.mandats[0].id;
    assert.equal((await requete('POST', '/configuration/mandats', nouveau.session, { compagnieId: star.id, numeroMandat: 'AUTRE', dateEffet: '2024-01-01' })).status, 409);
    const n = await requete('POST', '/configuration/mandats', nouveau.session, { nouvelleCompagnie: 'Assurances Exemple  Nouvelle', numeroMandat: 'AG-EX-1', dateEffet: '2025-06-01' });
    assert.equal(n.status, 201);
    mandatNouveau = n.body.mandats.find((x: any) => x.compagnie === 'Assurances Exemple Nouvelle').id;
    assert.equal(n.body.etapes.find((x: any) => x.code === 'BAREMES').faite, false);
  });

  test('barème : taux général obligatoire ; barème propre au cabinet, invisible des autres', async () => {
    const sansGeneral = await requete('PUT', `/configuration/mandats/${mandatStar}/bareme`, nouveau.session, { dateEffet: '2024-01-01', lignes: [{ branche: 'MRH', tauxBps: 1000 }] });
    assert.equal(sansGeneral.status, 422);
    const ok = await requete('PUT', `/configuration/mandats/${mandatStar}/bareme`, nouveau.session, { dateEffet: '2024-01-01', lignes: [{ tauxBps: 1200 }, { branche: 'MRH', tauxBps: 1000 }] });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.mandats.find((x: any) => x.id === mandatStar).bareme.length, 2);
    // Nouveau barème au 1er janvier prochain : l'ancien se termine la veille.
    const annee = Number(T.slice(0, 4)) + 1;
    await requete('PUT', `/configuration/mandats/${mandatStar}/bareme`, nouveau.session, { dateEffet: `${annee}-01-01`, lignes: [{ tauxBps: 1250 }] });
    const lignes = await sys.baremeCommission.findMany({ where: { agenceId: nouveau.agenceId }, orderBy: { dateEffet: 'asc' } });
    assert.equal(lignes.length, 3);
    assert.equal(lignes[0].dateFin?.toISOString().slice(0, 10), `${annee - 1}-12-31`);
    await requete('PUT', `/configuration/mandats/${mandatNouveau}/bareme`, nouveau.session, { dateEffet: '2025-06-01', lignes: [{ tauxBps: 1100 }] });
    // Sous RLS, le cabinet de démonstration ne voit que les barèmes de référence et les siens.
    const vus = await appli.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.agence_id', ${demoAgenceId}, true)`;
      return tx.baremeCommission.count({ where: { agenceId: nouveau.agenceId } });
    });
    assert.equal(vus, 0);
    await assert.rejects(appli.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.agence_id', ${demoAgenceId}, true)`;
      const star = await tx.compagnie.findFirstOrThrow({ where: { nom: 'STAR Assurances' } });
      await tx.baremeCommission.create({ data: { agenceId: nouveau.agenceId, compagnieId: star.id, tauxBps: 9000, dateEffet: new Date('2024-01-01') } });
    }));
  });

  test('comptes : RIB de 20 chiffres, clé erronée signalée sans blocage', async () => {
    const e = (await requete('GET', '/configuration', nouveau.session)).body;
    const tiers = e.comptes.find((k: any) => k.nature === 'TIERS');
    const propre = e.comptes.find((k: any) => k.nature === 'PROPRE');
    assert.equal((await requete('PATCH', `/configuration/comptes/${tiers.id}`, nouveau.session, { rib: '1234' })).status, 422);
    const b = '070010001234567890';
    const ok = await requete('PATCH', `/configuration/comptes/${tiers.id}`, nouveau.session, { rib: b + cleRIB(b) });
    assert.equal(ok.body.comptes.find((k: any) => k.id === tiers.id).ribCleValide, true);
    const faux = await requete('PATCH', `/configuration/comptes/${propre.id}`, nouveau.session, { rib: b.replace('890', '891') + cleRIB(b) });
    assert.equal(faux.status, 200);
    assert.equal(faux.body.comptes.find((k: any) => k.id === propre.id).ribCleValide, false);
  });

  test('démarrage terminé ; la quittance applique le barème du cabinet', async () => {
    const t = await requete('POST', '/configuration/terminer', nouveau.session);
    assert.equal(t.status, 200, JSON.stringify(t.body));
    assert.equal(t.body.statut, 'ACTIVE');
    const star = await sys.compagnie.findFirstOrThrow({ where: { nom: 'STAR Assurances' } });
    const cl = await requete('POST', '/clients', nouveau.session, { type: 'PERSONNE_PHYSIQUE', nom: 'Ben Ammar', prenom: 'Sonia', dateNaissance: '1985-03-02', cin: '07654321', profession: 'Pharmacienne',
      telephone: '98123456', adresse: { ligne1: '3 rue de Kairouan', codePostal: '4000', ville: 'Sousse' } });
    assert.equal(cl.status, 201, JSON.stringify(cl.body));
    const p = await requete('POST', '/polices', nouveau.session, { clientId: cl.body.id, compagnieId: star.id, numero: 'MRH-STAR-1', branche: 'MRH', dateEffet: T, dateEcheance: `${Number(T.slice(0, 4)) + 1}${T.slice(4)}`, periodicite: 'ANNUELLE', declarationRisque: { surface: 110 } });
    assert.equal(p.status, 201, JSON.stringify(p.body));
    const q = await requete('POST', `/polices/${p.body.id}/quittances`, nouveau.session, { numero: 'Q-MRH-STAR-1', natureActe: 'AFFAIRE_NOUVELLE', dateEcheance: T, periodeDu: T, periodeAu: T, primeNette: 300_000, accessoires: 10_000 });
    assert.equal(q.status, 201, JSON.stringify(q.body));
    assert.equal(q.body.commission.tauxBps, 1000);
  });

  test('assistant et comptable ne modifient pas la configuration', async () => {
    const assistant = await connecter(base, 'assistant@demo.tn');
    assert.equal((await requete('GET', '/configuration', assistant.session)).status, 200);
    assert.equal((await requete('PATCH', '/configuration/profil', assistant.session, { regimeFiscal: 'REEL' })).status, 403);
    // L'assistant de la démo ne peut pas viser un mandat du nouveau cabinet.
    assert.equal((await requete('PUT', `/configuration/mandats/${mandatStar}/bareme`, assistant.session, { dateEffet: '2024-01-01', lignes: [{ tauxBps: 1 }] })).status, 403);
  });
});

describe('Mot de passe oublié', () => {
  test('même réponse pour une adresse inconnue ; lien envoyé sinon', async () => {
    const inconnu = await post(base, '/auth/mot-de-passe-oublie', { email: 'personne@nulle-part.tn' });
    const connu = await post(base, '/auth/mot-de-passe-oublie', { email: EMAIL.toUpperCase() });
    assert.deepEqual([inconnu.status, connu.status], [202, 202]);
    assert.deepEqual(inconnu.body, connu.body);
    assert.equal(await sys.courrielSortant.count({ where: { destinataire: 'personne@nulle-part.tn' } }), 0);
    assert.match((await dernierCourriel(EMAIL)).sujet, /nouveau mot de passe/);
  });

  test('réinitialisation : mot de passe faible refusé, sessions fermées, lien à usage unique, code TOTP toujours exigé', async () => {
    const jeton = jetonDe((await dernierCourriel(EMAIL)).texte);
    assert.equal((await post(base, '/auth/reinitialisation', { jeton, motDePasse: 'abc' })).status, 422);
    const ok = await post(base, '/auth/reinitialisation', { jeton, motDePasse: 'Nouveau-Secret-2027' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal((await requete('GET', '/auth/moi', nouveau.session)).status, 401);
    assert.equal((await post(base, '/auth/reinitialisation', { jeton, motDePasse: 'Encore-Autre-2028' })).status, 410);
    assert.match((await dernierCourriel(EMAIL)).sujet, /mot de passe modifié/);
    assert.equal((await post(base, '/auth/connexion', { email: EMAIL, motDePasse: MDP })).status, 401);
    const c = await post(base, '/auth/connexion', { email: EMAIL, motDePasse: 'Nouveau-Secret-2027' });
    assert.equal(c.body.etape, 'CODE');
    await sys.utilisateur.update({ where: { email: EMAIL }, data: { totpDernierPas: null } });
    const code = await post(base, '/auth/code', { defi: c.body.defi, code: totp(nouveau.secret, Date.now()) });
    assert.equal(code.status, 200);
    const audit = await sys.auditLog.count({ where: { agenceId: nouveau.agenceId, action: 'MOT_DE_PASSE_REINITIALISE' } });
    assert.equal(audit, 1);
  });

  test('le rôle applicatif ne lit ni les inscriptions, ni les liens, ni les courriels', async () => {
    await assert.rejects(appli.demandeInscription.count());
    await assert.rejects(appli.jetonReinitialisation.count());
    await assert.rejects(appli.courrielSortant.count());
  });
});
