import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choisirCanal, dansPlageEnvoi, ErreurModele, estDemandeArret, formatTelephone, normaliserTelephone, rendreMessage, segmentsSMS, seuilRelance } from '../src/index.ts';

test('numéros tunisiens : formes courantes, mobile ou fixe', () => {
  for (const s of ['22 123 456', '+216 22-123-456', '0021622123456', '21622123456', '(22) 123.456']) {
    assert.deepEqual(normaliserTelephone(s), { e164: '+21622123456', mobile: true, pays: 'TN' }, s);
  }
  assert.equal(normaliserTelephone('71 000 000')?.mobile, false);
  assert.equal(normaliserTelephone('98 765 432')?.mobile, true);
  assert.equal(normaliserTelephone('+33 6 12 34 56 78')?.pays, 'AUTRE');
  assert.equal(normaliserTelephone('1234'), null);
  assert.equal(normaliserTelephone('+216 2212345'), null);
  assert.equal(formatTelephone('+21622123456'), '+216 22 123 456');
});

test('segments SMS : GSM-7, caractères étendus, bascule UCS-2 (arabe, ê)', () => {
  assert.deepEqual(segmentsSMS('a'.repeat(160)), { encodage: 'GSM-7', caracteres: 160, segments: 1, restants: 0 });
  assert.equal(segmentsSMS('a'.repeat(161)).segments, 2);
  assert.equal(segmentsSMS('€'.repeat(80)).caracteres, 160);
  assert.equal(segmentsSMS('é è à ù').encodage, 'GSM-7');
  assert.equal(segmentsSMS('fenêtre').encodage, 'UCS-2');
  const ar = segmentsSMS('ي'.repeat(71));
  assert.equal(ar.encodage, 'UCS-2');
  assert.equal(ar.segments, 2);
});

test('modèles FR/AR : variables obligatoires, mention STOP pour le SMS seulement', () => {
  const v = { cabinet: 'Cabinet Ben Ali', police: 'AUTO-1', date: '15/12/2026', telephone: '71 000 000' };
  const fr = rendreMessage('RENOUVELLEMENT', 'FR', v);
  assert.equal(fr, 'Cabinet Ben Ali : votre contrat no AUTO-1 expire le 15/12/2026. Pour le renouveler, appelez le 71 000 000. Répondez STOP pour arreter');
  assert.equal(segmentsSMS(fr).encodage, 'GSM-7');
  assert.match(rendreMessage('RENOUVELLEMENT', 'FR', v, 'WHATSAPP'), /contrat n° AUTO-1/);
  assert.doesNotMatch(rendreMessage('RENOUVELLEMENT', 'FR', v, 'WHATSAPP'), /STOP/);
  const ar = rendreMessage('RENOUVELLEMENT', 'AR', v);
  assert.ok(ar.includes('AUTO-1') && ar.includes('ينتهي'));
  assert.equal(segmentsSMS(ar).encodage, 'UCS-2');
  assert.throws(() => rendreMessage('RENOUVELLEMENT', 'FR', { ...v, date: ' ' }), ErreurModele);
});

test('choix du canal : consentement, numéro fixe, opposition STOP, repli', () => {
  const c = { telephone: '22 123 456', whatsapp: '', consentements: { SMS: 'ACCORDE', WHATSAPP: 'ACCORDE' } as const };
  assert.deepEqual(choisirCanal(c), { canal: 'WHATSAPP', numero: '+21622123456' });
  assert.deepEqual(choisirCanal(c, 'SMS'), { canal: 'SMS', numero: '+21622123456' });
  assert.deepEqual(choisirCanal(c, 'WHATSAPP', new Set(['WHATSAPP:+21622123456'])), { canal: 'SMS', numero: '+21622123456' });
  const fixe = choisirCanal({ telephone: '71 000 000', consentements: { SMS: 'ACCORDE', WHATSAPP: 'RETIRE' } });
  assert.equal(fixe.canal, null);
  assert.match((fixe as any).motif, /consentement retiré.*numéro fixe/);
  assert.equal(choisirCanal({ telephone: '22 123 456', consentements: {} }).canal, null);
});

test('réponses STOP en français et en arabe', () => {
  for (const t of ['STOP', 'stop', ' Stop. ', 'ARRÊT', 'arret sms', 'توقف', 'قف', 'إيقاف']) assert.ok(estDemandeArret(t), t);
  for (const t of ['Je ne peux pas stopper le paiement', 'merci', 'stop et rappelez-moi demain', '']) assert.ok(!estDemandeArret(t), t);
});

test('seuils de relance avant et après la date, avec rattrapage de 2 jours', () => {
  // Renouvellement : 30 et 7 jours avant le 2026-12-31.
  assert.equal(seuilRelance('2026-12-31', '2026-12-01', [30, 7], -1), 30);
  assert.equal(seuilRelance('2026-12-31', '2026-12-03', [30, 7], -1), 30); // rattrapage
  assert.equal(seuilRelance('2026-12-31', '2026-12-04', [30, 7], -1), undefined);
  assert.equal(seuilRelance('2026-12-31', '2026-12-24', [30, 7], -1), 7);
  assert.equal(seuilRelance('2026-12-31', '2027-01-01', [30, 7], -1), undefined);
  // Impayé : 3 et 10 jours après l'échéance.
  assert.equal(seuilRelance('2026-11-01', '2026-11-04', [3, 10], 1), 3);
  assert.equal(seuilRelance('2026-11-01', '2026-11-11', [3, 10], 1), 10);
  assert.equal(seuilRelance('2026-11-01', '2026-11-08', [3, 10], 1), undefined);
  assert.ok(dansPlageEnvoi(9, true) && !dansPlageEnvoi(19, true) && !dansPlageEnvoi(10, false));
});
