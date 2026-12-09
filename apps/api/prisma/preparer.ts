/**
 * Préparation de la base au démarrage du conteneur, APRÈS `prisma migrate deploy` :
 * 1. ouvre la connexion du rôle applicatif bureau_app avec le mot de passe de DATABASE_URL
 *    (le rôle est créé sans connexion par les migrations) ;
 * 2. installe le référentiel commun (paramètres légaux, jours fériés), sans rien écraser.
 * Usage : node dist/prisma/preparer.js   (connexion : DIRECT_URL, propriétaire du schéma)
 */
import { PrismaClient } from '@prisma/client';
import { exigerConfiguration } from '../src/commun/configuration';
import { installerReferentiel } from './referentiel';

async function main() {
  exigerConfiguration();
  const url = new URL(process.env.DATABASE_URL!);
  const role = decodeURIComponent(url.username);
  const mdp = decodeURIComponent(url.password);
  if (!/^[a-z_][a-z0-9_]*$/.test(role)) throw new Error(`Nom de rôle inattendu : ${role}`);
  const sys = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
  try {
    if (mdp) {
      if (mdp.length < 16) throw new Error('Le mot de passe de bureau_app (DATABASE_URL) doit faire au moins 16 caractères');
      // ALTER ROLE n'accepte pas de paramètre lié : le littéral est échappé (apostrophes doublées).
      await sys.$executeRawUnsafe(`ALTER ROLE "${role}" LOGIN PASSWORD '${mdp.replace(/'/g, "''")}'`);
    }
    const r = await installerReferentiel(sys);
    console.log(`[preparer] rôle ${role} prêt ; référentiel : ${r.parametres} paramètre(s) et ${r.joursFeries} jour(s) férié(s) ajoutés`);
  } finally {
    await sys.$disconnect();
  }
}

main().catch((e) => { console.error('[preparer] échec :', e.message); process.exit(1); });
