/**
 * Jeu de données de DÉMONSTRATION (fictif) — dates calculées par rapport à aujourd'hui
 * pour que le tableau de bord « Action du Jour » montre toujours des cas vivants.
 * Usage : npm run db:seed (sur une base vide : `npx prisma migrate reset --force` d'abord).
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { addJours } from '@bureau/core';
import { installerReferentiel } from './referentiel';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/commun/prisma.service';
import { ClientsService } from '../src/clients/clients';
import { PolicesService } from '../src/polices/polices';
import { QuittancesService } from '../src/quittances/quittances';
import { Art11Service } from '../src/art11/art11.service';
import { TresorerieService } from '../src/tresorerie/tresorerie';
import { SinistresService } from '../src/sinistres/sinistres';
import { ReclamationsService } from '../src/reclamations/reclamations';
import { BanqueService } from '../src/banque/banque';
import { aujourdhuiTunis, depuisISO } from '../src/commun/dates';
import type { Contexte } from '../src/commun/contexte';
import { hacherMotDePasse } from '../src/auth/secrets';

/** Mot de passe des comptes de DÉMONSTRATION uniquement. Le code à 6 chiffres est activé à la première connexion. */
export const MOT_DE_PASSE_DEMO = 'Demo-Bureau-2026';

(BigInt.prototype as any).toJSON = function () { return Number(this); };

/**
 * Relevé de démonstration du compte tiers (format d'une banque tunisienne : Débit/Crédit, solde courant),
 * cohérent avec les écritures du seed : remise groupée de deux chèques, chèque impayé, versement et frais à traiter.
 */
export function releveTiersDemo(T: string) {
  const fin = addJours(T, -Number(T.slice(8, 10)));
  const ops = [
    { date: addJours(T, -38), libelle: 'VERSEMENT CHEQUE 1234567', credit: 2_262_400 },
    { date: addJours(T, -8), libelle: 'REMISE CHQ N 1 BORD 201', credit: 212_800 },
    { date: addJours(T, -3), libelle: 'REMISE CHQ N 2 BORD 207', credit: 1_131_200 },
    { date: addJours(T, -2), libelle: 'CHEQUE IMPAYE 1234567 PROVISION', debit: 212_800 },
    { date: fin, libelle: 'FRAIS TENUE DE COMPTE', debit: 15_000 },
  ].sort((a, b) => a.date.localeCompare(b.date));
  const dt = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  const mt = (m: number) => `${Math.floor(m / 1000)},${String(m % 1000).padStart(3, '0')}`;
  let solde = 0;
  const lignes = ops.map((o) => {
    solde += (o.credit ?? 0) - (o.debit ?? 0);
    return `${dt(o.date)};${dt(o.date)};${o.libelle};${o.debit ? mt(o.debit) : ''};${o.credit ? mt(o.credit) : ''};${mt(solde)}`;
  });
  return ['Banque Démo de Tunisie;;;;;', 'Relevé du compte tiers – primes compagnies;;;;;', 'Date opération;Date valeur;Libellé;Débit;Crédit;Solde', ...lignes].join('\n');
}

