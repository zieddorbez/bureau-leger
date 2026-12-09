import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculerCommission, trouverTaux, totaliserPeriode, controlerCertificatRAS, retrocession, type LigneBareme } from '../src/commissions.ts';

test('brute − RAS 15 % = nette', () => {
  const c = calculerCommission(450_000, 1500, 'AFFAIRE_NOUVELLE');
  assert.deepEqual([c.brute, c.ras, c.nette], [67_500, 10_125, 57_375]);
});

test('annulation : reprise négative symétrique, quel que soit le signe saisi', () => {
  const a = calculerCommission(450_000, 1500, 'ANNULATION');
  const b = calculerCommission(-450_000, 1500, 'RISTOURNE');
  assert.deepEqual([a.brute, a.ras, a.nette], [-67_500, -10_125, -57_375]);
  assert.equal(b.brute, -67_500);
});

test('taux de RAS paramétrable', () => {
  assert.equal(calculerCommission(100_000, 1000, 'AFFAIRE_NOUVELLE', 300).ras, 300);
});

const bareme: LigneBareme[] = [
  { id: 'L1', compagnieId: 'C1', taux: 1000, dateEffet: '2020-01-01' },
  { id: 'L2', compagnieId: 'C1', branche: 'AUTO_RC', taux: 1500, dateEffet: '2020-01-01' },
  { id: 'L3', compagnieId: 'C1', branche: 'AUTO_RC', typeClient: 'FLOTTE', taux: 1200, dateEffet: '2020-01-01' },
  { id: 'L4', compagnieId: 'C1', branche: 'AUTO_RC', natureActe: 'RENOUVELLEMENT', taux: 1300, dateEffet: '2026-01-01' },
  { id: 'L5', compagnieId: 'C2', taux: 900, dateEffet: '2020-01-01' },
];
const cle = (o: object) => ({ compagnieId: 'C1', branche: 'AUTO_RC' as const, typeClient: 'PARTICULIER' as const, natureActe: 'AFFAIRE_NOUVELLE' as const, dateActe: '2026-06-01', ...o });

test('barème : la ligne la plus spécifique en vigueur l’emporte', () => {
  assert.equal(trouverTaux(bareme, cle({})).taux, 1500);
  assert.equal(trouverTaux(bareme, cle({ typeClient: 'FLOTTE' })).taux, 1200);
  assert.equal(trouverTaux(bareme, cle({ natureActe: 'RENOUVELLEMENT' })).taux, 1300);
  assert.equal(trouverTaux(bareme, cle({ natureActe: 'RENOUVELLEMENT', dateActe: '2025-12-01' })).taux, 1500);
  assert.equal(trouverTaux(bareme, cle({ branche: 'MRH' })).taux, 1000);
  assert.equal(trouverTaux(bareme, cle({ compagnieId: 'C2' })).taux, 900);
  assert.throws(() => trouverTaux(bareme, cle({ compagnieId: 'C9' })));
});

test('barème : annulation au taux de l’acte d’origine', () => {
  assert.equal(trouverTaux(bareme, cle({ natureActe: 'ANNULATION' }), 1300).taux, 1300);
});

test('barème ambigu détecté', () => {
  const b = [...bareme, { id: 'L2bis', compagnieId: 'C1', branche: 'AUTO_RC' as const, taux: 1400, dateEffet: '2020-01-01' }];
  assert.throws(() => trouverTaux(b, cle({})), /ambigu/);
});

test('certificat de RAS : écart d’arrondi ligne à ligne vs sur total toléré', () => {
  const lignes = Array.from({ length: 10 }, () => calculerCommission(70, 1000, 'AFFAIRE_NOUVELLE')); // brute 7 chacune
  const t = totaliserPeriode(lignes);
  assert.equal(t.brute, 70);
  assert.equal(t.rasLigneALigne, 10);
  assert.equal(t.rasSurTotal, 11);
  assert.equal(controlerCertificatRAS(t, 11).conforme, true);
  assert.equal(controlerCertificatRAS(t, 10).conforme, true);
  assert.deepEqual(controlerCertificatRAS(t, 15), { conforme: false, ecart: 4 });
});

test('rétrocession apporteur sur la commission brute', () => {
  assert.equal(retrocession(67_500, 3000), 20_250);
});
