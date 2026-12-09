import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  base32Decoder, base32Encoder, controlerMotDePasse, hacherMotDePasse, hotp, motDePasseProvisoire, normaliserCodeSecours,
  nouveauxCodesSecours, totp, urlOtpauth, verifierMotDePasse, verifierTotp,
} from '../src/auth/secrets';

const SECRET_RFC = Buffer.from('12345678901234567890');

test('HOTP : vecteurs de la RFC 4226', () => {
  const attendus = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489'];
  attendus.forEach((c, i) => assert.equal(hotp(SECRET_RFC, i), c));
});

test('TOTP : vecteurs de la RFC 6238 (SHA-1, 8 chiffres)', () => {
  assert.equal(totp(SECRET_RFC, 59_000, 8), '94287082');
  assert.equal(totp(SECRET_RFC, 1111111109_000, 8), '07081804');
  assert.equal(totp(SECRET_RFC, 1234567890_000, 8), '89005924');
  assert.equal(totp(SECRET_RFC, 20000000000_000, 8), '65353130');
});

test('base32 aller-retour et URL otpauth', () => {
  assert.equal(base32Encoder(SECRET_RFC), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.deepEqual(base32Decoder('gezd gnbv gy3t qojq gezd gnbv gy3t qojq'), SECRET_RFC);
  assert.ok(urlOtpauth(SECRET_RFC, 'agent@demo.tn').startsWith('otpauth://totp/Bureau%20L%C3%A9ger%3Aagent%40demo.tn?secret=GEZD'));
});

test('vérification TOTP : tolérance ±30 s, refus au-delà, anti-rejeu', () => {
  const t = 1_800_000_000_000;
  const code = totp(SECRET_RFC, t);
  const pas = verifierTotp(SECRET_RFC, code, t);
  assert.ok(pas !== null);
  assert.equal(verifierTotp(SECRET_RFC, code, t + 30_000), pas, 'pas précédent accepté');
  assert.equal(verifierTotp(SECRET_RFC, code, t + 90_000), null, 'trop ancien');
  assert.equal(verifierTotp(SECRET_RFC, code, t, pas), null, 'déjà utilisé');
  assert.equal(verifierTotp(SECRET_RFC, '12345', t), null);
  assert.equal(verifierTotp(SECRET_RFC, 'abcdef', t), null);
});

test('mots de passe : scrypt, refus, politique', async () => {
  const h = await hacherMotDePasse('Cabinet-Sfax-2026');
  assert.match(h, /^scrypt\$32768\$8\$1\$/);
  assert.equal(await verifierMotDePasse('Cabinet-Sfax-2026', h), true);
  assert.equal(await verifierMotDePasse('cabinet-sfax-2026', h), false);
  assert.equal(await verifierMotDePasse('Cabinet-Sfax-2026', null), false);
  assert.deepEqual(controlerMotDePasse('Cabinet-Sfax-2026', 'agent@demo.tn'), []);
  assert.ok(controlerMotDePasse('court1').length > 0);
  assert.ok(controlerMotDePasse('sansaucunchiffre').length > 0);
  assert.ok(controlerMotDePasse('bensalah-2026-x', 'bensalah@demo.tn').length > 0);
  assert.deepEqual(controlerMotDePasse(motDePasseProvisoire()), []);
});

test('codes de secours : 10 codes distincts, saisie tolérante', () => {
  const c = nouveauxCodesSecours();
  assert.equal(new Set(c).size, 10);
  assert.match(c[0], /^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  assert.equal(normaliserCodeSecours(' ab3d-ef45 '), 'AB3DEF45');
});
