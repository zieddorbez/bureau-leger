import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalendrierTN, addJours, diffJours, finDelaiCalendaire, formatDateFR, parseDateFR } from '../src/calendrier-tn.ts';

const cal = new CalendrierTN();

test('jours fériés civils fixes, dont le 17 décembre (et plus le 14 janvier)', () => {
  assert.ok(cal.estFerie('2026-12-17'));
  assert.ok(cal.estFerie('2026-03-20'));
  assert.ok(cal.estFerie('2027-08-13'));
  assert.ok(!cal.estFerie('2026-01-14'));
});

test('fêtes religieuses 2026 issues de la table paramétrable', () => {
  assert.ok(cal.estFerie('2026-05-27'));
  assert.ok(cal.estFerie('2026-05-28'));
  assert.equal(cal.ferie('2026-08-25')?.confirme, false);
});

test('week-end samedi/dimanche non ouvrable', () => {
  assert.equal(cal.estOuvrable('2026-11-28'), false); // samedi
  assert.equal(cal.estOuvrable('2026-11-29'), false); // dimanche
  assert.equal(cal.estOuvrable('2026-11-27'), true); // vendredi
});

test('addOuvrables saute week-ends et fériés', () => {
  assert.equal(cal.addOuvrables('2026-12-16', 1), '2026-12-18'); // 17/12 férié
  assert.equal(cal.addOuvrables('2026-11-27', 1), '2026-11-30'); // vendredi → lundi
  assert.equal(cal.ouvrablesEntre('2026-12-14', '2026-12-21'), 4);
});

test('arithmétique de dates : années bissextiles et changements de mois', () => {
  assert.equal(addJours('2028-02-15', 20), '2028-03-06');
  assert.equal(addJours('2027-02-15', 20), '2027-03-07');
  assert.equal(diffJours('2026-12-31', '2027-01-01'), 1);
  assert.throws(() => addJours('2027-02-29', 1));
});

test('délai calendaire : jour de départ non compté, prorogation optionnelle', () => {
  assert.equal(finDelaiCalendaire('2026-11-27', 20, cal), '2026-12-17');
  assert.equal(finDelaiCalendaire('2026-11-27', 20, cal, true), '2026-12-18');
});

test('format JJ/MM/AAAA', () => {
  assert.equal(formatDateFR('2026-03-09'), '09/03/2026');
  assert.equal(parseDateFR('09/03/2026'), '2026-03-09');
  assert.throws(() => parseDateFR('31/02/2026'));
});
