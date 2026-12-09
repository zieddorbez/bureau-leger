/**
 * Tests d'intégration de l'API sur une vraie base PostgreSQL (bureau_test).
 * La base est réinitialisée (migrations) puis peuplée par le jeu de démonstration daté du 25/11/2026.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'child_process';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { creerApp } from '../src/main';
import { seed } from '../prisma/seed';
import { connecter } from './outils';

const T = '2026-11-25';
let app: INestApplication;
let base: string;
let ids: Awaited<ReturnType<typeof seed>>;
const prisma = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
const sessions: Record<string, string> = {};

async function api(method: string, path: string, user: string | null, body?: unknown) {
  const res = await fetch(`${base}/api/v1${path}`, {
    method, headers: { 'content-type': 'application/json', ...(user ? { authorization: `Bearer ${sessions[user]}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const txt = await res.text();
  let json: any; try { json = JSON.parse(txt); } catch { json = txt; }
  return { status: res.status, body: json };
}

before(async () => {
  if (!process.env.DATABASE_URL?.includes('_test')) throw new Error('Refus : les tests exigent une base dont le nom contient _test');
  execSync('npx prisma migrate reset --force --skip-seed --skip-generate', { stdio: 'ignore', env: process.env });
  ids = await seed(T);
  app = await creerApp();
  await app.listen(0);
  base = await app.getUrl();
  base = base.replace('[::1]', 'localhost');
  // Vraie connexion (mot de passe + enrôlement du code à 6 chiffres) pour chaque profil de démonstration.
  for (const [cle, email] of [['agent', 'agent@demo.tn'], ['assistant', 'assistant@demo.tn'], ['comptable', 'comptable@demo.tn']] as const) {
    sessions[ids[cle]] = (await connecter(base, email)).session;
  }
});
after(async () => { await new Promise((r) => setTimeout(r, 500)); await app?.close(); await prisma.$disconnect(); });

describe('Sécurité et RBAC', () => {
  test('sans utilisateur identifié : 401', async () => {
    assert.equal((await api('GET', '/clients', null)).status, 401);
  });
  test('le profil comptable est en lecture seule', async () => {
    assert.equal((await api('GET', '/clients', ids.comptable)).status, 200);
    assert.equal((await api('POST', '/quittances/simulation', ids.comptable, { branche: 'MRH', primeNette: 1000 })).status, 403);
  });
});

describe('Clients et KYC (Règlement CGA 2019-02)', () => {
  const base = { type: 'PERSONNE_PHYSIQUE', nom: 'Test', prenom: 'Kyc', dateNaissance: '1990-01-01', profession: 'Médecin', telephone: '98123456', adresse: { ligne1: '1 rue de Rome', codePostal: '1000', ville: 'Tunis' } };
  test('client tunisien sans CIN refusé', async () => {
    const r = await api('POST', '/clients', ids.agent, base);
    assert.equal(r.status, 400);
    assert.ok(r.body.detail.some((d: any) => d.champ === 'cin'));
  });
  test('étranger sans pièce officielle refusé, avec pièce accepté', async () => {
    assert.equal((await api('POST', '/clients', ids.agent, { ...base, nationalite: 'FR' })).status, 400);
    assert.equal((await api('POST', '/clients', ids.agent, { ...base, nationalite: 'FR', pieceEtranger: { type: 'PASSEPORT', numero: '19AB12345' } })).status, 201);
  });
  test('mineur sans représentant légal refusé', async () => {
    assert.equal((await api('POST', '/clients', ids.agent, { ...base, cin: '11111111', dateNaissance: '2015-01-01' })).status, 400);
  });
  test('personne morale sans procuration du signataire refusée', async () => {
    const r = await api('POST', '/clients', ids.agent, { type: 'PERSONNE_MORALE', denomination: 'X SARL', formeJuridique: 'SARL', natureActivite: 'Négoce', identifiantUnique: '7654321B',
      siegeSocial: base.adresse, dirigeants: [{ nom: 'A B', qualite: 'DIRIGEANT' }], signataire: { nom: 'A B', procuration: false }, telephone: '71123456' });
    assert.equal(r.status, 400);
  });
  test('CIN chiffrée en base, masquée dans la fiche, unicité par empreinte', async () => {
    const r = await api('POST', '/clients', ids.agent, { ...base, cin: '09876543' });
    assert.equal(r.status, 201);
    const brut = await prisma.client.findUniqueOrThrow({ where: { id: r.body.id } });
    assert.ok(!Buffer.from(brut.cinEnc!).toString('utf8').includes('09876543'));
    const fiche = await api('GET', `/clients/${r.body.id}`, ids.agent);
    assert.equal(fiche.body.identifiantMasque, '*****543');
    assert.equal(fiche.body.cinEnc, undefined);
    assert.equal((await api('POST', '/clients', ids.agent, { ...base, cin: '09876543' })).status, 409);
    const recherche = await api('GET', '/clients?q=09876543', ids.agent);
    assert.equal(recherche.body.length, 1);
  });
});

describe('Polices et quittances', () => {
  test('pas de police sans mandat actif (Art. 69-70)', async () => {
    const cpg = await prisma.compagnie.create({ data: { nom: 'Compagnie sans mandat' } });
    const client = await prisma.client.findFirstOrThrow({ where: { nom: 'Gharbi' } });
    const r = await api('POST', '/polices', ids.agent, { clientId: client.id, compagnieId: cpg.id, numero: 'X-1', branche: 'MRH', dateEffet: '2026-01-01', dateEcheance: '2027-01-01', periodicite: 'ANNUELLE', declarationRisque: { surface: 90 } });
    assert.equal(r.status, 422);
  });
  test('simulation : décomposition au millime (TUA 12 %)', async () => {
    const r = await api('POST', '/quittances/simulation', ids.assistant, { branche: 'AUTO_RC', primeNette: 450_000, accessoires: 15_000, date: T });
    assert.equal(r.status, 201);
    assert.deepEqual([r.body.primeHT, r.body.tua, r.body.primeTTC, r.body.assietteCommission], [465_000, 55_800, 520_800, 450_000]);
  });
  test('émission : commission au barème le plus spécifique, RAS 15 %', async () => {
    const police = await prisma.police.findFirstOrThrow({ where: { numero: 'AU-2025-0412' } });
    const r = await api('POST', `/polices/${police.id}/quittances`, ids.agent, { numero: 'Q-TEST-1', natureActe: 'RENOUVELLEMENT', dateEcheance: '2027-10-24', periodeDu: '2027-10-24', periodeAu: '2028-10-23', primeNette: 450_000, accessoires: 15_000 });
    assert.equal(r.status, 201);
    assert.deepEqual([r.body.commission.tauxBps, r.body.commission.brute, r.body.commission.ras, r.body.commission.nette], [1300, 58_500, 8_775, 49_725]);
    assert.equal(r.body.dossierArt11.etat, 'A_JOUR');
  });
  test('la base refuse une quittance dont le TTC ne correspond pas à ses composantes', async () => {
    await assert.rejects(prisma.$executeRawUnsafe(`UPDATE "Quittance" SET "primeTTC" = "primeTTC" + 1 WHERE numero = 'Q-TEST-1'`));
  });
});

describe('Action du Jour', () => {
  test('la suspension imminente arrive en tête, puis les décisions Art. 11', async () => {
    const top = await api('GET', `/me/action-du-jour?date=${T}`, ids.agent);
    assert.ok(top.body.actions.length <= 10); // objectif : moins de 30 minutes
    assert.equal(top.body.actions[0].type, 'ART11_SUSPENSION_IMMINENTE');
    const r = await api('GET', `/me/action-du-jour?date=${T}&limite=50`, ids.agent);
    assert.equal(r.status, 200);
    assert.equal(r.body.actions[0].type, 'ART11_SUSPENSION_IMMINENTE');
    assert.match(r.body.actions[0].titre, /Suspension demain : Gharbi Sami/);
    const types = r.body.actions.map((a: any) => a.type);
    assert.ok(types.includes('ART11_LRAR_A_ENVOYER'));
    assert.ok(types.includes('ART11_DECISION'));
    assert.ok(types.includes('KYC_EXPIRE'));
    assert.ok(r.body.indicateurs.compteTiersAReverser > 0);
  });
});

describe('Automate Article 11 de bout en bout', () => {
  test('J+20 couvert, J+21 suspendu, attestation refusée, paiement = remise en vigueur', async () => {
    const d1 = await api('GET', `/art11/dossiers/${ids.dossiers.s1}?date=${T}`, ids.agent);
    assert.equal(d1.body.etat, 'MISE_EN_DEMEURE_ENVOYEE');
    assert.equal(d1.body.dateFinDelaiSuspension, '2026-11-25');
    assert.equal(d1.body.dateEffetSuspension, '2026-11-26');
    assert.equal((await api('POST', '/jobs/art11/tick', ids.agent, { date: T })).body.transitions, 0);
    await api('POST', '/jobs/art11/tick', ids.agent, { date: '2026-11-26' });
    const d2 = await api('GET', `/art11/dossiers/${ids.dossiers.s1}`, ids.agent);
    assert.equal(d2.body.etat, 'GARANTIE_SUSPENDUE');
    assert.equal(d2.body.police.statut, 'SUSPENDUE_ART11');
    assert.equal((await api('GET', `/polices/${d2.body.police.id}/attestation`, ids.agent)).status, 409);

    const enc = await api('POST', `/quittances/${d2.body.quittanceId}/encaissements`, ids.assistant, { montant: d2.body.resteDu, mode: 'VIREMENT', date: '2026-11-27' });
    assert.equal(enc.status, 201);
    assert.equal(enc.body.resteDu, 0);
    const d3 = await api('GET', `/art11/dossiers/${ids.dossiers.s1}`, ids.agent);
    assert.equal(d3.body.etat, 'A_JOUR');
    assert.equal((await api('GET', `/polices/${d3.body.police.id}/attestation`, ids.agent)).status, 200);
    assert.ok(d3.body.evenements.length >= 4);
  });
  test('résiliation réservée à l’agent titulaire et seulement à l’état RESILIABLE', async () => {
    assert.equal((await api('POST', `/art11/dossiers/${ids.dossiers.s2}/resiliation`, ids.agent, { date: T })).status, 409);
    assert.equal((await api('POST', `/art11/dossiers/${ids.dossiers.s4}/resiliation`, ids.assistant, { date: T })).status, 403);
    const r = await api('POST', `/art11/dossiers/${ids.dossiers.s4}/resiliation`, ids.agent, { date: T });
    assert.equal(r.status, 201);
    const d = await api('GET', `/art11/dossiers/${ids.dossiers.s4}`, ids.agent);
    assert.equal(d.body.etat, 'RESILIE');
    assert.equal(d.body.police.statut, 'RESILIEE');
  });
  test('LRAR : refusée si l’adresse du client a changé depuis la génération de la lettre', async () => {
    const lettre = await api('POST', `/art11/dossiers/${ids.dossiers.s3}/lettre`, ids.assistant, { langue: 'AR', date: T });
    assert.equal(lettre.status, 201);
    assert.match(lettre.body.html, /dir="rtl"/);
    assert.match(lettre.body.html, /الفصل 11/);
    const d = await api('GET', `/art11/dossiers/${ids.dossiers.s3}`, ids.agent);
    await api('PATCH', `/clients/${d.body.client.id}/adresse`, ids.agent, { ligne1: '3 rue de Carthage', codePostal: '4000', ville: 'Sousse' });
    const envoi = await api('POST', `/art11/dossiers/${ids.dossiers.s3}/envoi`, ids.assistant, { numeroEnvoi: 'RR999999999TN', dateEnvoi: T });
    assert.equal(envoi.status, 409);
    assert.match(envoi.body.detail, /dernier domicile/);
    // Lettre régénérée à la nouvelle adresse : l'envoi passe et lance le décompte.
    await api('POST', `/art11/dossiers/${ids.dossiers.s3}/lettre`, ids.assistant, { langue: 'FR', date: T });
    const ok = await api('POST', `/art11/dossiers/${ids.dossiers.s3}/envoi`, ids.assistant, { numeroEnvoi: 'RR999999999TN', dateEnvoi: T });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.dossier.dateEffetSuspension, '2026-12-16T00:00:00.000Z');
  });
  test('le journal des transitions Art. 11 est inaltérable', async () => {
    await assert.rejects(prisma.$executeRawUnsafe(`DELETE FROM "EvenementArt11"`));
  });
});

describe('Encaissements et trésorerie', () => {
  test('espèces au-delà du plafond paramétré refusées', async () => {
    const q = await prisma.quittance.findFirstOrThrow({ where: { numero: 'Q-SG-2025-0077' } });
    const r = await api('POST', `/quittances/${q.id}/encaissements`, ids.assistant, { montant: 5_000_000, mode: 'ESPECES', date: T });
    assert.equal(r.status, 422);
  });
  test('chèque sans références refusé', async () => {
    const q = await prisma.quittance.findFirstOrThrow({ where: { numero: 'Q-SG-2025-0077' } });
    assert.equal((await api('POST', `/quittances/${q.id}/encaissements`, ids.assistant, { montant: 1000, mode: 'CHEQUE', date: T })).status, 400);
  });
  test('le compte tiers refuse une charge de l’agence (séparation des flux)', async () => {
    const tiers = await prisma.compteTresorerie.findFirstOrThrow({ where: { nature: 'TIERS_PRIMES_COMPAGNIE' } });
    await assert.rejects(prisma.mouvementTresorerie.create({ data: { compteId: tiers.id, date: new Date(), sens: 'DEBIT', montant: 1000n, categorie: 'LOYER' } }));
  });
});

describe('Journal d’audit (Loi 2004-63, art. 19)', () => {
  test('les consultations sont journalisées, la chaîne est intègre et non modifiable', async () => {
    await new Promise((r) => setTimeout(r, 300));
    const lectures = await prisma.auditLog.count({ where: { action: 'READ', entite: 'clients' } });
    assert.ok(lectures > 0);
    const v = await api('GET', '/jobs/audit/verification', ids.agent);
    assert.equal(v.body.ok, true, JSON.stringify(v.body));
    await assert.rejects(prisma.$executeRawUnsafe(`UPDATE "AuditLog" SET action = 'X'`));
  });
});

describe('Tranche 2 : commissions, bordereaux, certificats de RAS', () => {
  const csv = () => require('fs').readFileSync(require('path').join(__dirname, '../../../../docs/exemples/bordereau-compagnie-demo-a.csv'), 'utf8') as string;
  let compA: string;
  let compB: string;
  let bordereauId: string;

  before(async () => {
    compA = (await prisma.compagnie.findUniqueOrThrow({ where: { nom: 'Compagnie Démo A' } })).id;
    compB = (await prisma.compagnie.findUniqueOrThrow({ where: { nom: 'Compagnie Démo B' } })).id;
  });

  test('commissions du mois : synthèse par compagnie cohérente avec les lignes', async () => {
    const r = await api('GET', '/commissions?mois=2026-11', ids.comptable);
    assert.equal(r.status, 200);
    const somme = r.body.lignes.reduce((s: number, l: any) => s + l.brute, 0);
    assert.equal(r.body.total.brute, somme);
    const a = r.body.synthese.find((x: any) => x.compagnieId === compA);
    assert.ok(a.nb >= 5);
    const ristourne = r.body.lignes.find((l: any) => l.quittance === 'Q-FL-2026-0009-R1');
    assert.equal(ristourne.brute, -40_000);
    assert.equal(ristourne.ras, -6_000);
    assert.equal((await api('GET', '/commissions?mois=2026-13', ids.agent)).status, 400);
  });

  test('le comptable ne peut pas importer de bordereau', async () => {
    const r = await api('POST', '/bordereaux', ids.comptable, { compagnieId: compA, periode: '2026-11', nomFichier: 'b.csv', contenu: csv() });
    assert.equal(r.status, 403);
  });

  test('import et rapprochement : chaque écart du fichier d’exemple est typé et chiffré', async () => {
    const r = await api('POST', '/bordereaux', ids.assistant, { compagnieId: compA, periode: '2026-11', nomFichier: 'bordereau-compagnie-demo-a.csv', contenu: csv() });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    bordereauId = r.body.id;
    assert.equal(r.body.apparies, 5);
    assert.equal(r.body.statut, 'ECARTS');
    assert.deepEqual(r.body.rejets, []);
    const parType = Object.fromEntries(r.body.ecarts.map((e: any) => [e.type, e]));
    assert.deepEqual(Object.keys(parType).sort(), ['ANNULATION_NON_JUSTIFIEE', 'ASSIETTE_DIFFERENTE', 'COMMISSION_MANQUANTE', 'LIGNE_INCONNUE', 'TAUX_ERRONE']);
    assert.equal(parType.TAUX_ERRONE.impact, -192_000);
    assert.equal(parType.TAUX_ERRONE.numeroQuittance, 'Q-FL-2026-0009');
    const manquantes = r.body.ecarts.filter((e: any) => e.type === 'COMMISSION_MANQUANTE').map((e: any) => [e.numeroQuittance, e.impact]).sort();
    // Q-AU-2025-0412 a été soldée plus haut (test Art. 11) : sa commission est donc attendue elle aussi.
    assert.deepEqual(manquantes, [['Q-AU-2025-0412', -58_500], ['Q-AU-2026-0218', -49_400]]);
    assert.equal(parType.ASSIETTE_DIFFERENTE.impact, 6_000);
    assert.equal(parType.ANNULATION_NON_JUSTIFIEE.impact, -67_500);
    assert.equal(r.body.synthese.manqueAGagner, -367_400);
    assert.equal(r.body.ecarts[0].type, 'TAUX_ERRONE'); // trié par impact

    const ok = await prisma.commission.findFirstOrThrow({ where: { quittance: { numero: 'Q-AU-2025-0733' } } });
    assert.equal(ok.statut, 'RAPPROCHEE');
    assert.equal(ok.bordereauId, bordereauId);
    const ko = await prisma.commission.findFirstOrThrow({ where: { quittance: { numero: 'Q-FL-2026-0009' } } });
    assert.equal(ko.statut, 'ECART');
  });

  test('un même fichier ne s’importe qu’une fois', async () => {
    const r = await api('POST', '/bordereaux', ids.assistant, { compagnieId: compA, periode: '2026-11', nomFichier: 'copie.csv', contenu: csv() });
    assert.equal(r.status, 409);
  });

  test('fichier sans colonnes reconnues : refus motivé, rien n’est créé', async () => {
    const avant = await prisma.bordereau.count();
    const r = await api('POST', '/bordereaux', ids.assistant, { compagnieId: compB, periode: '2026-11', nomFichier: 'x.csv', contenu: 'Police;Montant\nP1;10' });
    assert.equal(r.status, 422);
    assert.match(JSON.stringify(r.body.detail), /Colonnes obligatoires/);
    assert.equal(await prisma.bordereau.count(), avant);
  });

  test('Action du Jour : les écarts défavorables remontent avec le montant en jeu', async () => {
    const r = await api('GET', `/me/action-du-jour?date=${T}&limite=50`, ids.agent);
    const carte = r.body.actions.find((a: any) => a.type === 'ECART_BORDEREAU');
    assert.ok(carte, 'carte écart bordereau attendue');
    assert.equal(carte.montant, 367_400);
    assert.equal(carte.lien, `/bordereaux/${bordereauId}`);
  });

  test('renoncer à une commission : réservé à l’agent, motif obligatoire', async () => {
    const b = (await api('GET', `/bordereaux/${bordereauId}`, ids.agent)).body;
    const manquante = b.ecarts.find((e: any) => e.type === 'COMMISSION_MANQUANTE');
    assert.equal((await api('PATCH', `/bordereaux/${bordereauId}/ecarts/${manquante.id}`, ids.assistant, { statut: 'ACCEPTE', commentaire: 'x' })).status, 403);
    assert.equal((await api('PATCH', `/bordereaux/${bordereauId}/ecarts/${manquante.id}`, ids.agent, { statut: 'ACCEPTE' })).status, 422);
    const inconnue = b.ecarts.find((e: any) => e.type === 'LIGNE_INCONNUE');
    const r = await api('PATCH', `/bordereaux/${bordereauId}/ecarts/${inconnue.id}`, ids.assistant, { statut: 'REGLE', commentaire: 'Police d’un autre cabinet, signalée' });
    assert.equal(r.status, 200);
    assert.equal(r.body.ecarts.find((e: any) => e.id === inconnue.id).statut, 'REGLE');
  });

  test('réclamation : courrier pré-rempli, écarts passés en RECLAME, carte retirée', async () => {
    const r = await api('POST', `/bordereaux/${bordereauId}/reclamation`, ids.assistant, {});
    assert.equal(r.status, 201);
    assert.equal(r.body.nbEcarts, 4);
    const doc = await fetch(`${base}/api/v1/documents/${r.body.documentId}`, { headers: { authorization: `Bearer ${sessions[ids.agent]}` } });
    assert.equal(doc.status, 200);
    const html = await doc.text();
    assert.match(html, /Taux de commission erroné/);
    assert.match(html, /Q-AU-2026-0218/);
    assert.match(html, /367,400/);
    const b = (await api('GET', `/bordereaux/${bordereauId}`, ids.agent)).body;
    assert.equal(b.ecarts.filter((e: any) => e.statut === 'RECLAME').length, 4);
    assert.equal((await api('POST', `/bordereaux/${bordereauId}/reclamation`, ids.assistant, {})).status, 409);
    const jour = await api('GET', `/me/action-du-jour?date=${T}&limite=50`, ids.agent);
    assert.ok(!jour.body.actions.some((a: any) => a.id === `b-${bordereauId}`));
  });

  test('certificat de RAS : comparé à la retenue calculée sur les commissions rapprochées', async () => {
    const fichier = { nom: 'certificat.pdf', mime: 'application/pdf', contenuBase64: Buffer.from('%PDF-1.4 certificat démo').toString('base64') };
    assert.equal((await api('POST', '/commissions/certificats-ras', ids.agent, { compagnieId: compB, periode: '2026-11', montantRAS: 1000, fichier })).status, 422);
    // Brutes rapprochées : 170,400 + 960,000 + 21,600 + 72,000 − 40,000 = 1 184,000 → RAS 15 % = 177,600
    const r = await api('POST', '/commissions/certificats-ras', ids.agent, { compagnieId: compA, periode: '2026-11', montantRAS: 170_000, fichier });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.calcul.brute, 1_184_000);
    assert.equal(r.body.rasCalculee, 177_600);
    assert.equal(r.body.ecart, -7_600);
    assert.equal(r.body.conforme, false);
    assert.equal((await api('POST', '/commissions/certificats-ras', ids.agent, { compagnieId: compA, periode: '2026-11', montantRAS: 177_600, fichier })).status, 409);
    const jour = await api('GET', `/me/action-du-jour?date=${T}&limite=50`, ids.agent);
    assert.ok(jour.body.actions.some((a: any) => a.id === `c-${r.body.id}`));
    const pdf = await fetch(`${base}/api/v1/documents/${r.body.documentId}`, { headers: { authorization: `Bearer ${sessions[ids.comptable]}` } });
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  });
});

describe('Tranche 3 : trésorerie à deux poches', () => {
  let compA: string;
  let compB: string;
  let reversementId: string;
  const soldes = async () => (await api('GET', '/tresorerie/soldes', ids.agent)).body as { TIERS: number; PROPRE: number };

  before(async () => {
    compA = (await prisma.compagnie.findUniqueOrThrow({ where: { nom: 'Compagnie Démo A' } })).id;
    compB = (await prisma.compagnie.findUniqueOrThrow({ where: { nom: 'Compagnie Démo B' } })).id;
  });

  test('primes à reverser par compagnie : date limite du mandat, compensation des commissions', async () => {
    const r = await api('GET', '/reversements/a-faire', ids.comptable);
    assert.equal(r.status, 200);
    const b = r.body.find((x: any) => x.compagnieId === compB);
    // Encaissé le 16/10/2026 → fin de mois + 15 j = dimanche 15/11 → vendredi 13/11
    assert.equal(b.dateLimite, '2026-11-13');
    assert.ok(b.joursRestants < 0);
    assert.equal(b.brut, 2_262_400);
    assert.equal(b.commissionsCompensees, 238_000); // 2 000,000 × 14 % = 280,000 − RAS 15 %
    assert.equal(b.net, 2_024_400);
    const a = r.body.find((x: any) => x.compagnieId === compA);
    assert.equal(a.dateLimite, '2026-12-30');
    assert.equal(a.compensation, false);
  });

  test('Action du Jour : reversement en retard et chèque rejeté remontent', async () => {
    const r = await api('GET', `/me/action-du-jour?date=${T}&limite=50`, ids.agent);
    const retard = r.body.actions.find((a: any) => a.id === `ra-${compB}`);
    assert.ok(retard);
    assert.match(retard.titre, /Reversement en retard/);
    const rejet = r.body.actions.find((a: any) => a.type === 'EFFET_REJETE');
    assert.ok(rejet);
    assert.match(rejet.titre, /Chèque rejeté : Gharbi/);
    assert.ok(r.body.indicateurs.valeursARemettre.nb >= 1);
  });

  test('chèque rejeté : prime de nouveau due, Art. 11 rouvert, compte tiers débité', async () => {
    const q = await prisma.quittance.findFirstOrThrow({ where: { numero: 'Q-MR-2026-0101' }, include: { dossierArt11: true, encaissements: { include: { valeur: true } } } });
    assert.equal(q.montantEncaisse, 0n);
    assert.equal(q.statut, 'EMISE');
    assert.ok(['ECHUE_NON_PAYEE', 'IMPAYE_CONSTATE'].includes(q.dossierArt11!.etat)); // selon les TICK déjà joués par les tests précédents
    assert.equal(q.encaissements[0].valeur!.statut, 'REJETE');
    const m = await prisma.mouvementTresorerie.findFirst({ where: { categorie: 'REJET_EFFET', pieceRef: { contains: q.encaissements[0].valeur!.numero } } });
    assert.equal(m?.montant, q.encaissements[0].montant);
    const v = q.encaissements[0].valeur!;
    assert.equal((await api('PATCH', `/valeurs/${v.id}`, ids.assistant, { action: 'REMETTRE', date: T })).status, 409);
  });

  test('cycle d’un chèque : coffre → remise → encaissé ; rejet sans motif refusé', async () => {
    const enc = await prisma.encaissement.findFirstOrThrow({ where: { quittance: { numero: 'Q-AU-2026-0218' } } });
    const id = enc.valeurId!;
    assert.equal((await api('PATCH', `/valeurs/${id}`, ids.assistant, { action: 'ENCAISSER', date: T })).status, 409);
    assert.equal((await api('PATCH', `/valeurs/${id}`, ids.assistant, { action: 'REJETER', date: T })).status, 400);
    assert.equal((await api('PATCH', `/valeurs/${id}`, ids.assistant, { action: 'REMETTRE', date: T })).body.statut, 'REMIS_ENCAISSEMENT');
    assert.equal((await api('PATCH', `/valeurs/${id}`, ids.assistant, { action: 'ENCAISSER', date: T })).body.statut, 'ENCAISSE');
  });

  test('état de reversement : préparé par l’assistant, archivé, unique', async () => {
    const r = await api('POST', '/reversements', ids.assistant, { compagnieId: compB });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    reversementId = r.body.id;
    assert.equal(r.body.montantBrut, 2_262_400);
    assert.equal(r.body.commissionsCompensees, 238_000);
    assert.equal(r.body.montantDu, 2_024_400);
    assert.equal(r.body.dateLimite.slice(0, 10), '2026-11-13');
    const doc = await (await fetch(`${base}/api/v1/documents/${r.body.documentId}`, { headers: { authorization: `Bearer ${sessions[ids.agent]}` } })).text();
    assert.match(doc, /État de reversement/);
    assert.match(doc, /RC-2026-0031/);
    assert.equal((await api('POST', '/reversements', ids.assistant, { compagnieId: compB })).status, 409);
  });

  test('virement : réservé à l’agent ; tiers débité du brut, commission compensée sur le compte propre', async () => {
    assert.equal((await api('POST', `/reversements/${reversementId}/paiement`, ids.assistant, { date: T, reference: 'VIR-001' })).status, 403);
    const avant = await soldes();
    const r = await api('POST', `/reversements/${reversementId}/paiement`, ids.agent, { date: T, reference: 'VIR-2026-1125' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.statut, 'PAYE');
    const apres = await soldes();
    assert.equal(avant.TIERS - apres.TIERS, 2_262_400);
    assert.equal(apres.PROPRE - avant.PROPRE, 238_000);
    const com = await prisma.commission.findFirstOrThrow({ where: { quittance: { numero: 'Q-RC-2026-0031' } } });
    assert.equal(com.statut, 'PERCUE');
    assert.equal((await api('POST', `/reversements/${reversementId}/paiement`, ids.agent, { date: T, reference: 'VIR-2026-1125' })).status, 409);
    const jour = await api('GET', `/me/action-du-jour?date=${T}&limite=50`, ids.agent);
    assert.ok(!jour.body.actions.some((a: any) => a.id === `ra-${compB}`));
  });

  test('commissions d’un bordereau perçues : compte propre crédité, écart signalé', async () => {
    const b = await prisma.bordereau.findFirstOrThrow({ where: { compagnieId: compA } });
    const avant = await soldes();
    // Nettes attendues : 144,840 + 816,000 + 18,360 + 61,200 − 34,000
    const r = await api('POST', `/bordereaux/${b.id}/perception`, ids.assistant, { date: T, montant: 1_006_400, reference: 'VIR-CA-11' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.attendu, 1_006_400);
    assert.equal(r.body.ecart, 0);
    assert.equal((await soldes()).PROPRE - avant.PROPRE, 1_006_400);
    assert.equal((await api('POST', `/bordereaux/${b.id}/perception`, ids.assistant, { date: T, montant: 1, reference: 'x-x' })).status, 409);
  });

  test('compte propre : charges saisies, sens contrôlé, comptable en lecture seule', async () => {
    assert.equal((await api('POST', '/tresorerie/mouvements', ids.assistant, { date: T, sens: 'DEBIT', montant: 45_500, categorie: 'FOURNITURES', libelle: 'Papier, enveloppes LRAR' })).status, 201);
    assert.equal((await api('POST', '/tresorerie/mouvements', ids.assistant, { date: T, sens: 'CREDIT', montant: 1_000, categorie: 'LOYER', libelle: 'Remboursement ?' })).status, 422);
    assert.equal((await api('POST', '/tresorerie/mouvements', ids.comptable, { date: T, sens: 'DEBIT', montant: 1_000, categorie: 'LOYER', libelle: 'x' })).status, 403);
    assert.equal((await api('POST', '/tresorerie/mouvements', ids.assistant, { date: T, sens: 'CREDIT', montant: 1_000, categorie: 'PRIME_ENCAISSEE', libelle: 'x' })).status, 400);
  });

  test('base : une prime ne peut pas être écrite sur le compte propre', async () => {
    const propre = await prisma.compteTresorerie.findFirstOrThrow({ where: { nature: 'PROPRE_AGENCE' } });
    await assert.rejects(prisma.mouvementTresorerie.create({ data: { compteId: propre.id, date: new Date(), sens: 'CREDIT', montant: 1n, categorie: 'PRIME_ENCAISSEE' } }), /interdite sur le compte propre/);
  });

  test('tableau de trésorerie : soldes séparés, prévisionnel 30/60/90 avec charges et commissions attendues', async () => {
    const r = await api('GET', `/tresorerie?date=${T}&horizon=90`, ids.comptable);
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.body.soldes).sort(), ['PROPRE', 'TIERS']);
    assert.deepEqual(r.body.projection.jalons.map((j: any) => j.jours), [30, 60, 90]);
    assert.equal(r.body.charges.length, 4);
    assert.ok(r.body.fluxPrevus.some((f: any) => f.libelle === 'Loyer du bureau' && f.date === '2026-12-05' && f.montant === -1_200_000));
    assert.ok(r.body.fluxPrevus.some((f: any) => /Primes à reverser Compagnie Démo A/.test(f.libelle) && f.poche === 'TIERS'));
    // Trois loyers, trois CNSS, trois abonnements, trois salaires sur 90 jours
    const charges = r.body.fluxPrevus.filter((f: any) => f.poche === 'PROPRE' && f.montant < 0).reduce((s: number, f: any) => s + f.montant, 0);
    assert.equal(charges, -3 * (1_200_000 + 280_000 + 95_000 + 1_100_000));
    assert.equal((await api('GET', '/tresorerie?horizon=45', ids.agent)).status, 400);
  });
});

describe('Tranche 4 : sinistres et réclamations', () => {
  const pdf = { nom: 'constat.pdf', mime: 'application/pdf', contenuBase64: Buffer.from('%PDF-1.4 constat').toString('base64') };
  const policeId = async (numero: string) => (await prisma.police.findFirstOrThrow({ where: { numero } })).id;
  const clientId = async (nom: string) => (await prisma.client.findFirstOrThrow({ where: { nom } })).id;
  let sinistreId: string;
  let jeton: string;

  test('déclaration : délai contrôlé, checklist de pièces selon la branche, journal ouvert', async () => {
    const r = await api('POST', '/sinistres', ids.assistant, {
      policeId: await policeId('AU-2025-0733'), nature: 'ACCIDENT', dateSurvenance: '2026-11-10', dateDeclaration: '2026-11-19',
      circonstances: 'Accrochage sur un parking, constat amiable signé.', corporel: true,
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    sinistreId = r.body.id;
    // 10/11 + 5 jours ouvrables = 17/11 ; déclaré le 19/11 → 2 jours ouvrables de retard
    assert.equal(r.body.dateLimiteDeclaration.slice(0, 10), '2026-11-17');
    assert.equal(r.body.declarationHorsDelai, true);
    assert.deepEqual(r.body.pieces.filter((p: any) => p.obligatoire).map((p: any) => p.code).sort(), ['CARTE_GRISE', 'CERTIFICAT_MEDICAL', 'CONSTAT_AMIABLE', 'PERMIS', 'PV_POLICE']);
    assert.equal(r.body.evenements[0].type, 'CREATION');
    assert.equal((await api('POST', '/sinistres', ids.assistant, { policeId: await policeId('AU-2025-0733'), nature: 'ACCIDENT', dateSurvenance: '2026-11-20', dateDeclaration: '2026-11-19', circonstances: 'Dates inversées pour le test' })).status, 422);
  });

  test('couverture : sinistre pendant la suspension Art. 11 signalé dès la déclaration', async () => {
    const s = await prisma.sinistre.findFirstOrThrow({ where: { police: { numero: 'MP-2025-0151' } } });
    assert.match(s.alerteCouverture ?? '', /Garantie suspendue \(Art\. 11\)|résilié/);
    const ok = await prisma.sinistre.findFirstOrThrow({ where: { police: { numero: 'AU-2026-0218' } } });
    assert.equal(ok.alerteCouverture, null);
  });

  test('étapes : pièces obligatoires exigées avant l’expertise, refus motivé', async () => {
    const r = await api('PATCH', `/sinistres/${sinistreId}/etape`, ids.assistant, { vers: 'DESIGNATION_EXPERT', expertNom: 'Expert X' });
    assert.equal(r.status, 422);
    assert.match(r.body.detail, /Pièces obligatoires manquantes/);
    const s = (await api('GET', `/sinistres/${sinistreId}`, ids.assistant)).body;
    for (const p of s.pieces.filter((x: any) => x.obligatoire)) {
      assert.equal((await api('POST', `/sinistres/${sinistreId}/pieces/${p.id}`, ids.assistant, pdf)).status, 201);
    }
    const ok = await api('PATCH', `/sinistres/${sinistreId}/etape`, ids.assistant, { vers: 'DESIGNATION_EXPERT', expertNom: 'Cabinet Expertise Sfax', numeroCompagnie: 'SIN-77' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.etape, 'DESIGNATION_EXPERT');
    assert.equal((await api('PATCH', `/sinistres/${sinistreId}/etape`, ids.assistant, { vers: 'REGLEMENT' })).status, 422);
    assert.equal((await api('PATCH', `/sinistres/${sinistreId}/etape`, ids.assistant, { vers: 'CLOTURE', motif: 'court' })).status, 422);
  });

  test('journal sinistre inaltérable en base', async () => {
    await assert.rejects(prisma.evenementSinistre.deleteMany({ where: { sinistreId } }));
  });

  test('lien de suivi : jeton haché, vue client minimale, dépôt de pièce, révocation', async () => {
    const r = await api('POST', `/sinistres/${sinistreId}/lien-suivi`, ids.assistant);
    assert.equal(r.status, 201);
    jeton = r.body.jeton;
    assert.equal(await prisma.lienSuivi.count({ where: { tokenHash: jeton } }), 0); // seule l'empreinte est stockée
    const vue = await api('GET', `/public/suivi/${jeton}`, null);
    assert.equal(vue.status, 200);
    assert.equal(vue.body.etape, 'DESIGNATION_EXPERT');
    assert.equal(JSON.stringify(vue.body).includes('montant'), false);
    assert.equal(JSON.stringify(vue.body).includes('Jaziri'), false);
    const photos = vue.body.pieces.find((p: any) => !p.recue);
    const depot = await api('POST', `/public/suivi/${jeton}/pieces/${photos.id}`, null, { ...pdf, mime: 'image/jpeg', nom: 'photo.jpg' });
    assert.equal(depot.status, 201);
    assert.ok(depot.body.pieces.find((p: any) => p.id === photos.id).recue);
    const ev = await prisma.evenementSinistre.findFirstOrThrow({ where: { sinistreId, type: 'PIECE', auteurId: null } });
    assert.equal((ev.payload as any).parClient, true);
    assert.equal((await api('GET', '/public/suivi/xxxx', null)).status, 404);
    assert.equal((await api('DELETE', `/sinistres/${sinistreId}/lien-suivi`, ids.agent)).body.revoques, 1);
    assert.equal((await api('GET', `/public/suivi/${jeton}`, null)).status, 404);
  });

  test('registre : numéros continus, dates limites, client vérifié', async () => {
    const avant = await prisma.reclamation.count({ where: { numeroRegistre: { startsWith: 'REC-2026-' } } });
    const corps = (i: number) => ({ clientId: '', dateReception: '2026-11-21', canal: 'GUICHET', categorie: 'CONTRAT', objet: `Demande de résiliation non traitée n° ${i}` });
    const mabrouk = await clientId('Mabrouk');
    const res = await Promise.all([1, 2, 3].map((i) => api('POST', '/reclamations', ids.assistant, { ...corps(i), clientId: mabrouk })));
    assert.ok(res.every((r) => r.status === 201));
    const numeros = res.map((r) => r.body.numeroRegistre).sort();
    assert.deepEqual(numeros, [1, 2, 3].map((i) => `REC-2026-${String(avant + i).padStart(4, '0')}`));
    // Reçue un samedi : départ lundi 23/11 + 10 jours ouvrables = 07/12 ; réponse sous 60 jours calendaires
    assert.equal(res[0].body.dateLimiteAccuse.slice(0, 10), '2026-12-07');
    assert.equal(res[0].body.dateLimiteReponse.slice(0, 10), '2027-01-20');
    assert.equal((await api('POST', '/reclamations', ids.assistant, { ...corps(9), clientId: '00000000-0000-0000-0000-000000000000' })).status, 404);
  });

  test('registre inaltérable : ni suppression, ni changement de numéro', async () => {
    const r = await prisma.reclamation.findFirstOrThrow({ where: { numeroRegistre: 'REC-2026-0001' } });
    await assert.rejects(prisma.reclamation.delete({ where: { id: r.id } }), /suppression interdite/);
    await assert.rejects(prisma.reclamation.update({ where: { id: r.id }, data: { numeroRegistre: 'REC-2026-9999' } }), /pas modifiables/);
  });

  test('accusé puis réponse motivée : courriers dans la langue du client, réponse réservée à l’agent', async () => {
    const r = (await prisma.reclamation.findFirstOrThrow({ where: { client: { nom: 'Bouazizi' } } }));
    const acc = await api('POST', `/reclamations/${r.id}/accuse`, ids.assistant, {});
    assert.equal(acc.status, 201);
    const html = await (await fetch(`${base}/api/v1/documents/${acc.body.accuseDocumentId}`, { headers: { authorization: `Bearer ${sessions[ids.agent]}` } })).text();
    assert.match(html, /dir="rtl"/);
    assert.match(html, /إشعار باستلام/);
    assert.equal((await api('POST', `/reclamations/${r.id}/accuse`, ids.assistant, {})).status, 409);
    const texte = 'Nous avons relancé la compagnie : le dossier était bloqué faute du bulletin de soins original. Le remboursement a été ordonné le 24 novembre.';
    assert.equal((await api('POST', `/reclamations/${r.id}/reponse`, ids.assistant, { reponse: texte, issue: 'FAVORABLE' })).status, 403);
    assert.equal((await api('POST', `/reclamations/${r.id}/reponse`, ids.agent, { reponse: 'Vu.', issue: 'FAVORABLE' })).status, 422);
    const def = await api('POST', `/reclamations/${r.id}/reponse`, ids.agent, { reponse: texte, issue: 'DEFAVORABLE' });
    assert.equal(def.status, 422);
    assert.match(def.body.detail, /recours/);
    const ok = await api('POST', `/reclamations/${r.id}/reponse`, ids.agent, { reponse: texte, issue: 'FAVORABLE' });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.statut, 'REPONDUE');
    assert.equal((await api('POST', `/reclamations/${r.id}/cloture`, ids.assistant)).body.statut, 'CLOTUREE');
  });

  test('export du registre pour inspection', async () => {
    const res = await fetch(`${base}/api/v1/reclamations/registre.csv?annee=2026`, { headers: { authorization: `Bearer ${sessions[ids.comptable]}` } });
    assert.equal(res.status, 200);
    const csv = await res.text();
    assert.match(csv, /^\uFEFF?N° registre;Date de réception/); // le BOM (pour Excel) est retiré par fetch().text()
    assert.match(csv, /REC-2026-0001;/);
    assert.doesNotMatch(csv, /ANOMALIE/);
  });

  test('Action du Jour : réclamation à échéance et sinistre immobile remontent', async () => {
    const r = await api('GET', `/me/action-du-jour?date=${T}&limite=50`, ids.agent);
    const types = r.body.actions.map((a: any) => a.type);
    assert.ok(types.includes('RECLAMATION_DELAI'), types.join(','));
    assert.ok(types.includes('SINISTRE_DELAI_DEPASSE'), types.join(','));
    const rec = r.body.actions.find((a: any) => a.type === 'RECLAMATION_DELAI');
    assert.match(rec.titre, /Réponse motivée|Accusé/);
  });
});
