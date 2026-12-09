import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalendrierTN } from '../src/calendrier-tn.ts';
import { composerReversement, dateLimiteReversement, moisDe, occurrencesMensuelles, projeter, joursAvant } from '../src/tresorerie.ts';

const cal = new CalendrierTN();

test('bornes du mois, février bissextile', () => {
  assert.deepEqual(moisDe('2028-02-10'), { du: '2028-02-01', au: '2028-02-29', mois: '2028-02' });
  assert.equal(moisDe('2026-11-25').au, '2026-11-30');
});

test('date limite de reversement : fin de mois + délai, avancée au jour ouvrable précédent', () => {
  // 30/11/2026 + 30 j = 30/12/2026 (mercredi, ouvrable)
  assert.equal(dateLimiteReversement('2026-11-30', 30, cal), '2026-12-30');
  // 31/10/2026 + 15 j = 15/11/2026 (dimanche) → vendredi 13/11
  assert.equal(dateLimiteReversement('2026-10-31', 15, cal), '2026-11-13');
  // 30/09/2026 + 15 j = 15/10/2026 (jeudi, fête de l'évacuation) → 14/10
  assert.equal(dateLimiteReversement('2026-09-30', 15, cal), '2026-10-14');
});

test('reversement brut sans compensation', () => {
  const r = composerReversement([
    { encaissementId: 'e1', quittanceId: 'q1', montant: 300_000, commissionNetteCompensable: 57_375 },
    { encaissementId: 'e2', quittanceId: 'q1', montant: 235_300, commissionNetteCompensable: 57_375 },
  ], false);
  assert.deepEqual(r, { brut: 535_300, commissionsCompensees: 0, net: 535_300, quittancesCompensees: [] });
});

test('compensation : commission nette retenue une seule fois par quittance soldée', () => {
  const r = composerReversement([
    { encaissementId: 'e1', quittanceId: 'q1', montant: 300_000, commissionNetteCompensable: 57_375 },
    { encaissementId: 'e2', quittanceId: 'q1', montant: 235_300, commissionNetteCompensable: 57_375 },
    { encaissementId: 'e3', quittanceId: 'q2', montant: 100_000 }, // quittance non soldée : pas de compensation
  ], true);
  assert.equal(r.brut, 635_300);
  assert.equal(r.commissionsCompensees, 57_375);
  assert.equal(r.net, 577_925);
  assert.deepEqual(r.quittancesCompensees, ['q1']);
});

test('charges mensuelles : jour borné à la fin du mois', () => {
  assert.deepEqual(occurrencesMensuelles(31, '2027-01-15', '2027-04-10'), ['2027-01-31', '2027-02-28', '2027-03-31']);
  assert.deepEqual(occurrencesMensuelles(5, '2026-11-25', '2027-01-05'), ['2026-12-05', '2027-01-05']);
  assert.throws(() => occurrencesMensuelles(0, '2026-01-01', '2026-02-01'));
});

test('projection : deux poches séparées, jalons 30/60/90, flux en retard comptés aujourd’hui', () => {
  const p = projeter({ TIERS: 1_000_000, PROPRE: 200_000 }, [
    { date: '2026-11-20', poche: 'TIERS', montant: -400_000, libelle: 'Reversement en retard' },
    { date: '2026-12-05', poche: 'PROPRE', montant: -350_000, libelle: 'Loyer' },
    { date: '2026-12-20', poche: 'PROPRE', montant: 500_000, libelle: 'Commissions' },
    { date: '2027-06-01', poche: 'PROPRE', montant: -1, libelle: 'Hors horizon' },
  ], '2026-11-25', 90);
  assert.deepEqual(p.jalons.map((j) => [j.jours, j.TIERS, j.PROPRE]), [[30, 600_000, 350_000], [60, 600_000, 350_000], [90, 600_000, 350_000]]);
  assert.equal(p.enRetard.length, 1);
  assert.deepEqual(p.pointBasPropre, { date: '2026-12-05', solde: -150_000 });
  assert.match(p.alertes[0], /Compte propre négatif prévu le 2026-12-05/);
});

test('projection : compte tiers insuffisant signalé une fois', () => {
  const p = projeter({ TIERS: 100, PROPRE: 0 }, [
    { date: '2026-11-26', poche: 'TIERS', montant: -200, libelle: 'a' },
    { date: '2026-11-27', poche: 'TIERS', montant: -200, libelle: 'b' },
  ], '2026-11-25', 30);
  assert.equal(p.alertes.length, 1);
  assert.equal(p.jalons.length, 1);
});

test('jours avant échéance', () => {
  assert.equal(joursAvant('2026-11-30', '2026-11-25'), 5);
  assert.equal(joursAvant('2026-11-20', '2026-11-25'), -5);
});
