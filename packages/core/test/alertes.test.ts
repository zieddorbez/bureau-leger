import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalendrierTN } from '../src/calendrier-tn.ts';
import { seuilDuJour, trancheAnciennete, balanceAgee, prioriser } from '../src/alertes.ts';

const cal = new CalendrierTN();

test('alertes J-30 / J-15 / J-7 / J-1', () => {
  assert.equal(seuilDuJour('2026-12-31', '2026-12-01', cal), 30);
  assert.equal(seuilDuJour('2026-12-31', '2026-12-16', cal), 15);
  assert.equal(seuilDuJour('2026-12-31', '2026-12-24', cal), 7);
  assert.equal(seuilDuJour('2026-12-31', '2026-12-30', cal), 1);
  assert.equal(seuilDuJour('2026-12-31', '2026-12-20', cal), undefined);
});

test('alerte avancée si le jour du seuil est férié ou week-end', () => {
  assert.equal(seuilDuJour('2026-12-24', '2026-12-16', cal), 7); // J-7 = 17/12 férié
  assert.equal(seuilDuJour('2026-12-13', '2026-11-27', cal), 15); // J-15 = samedi 28/11 → vendredi 27/11
});

test('balance âgée 0-30 / 31-60 / >60', () => {
  assert.equal(trancheAnciennete('2026-11-25', '2026-11-25'), '0-30');
  assert.equal(trancheAnciennete('2026-10-26', '2026-11-25'), '0-30');
  assert.equal(trancheAnciennete('2026-10-25', '2026-11-25'), '31-60');
  assert.equal(trancheAnciennete('2026-09-25', '2026-11-25'), '>60');
  assert.equal(trancheAnciennete('2026-12-01', '2026-11-25'), undefined);
  const b = balanceAgee([
    { clientId: 'a', branche: 'AUTO', dateEcheance: '2026-11-20', reste: 100_000 },
    { clientId: 'b', branche: 'MRH', dateEcheance: '2026-10-01', reste: 50_000 },
    { clientId: 'c', branche: 'AUTO', dateEcheance: '2026-08-01', reste: 25_000 },
  ], '2026-11-25');
  assert.deepEqual(b, { '0-30': 100_000, '31-60': 50_000, '>60': 25_000, total: 175_000 });
});

test('priorisation : le risque juridique passe avant le commercial, même pour un gros montant', () => {
  const top = prioriser([
    { id: 'r', type: 'RENOUVELLEMENT', echeance: '2026-11-26', montant: 5_000_000 },
    { id: 's', type: 'ART11_SUSPENSION_IMMINENTE', echeance: '2026-11-27', montant: 300_000 },
    { id: 'v', type: 'VISITE_TECHNIQUE', echeance: '2026-12-20' },
    { id: 'c', type: 'RECLAMATION_DELAI', echeance: '2026-11-25' },
  ], '2026-11-25', 3);
  assert.deepEqual(top.map((a) => a.id), ['s', 'c', 'r']);
  assert.ok(!top.some((a) => a.id === 'v'));
});
