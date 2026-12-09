import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalendrierTN } from '../src/calendrier-tn.ts';
import { transitionArt11, joursAvantSuspension, ErreurArt11, type DossierArt11, type EvenementArt11, type LRAR } from '../src/article11.ts';

const cal = new CalendrierTN();
const domicile = { ligne1: '12 rue de Marseille', codePostal: '1000', ville: 'Tunis' };

function dossier(over: Partial<DossierArt11> = {}): DossierArt11 {
  return { quittanceId: 'Q1', branche: 'AUTO_RC', dateEcheance: '2026-03-01', montantDu: 535_300, montantPaye: 0, etat: 'A_JOUR', dernierDomicileConnu: domicile, ...over };
}
const lrar = (dateEnvoi: string, over: Partial<LRAR> = {}): LRAR => ({ numeroEnvoi: 'RR123456789TN', dateEnvoi, adresse: domicile, langue: 'FR', documentId: 'doc-1', ...over });

function rejouer(d: DossierArt11, evs: EvenementArt11[]) {
  let cur = d;
  const effets = [];
  for (const e of evs) {
    const t = transitionArt11(cur, e, cal);
    cur = t.dossier;
    effets.push(...t.effets);
  }
  return { d: cur, effets };
}
const tick = (aujourdhui: string): EvenementArt11 => ({ type: 'TICK', aujourdhui });

test('constat d’impayé : délai de grâce de 10 jours après l’échéance', () => {
  assert.equal(rejouer(dossier(), [tick('2026-03-01')]).d.etat, 'A_JOUR');
  assert.equal(rejouer(dossier(), [tick('2026-03-02')]).d.etat, 'ECHUE_NON_PAYEE');
  assert.equal(rejouer(dossier(), [tick('2026-03-11')]).d.etat, 'ECHUE_NON_PAYEE');
  const r = rejouer(dossier(), [tick('2026-03-12')]);
  assert.equal(r.d.etat, 'IMPAYE_CONSTATE');
  assert.ok(r.effets.some((e) => e.type === 'GENERER_LRAR'));
});

test('20 jours après l’envoi : couverture jusqu’à J+20 inclus, suspension à J+21', () => {
  const r = rejouer(dossier(), [tick('2026-03-12'), { type: 'LRAR_ENVOYEE', lrar: lrar('2026-03-12') }]);
  assert.equal(r.d.etat, 'MISE_EN_DEMEURE_ENVOYEE');
  assert.equal(r.d.dateFinDelaiSuspension, '2026-04-01');
  assert.equal(r.d.dateEffetSuspension, '2026-04-02');
  assert.equal(joursAvantSuspension(r.d, '2026-03-25'), 8);

  const veille = rejouer(r.d, [tick('2026-04-01')]);
  assert.equal(veille.d.etat, 'MISE_EN_DEMEURE_ENVOYEE'); // J+20 : toujours couvert
  assert.ok(veille.effets.some((e) => e.type === 'ALERTE' && e.code === 'ART11_J-1'));

  const j21 = rejouer(r.d, [tick('2026-04-02')]);
  assert.equal(j21.d.etat, 'GARANTIE_SUSPENDUE');
  assert.ok(j21.effets.some((e) => e.type === 'BLOQUER_ATTESTATIONS'));
});

test('l’accusé de réception ne décale pas le point de départ (date d’envoi)', () => {
  const r = rejouer(dossier(), [tick('2026-03-12'), { type: 'LRAR_ENVOYEE', lrar: lrar('2026-03-12') }, { type: 'AR_RECU', date: '2026-03-18' }]);
  assert.equal(r.d.dateEffetSuspension, '2026-04-02');
});

test('jour férié en fin de délai : pas de prorogation par défaut, prorogation si paramétrée', () => {
  const d = dossier({ dateEcheance: '2026-11-10', etat: 'IMPAYE_CONSTATE' });
  const a = transitionArt11(d, { type: 'LRAR_ENVOYEE', lrar: lrar('2026-11-27') }, cal);
  assert.equal(a.dossier.dateFinDelaiSuspension, '2026-12-17');
  const b = transitionArt11(d, { type: 'LRAR_ENVOYEE', lrar: lrar('2026-11-27') }, cal, { delaiGraceJours: 10, delaiSuspensionJours: 20, delaiResiliationJours: 10, prorogerSiNonOuvrable: true });
  assert.equal(b.dossier.dateFinDelaiSuspension, '2026-12-18');
});

