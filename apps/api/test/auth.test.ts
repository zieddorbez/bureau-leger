/**
 * Authentification (mot de passe + TOTP), sessions, équipe et cloisonnement RLS entre agences.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'child_process';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { creerApp } from '../src/main';
import { MOT_DE_PASSE_DEMO, seed } from '../prisma/seed';
import { aujourdhuiTunis } from '../src/commun/dates';
import { empreinte, totp } from '../src/auth/secrets';
import { connecter, post } from './outils';

let app: INestApplication;
let base: string;
let ids: Awaited<ReturnType<typeof seed>>;
const sys = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
const appli = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL }); // rôle bureau_app, soumis au RLS
const autre = { agenceId: '', clientId: '', documentId: '' };
let secretAgent: Buffer;

/** Session de l'agent par le parcours normal (code à 6 chiffres). L'anti-rejeu est remis à zéro : plusieurs connexions tiennent dans la même fenêtre de 30 s. */
async function sessionAgent(): Promise<string> {
  await sys.utilisateur.update({ where: { id: ids.agent }, data: { totpDernierPas: null } });
  const c = await post(base, '/auth/connexion', { email: 'agent@demo.tn', motDePasse: MOT_DE_PASSE_DEMO });
  const r = await post(base, '/auth/code', { defi: c.body.defi, code: totp(secretAgent, Date.now()) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.session;
}

async function get(chemin: string, jeton?: string) {
  const r = await fetch(`${base}/api/v1${chemin}`, { headers: jeton ? { authorization: `Bearer ${jeton}` } : {} });
  const t = await r.text();
  let json: any;
  try { json = JSON.parse(t); } catch { json = t; }
  return { status: r.status, body: json };
}

before(async () => {
  if (!process.env.DATABASE_URL?.includes('_test')) throw new Error('Refus : les tests exigent une base dont le nom contient _test');
  execSync('npx prisma migrate reset --force --skip-seed --skip-generate', { stdio: 'ignore', env: process.env });
  ids = await seed(aujourdhuiTunis());
  // Un second cabinet, créé hors RLS, dont aucune donnée ne doit fuiter vers le premier.
  const a = await sys.agence.create({ data: { raisonSociale: 'Cabinet Concurrent', matriculeFiscal: '1111111B', numeroRegistreCGA: 'AUTRE-0002', regimeFiscal: 'A_CONFIRMER', tauxRasBps: 1500, adresse: { ligne1: '1 rue', codePostal: '3000', ville: 'Sfax' } } });
  const c = await sys.client.create({ data: { agenceId: a.id, type: 'PERSONNE_PHYSIQUE', nom: 'Secret', prenom: 'Concurrent', adresse: { ligne1: '2 rue', codePostal: '3000', ville: 'Sfax' } } });
  const d = await sys.document.create({ data: { agenceId: a.id, categorie: 'KYC', cleStockage: 'x/y', sha256: 'f'.repeat(64), mime: 'application/pdf', taille: 1 } });
  Object.assign(autre, { agenceId: a.id, clientId: c.id, documentId: d.id });
  app = await creerApp();
  await app.listen(0);
  base = (await app.getUrl()).replace('[::1]', 'localhost');
});
after(async () => { await new Promise((r) => setTimeout(r, 300)); await app?.close(); await sys.$disconnect(); await appli.$disconnect(); });

describe('Connexion', () => {
  test('mauvais mot de passe et adresse inconnue : même réponse', async () => {
    const a = await post(base, '/auth/connexion', { email: 'agent@demo.tn', motDePasse: 'faux-mot-de-passe-1' });
    const b = await post(base, '/auth/connexion', { email: 'personne@demo.tn', motDePasse: 'faux-mot-de-passe-1' });
    assert.equal(a.status, 401);
    assert.equal(b.status, 401);
    assert.equal(a.body.title, b.body.title);
  });

  test('verrouillage après 5 échecs, même avec le bon mot de passe ensuite', async () => {
    for (let i = 0; i < 4; i++) await post(base, '/auth/connexion', { email: 'assistant@demo.tn', motDePasse: `mauvais-${i}-xxxxxx` });
    assert.equal((await post(base, '/auth/connexion', { email: 'assistant@demo.tn', motDePasse: 'mauvais-5-xxxxxx' })).status, 401);
    const r = await post(base, '/auth/connexion', { email: 'assistant@demo.tn', motDePasse: MOT_DE_PASSE_DEMO });
    assert.equal(r.status, 429);
    const audit = await sys.auditLog.count({ where: { acteurId: ids.assistant, action: 'LOGIN_VERROUILLE' } });
    assert.equal(audit, 1);
    await sys.utilisateur.update({ where: { id: ids.assistant }, data: { verrouilleJusquA: null } });
  });

  test("premier accès : enrôlement obligatoire, 10 codes de secours, rien d'accessible sans session", async () => {
    assert.equal((await get('/clients')).status, 401);
    const c = await connecter(base, 'agent@demo.tn');
    secretAgent = c.secret;
    assert.equal(c.codesSecours.length, 10);
    const moi = await get('/auth/moi', c.session);
    assert.equal(moi.status, 200);
    assert.equal(moi.body.codesSecoursRestants, 10);
    assert.equal(moi.body.role, 'AGENT_TITULAIRE');
    const u = await sys.utilisateur.findUniqueOrThrow({ where: { id: ids.agent } });
    assert.equal(u.totpActif, true);
    assert.ok(u.totpSecretEnc && !u.totpSecretEnc.toString().includes(Buffer.from(c.secret).toString('hex')), 'secret chiffré');
    assert.equal(await sys.sessionUtilisateur.count({ where: { tokenHash: c.session } }), 0, 'jeton jamais stocké en clair');
    assert.equal(await sys.sessionUtilisateur.count({ where: { tokenHash: empreinte(c.session) } }), 1);
  });

  test('connexions suivantes : code à 6 chiffres, code rejoué refusé, code de secours à usage unique', async () => {
    const u = await sys.utilisateur.findUniqueOrThrow({ where: { email: 'comptable@demo.tn' } });
    assert.equal(u.totpActif, false);
    const { secret, codesSecours } = await connecter(base, 'comptable@demo.tn');
    // Le code utilisé à l'activation ne peut pas resservir.
    const c1 = await post(base, '/auth/connexion', { email: 'comptable@demo.tn', motDePasse: MOT_DE_PASSE_DEMO });
    assert.equal(c1.body.etape, 'CODE');
    assert.equal((await post(base, '/auth/code', { defi: c1.body.defi, code: totp(secret, Date.now()) })).status, 401);
    assert.equal((await post(base, '/auth/code', { defi: c1.body.defi, code: '000000' })).status, 401);
    // Code de secours (saisie en minuscules acceptée), puis refus du même code.
    const ok = await post(base, '/auth/code', { defi: c1.body.defi, code: codesSecours[0].toLowerCase() });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.codesSecoursRestants, 9);
    const c2 = await post(base, '/auth/connexion', { email: 'comptable@demo.tn', motDePasse: MOT_DE_PASSE_DEMO });
    assert.equal((await post(base, '/auth/code', { defi: c2.body.defi, code: codesSecours[0] })).status, 401);
    assert.equal((await post(base, '/auth/code', { defi: ok.body.session.slice(0, 43), code: codesSecours[1] })).status, 401, 'un jeton de session ne vaut pas défi');
    // Le comptable (lecture seule) peut tout de même se déconnecter.
    assert.equal((await post(base, '/auth/deconnexion', {}, ok.body.session)).status, 200);
    assert.equal((await get('/clients', ok.body.session)).status, 401);
  });

  test('défi limité à 5 essais', async () => {
    const c = await post(base, '/auth/connexion', { email: 'comptable@demo.tn', motDePasse: MOT_DE_PASSE_DEMO });
    for (let i = 0; i < 4; i++) await post(base, '/auth/code', { defi: c.body.defi, code: '111111' });
    await sys.utilisateur.update({ where: { email: 'comptable@demo.tn' }, data: { verrouilleJusquA: null } });
    const r = await post(base, '/auth/code', { defi: c.body.defi, code: '111111' });
    assert.equal(r.status, 401);
    const r2 = await post(base, '/auth/code', { defi: c.body.defi, code: '111111' });
    assert.match(r2.body.title, /expirée/);
    await sys.utilisateur.update({ where: { email: 'comptable@demo.tn' }, data: { verrouilleJusquA: null, echecsConnexion: 0 } });
  });
});

describe('Sessions', () => {
  test("révocation depuis un autre poste, expiration après 2 h d'inactivité", async () => {
    const s1 = await sessionAgent();
    const s2 = await sessionAgent();
    const liste = await get('/auth/sessions', s2);
    const id1 = (await sys.sessionUtilisateur.findUniqueOrThrow({ where: { tokenHash: empreinte(s1) } })).id;
    assert.ok(liste.body.some((x: any) => x.id === id1 && !x.courante));
    assert.equal((await get('/clients', s1)).status, 200);
    assert.equal((await fetch(`${base}/api/v1/auth/sessions/${id1}`, { method: 'DELETE', headers: { authorization: `Bearer ${s2}` } })).status, 200);
    assert.equal((await get('/clients', s1)).status, 401);
    assert.equal((await get('/clients', s2)).status, 200);
    await sys.sessionUtilisateur.updateMany({ where: { utilisateurId: ids.agent, revoqueLe: null }, data: { derniereActivite: new Date(Date.now() - 3 * 3_600_000) } });
    assert.equal((await get('/clients', s2)).status, 401);
    assert.ok(await sys.sessionUtilisateur.findFirst({ where: { utilisateurId: ids.agent, motifRevocation: 'INACTIVITE' } }));
  });
});

describe('Équipe du cabinet', () => {
  let agent: string;
  let membreId: string;
  let provisoire: string;
  before(async () => {
    agent = await sessionAgent();
  });

  test("l'agent ajoute un assistant ; mot de passe provisoire à changer avant tout accès", async () => {
    const r = await post(base, '/equipe', { nom: 'Nour (stagiaire)', email: 'Nour@Demo.tn', role: 'ASSISTANT_POLYVALENT' }, agent);
    assert.equal(r.status, 201);
    assert.equal(r.body.email, 'nour@demo.tn');
    membreId = r.body.id;
    provisoire = r.body.motDePasseProvisoire;
    assert.equal((await post(base, '/equipe', { nom: 'Doublon', email: 'nour@demo.tn', role: 'COMPTABLE_LECTURE' }, agent)).status, 409);
    const { session } = await connecter(base, 'nour@demo.tn', provisoire);
    const bloque = await get('/clients', session);
    assert.equal(bloque.status, 403);
    assert.equal(bloque.body.detail, 'MOT_DE_PASSE_A_CHANGER');
    assert.equal((await post(base, '/auth/mot-de-passe', { actuel: provisoire, nouveau: 'nour12345' }, session)).status, 422);
    assert.equal((await post(base, '/auth/mot-de-passe', { actuel: 'faux', nouveau: 'Stagiaire-Tunis-2026' }, session)).status, 422);
    assert.equal((await post(base, '/auth/mot-de-passe', { actuel: provisoire, nouveau: 'Stagiaire-Tunis-2026' }, session)).status, 200);
    assert.equal((await get('/clients', session)).status, 200);
    assert.equal((await get('/equipe', session)).status, 403, "l'assistant ne gère pas l'équipe");
    // Désactivation : la session tombe immédiatement.
    const p = await fetch(`${base}/api/v1/equipe/${membreId}`, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${agent}` }, body: JSON.stringify({ actif: false }) });
    assert.equal(p.status, 200);
    assert.equal((await get('/clients', session)).status, 401);
    assert.equal((await post(base, '/auth/connexion', { email: 'nour@demo.tn', motDePasse: 'Stagiaire-Tunis-2026' })).status, 401);
  });

  test('réinitialisation (téléphone perdu) : nouveau provisoire, 2FA à réactiver', async () => {
    await fetch(`${base}/api/v1/equipe/${membreId}`, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${agent}` }, body: JSON.stringify({ actif: true }) });
    const r = await post(base, `/equipe/${membreId}/reinitialisation`, {}, agent);
    assert.equal(r.status, 201);
    const c = await post(base, '/auth/connexion', { email: 'nour@demo.tn', motDePasse: r.body.motDePasseProvisoire });
    assert.equal(c.body.etape, 'ENROLEMENT');
    assert.equal(await sys.codeSecours.count({ where: { utilisateurId: membreId } }), 0);
    const moi = await post(base, `/equipe/${ids.agent}/reinitialisation`, {}, agent);
    assert.equal(moi.status, 422, 'pas sur son propre compte');
    const liste = await get('/equipe', agent);
    assert.ok(liste.body.some((u: any) => u.email === 'nour@demo.tn'));
    assert.ok(!liste.body.some((u: any) => u.agenceId === autre.agenceId));
  });

  test("cloisonnement : aucune donnée d'un autre cabinet, même en connaissant l'identifiant", async () => {
    assert.equal((await get(`/clients/${autre.clientId}`, agent)).status, 404);
    const liste = await get('/clients', agent);
    assert.ok(!liste.body.some((c: any) => c.id === autre.clientId));
    assert.equal((await get(`/documents/${autre.documentId}`, agent)).status, 404);
  });
});

