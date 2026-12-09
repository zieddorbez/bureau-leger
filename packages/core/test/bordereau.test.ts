import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rapprocher, normaliserNumero, type QuittanceBureau, type LigneBordereau } from '../src/bordereau.ts';

const q = (id: string, pn: number, o: Partial<QuittanceBureau> = {}): QuittanceBureau => ({
  id, numeroQuittance: id, numeroPolice: `P-${id}`, dateEcheance: '2026-10-01', natureActe: 'RENOUVELLEMENT',
  primeNette: pn, tauxAttendu: 1500, commissionAttendue: Math.round(pn * 0.15), attendueSurBordereau: true, ...o,
});
const quittances = [q('Q0001', 450_000), q('Q0002', 200_000), q('Q0003', 100_000), q('Q0005', 300_000)];
const bordereau: LigneBordereau[] = [
  { numeroQuittance: 'q-0001', numeroPolice: 'P-Q0001', natureActe: 'RENOUVELLEMENT', primeNette: 450_000, commission: 67_500 },
  { numeroQuittance: 'Q0002', numeroPolice: 'P-Q0002', natureActe: 'RENOUVELLEMENT', primeNette: 200_000, commission: 24_000 },
  { numeroQuittance: 'Q0005', numeroPolice: 'P-Q0005', natureActe: 'RENOUVELLEMENT', primeNette: 310_000, commission: 46_500 },
  { numeroQuittance: 'X9999', numeroPolice: 'P-X', natureActe: 'AFFAIRE_NOUVELLE', primeNette: 50_000, commission: 7_500 },
  { numeroQuittance: 'A7777', numeroPolice: 'P-9', natureActe: 'ANNULATION', primeNette: -80_000, commission: -12_000 },
];

test('normalisation des numéros de quittance', () => {
  assert.equal(normaliserNumero('q-0001'), 'Q0001');
  assert.equal(normaliserNumero(' 000123/A '), '123A');
});

test('rapprochement : chaque type d’écart est détecté et chiffré', () => {
  const r = rapprocher(bordereau, quittances);
  const parType = Object.fromEntries(r.ecarts.map((e) => [e.type, e]));
  assert.equal(r.apparies, 3);
  assert.equal(parType.TAUX_ERRONE.impact, -6_000);
  assert.equal(parType.TAUX_ERRONE.numeroQuittance, 'Q0002');
  assert.equal(parType.COMMISSION_MANQUANTE.impact, -15_000);
  assert.equal(parType.ASSIETTE_DIFFERENTE.impact, 1_500);
  assert.equal(parType.LIGNE_INCONNUE.numeroPolice, 'P-X');
  assert.equal(parType.ANNULATION_NON_JUSTIFIEE.impact, -12_000);
  assert.equal(r.ecarts.length, 5);
  // tri par impact absolu décroissant
  assert.equal(r.ecarts[0].type, 'COMMISSION_MANQUANTE');
});

test('annulation justifiée au bureau : pas d’écart', () => {
  const qa = q('A1', -80_000, { natureActe: 'ANNULATION', commissionAttendue: -12_000, annulationJustifiee: true });
  const r = rapprocher([{ numeroQuittance: 'A1', numeroPolice: 'P-A1', natureActe: 'ANNULATION', primeNette: -80_000, commission: -12_000 }], [qa]);
  assert.deepEqual(r.ecarts, []);
});

test('appariement de secours par police + échéance + nature d’acte, et doublons', () => {
  const l: LigneBordereau = { numeroPolice: 'p-q0003', dateEcheance: '2026-10-01', natureActe: 'RENOUVELLEMENT', primeNette: 100_000, commission: 15_000 };
  const r = rapprocher([l, { ...l, numeroQuittance: 'Q0003' }], [q('Q0003', 100_000)]);
  assert.equal(r.apparies, 1);
  assert.deepEqual(r.ecarts.map((e) => e.type), ['DOUBLON']);
});

test('tolérance d’arrondi d’un millime', () => {
  const r = rapprocher([{ numeroQuittance: 'Q0001', numeroPolice: 'x', natureActe: 'RENOUVELLEMENT', primeNette: 450_000, commission: 67_501 }], [q('Q0001', 450_000)]);
  assert.equal(r.ecarts.length, 0);
});