test('passage en résiliable 10 jours après la suspension, résiliation interdite avant', () => {
  const base = rejouer(dossier(), [tick('2026-03-12'), { type: 'LRAR_ENVOYEE', lrar: lrar('2026-03-12') }, tick('2026-04-02')]).d;
  assert.throws(() => transitionArt11(base, { type: 'RESILIATION_NOTIFIEE', date: '2026-04-05' }, cal), ErreurArt11);
  assert.equal(rejouer(base, [tick('2026-04-11')]).d.etat, 'GARANTIE_SUSPENDUE');
  const r = rejouer(base, [tick('2026-04-12')]);
  assert.equal(r.d.etat, 'RESILIABLE');
  assert.equal(rejouer(r.d, [{ type: 'RESILIATION_NOTIFIEE', date: '2026-04-13' }]).d.etat, 'RESILIE');
});

test('paiement partiel : le compte à rebours continue ; paiement total : retour à jour', () => {
  const env = rejouer(dossier(), [tick('2026-03-12'), { type: 'LRAR_ENVOYEE', lrar: lrar('2026-03-12') }]).d;
  const partiel = rejouer(env, [{ type: 'PAIEMENT', date: '2026-03-20', montant: 300_000 }, tick('2026-04-02')]);
  assert.equal(partiel.d.etat, 'GARANTIE_SUSPENDUE');
  const total = rejouer(env, [{ type: 'PAIEMENT', date: '2026-03-20', montant: 535_300 }, tick('2026-04-02')]);
  assert.equal(total.d.etat, 'A_JOUR');
});

test('paiement après suspension : remise en vigueur et déblocage des attestations', () => {
  const susp = rejouer(dossier(), [tick('2026-03-12'), { type: 'LRAR_ENVOYEE', lrar: lrar('2026-03-12') }, tick('2026-04-02')]).d;
  const r = rejouer(susp, [{ type: 'PAIEMENT', date: '2026-04-05', montant: 535_300 }]);
  assert.equal(r.d.etat, 'A_JOUR');
  assert.ok(r.effets.some((e) => e.type === 'NOTIFIER_COMPAGNIE' && e.code === 'REMISE_EN_VIGUEUR'));
});

test('LRAR : dernier domicile connu, postérieure à l’échéance, récépissé obligatoire', () => {
  const d = dossier({ etat: 'IMPAYE_CONSTATE' });
  assert.throws(() => transitionArt11(d, { type: 'LRAR_ENVOYEE', lrar: lrar('2026-03-12', { adresse: { ...domicile, ville: 'Sfax' } }) }, cal), /dernier domicile/);
  assert.throws(() => transitionArt11(d, { type: 'LRAR_ENVOYEE', lrar: lrar('2026-03-01') }, cal), /postérieure/);
  assert.throws(() => transitionArt11(d, { type: 'LRAR_ENVOYEE', lrar: lrar('2026-03-12', { numeroEnvoi: ' ' }) }, cal), /récépissé/);
  // Tolérance de casse/espaces sur l'adresse
  assert.doesNotThrow(() => transitionArt11(d, { type: 'LRAR_ENVOYEE', lrar: lrar('2026-03-12', { adresse: { ...domicile, ville: ' TUNIS ' } }) }, cal));
});

test('chèque rejeté : réouverture de l’impayé et nouvelle LRAR', () => {
  const paye = rejouer(dossier(), [{ type: 'PAIEMENT', date: '2026-03-01', montant: 535_300 }]).d;
  const r = rejouer(paye, [{ type: 'REJET_EFFET', date: '2026-03-20', montant: 535_300 }]);
  assert.equal(r.d.etat, 'IMPAYE_CONSTATE');
  assert.ok(r.effets.some((e) => e.type === 'GENERER_LRAR'));
});

test('branche vie : automate non applicable', () => {
  assert.throws(() => transitionArt11(dossier({ branche: 'VIE_EPARGNE' }), tick('2026-03-12'), cal), ErreurArt11);
});

test('idempotence : rejouer le même TICK ne crée pas de doublon d’état', () => {
  const a = rejouer(dossier(), [tick('2026-03-12')]);
  const b = transitionArt11(a.d, tick('2026-03-12'), cal);
  assert.equal(b.dossier.etat, 'IMPAYE_CONSTATE');
  assert.equal(b.effets.length, 0);
});