describe('Row Level Security (rôle bureau_app)', () => {
  test("sans agence fixée : aucune ligne visible", async () => {
    assert.equal(await appli.client.count(), 0);
    assert.equal(await appli.utilisateur.count(), 0);
    assert.ok((await sys.client.count()) > 5);
  });

  test("agence fixée : seules ses lignes, y compris dans les tables rattachées", async () => {
    const [nA, nB, nQ] = await appli.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.agence_id', ${ids.agenceId}, true)`;
      return [await tx.client.count(), await tx.client.count({ where: { agenceId: autre.agenceId } }), await tx.encaissement.count()];
    });
    assert.ok(nA > 5);
    assert.equal(nB, 0);
    assert.equal(nQ, await sys.encaissement.count({ where: { quittance: { agenceId: ids.agenceId } } }));
  });

  test("écriture pour le compte d'une autre agence refusée par la base", async () => {
    await assert.rejects(
      appli.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.agence_id', ${ids.agenceId}, true)`;
        await tx.client.create({ data: { agenceId: autre.agenceId, type: 'PERSONNE_PHYSIQUE', nom: 'Intrus', adresse: {} } });
      }),
      /row-level security|42501/,
    );
    await assert.rejects(
      appli.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.agence_id', ${ids.agenceId}, true)`;
        await tx.historiqueAdresse.create({ data: { clientId: autre.clientId, adresse: {} } as any });
      }),
    );
  });

  test('secrets de connexion inaccessibles au rôle applicatif', async () => {
    await assert.rejects(appli.codeSecours.count(), /permission denied|42501/);
    await assert.rejects(appli.defiConnexion.count(), /permission denied|42501/);
  });
});
