import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleRIB, etapesConfiguration, identifiantFiscal, validerMatriculeFiscal, validerRIB } from '../src/inscription.ts';

test('matricule fiscal : formes courtes et complètes normalisées, saisies invalides refusées', () => {
  assert.deepEqual(validerMatriculeFiscal('1234567a'), { ok: true, normalise: '1234567A' });
  assert.equal(validerMatriculeFiscal('1234567 A / P / M / 000').normalise, '1234567/A/P/M/000');
  assert.equal(validerMatriculeFiscal('1234567/A/P/M/000').normalise, '1234567/A/P/M/000');
  assert.equal(validerMatriculeFiscal('123456A').ok, false);
  assert.equal(validerMatriculeFiscal('1234567/A/M').ok, false);
  assert.equal(identifiantFiscal('1234567/a/p/m/000'), '1234567A');
});

test('RIB : 20 chiffres, clé contrôlée en avertissement', () => {
  const base = '080010001234567890';
  const rib = base + cleRIB(base);
  const r = validerRIB(rib.replace(/(\d{2})(\d{3})/, '$1 $2 '));
  assert.equal(r.ok, true);
  assert.equal(r.cleValide, true);
  assert.equal(r.codeBanque, '08');
  const faux = validerRIB(base + (cleRIB(base) === '00' ? '01' : '00'));
  assert.equal(faux.ok, true);
  assert.equal(faux.cleValide, false);
  assert.equal(validerRIB('1234').ok, false);
});

test('étapes de démarrage : mandat et barème obligatoires, RIB et équipe facultatifs', () => {
  const vide = etapesConfiguration({ profilComplet: true, mandats: [], comptes: [{ nature: 'TIERS', rib: null }, { nature: 'PROPRE', rib: null }], membres: 1 });
  assert.equal(vide.pret, false);
  assert.equal(vide.etapes.find((e) => e.code === 'MANDATS')!.faite, false);
  const sansTaux = etapesConfiguration({ profilComplet: true, mandats: [{ id: 'm', compagnie: 'A', nbBaremes: 0 }], comptes: [], membres: 1 });
  assert.equal(sansTaux.pret, false);
  assert.match(sansTaux.etapes.find((e) => e.code === 'BAREMES')!.detail, /A/);
  const ok = etapesConfiguration({ profilComplet: true, mandats: [{ id: 'm', compagnie: 'A', nbBaremes: 2 }], comptes: [{ nature: 'TIERS', rib: null }], membres: 1 });
  assert.equal(ok.pret, true);
  assert.equal(ok.etapes.find((e) => e.code === 'COMPTES')!.faite, false);
});
