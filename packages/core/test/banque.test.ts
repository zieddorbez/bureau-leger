import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  controlerSoldes, ecrituresDuMois, etatRapprochement, journalCSV, lireReleveCSV, montantComptable, rapprocherReleve as rapprocher, suggererLigne,
  type EcritureCandidate, type LigneARapprocher,
} from '../src/banque.ts';

const RELEVE = `﻿Banque Démo de Tunisie;;;;;
Relevé du compte 08 001 0001234567890 12;;;;;
;;;;;
Date opération;Date valeur;Libellé;Débit;Crédit;Solde
02/11/2026;02/11/2026;REMISE CHQ N 3 BORD 118;;1 230,000;11 230,000
03/11/2026;03/11/2026;VIR RECU BEN ALI MOHAMED REF Q-AU-2026-0412;;850,500;12 080,500
05/11/2026;05/11/2026;VERSEMENT ESPECES;;600,000;12 680,500
10/11/2026;10/11/2026;VIR EMIS COMPAGNIE DEMO A VIR-2026-1101;4 000,000;;8 680,500
30/11/2026;30/11/2026;FRAIS TENUE DE COMPTE;12,500;;8 668,000
;;Solde final;;;8 668,000`;

test('lecture d’un relevé : en-tête de banque ignoré, débits/crédits, soldes déduits', () => {
  const r = lireReleveCSV(RELEVE);
  assert.equal(r.erreurs.length, 0);
  assert.equal(r.lignes.length, 5);
  assert.equal(r.du, '2026-11-02');
  assert.equal(r.au, '2026-11-30');
  assert.deepEqual([r.lignes[0].sens, r.lignes[0].montant], ['CREDIT', 1_230_000]);
  assert.deepEqual([r.lignes[3].sens, r.lignes[3].montant], ['DEBIT', 4_000_000]);
  assert.equal(r.soldeDebutLu, 10_000_000);
  assert.equal(r.soldeFinLu, 8_668_000);
  assert.equal(controlerSoldes(10_000_000, 8_668_000, r.lignes), 0);
  assert.equal(controlerSoldes(10_000_000, 8_000_000, r.lignes), 668_000);
});

test('relevé en montant signé, trié du plus récent au plus ancien, ligne illisible signalée', () => {
  const r = lireReleveCSV('Date,Libelle,Montant,Solde\n2026-11-20,FRAIS,-5.000,995.000\n2026-11-10,VIR,500.000,1000.000\n31/02/2026,X,1.000,\n');
  assert.equal(r.lignes.length, 2);
  assert.equal(r.erreurs.length, 1);
  assert.equal(r.soldeDebutLu, 500_000);
  assert.equal(r.soldeFinLu, 995_000);
  assert.throws(() => lireReleveCSV('a;b\n1;2'), /En-tête du relevé introuvable/);
});

const l = (id: string, date: string, sens: 'CREDIT' | 'DEBIT', montant: number, libelle = '', reference?: string): LigneARapprocher => ({ id, date, sens, montant, libelle, reference });
const e = (id: string, date: string, sens: 'CREDIT' | 'DEBIT', montant: number, references: string[] = [], groupe?: string, categorie = 'PRIME_ENCAISSEE'): EcritureCandidate => ({ id, date, sens, montant, references, groupe, categorie });

test('rapprochement : référence, montant et date, remise groupée, versement d’espèces', () => {
  const lignes = [
    l('L1', '2026-11-02', 'CREDIT', 1_230_000, 'REMISE CHQ N 3 BORD 118'),
    l('L2', '2026-11-03', 'CREDIT', 850_500, 'VIR RECU REF Q-AU-2026-0412'),
    l('L3', '2026-11-05', 'CREDIT', 600_000, 'VERSEMENT ESPECES'),
    l('L4', '2026-11-10', 'DEBIT', 4_000_000, 'VIR EMIS VIR-2026-1101'),
    l('L5', '2026-11-30', 'DEBIT', 12_500, 'FRAIS TENUE DE COMPTE'),
  ];
  const ecritures = [
    e('C1', '2026-10-29', 'CREDIT', 500_000, ['CHQ 1001'], 'REMISE:2026-10-31'),
    e('C2', '2026-10-30', 'CREDIT', 430_000, ['CHQ 1002'], 'REMISE:2026-10-31'),
    e('C3', '2026-10-30', 'CREDIT', 300_000, ['CHQ 1003'], 'REMISE:2026-10-31'),
    e('V1', '2026-10-20', 'CREDIT', 850_500, ['Q-AU-2026-0412']), // référence retrouvée malgré 14 jours d'écart
    e('E1', '2026-11-01', 'CREDIT', 250_000), e('E2', '2026-11-03', 'CREDIT', 350_000), e('E3', '2026-11-04', 'CREDIT', 125_000),
    e('R1', '2026-11-09', 'DEBIT', 4_000_000, ['VIR-2026-1101'], undefined, 'REVERSEMENT'),
    e('X1', '2026-11-28', 'CREDIT', 999_000), // chèque remis fin de mois, pas encore crédité
  ];
  const a = rapprocher(lignes, ecritures);
  const par = Object.fromEntries(a.map((x) => [x.ligneId, x]));
  assert.deepEqual(par.L1.ecritureIds.sort(), ['C1', 'C2', 'C3']);
  assert.equal(par.L1.motif, 'REMISE_GROUPEE');
  assert.deepEqual([par.L2.ecritureIds, par.L2.motif], [['V1'], 'MONTANT_ET_REFERENCE']);
  assert.deepEqual(par.L3.ecritureIds.sort(), ['E1', 'E2']);
  assert.equal(par.L3.motif, 'SOMME_D_ECRITURES');
  assert.equal(par.L3.certitude, 'SUR');
  assert.deepEqual(par.L4.ecritureIds, ['R1']);
  assert.equal(par.L5, undefined);
  const utilisees = a.flatMap((x) => x.ecritureIds);
  assert.equal(new Set(utilisees).size, utilisees.length, 'une écriture ne sert qu’une fois');
  assert.ok(!utilisees.includes('X1') && !utilisees.includes('E3'));
});

