import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyRate, parseTND, formatTND, repartir, depassePlafondEspeces } from '../src/money.ts';

test('parseTND accepte les formats usuels et refuse plus de 3 décimales', () => {
  assert.equal(parseTND('1 250,500'), 1_250_500);
  assert.equal(parseTND('1250.5'), 1_250_500);
  assert.equal(parseTND('1 250,5 DT'), 1_250_500);
  assert.equal(parseTND('-12,000'), -12_000);
  assert.equal(parseTND('0,001'), 1);
  assert.throws(() => parseTND('1,2345'));
  assert.throws(() => parseTND('abc'));
});

test('formatTND : 3 décimales, séparateur de milliers, suffixe DT / د.ت', () => {
  assert.equal(formatTND(1_250_500), '1 250,500 DT');
  assert.equal(formatTND(5), '0,005 DT');
  assert.equal(formatTND(-1_000_000), '-1 000,000 DT');
  assert.equal(formatTND(1_250_500, 'ar'), '1 250,500 د.ت');
});

test('applyRate : arithmétique entière, arrondi demi vers l’extérieur, symétrique', () => {
  assert.equal(applyRate(450_000, 1200), 54_000);
  assert.equal(applyRate(333_333, 1200), 40_000); // 39 999,96 → 40 000
  assert.equal(applyRate(5, 1000), 1); // 0,5 → 1
  assert.equal(applyRate(-5, 1000), -1); // -0,5 → -1 (ristourne = opposé exact)
  assert.equal(applyRate(4, 1000), 0); // 0,4 → 0
  for (const x of [1, 7, 99_999, 123_457, 9_876_543]) {
    assert.equal(applyRate(-x, 1250) + applyRate(x, 1250), 0);
  }
  assert.throws(() => applyRate(1.5, 100));
});

test('repartir : la somme des fractions égale exactement le total', () => {
  assert.deepEqual(repartir(1_000_000, 3), [333_334, 333_333, 333_333]);
  assert.deepEqual(repartir(-10, 4), [-3, -3, -2, -2]);
  for (const [t, n] of [[535_300, 4], [1, 12], [999_999, 7]] as const) {
    assert.equal(repartir(t, n).reduce((a, b) => a + b, 0), t);
  }
});

test('plafond espèces (paramétrable)', () => {
  assert.equal(depassePlafondEspeces(4_999_999), false);
  assert.equal(depassePlafondEspeces(5_000_000), true);
  assert.equal(depassePlafondEspeces(2_000_000, 1_000_000), true);
});