export async function seed(T: string = aujourdhuiTunis(), options: { releveBancaire?: boolean } = {}) {
  if (process.env.NODE_ENV === 'production' && process.env.AUTORISER_DEMO !== '1') throw new Error('Refus : pas de données de démonstration sur une installation de production');
  process.env.CRON_DESACTIVE = '1';
  // Le seed écrit pour le compte de l'agence de démonstration : il passe par le propriétaire du schéma (hors RLS).
  const urlApplicative = process.env.DATABASE_URL;
  process.env.DATABASE_URL = process.env.DIRECT_URL ?? urlApplicative;
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  process.env.DATABASE_URL = urlApplicative;
  const prisma = app.get(PrismaService);
  // Le cabinet de démonstration peut cohabiter avec de vrais cabinets (essai local), mais une seule fois.
  if (await prisma.utilisateur.findFirst({ where: { email: 'agent@demo.tn' } })) throw new Error('Cabinet de démonstration déjà présent : rien à faire');

  const adresseAgence = { ligne1: '15 avenue Habib Bourguiba', codePostal: '1001', ville: 'Tunis' };
  const agence = await prisma.agence.create({
    data: { raisonSociale: 'Cabinet Ben Salah (démo)', matriculeFiscal: '0000000A', numeroRegistreCGA: 'DEMO-CGA-0001', regimeFiscal: 'A_CONFIRMER', tauxRasBps: 1500, adresse: adresseAgence, telephone: '71 234 567' },
  });
  const mdp = await hacherMotDePasse(MOT_DE_PASSE_DEMO);
  const [agent, assistant, comptable] = await Promise.all([
    prisma.utilisateur.create({ data: { agenceId: agence.id, email: 'agent@demo.tn', motDePasseHash: mdp, nom: 'Mme Ben Salah', role: 'AGENT_TITULAIRE' } }),
    prisma.utilisateur.create({ data: { agenceId: agence.id, email: 'assistant@demo.tn', motDePasseHash: mdp, nom: 'Sami (assistant)', role: 'ASSISTANT_POLYVALENT' } }),
    prisma.utilisateur.create({ data: { agenceId: agence.id, email: 'comptable@demo.tn', motDePasseHash: mdp, nom: 'Cabinet comptable', role: 'COMPTABLE_LECTURE' } }),
  ]);
  await prisma.compteTresorerie.createMany({ data: [
    { agenceId: agence.id, nature: 'TIERS_PRIMES_COMPAGNIE', libelle: 'Compte tiers – primes compagnies' },
    { agenceId: agence.id, nature: 'PROPRE_AGENCE', libelle: 'Compte propre de l’agence' },
  ] });

  const compA = await prisma.compagnie.create({ data: { nom: 'Compagnie Démo A' } });
  const compB = await prisma.compagnie.create({ data: { nom: 'Compagnie Démo B' } });
  for (const cpg of [compA, compB]) {
    // Démo : la Compagnie B exige un reversement sous 15 jours et accepte la compensation des commissions (hypothèses de démonstration).
    const estB = cpg === compB;
    await prisma.mandat.create({ data: { agenceId: agence.id, compagnieId: cpg.id, numeroMandat: `M-${cpg.nom.slice(-1)}-2020`, dateEffet: depuisISO('2020-01-01'),
      delaiReversementJ: estB ? 15 : 30, compensationCommissions: estB } });
  }
  // Taux négociés par le cabinet de démonstration pour ses mandats (barème propre au cabinet).
  await prisma.baremeCommission.createMany({ data: [
    { agenceId: agence.id, compagnieId: compA.id, tauxBps: 1200, dateEffet: depuisISO('2020-01-01') },
    { agenceId: agence.id, compagnieId: compA.id, branche: 'AUTO_RC', tauxBps: 1500, dateEffet: depuisISO('2020-01-01') },
    { agenceId: agence.id, compagnieId: compA.id, branche: 'AUTO_FLOTTE', typeClient: 'FLOTTE', tauxBps: 1000, dateEffet: depuisISO('2020-01-01') },
    { agenceId: agence.id, compagnieId: compA.id, branche: 'AUTO_RC', natureActe: 'RENOUVELLEMENT', tauxBps: 1300, dateEffet: depuisISO('2020-01-01') },
    { agenceId: agence.id, compagnieId: compB.id, tauxBps: 1400, dateEffet: depuisISO('2020-01-01') },
  ] });

  // Paramètres légaux : valeurs par défaut NON VÉRIFIÉES sur texte officiel (voir README).
  await installerReferentiel(prisma as any);

  const ctx: Contexte = { agenceId: agence.id, utilisateurId: agent.id, role: 'AGENT_TITULAIRE' };
  const clients = app.get(ClientsService);
  const polices = app.get(PolicesService);
  const quittances = app.get(QuittancesService);
  const art11 = app.get(Art11Service);

  const pp = async (nom: string, prenom: string, cin: string, ville: string, cp: string, profession: string) =>
    (await clients.creer(ctx, { type: 'PERSONNE_PHYSIQUE', nom, prenom, dateNaissance: '1980-05-12', cin, profession, adresse: { ligne1: `${10 + cin.charCodeAt(7) % 80} rue de Marseille`, codePostal: cp, ville }, telephone: `2${cin.slice(1)}`, langueCourrier: nom === 'Bouazizi' ? 'AR' : 'FR' })).id;
  const piece = async (clientId: string, type: any, expiration?: string) => {
    const doc = await prisma.document.create({ data: { agenceId: agence.id, categorie: 'KYC', cleStockage: `${agence.id}/kyc-${clientId}-${type}`, sha256: '0'.repeat(64), mime: 'image/jpeg', taille: 0 } });
    await prisma.pieceKyc.create({ data: { clientId, type, documentId: doc.id, dateExpiration: expiration ? depuisISO(expiration) : undefined, verifiePar: agent.id, verifieLe: new Date() } });
  };

  const decl = { usage: 'Tourisme', conducteurHabituel: 'Souscripteur', sinistres3Ans: 0 };
  async function scenario(o: { client: string; branche: any; compagnie: string; numero: string; echeance: string; pn: number; acc: number; veh?: any; typeContrat?: any; paye?: boolean }) {
    const p = await polices.creer(ctx, { clientId: o.client, compagnieId: o.compagnie, numero: o.numero, branche: o.branche, typeContrat: o.typeContrat ?? 'INDIVIDUEL',
      dateEffet: addJours(o.echeance, -365), dateEcheance: addJours(o.echeance, 365), periodicite: 'ANNUELLE', declarationRisque: decl, vehicule: o.veh });
    const q = await quittances.emettre(ctx, p.id, { numero: `Q-${o.numero}`, natureActe: 'RENOUVELLEMENT', dateEcheance: o.echeance, periodeDu: o.echeance, periodeAu: addJours(o.echeance, 364), primeNette: o.pn, accessoires: o.acc });
    if (o.paye) await quittances.encaisser(ctx, q.id, { montant: Number(q.primeTTC), mode: 'CHEQUE', date: o.echeance, valeur: { numero: '1234567', banque: 'Banque démo', tireur: 'Client', dateEcheance: o.echeance } });
    return { police: p.id, quittance: q, dossier: q.dossierArt11?.id };
  }

  const gharbi = await pp('Gharbi', 'Sami', '01234567', 'Tunis', '1002', 'Commerçant');
  const bouazizi = await pp('Bouazizi', 'Rym', '02345678', 'Sfax', '3000', 'Pharmacienne');
  const mabrouk = await pp('Mabrouk', 'Ali', '03456789', 'Sousse', '4000', 'Enseignant');
  const dridi = await pp('Dridi', 'Karim', '04567890', 'Nabeul', '8000', 'Artisan');
  const jaziri = await pp('Jaziri', 'Leila', '05678901', 'Ariana', '2080', 'Ingénieure');
  for (const [id, exp] of [[gharbi, '2030-01-01'], [bouazizi, '2031-06-01'], [mabrouk, '2029-03-01'], [dridi, '2030-09-01'], [jaziri, addJours(T, -7)]] as const) await piece(id, 'CIN', exp);
  const trabelsi = (await clients.creer(ctx, { type: 'PERSONNE_MORALE', denomination: 'Trabelsi Transport SARL', formeJuridique: 'SARL', natureActivite: 'Transport routier de marchandises',
    identifiantUnique: '1234567A', siegeSocial: { ligne1: 'Zone industrielle Charguia 2', codePostal: '2035', ville: 'Tunis' },
    dirigeants: [{ nom: 'Hédi Trabelsi', qualite: 'DIRIGEANT', partCapitalPct: 60 }], signataire: { nom: 'Hédi Trabelsi', procuration: true }, telephone: '71000000' })).id;
  await piece(trabelsi, 'EXTRAIT_RNE');

  const s1 = await scenario({ client: gharbi, branche: 'AUTO_RC', compagnie: compA.id, numero: 'AU-2025-0412', echeance: addJours(T, -32), pn: 450_000, acc: 15_000, veh: { immatriculation: '215 TU 4512', puissanceFiscale: 6 } });
  const s2 = await scenario({ client: bouazizi, branche: 'SANTE_GROUPE', compagnie: compB.id, numero: 'SG-2025-0077', echeance: addJours(T, -27), pn: 1_180_000, acc: 20_000 });
  const s3 = await scenario({ client: mabrouk, branche: 'MRH', compagnie: compA.id, numero: 'MR-2025-0390', echeance: addJours(T, -15), pn: 265_000, acc: 10_000 });
  const s4 = await scenario({ client: dridi, branche: 'MR_PRO', compagnie: compB.id, numero: 'MP-2025-0151', echeance: addJours(T, -52), pn: 820_000, acc: 15_000 });
  await scenario({ client: jaziri, branche: 'AUTO_TOUS_RISQUES', compagnie: compA.id, numero: 'AU-2025-0733', echeance: addJours(T, -353), pn: 1_420_000, acc: 15_000, paye: true,
    veh: { immatriculation: '198 TU 7781', puissanceFiscale: 7, validiteVisiteTechnique: addJours(T, 10) } });
  const flotte = await scenario({ client: trabelsi, branche: 'AUTO_FLOTTE', compagnie: compA.id, numero: 'FL-2026-0009', echeance: addJours(T, -20), pn: 9_600_000, acc: 50_000, typeContrat: 'FLOTTE', paye: true,
    veh: { immatriculation: '87 TU 1203', puissanceFiscale: 11 } });

  // Tranche 2 : quittances encaissées ce mois-ci, attendues sur le bordereau de la Compagnie Démo A
  // (exemple : docs/exemples/bordereau-compagnie-demo-a.csv), et une ristourne justifiée sur la flotte.
  await scenario({ client: gharbi, branche: 'MRH', compagnie: compA.id, numero: 'MR-2026-0101', echeance: addJours(T, -10), pn: 180_000, acc: 10_000, paye: true });
  await scenario({ client: mabrouk, branche: 'AUTO_RC', compagnie: compA.id, numero: 'AU-2026-0218', echeance: addJours(T, -5), pn: 380_000, acc: 15_000, paye: true,
    veh: { immatriculation: '230 TU 1188', puissanceFiscale: 5 } });
  await scenario({ client: dridi, branche: 'MR_PRO', compagnie: compA.id, numero: 'MP-2026-0044', echeance: addJours(T, -12), pn: 600_000, acc: 15_000, paye: true });
  // Tranche 3 : prime encaissée en octobre pour la Compagnie B (reversement en retard) et charges fixes du cabinet.
  await scenario({ client: trabelsi, branche: 'RC_GENERALE', compagnie: compB.id, numero: 'RC-2026-0031', echeance: addJours(T, -40), pn: 2_000_000, acc: 20_000, paye: true });
  await prisma.chargeFixe.createMany({ data: [
    { agenceId: agence.id, categorie: 'LOYER', libelle: 'Loyer du bureau', montant: 1_200_000n, jourDuMois: 5 },
    { agenceId: agence.id, categorie: 'CNSS', libelle: 'Cotisations CNSS', montant: 280_000n, jourDuMois: 15 },
    { agenceId: agence.id, categorie: 'ABONNEMENTS', libelle: 'Internet, téléphone, logiciel', montant: 95_000n, jourDuMois: 10 },
    { agenceId: agence.id, categorie: 'SALAIRES', libelle: 'Salaire assistant', montant: 1_100_000n, jourDuMois: 28 },
  ] });
  await quittances.emettre(ctx, flotte.police, { numero: 'Q-FL-2026-0009-R1', natureActe: 'RISTOURNE', dateEcheance: addJours(T, -8), periodeDu: addJours(T, -8), periodeAu: addJours(T, 344), primeNette: 400_000 });

  // Rejoue l'automate jour après jour, avec les envois de LRAR aux dates du scénario.
  const envois: Record<string, string> = { [s1.dossier!]: addJours(T, -20), [s2.dossier!]: addJours(T, -15), [s4.dossier!]: addJours(T, -40) };
  let n = 1;
  for (let j = -60; j <= 0; j++) {
    const jour = addJours(T, j);
    await art11.tick(jour);
    for (const [dossierId, dateEnvoi] of Object.entries(envois)) {
      if (dateEnvoi !== jour) continue;
      await art11.genererLettre(agence.id, dossierId, dossierId === s2.dossier ? 'AR' : 'FR', jour);
      await art11.enregistrerEnvoi(agence.id, dossierId, { numeroEnvoi: `RR${String(100000000 + n++)}TN`, dateEnvoi: jour }, assistant.id);
    }
  }
  // Trésorerie : reversement déjà payé pour l'encaissement de l'an dernier, puis un chèque rejeté cette semaine.
  const tresorerie = app.get(TresorerieService);
  const rv = await tresorerie.creerReversement(ctx, { compagnieId: compA.id, jusquau: addJours(T, -300) });
  await tresorerie.payerReversement(ctx, rv.id, { date: addJours(T, -330), reference: 'VIR-2025-1207' });
  const enc = await prisma.encaissement.findFirstOrThrow({ where: { quittance: { numero: 'Q-MR-2026-0101' } } });
  await tresorerie.valeur(ctx, enc.valeurId!, { action: 'REMETTRE', date: addJours(T, -9) });
  await tresorerie.valeur(ctx, enc.valeurId!, { action: 'REJETER', date: addJours(T, -2), motif: 'Provision insuffisante' });
  await art11.tick(T);

  // Les chèques anciens de la démo ont été encaissés depuis longtemps.
  await prisma.valeur.updateMany({ where: { agenceId: agence.id, statut: 'EN_COFFRE', dateEcheance: { lt: depuisISO(addJours(T, -30)) } }, data: { statut: 'ENCAISSE', dateRemise: depuisISO(addJours(T, -300)), dateEncaissement: depuisISO(addJours(T, -298)) } });
  // Tranche 4 : sinistres et réclamations de démonstration.
  const sinistres = app.get(SinistresService);
  const pdf = { nom: 'piece.pdf', mime: 'application/pdf', contenuBase64: Buffer.from('%PDF-1.4 pièce de démonstration').toString('base64') };
  const police = async (numero: string) => (await prisma.police.findFirstOrThrow({ where: { numero } })).id;
  await sinistres.declarer(ctx, { policeId: await police('AU-2026-0218'), nature: 'ACCIDENT', dateSurvenance: addJours(T, -12), dateDeclaration: addJours(T, -10),
    lieu: 'Rond-point de Sahloul, Sousse', circonstances: 'Choc arrière à faible vitesse, constat amiable rempli sur place, pas de blessé.', montantEstime: 1_800_000 });
  const sj = await sinistres.declarer(ctx, { policeId: await police('AU-2025-0733'), nature: 'ACCIDENT', dateSurvenance: addJours(T, -30), dateDeclaration: addJours(T, -29),
    lieu: 'Avenue de la Liberté, Tunis', circonstances: 'Collision latérale avec un véhicule assuré chez une autre compagnie, convention IDA.', conventionIDA: true, montantEstime: 3_500_000 });
  for (const p of sj.pieces) await sinistres.ajouterPiece(ctx, sj.id, p.id, pdf);
  await sinistres.changerEtape(ctx, sj.id, { vers: 'DESIGNATION_EXPERT', date: addJours(T, -20), expertNom: 'Cabinet d’expertise Ben Ammar', numeroCompagnie: 'SIN-A-2026-4471' });
  await sinistres.declarer(ctx, { policeId: await police('MP-2025-0151'), nature: 'DEGAT_EAUX', dateSurvenance: addJours(T, -5), dateDeclaration: addJours(T, -3),
    lieu: 'Atelier, Nabeul', circonstances: 'Fuite de la canalisation du local voisin, stock de tissus endommagé.', tiersImplique: true, montantEstime: 2_400_000 });

  const reclamations = app.get(ReclamationsService);
  const rt = await reclamations.inscrire(ctx, { clientId: trabelsi, dateReception: addJours(T, -90), canal: 'EMAIL', categorie: 'QUALITE_SERVICE', objet: 'Attestations de la flotte reçues avec deux semaines de retard' });
  await reclamations.accuser(ctx, rt.id, { date: addJours(T, -88) });
  await reclamations.repondre(ctx, rt.id, { issue: 'FAVORABLE', date: addJours(T, -80), reponse: 'Après vérification, le retard provenait de la saisie tardive de deux véhicules ajoutés en cours d’année. Les attestations sont désormais éditées le jour même de l’avenant, et un rappel automatique est envoyé au gestionnaire de flotte.' });
  await reclamations.cloturer(ctx, rt.id);
  const rg = await reclamations.inscrire(ctx, { clientId: gharbi, dateReception: addJours(T, -56), canal: 'GUICHET', categorie: 'PRIME_ENCAISSEMENT', objet: 'Conteste le montant de la prime de renouvellement automobile' });
  await reclamations.accuser(ctx, rg.id, { date: addJours(T, -52) });
  await reclamations.inscrire(ctx, { clientId: bouazizi, dateReception: addJours(T, -12), canal: 'TELEPHONE', categorie: 'SINISTRE', objet: 'Retard de remboursement des frais de soins de septembre (contrat groupe)' });

  // Tranche 6 : deux chèques du coffre remis ensemble, puis le relevé du compte tiers importé et rapproché.
  // Restent à traiter à la main : un versement (pointage) et des frais de tenue de compte (écriture).
  if (options.releveBancaire) {
    for (const recu of ['R-2026-00004', 'R-2026-00005']) {
      const e = await prisma.encaissement.findFirstOrThrow({ where: { recuNumero: recu } });
      await tresorerie.valeur(ctx, e.valeurId!, { action: 'REMETTRE', date: addJours(T, -4) });
    }
    const tiers = await prisma.compteTresorerie.findFirstOrThrow({ where: { agenceId: agence.id, nature: 'TIERS_PRIMES_COMPAGNIE' } });
    await app.get(BanqueService).importer(ctx, { compteId: tiers.id, nomFichier: 'releve-compte-tiers-demo.csv', contenu: releveTiersDemo(T) });
  }

  void s3; void comptable;
  await app.close();
  return { agenceId: agence.id, agent: agent.id, assistant: assistant.id, comptable: comptable.id, dossiers: { s1: s1.dossier, s2: s2.dossier, s3: s3.dossier, s4: s4.dossier } };
}

if (require.main === module) {
  seed(aujourdhuiTunis(), { releveBancaire: true }).then((r) => { console.log('Données de démonstration créées.', r); }).catch((e) => { console.error(e); process.exit(1); });
}
