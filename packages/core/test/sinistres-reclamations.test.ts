import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalendrierTN } from '../src/calendrier-tn.ts';
import { controlerDeclaration, controlerTransition, couvertureArt11, piecesRequises, relanceSinistre } from '../src/sinistres.ts';
import { controlerReponse, datesLimitesReclamation, numeroRegistre, trousDuRegistre, echeanceReclamation } from '../src/reclamations.ts';

const cal = new CalendrierTN();

test('délai de déclaration : 5 jours ouvrables, 2 pour le vol, week-end et fériés exclus', () => {
  // Vendredi 11/12/2026 → lun 14, mar 15, mer 16, (jeu 17 férié), ven 18, lun 21
  assert.deepEqual(controlerDeclaration('2026-12-11', '2026-12-21', 'ACCIDENT', cal), { dateLimite: '2026-12-21', horsDelai: false, joursOuvrablesRetard: 0 });
  const tard = controlerDeclaration('2026-12-11', '2026-12-23', 'ACCIDENT', cal);
  assert.equal(tard.horsDelai, true);
  assert.equal(tard.joursOuvrablesRetard, 2);
  assert.equal(controlerDeclaration('2026-11-20', '2026-11-24', 'VOL', cal).dateLimite, '2026-11-24');
  assert.throws(() => controlerDeclaration('2026-11-20', '2026-11-19', 'VOL', cal));
});

test('pièces : constat amiable en auto, plainte pour le vol, PV et certificat si corporel', () => {
  const codes = (x: ReturnType<typeof piecesRequises>) => x.filter((p) => p.obligatoire).map((p) => p.code);
  assert.deepEqual(codes(piecesRequises('AUTO_RC', 'ACCIDENT')), ['PERMIS', 'CARTE_GRISE', 'CONSTAT_AMIABLE']);
  assert.deepEqual(codes(piecesRequises('AUTO_RC', 'ACCIDENT', { corporel: true })), ['PERMIS', 'CARTE_GRISE', 'CONSTAT_AMIABLE', 'PV_POLICE', 'CERTIFICAT_MEDICAL']);
  assert.ok(codes(piecesRequises('AUTO_TOUS_RISQUES', 'VOL')).includes('PV_PLAINTE'));
  assert.deepEqual(codes(piecesRequises('MRH', 'DEGAT_EAUX')), ['CONSTAT_DEGAT_EAUX', 'DEVIS']);
  assert.deepEqual(codes(piecesRequises('SANTE_GROUPE', 'MALADIE')), ['BULLETIN_SOINS', 'ORDONNANCE', 'FACTURES']);
});

test('étapes : pièces, expert, IDA, indemnité et motif de clôture contrôlés', () => {
  const base = { etape: 'DECLARATION' as const, piecesObligatoiresManquantes: ['CONSTAT_AMIABLE'], conventionIDA: false };
  assert.match(controlerTransition(base, { vers: 'DESIGNATION_EXPERT', expertNom: 'X' })[0], /Pièces obligatoires manquantes/);
  assert.deepEqual(controlerTransition({ ...base, piecesObligatoiresManquantes: [] }, { vers: 'DESIGNATION_EXPERT', expertNom: 'Cabinet Expertise Sfax' }), []);
  assert.match(controlerTransition({ ...base, piecesObligatoiresManquantes: [] }, { vers: 'DESIGNATION_EXPERT' })[0], /expert/);
  assert.match(controlerTransition({ ...base, etape: 'EXPERTISE_DEVIS', piecesObligatoiresManquantes: [] }, { vers: 'RECOURS_IDA' })[0], /IDA/);
  assert.match(controlerTransition({ ...base, etape: 'EXPERTISE_DEVIS' }, { vers: 'REGLEMENT' })[0], /non prévu/);
  assert.match(controlerTransition(base, { vers: 'CLOTURE', motif: 'non' })[0], /motif/);
  assert.deepEqual(controlerTransition(base, { vers: 'CLOTURE', motif: 'Client renonce, dégâts sous la franchise' }), []);
  assert.match(controlerTransition({ ...base, etape: 'EXPERTISE_DEVIS' }, { vers: 'VALIDATION_INDEMNITE' })[0], /indemnité/);
});

test('relance d’un dossier immobile au-delà du délai de son étape', () => {
  assert.deepEqual(relanceSinistre('DESIGNATION_EXPERT', '2026-11-16', '2026-11-25', cal), { due: true, joursOuvrables: 7, seuil: 5 });
  assert.equal(relanceSinistre('EXPERTISE_DEVIS', '2026-11-16', '2026-11-25', cal)!.due, false);
  assert.equal(relanceSinistre('CLOTURE', '2026-01-01', '2026-11-25', cal), null);
});

test('couverture Art. 11 à la date du sinistre', () => {
  const periodes = [{ effetSuspension: '2026-11-21', remiseEnVigueur: '2026-11-26' }];
  assert.equal(couvertureArt11('2026-11-20', periodes).couvert, true); // J+20 : couvert
  assert.equal(couvertureArt11('2026-11-21', periodes).couvert, false);
  assert.equal(couvertureArt11('2026-11-26', periodes).couvert, true);
  assert.equal(couvertureArt11('2026-12-01', [{ effetSuspension: '2026-11-21' }]).couvert, false);
  assert.match(couvertureArt11('2027-01-10', [{ effetSuspension: '2026-11-21', resilie: true }]).motif!, /résilié/);
});

test('registre : numéro continu et détection des trous', () => {
  assert.equal(numeroRegistre(2026, 7), 'REC-2026-0007');
  assert.deepEqual(trousDuRegistre(['REC-2026-0001', 'REC-2026-0004', 'REC-2026-0002', 'REC-2025-0009'], 2026), [3]);
  assert.throws(() => numeroRegistre(2026, 0));
});

test('réclamation : dates limites, réception un jour non ouvrable', () => {
  // Reçue samedi 28/11/2026 → départ lundi 30/11 → +10 ouvrables = 14/12 ; réponse +60 j calendaires
  assert.deepEqual(datesLimitesReclamation('2026-11-28', cal), { accuse: '2026-12-14', reponse: '2027-01-27' });
  assert.equal(echeanceReclamation('OUVERTE', { accuse: 'a', reponse: 'r' }), 'a');
  assert.equal(echeanceReclamation('REPONDUE', { accuse: 'a', reponse: 'r' }), null);
});

test('réponse motivée : longueur, issue, voies de recours si défavorable', () => {
  const long = 'Après vérification auprès de la compagnie, le retard de règlement est dû à une pièce manquante que nous avions demandée le 3 novembre.';
  assert.deepEqual(controlerReponse(long, 'FAVORABLE'), []);
  assert.match(controlerReponse('Vu.', 'FAVORABLE')[0], /motivée/);
  assert.match(controlerReponse(long, undefined)[0], /Issue/);
  assert.match(controlerReponse(long, 'DEFAVORABLE')[0], /recours/);
  assert.deepEqual(controlerReponse(long + ' Vous pouvez saisir le médiateur ou le CGA.', 'DEFAVORABLE'), []);
});
