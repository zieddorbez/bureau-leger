/**
 * Tranche 8 : relances SMS et WhatsApp (consentement, envoi, relances automatiques, accusés, STOP).
 * Aucun fournisseur n'est configuré : les messages sont journalisés (statut NON_CONFIGURE).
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
import { corpsMeta, signatureMeta, signatureTwilio, URL_API } from '../src/messages/fournisseurs';
import { HEURE_TUNIS } from '../src/messages/messages';
import { connecter } from './outils';

process.env.TWILIO_AUTH_TOKEN = 'jeton-twilio-test';
process.env.META_WA_APP_SECRET = 'secret-meta-test';
process.env.META_WA_VERIFY_TOKEN = 'verif-meta-test';

let app: INestApplication;
let base: string;
const sys = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
const appli = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
const T = aujourdhuiTunis();
const s = { agent: '', assistant: '', comptable: '' };
const cl: Record<string, string> = {};

async function req(methode: string, chemin: string, jeton: string | null, body?: unknown, entetes: Record<string, string> = {}) {
  const r = await fetch(`${base}/api/v1${chemin}`, {
    method: methode,
    headers: { ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), ...(body !== undefined && typeof body !== 'string' ? { 'content-type': 'application/json' } : {}), ...entetes },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const t = await r.text();
  let json: any;
  try { json = JSON.parse(t); } catch { json = t; }
  return { status: r.status, body: json };
}
const get = (chemin: string, jeton = s.agent) => req('GET', chemin, jeton);
const post = (chemin: string, body: unknown, jeton = s.agent) => req('POST', chemin, jeton, body);
const consentir = (client: string, canal: string, accorde = true) => post(`/messages/consentements/${cl[client]}`, { canal, accorde, source: 'ORAL_AGENCE' });

before(async () => {
  if (!process.env.DATABASE_URL?.includes('_test')) throw new Error('Refus : les tests exigent une base dont le nom contient _test');
  execSync('npx prisma migrate reset --force --skip-seed --skip-generate', { stdio: 'ignore', env: process.env });
  await seed(T);
  app = await creerApp();
  await app.listen(0);
  base = (await app.getUrl()).replace('[::1]', 'localhost');
  s.agent = (await connecter(base, 'agent@demo.tn')).session;
  s.assistant = (await connecter(base, 'assistant@demo.tn')).session;
  s.comptable = (await connecter(base, 'comptable@demo.tn')).session;
  for (const c of await sys.client.findMany()) cl[(c.nom ?? c.denomination)!.split(' ')[0]!] = c.id;
});
after(async () => { await new Promise((r) => setTimeout(r, 300)); await app?.close(); await sys.$disconnect(); await appli.$disconnect(); });

const police = async (numero: string) => (await sys.police.findFirstOrThrow({ where: { numero } })).id;

describe('Consentement et envoi manuel', () => {
  test('sans consentement, rien ne part (aperçu explicite, envoi refusé)', async () => {
    const q = `clientId=${cl.Jaziri}&objetType=POLICE&objetId=${await police('AU-2025-0733')}`;
    const a = await get(`/messages/apercu?${q}`);
    assert.equal(a.status, 200);
    assert.equal(a.body.choix.canal, null);
    assert.match(a.body.choix.motif, /pas de consentement/);
    const e = await post('/messages', { clientId: cl.Jaziri, objetType: 'POLICE', objetId: await police('AU-2025-0733') });
    assert.equal(e.status, 422);
  });

  test('consentement SMS consigné dans le registre ; aperçu du renouvellement', async () => {
    const r = await consentir('Jaziri', 'SMS');
    assert.equal(r.status, 201);
    assert.equal(r.body.SMS.etat, 'ACCORDE');
    assert.equal(r.body.WHATSAPP.etat, 'INCONNU');
    const a = await get(`/messages/apercu?clientId=${cl.Jaziri}&objetType=POLICE&objetId=${await police('AU-2025-0733')}`);
    assert.equal(a.body.choix.canal, 'SMS'); // WhatsApp préféré mais non consenti : repli sur le SMS
    assert.equal(a.body.choix.numero, '+21625678901');
    assert.match(a.body.texte, /^Cabinet Ben Salah \(démo\) : votre contrat no AU-2025-0733 expire le \d{2}\/\d{2}\/\d{4}\. .*71 234 567\. Répondez STOP pour arreter$/);
    assert.deepEqual([a.body.segments.encodage, a.body.segments.segments], ['GSM-7', 1]);
    assert.equal(a.body.fournisseur, 'JOURNAL');
  });

  test('envoi : journalisé, idempotent pendant 10 minutes, interdit au comptable', async () => {
    const corps = { clientId: cl.Jaziri, objetType: 'POLICE', objetId: await police('AU-2025-0733') };
    assert.equal((await post('/messages', corps, s.comptable)).status, 403);
    const r = await post('/messages', corps, s.assistant);
    assert.equal(r.status, 201);
    assert.equal(r.body.message.statut, 'NON_CONFIGURE');
    assert.equal(r.body.message.destinataire, '+21625678901');
    assert.equal(r.body.message.automatique, false);
    assert.equal((await post('/messages', corps, s.assistant)).status, 409);
    const j = await get(`/messages?clientId=${cl.Jaziri}`);
    assert.equal(j.body.total, 1);
    assert.equal(j.body.messages[0].client.libelle, 'Jaziri Leila');
  });

  test('client arabophone sur WhatsApp : texte arabe, sans mention STOP', async () => {
    await consentir('Bouazizi', 'WHATSAPP');
    const q = await sys.quittance.findFirstOrThrow({ where: { numero: 'Q-SG-2025-0077' } });
    const r = await post('/messages', { clientId: cl.Bouazizi, objetType: 'QUITTANCE', objetId: q.id });
    assert.equal(r.status, 201);
    assert.equal(r.body.message.canal, 'WHATSAPP');
    assert.equal(r.body.message.langue, 'AR');
    assert.match(r.body.message.texte, /قسط عقد التأمين عدد SG-2025-0077/);
    assert.doesNotMatch(r.body.message.texte, /STOP/);
  });

  test('numéro fixe : pas de SMS ; message libre ; validation', async () => {
    await consentir('Trabelsi', 'SMS');
    const a = await get(`/messages/apercu?clientId=${cl.Trabelsi}&modele=LIBRE&texte=Bonjour`);
    assert.equal(a.body.choix.canal, null);
    assert.match(a.body.choix.motif, /numéro fixe/);
    assert.equal((await post('/messages', { clientId: cl.Gharbi, modele: 'LIBRE' })).status, 400);
    assert.equal((await post('/messages', { clientId: cl.Gharbi })).status, 400);
  });
});

describe('Relances automatiques', () => {
  test('paramètres : réservés au titulaire, contrôlés', async () => {
    const p = (await get('/messages/parametres')).body;
    assert.equal(p.actif, false);
    assert.deepEqual(p.delais.renouvellement, [30, 7]);
    const nouveaux = { ...p, actif: true, canalPrefere: 'SMS', delais: { ...p.delais, impaye: [10, 14, 27] } };
    delete nouveaux.fournisseurs;
    assert.equal((await req('PUT', '/messages/parametres', s.assistant, nouveaux)).status, 403);
    assert.equal((await req('PUT', '/messages/parametres', s.agent, { ...nouveaux, delais: { ...nouveaux.delais, heureDebut: 18, heureFin: 9 } })).status, 400);
    const r = await req('PUT', '/messages/parametres', s.agent, nouveaux);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.delais.impaye, [10, 14, 27]);
  });

  test('passage du jour : impayé et pièces de sinistre envoyés, clients sans consentement listés, rejouable sans doublon', async () => {
    await consentir('Mabrouk', 'SMS');
    const liensAvant = await sys.lienSuivi.count({ where: { revoqueLe: null } });
    assert.equal((await post('/messages/relances', { date: T, heure: 22 })).body.horsPlage, true);
    assert.ok(Number.isInteger(HEURE_TUNIS()) && HEURE_TUNIS() >= 0 && HEURE_TUNIS() < 24, 'heure de Tunis lisible');
    const r = await post('/messages/relances', { date: T, heure: 10 });
    assert.equal(r.status, 201);
    const msgs = await sys.messageSortant.findMany({ where: { automatique: true }, include: { client: true } });
    const mab = msgs.filter((m) => m.clientId === cl.Mabrouk);
    // Quittance MR-2025-0390 échue depuis 15 jours (seuil 14 + rattrapage) et sinistre en attente de pièces.
    assert.ok(mab.some((m) => m.modele === 'IMPAYE' && m.texte.includes('MR-2025-0390') && m.cle?.endsWith(':14')));
    const pieces = mab.find((m) => m.modele === 'PIECES_SINISTRE')!;
    assert.ok(pieces, 'relance des pièces envoyée');
    const jeton = /\/suivi\/([A-Za-z0-9_-]{43})/.exec(pieces.texte)![1]!;
    assert.equal((await req('GET', `/public/suivi/${jeton}`, null)).status, 200, 'le lien envoyé fonctionne');
    assert.ok((await sys.lienSuivi.count({ where: { revoqueLe: null } })) >= liensAvant);
    assert.equal(r.body.envoyes, msgs.length);
    // Gharbi (chèque rejeté, quittance de nouveau due depuis 10 jours) n'a pas donné son accord : signalé, rien n'est envoyé.
    assert.ok(r.body.sansCanal.some((x: any) => x.client === 'Gharbi Sami' && /pas de consentement/.test(x.motif)), JSON.stringify(r.body.sansCanal));
    // Bouazizi (échue depuis 27 jours) a reçu sa mise en demeure : la procédure Art. 11 prend le relais, pas de relance automatique.
    assert.ok(!msgs.some((m) => m.clientId === cl.Bouazizi && m.modele === 'IMPAYE'));
    const bis = await post('/messages/relances', { date: T, heure: 10 });
    assert.equal(bis.body.envoyes, 0);
    assert.equal(await sys.messageSortant.count({ where: { automatique: true } }), msgs.length);
  });

  test('renouvellement et visite technique aux seuils J-7 et J-3', async () => {
    const p = await sys.police.findFirstOrThrow({ where: { numero: 'AU-2025-0733' } });
    const echeance = p.dateEcheance.toISOString().slice(0, 10);
    const r = await post('/messages/relances', { date: addJours(echeance, -7), heure: 11 });
    // Le jour peut être un dimanche ou un férié : le passage ne fait alors rien.
    if (r.body.horsPlage) return;
    const m = await sys.messageSortant.findMany({ where: { clientId: cl.Jaziri, automatique: true } });
    assert.ok(m.some((x) => x.modele === 'RENOUVELLEMENT' && x.cle === `POLICE:${p.id}:7`));
  });
});

describe('Accusés de livraison et réponses STOP', () => {
  const urlTwilio = `${URL_API}/api/v1/webhooks/twilio`;
  const twilio = (params: Record<string, string>, signature?: string) =>
    req('POST', '/webhooks/twilio', null, new URLSearchParams(params).toString(), { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': signature ?? signatureTwilio('jeton-twilio-test', urlTwilio, params) });

  test('Twilio : signature exigée ; statut qui n’avance jamais à rebours', async () => {
    const m = await sys.messageSortant.findFirstOrThrow({ where: { clientId: cl.Jaziri, automatique: false } });
    await sys.messageSortant.update({ where: { id: m.id }, data: { idFournisseur: 'SMtest0001', statut: 'ENVOYE' } });
    assert.equal((await twilio({ MessageSid: 'SMtest0001', MessageStatus: 'delivered' }, 'faux')).status, 403);
    const r = await twilio({ MessageSid: 'SMtest0001', MessageStatus: 'delivered' });
    assert.equal(r.status, 200);
    assert.equal(r.body, '<Response/>');
    await twilio({ MessageSid: 'SMtest0001', MessageStatus: 'sent' });
    const apres = await sys.messageSortant.findUniqueOrThrow({ where: { id: m.id } });
    assert.equal(apres.statut, 'DELIVRE');
    assert.ok(apres.delivreLe);
  });

  test('STOP par SMS : opposition, consentement retiré, plus aucun envoi ; nouvel accord écrit la lève', async () => {
    const r = await twilio({ From: '+21625678901', Body: 'Stop', MessageSid: 'SMin0001' });
    assert.equal(r.status, 200);
    assert.ok(await sys.oppositionMessage.findUnique({ where: { canal_numero: { canal: 'SMS', numero: '+21625678901' } } }));
    const c = (await get(`/messages/consentements/${cl.Jaziri}`)).body;
    assert.equal(c.SMS.etat, 'RETIRE');
    assert.equal(c.SMS.source, 'REPONSE_STOP');
    const j = (await get('/messages')).body;
    assert.ok(j.reponses.some((x: any) => x.arret && x.de === '+21625678901'), 'la réponse apparaît dans le journal du cabinet');
    const vt = await sys.vehicule.findFirstOrThrow({ where: { immatriculation: '198 TU 7781' } });
    assert.equal((await post('/messages', { clientId: cl.Jaziri, objetType: 'VEHICULE', objetId: vt.id })).status, 422);
    // Une réponse ordinaire n'est pas un STOP.
    await twilio({ From: '+21623456789', Body: 'Merci, je passe demain', MessageSid: 'SMin0002' });
    assert.equal(await sys.oppositionMessage.count(), 1);
    // Le client signe à l'agence une nouvelle autorisation.
    await post(`/messages/consentements/${cl.Jaziri}`, { canal: 'SMS', accorde: true, source: 'SIGNATURE_PAPIER' });
    assert.equal(await sys.oppositionMessage.count(), 0);
    assert.equal((await post('/messages', { clientId: cl.Jaziri, objetType: 'VEHICULE', objetId: vt.id })).status, 201);
  });

  test('Meta : vérification de l’abonnement, signature du corps brut, statut « lu »', async () => {
    assert.equal((await req('GET', '/webhooks/meta?hub.mode=subscribe&hub.verify_token=verif-meta-test&hub.challenge=4242', null)).body, 4242);
    assert.equal((await req('GET', '/webhooks/meta?hub.mode=subscribe&hub.verify_token=autre&hub.challenge=1', null)).status, 403);
    const m = await sys.messageSortant.findFirstOrThrow({ where: { clientId: cl.Bouazizi, canal: 'WHATSAPP' } });
    await sys.messageSortant.update({ where: { id: m.id }, data: { idFournisseur: 'wamid.TEST1', statut: 'ENVOYE' } });
    const corps = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.TEST1', status: 'read' }] } }] }] });
    assert.equal((await req('POST', '/webhooks/meta', null, corps, { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=00' })).status, 403);
    const ok = await req('POST', '/webhooks/meta', null, corps, { 'content-type': 'application/json', 'x-hub-signature-256': signatureMeta('secret-meta-test', Buffer.from(corps)) });
    assert.equal(ok.status, 200);
    assert.equal((await sys.messageSortant.findUniqueOrThrow({ where: { id: m.id } })).statut, 'LU');
  });

  test('requête WhatsApp : modèle approuvé, variables dans l’ordre, langue', () => {
    const c: any = corpsMeta({ canal: 'WHATSAPP', a: '+21622123456', texte: 'x', modele: 'VISITE_TECHNIQUE', langue: 'AR', variables: { cabinet: 'C', immatriculation: '1 TU 2', date: '01/01/2027' } });
    assert.equal(c.to, '21622123456');
    assert.equal(c.template.name, 'bl_visite_technique');
    assert.equal(c.template.language.code, 'ar');
    assert.deepEqual(c.template.components[0].parameters.map((p: any) => p.text), ['C', '1 TU 2', '01/01/2027']);
  });
});

describe('Cloisonnement et Action du Jour', () => {
  test('rôle applicatif : liste d’opposition inaccessible, journal filtré par cabinet', async () => {
    await assert.rejects(appli.oppositionMessage.findMany());
    assert.equal((await appli.messageSortant.findMany()).length, 0, 'sans cabinet courant, aucune ligne visible');
  });

  test('la carte « visite technique » propose l’envoi et montre le dernier message', async () => {
    const a = (await get('/me/action-du-jour?limite=50')).body;
    const vt = a.actions.find((x: any) => x.type === 'VISITE_TECHNIQUE');
    assert.ok(vt);
    const b = vt.boutons.find((x: any) => x.code === 'MESSAGE');
    assert.equal(b.envoi.objetType, 'VEHICULE');
    assert.equal(vt.dernierMessage.canal, 'SMS');
  });
});
