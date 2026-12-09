import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifierConfiguration } from '../src/commun/configuration';

const k = (c: string) => c.repeat(64);
const PROD = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://bureau_app:un-long-mot-de-passe@db:5432/bureau',
  DIRECT_URL: 'postgresql://proprietaire:autre-mot-de-passe@db:5432/bureau',
  CLE_CHIFFREMENT_HEX: '0123456789abcdef'.repeat(4), CLE_HMAC_HEX: 'fedcba9876543210'.repeat(4),
  URL_WEB: 'https://app.exemple.tn', STOCKAGE_DIR: '/donnees/stockage', TRUST_PROXY: 'uniquelocal', SMTP_URL: 'smtps://u:p@smtp.exemple.tn:465',
};

test('configuration de production complète : aucune erreur', () => {
  assert.deepEqual(verifierConfiguration(PROD).erreurs, []);
});

test('production : chaque oubli dangereux bloque le démarrage', () => {
  const cas: [Partial<typeof PROD>, RegExp][] = [
    [{ DIRECT_URL: 'postgresql://bureau_app:x@db/bureau' }, /même compte/],
    [{ CLE_HMAC_HEX: 'abc' }, /64 caractères/],
    [{ CLE_CHIFFREMENT_HEX: k('a'), CLE_HMAC_HEX: k('b') }, /factice/],
    [{ CLE_HMAC_HEX: PROD.CLE_CHIFFREMENT_HEX }, /différentes/],
    [{ URL_WEB: 'http://localhost:3000' }, /URL_WEB/],
    [{ STOCKAGE_DIR: 'stockage' }, /STOCKAGE_DIR/],
    [{ SMTP_URL: '' }, /SMTP_URL/],
    [{ META_WA_TOKEN: 'x' } as any, /URL_API_PUBLIQUE/],
  ];
  for (const [modif, attendu] of cas) {
    const d = verifierConfiguration({ ...PROD, ...modif });
    assert.ok(d.erreurs.some((e) => attendu.test(e)), `${JSON.stringify(modif)} → ${JSON.stringify(d.erreurs)}`);
  }
});

test('développement : seulement des avertissements, sauf clés invalides', () => {
  const d = verifierConfiguration({ ...PROD, NODE_ENV: 'development', URL_WEB: 'http://localhost:3000', SMTP_URL: '', DIRECT_URL: PROD.DATABASE_URL });
  assert.deepEqual(d.erreurs, []);
  assert.ok(d.avertissements.length >= 2);
  assert.ok(verifierConfiguration({ ...PROD, NODE_ENV: 'development', CLE_HMAC_HEX: '' }).erreurs.length === 1);
});
