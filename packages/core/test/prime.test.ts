import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decomposerPrime, primeNetteDepuisTTC, type Contribution } from '../src/prime.ts';

// Valeurs de contribution FICTIVES pour le test (le taux réel du FGA est un paramètre à renseigner).
const FGA_TEST: Contribution = { code: 'FGA', libelle: 'Fonds de garantie (test)', taux: 300, assiette: 'PRIME_NETTE', branches: ['AUTO_RC', 'AUTO_TOUS_RISQUES', 'AUTO_FLOTTE'] };

test('auto : prime nette + accessoires + TUA 12 % + fonds + timbre = TTC au millime', () => {
  const d = decomposerPrime({ branche: 'AUTO_RC', primeNette: 450_000, accessoires: 15_000, timbre: 1_000, contributions: [FGA_TEST] });
  assert.equal(d.primeHT, 465_000);
  assert.equal(d.tauxTUA, 1200);
  assert.equal(d.tua, 55_800);
  assert.deepEqual(d.contributions, [{ code: 'FGA', montant: 13_500 }]);
  assert.equal(d.primeTTC, 535_300);
  assert.equal(d.assietteCommission, 450_000); // hors TUA, fonds, timbre, accessoires
});

test('la contribution FGA ne s’applique pas hors branches auto', () => {
  const d = decomposerPrime({ branche: 'MRH', primeNette: 200_000, accessoires: 10_000, contributions: [FGA_TEST] });
  assert.deepEqual(d.contributions, []);
  assert.equal(d.tua, 25_200);
});

test('exonérations légales : vie, export, RC décennale → TUA 0 avec motif', () => {
  for (const b of ['VIE_EPARGNE', 'TRANSPORT_MARCHANDISES_EXPORT', 'RC_DECENNALE', 'AGRICOLE'] as const) {
    const d = decomposerPrime({ branche: b, primeNette: 100_000, accessoires: 5_000 });
    assert.equal(d.tua, 0, b);
    assert.ok(d.exoneration, b);
  }
});

test('exonération au niveau du contrat (attestation)', () => {
  const d = decomposerPrime({ branche: 'INCENDIE', primeNette: 100_000, accessoires: 0, exonerationContrat: 'Attestation X' });
  assert.equal(d.tua, 0);
  assert.equal(d.exoneration, 'Attestation X');
});

test('transport (autres contrats) au taux de 6 %', () => {
  assert.equal(decomposerPrime({ branche: 'TRANSPORT_MARITIME_AERIEN', primeNette: 100_000, accessoires: 0 }).tua, 6_000);
});

test('ristourne : décomposition opposée, sans timbre', () => {
  const p = decomposerPrime({ branche: 'AUTO_RC', primeNette: 123_457, accessoires: 0, timbre: 1_000 });
  const r = decomposerPrime({ branche: 'AUTO_RC', primeNette: -123_457, accessoires: 0, timbre: 1_000 });
  assert.equal(r.tua, -p.tua);
  assert.equal(r.timbre, 0);
});

test('accessoires commissionnés si le mandat le prévoit', () => {
  const d = decomposerPrime({ branche: 'MRH', primeNette: 200_000, accessoires: 10_000, accessoiresCommissionnes: true });
  assert.equal(d.assietteCommission, 210_000);
});

test('inverse : retrouve exactement la prime nette depuis le TTC', () => {
  const base = { branche: 'AUTO_RC' as const, accessoires: 15_000, timbre: 1_000, contributions: [FGA_TEST] };
  assert.equal(primeNetteDepuisTTC(535_300, base).primeNette, 450_000);
  for (const pn of [1, 99_999, 333_333, 1_234_567]) {
    const ttc = decomposerPrime({ ...base, primeNette: pn }).primeTTC;
    assert.equal(primeNetteDepuisTTC(ttc, base).primeTTC, ttc);
  }
});

test('invariant : TTC = somme des composantes pour 1 000 primes', () => {
  for (let i = 1; i <= 1000; i++) {
    const pn = i * 7919;
    const d = decomposerPrime({ branche: 'AUTO_FLOTTE', primeNette: pn, accessoires: i, timbre: 1_000, contributions: [FGA_TEST] });
    assert.equal(d.primeTTC, d.primeHT + d.tua + d.contributions[0].montant + d.timbre);
    assert.ok(Number.isInteger(d.tua));
  }
});
