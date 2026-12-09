import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lireBordereauCSV, lireMontant, lireTaux, lireDate, decouperLigneCSV } from '../src/import-bordereau.ts';
import { rapprocher, type QuittanceBureau } from '../src/bordereau.ts';

test('montants des exports compagnies', () => {
  assert.equal(lireMontant('1 420,000'), 1_420_000);
  assert.equal(lireMontant('1.420,000'), 1_420_000);
  assert.equal(lireMontant('1420.5'), 1_420_500);
  assert.equal(lireMontant('-40,000'), -40_000);
  assert.equal(lireMontant('(40,000)'), -40_000);
  assert.equal(lireMontant('170,400 DT'), 170_400);
  assert.throws(() => lireMontant('12,3456'));
  assert.throws(() => lireMontant(''));
});

test('taux en pourcentage vers points de base', () => {
  assert.equal(lireTaux('12'), 1200);
  assert.equal(lireTaux('12,5 %'), 1250);
  assert.equal(lireTaux('8,00'), 800);
  assert.throws(() => lireTaux('douze'));
});

test('dates JJ/MM/AAAA et ISO, date inexistante refusée', () => {
  assert.equal(lireDate('05/11/2026'), '2026-11-05');
  assert.equal(lireDate('2026-11-05'), '2026-11-05');
  assert.throws(() => lireDate('31/02/2026'));
});

test('découpe CSV avec guillemets', () => {
  assert.deepEqual(decouperLigneCSV('"Q;1";"dit ""x""";3', ';'), ['Q;1', 'dit "x"', '3']);
});

const CSV = [
  '﻿N° Quittance;N° Police;Échéance;Nature;Prime nette;Taux;Commission',
  'Q-0001;P-1;01/11/2026;Renouvellement;1 420,000;12,00;170,400',
  'Q-0002;P-2;;AN;300,000;;36,000',
  'Q-0003;P-3;;Ristourne;-400,000;10;(40,000)',
  ';P-4;;Avenant;abc;;1,000',
  'Q-0005;P-5;;Inconnu;10,000;;1,000',
  'TOTAL;;;;;;167,400',
  '',
].join('\r\n');

test('lecture d’un bordereau : alias d’en-têtes, natures, rejets motivés, total ignoré', () => {
  const r = lireBordereauCSV(CSV);
  assert.equal(r.separateur, ';');
  assert.equal(r.lignes.length, 3);
  assert.deepEqual(r.lignes[0], { ligneFichier: 2, numeroQuittance: 'Q-0001', numeroPolice: 'P-1', dateEcheance: '2026-11-01', natureActe: 'RENOUVELLEMENT', primeNette: 1_420_000, commission: 170_400, taux: 1200 });
  assert.equal(r.lignes[1].natureActe, 'AFFAIRE_NOUVELLE');
  assert.equal(r.lignes[2].natureActe, 'RISTOURNE');
  assert.equal(r.lignes[2].commission, -40_000);
  assert.deepEqual(r.erreurs.map((e) => e.ligne), [5, 6]);
  assert.match(r.erreurs[1].message, /Nature d'acte inconnue/);
});

test('colonnes obligatoires absentes : fichier refusé', () => {
  const r = lireBordereauCSV('Police,Montant\nP-1,10');
  assert.equal(r.lignes.length, 0);
  assert.match(r.erreurs[0].message, /prime|commission/i);
});

test('mapping propre à une compagnie et séparateur virgule', () => {
  const r = lireBordereauCSV('Ref,Contrat,Base,Comm\nQ9,P9,100.000,15.000', { numeroQuittance: 'Ref', primeNette: 'Base', commission: 'Comm' });
  assert.equal(r.separateur, ',');
  assert.equal(r.lignes[0].numeroQuittance, 'Q9');
  assert.equal(r.lignes[0].commission, 15_000);
  assert.equal(r.lignes[0].natureActe, 'RENOUVELLEMENT');
});

test('rapprochement : appariements exposés avec indicateur d’écart', () => {
  const q = (id: string, com: number): QuittanceBureau => ({ id, numeroQuittance: id, numeroPolice: 'P', dateEcheance: '2026-11-01', natureActe: 'RENOUVELLEMENT', primeNette: 100_000, tauxAttendu: 1000, commissionAttendue: com, attendueSurBordereau: true });
  const r = rapprocher([
    { numeroQuittance: 'A', numeroPolice: 'P', natureActe: 'RENOUVELLEMENT', primeNette: 100_000, commission: 10_000 },
    { numeroQuittance: 'B', numeroPolice: 'P', natureActe: 'RENOUVELLEMENT', primeNette: 100_000, commission: 8_000 },
  ], [q('A', 10_000), q('B', 10_000)]);
  assert.deepEqual(r.appariements, [{ ligne: 0, quittanceId: 'A', avecEcart: false }, { ligne: 1, quittanceId: 'B', avecEcart: true }]);
  assert.equal(r.ecarts[0].quittanceId, 'B');
});