test('rapprochement : ambiguïtés proposées à confirmer, hors fenêtre ignoré', () => {
  const a = rapprocher(
    [l('L1', '2026-11-10', 'CREDIT', 100_000), l('L2', '2026-11-10', 'CREDIT', 300_000), l('L3', '2026-11-10', 'CREDIT', 70_000)],
    [e('A', '2026-11-09', 'CREDIT', 100_000), e('B', '2026-11-08', 'CREDIT', 100_000), e('C', '2026-11-09', 'CREDIT', 200_000), e('D', '2026-11-09', 'CREDIT', 100_000), e('Z', '2026-10-01', 'CREDIT', 70_000)],
  );
  const par = Object.fromEntries(a.map((x) => [x.ligneId, x]));
  assert.equal(par.L1.certitude, 'A_CONFIRMER');
  assert.equal(par.L3, undefined, 'écriture trop ancienne');
  assert.ok(par.L2.ecritureIds.length >= 2);
});

test('suggestions pour les lignes sans écriture', () => {
  assert.equal(suggererLigne({ sens: 'DEBIT', libelle: 'FRAIS TENUE DE COMPTE', montant: 12_500 }, 'PROPRE').categorie, 'FRAIS_BANCAIRES');
  assert.match(suggererLigne({ sens: 'DEBIT', libelle: 'AGIOS', montant: 1 }, 'TIERS').message, /compte propre/);
  assert.match(suggererLigne({ sens: 'CREDIT', libelle: 'VIR RECU', montant: 1 }, 'TIERS').message, /encaissement/);
});

test('état de rapprochement : chèques en transit et frais non enregistrés expliquent l’écart', () => {
  // Banque 8 668 ; cabinet : 9 679,500 = banque + chèque en transit 999 + frais non saisis 12,500.
  const etat = etatRapprochement(8_668_000, 9_679_500, [{ sens: 'CREDIT', montant: 999_000 }], [{ sens: 'DEBIT', montant: 12_500 }]);
  assert.equal(etat.soldeBanqueAjuste, 9_679_500);
  assert.equal(etat.ecart, 0);
  assert.equal(etatRapprochement(100, 90, [], []).ecart, 10);
});

test('écritures comptables : partie double équilibrée, RAS constatée, catégorie inconnue en attente', () => {
  const r = ecrituresDuMois([
    { id: 'm1', date: '2026-11-03', nature: 'TIERS', sens: 'CREDIT', montant: 850_500, categorie: 'PRIME_ENCAISSEE', piece: 'R-0001' },
    { id: 'm2', date: '2026-11-10', nature: 'TIERS', sens: 'DEBIT', montant: 4_000_000, categorie: 'REVERSEMENT', piece: 'VIR-1' },
    { id: 'm3', date: '2026-11-15', nature: 'PROPRE', sens: 'CREDIT', montant: 850_000, categorie: 'COMMISSION_NETTE' },
    { id: 'm4', date: '2026-11-20', nature: 'PROPRE', sens: 'DEBIT', montant: 700_000, categorie: 'LOYER' },
    { id: 'm5', date: '2026-11-21', nature: 'PROPRE', sens: 'DEBIT', montant: 1_000, categorie: 'NOUVELLE_CATEGORIE' },
  ], 150_000, '2026-11-30');
  assert.equal(r.lignes.length, 12);
  assert.equal(r.totalDebit, r.totalCredit);
  assert.equal(r.enAttente, 1);
  const prime = r.lignes.filter((x) => x.piece === 'R-0001');
  assert.deepEqual(prime.map((x) => [x.compte, x.debit, x.credit]), [['5321', 850_500, 0], ['4671', 0, 850_500]]);
  const commissions = r.lignes.filter((x) => x.compte === '7061').reduce((s, x) => s + x.credit - x.debit, 0);
  assert.equal(commissions, 1_000_000, 'commissions au brut = net + RAS');
  const csv = journalCSV(r.lignes);
  assert.ok(csv.startsWith('﻿Journal;Date;Pièce'));
  assert.match(csv, /BQT;03\/11\/2026;R-0001;5321;Banque — compte tiers \(primes des compagnies\);Prime encaissée R-0001;850,500;/);
  assert.equal(montantComptable(1_234_567), '1234,567');
  assert.equal(montantComptable(-5), '-0,005');
});
