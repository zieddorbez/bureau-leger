import { Body, Controller, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Put, Req } from '@nestjs/common';
import { z } from 'zod';
import { addJours, etapesConfiguration, identifiantFiscal, validerMatriculeFiscal, validerRIB } from '@bureau/core';
import { PrismaService, PrismaSysteme } from '../commun/prisma.service';
import { Ctx, Public, Roles, type Contexte } from '../commun/contexte';
import { ErreurMetier } from '../commun/erreurs.filter';
import { CourrielService, Limiteur, URL_WEB } from '../commun/courriel';
import { journaliser } from '../commun/audit.interceptor';
import { aujourdhuiTunis, depuisISO, versISO } from '../commun/dates';
import { zDate } from '../commun/zod';
import { controlerMotDePasse, empreinte, hacherMotDePasse, nouveauJeton } from '../auth/secrets';

type Requete = { ip?: string; headers: Record<string, string | string[] | undefined> };
const heures = (n: number) => new Date(Date.now() + n * 3_600_000);
const DUREE_LIEN_INSCRIPTION_H = 24;

const zAdresse = z.object({
  ligne1: z.string().trim().min(3).max(200),
  codePostal: z.string().trim().regex(/^\d{4}$/, 'Code postal à 4 chiffres'),
  ville: z.string().trim().min(2).max(80),
});
const zTelephone = z.string().trim().transform((s) => s.replace(/[\s.-]/g, '')).pipe(z.string().regex(/^(\+216)?\d{8}$/, 'Numéro tunisien à 8 chiffres'));

const zInscription = z.object({
  cabinet: z.object({
    raisonSociale: z.string().trim().min(3).max(200),
    matriculeFiscal: z.string().trim().min(8).max(30),
    numeroRegistreCGA: z.string().trim().min(2).max(50),
    adresse: zAdresse,
    telephone: zTelephone,
  }),
  agent: z.object({
    nom: z.string().trim().min(3).max(120),
    email: z.string().trim().toLowerCase().email().max(200),
    motDePasse: z.string().min(1).max(200),
  }),
  cgu: z.literal(true, { message: 'Accepter les conditions d’utilisation et le traitement des données' }),
});

/** Inscription en libre-service d'un nouveau cabinet. Réponses identiques que l'adresse existe ou non. */
@Injectable()
export class InscriptionService {
  private readonly parIp = new Limiteur(10, 3_600_000);
  constructor(private readonly sys: PrismaSysteme, private readonly courriel: CourrielService) {}

  async demander(body: unknown, r: Requete) {
    const d = zInscription.parse(body);
    const mf = validerMatriculeFiscal(d.cabinet.matriculeFiscal);
    if (!mf.ok) throw new ErreurMetier('Matricule fiscal invalide', 422, mf.erreur);
    const refus = controlerMotDePasse(d.agent.motDePasse, d.agent.email);
    if (refus.length) throw new ErreurMetier('Mot de passe trop faible', 422, `Le mot de passe doit avoir ${refus.join(', ')}.`);
    // Seules les demandes valides comptent : une faute de frappe ne bloque pas un vrai cabinet.
    if (!this.parIp.accepter(r.ip ?? 'inconnue')) throw new ErreurMetier('Trop de demandes', 429, 'Réessayez dans une heure.');
    const reponse = { envoye: true, email: d.agent.email, message: `Un lien de confirmation a été envoyé à ${d.agent.email}. Il est valable ${DUREE_LIEN_INSCRIPTION_H} heures.` };

    // Adresse déjà utilisée ou cabinet déjà inscrit : même réponse, l'explication part par courriel.
    if (await this.sys.utilisateur.findUnique({ where: { email: d.agent.email } })) {
      await this.courriel.envoyer({ a: d.agent.email, sujet: 'Bureau Léger : vous avez déjà un compte', texte:
        `Bonjour,\n\nUne inscription a été demandée avec cette adresse, qui est déjà associée à un compte Bureau Léger.\n` +
        `Connectez-vous sur ${URL_WEB}/connexion. Mot de passe oublié : ${URL_WEB}/mot-de-passe-oublie\n\nSi vous n’êtes pas à l’origine de cette demande, ignorez ce message.` });
      return reponse;
    }
    if (await this.sys.agence.findFirst({ where: { OR: [{ matriculeFiscal: { startsWith: identifiantFiscal(mf.normalise!).slice(0, 7) } }, { numeroRegistreCGA: d.cabinet.numeroRegistreCGA }] } })) {
      await this.courriel.envoyer({ a: d.agent.email, sujet: 'Bureau Léger : ce cabinet est déjà inscrit', texte:
        `Bonjour,\n\nLe cabinet (matricule fiscal ${mf.normalise} ou registre CGA ${d.cabinet.numeroRegistreCGA}) est déjà inscrit sur Bureau Léger.\n` +
        `Demandez à l’agent titulaire de vous ajouter depuis la page Équipe. En cas d’usurpation, répondez à ce message.` });
      return reponse;
    }
    const recentes = await this.sys.demandeInscription.count({ where: { email: d.agent.email, creeLe: { gt: heures(-24) } } });
    if (recentes >= 3) return reponse; // pas de nouveau courriel : évite d'inonder une boîte

    const jeton = nouveauJeton();
    await this.sys.demandeInscription.create({
      data: {
        email: d.agent.email, tokenHash: empreinte(jeton), expireLe: heures(DUREE_LIEN_INSCRIPTION_H), ip: r.ip,
        donnees: { cabinet: { ...d.cabinet, matriculeFiscal: mf.normalise }, agent: { nom: d.agent.nom, email: d.agent.email, motDePasseHash: await hacherMotDePasse(d.agent.motDePasse) } },
      },
    });
    await this.courriel.envoyer({ a: d.agent.email, sujet: 'Bureau Léger : confirmez l’inscription de votre cabinet', texte:
      `Bonjour ${d.agent.nom},\n\nPour créer l’espace de ${d.cabinet.raisonSociale}, confirmez votre adresse en ouvrant ce lien (valable ${DUREE_LIEN_INSCRIPTION_H} h, utilisable une fois) :\n\n` +
      `${URL_WEB}/inscription/confirmer?jeton=${jeton}\n\nVous activerez ensuite la double authentification avec une application sur votre téléphone.\n\n` +
      `Si vous n’êtes pas à l’origine de cette demande, ignorez ce message : rien ne sera créé.` });
    return reponse;
  }

  /** Confirmation du lien : création du cabinet, de l'agent titulaire et des deux comptes. */
  async confirmer(body: unknown, r: Requete) {
    const { jeton } = z.object({ jeton: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Lien invalide') }).parse(body);
    const dem = await this.sys.demandeInscription.findUnique({ where: { tokenHash: empreinte(jeton) } });
    if (!dem || dem.confirmeeLe || dem.expireLe < new Date()) throw new ErreurMetier('Lien expiré ou déjà utilisé', 410, 'Recommencez l’inscription pour recevoir un nouveau lien.');
    const { cabinet, agent } = dem.donnees as { cabinet: z.infer<typeof zInscription>['cabinet']; agent: { nom: string; email: string; motDePasseHash: string } };
    if (await this.sys.utilisateur.findUnique({ where: { email: agent.email } })) throw new ErreurMetier('Adresse déjà utilisée', 409, 'Un compte existe déjà avec cette adresse : connectez-vous.');
    const { agence, utilisateur } = await this.sys.$transaction(async (tx) => {
      const agence = await tx.agence.create({
        data: {
          raisonSociale: cabinet.raisonSociale, matriculeFiscal: cabinet.matriculeFiscal, numeroRegistreCGA: cabinet.numeroRegistreCGA,
          adresse: cabinet.adresse, telephone: cabinet.telephone, emailContact: agent.email, regimeFiscal: 'A_CONFIRMER', statut: 'EN_CONFIGURATION',
        },
      });
      const utilisateur = await tx.utilisateur.create({
        data: { agenceId: agence.id, email: agent.email, nom: agent.nom, role: 'AGENT_TITULAIRE', motDePasseHash: agent.motDePasseHash, motDePasseChangeLe: new Date() },
      });
      await tx.compteTresorerie.createMany({ data: [
        { agenceId: agence.id, nature: 'TIERS_PRIMES_COMPAGNIE', libelle: 'Compte tiers – primes compagnies' },
        { agenceId: agence.id, nature: 'PROPRE_AGENCE', libelle: 'Compte propre de l’agence' },
      ] });
      await tx.demandeInscription.update({ where: { id: dem.id }, data: { confirmeeLe: new Date(), agenceId: agence.id } });
      return { agence, utilisateur };
    }).catch((e) => {
      if ((e as { code?: string }).code === 'P2002') throw new ErreurMetier('Cabinet déjà inscrit', 409, 'Ce matricule fiscal ou ce numéro CGA est déjà utilisé.');
      throw e;
    });
    await journaliser(this.sys, { agenceId: agence.id, acteurId: utilisateur.id, acteurRole: 'AGENT_TITULAIRE', action: 'INSCRIPTION', entite: 'agence', entiteId: agence.id, champs: [], ip: r.ip, userAgent: String(r.headers['user-agent'] ?? '').slice(0, 300) });
    return { email: agent.email, cabinet: agence.raisonSociale };
  }
}

// --- Démarrage du cabinet ------------------------------------------------------------------

const REGIMES = ['REEL', 'FORFAITAIRE', 'A_CONFIRMER'] as const;
const zProfil = z.object({
  raisonSociale: z.string().trim().min(3).max(200).optional(),
  adresse: zAdresse.optional(),
  telephone: zTelephone.optional(),
  emailContact: z.string().trim().toLowerCase().email().max(200).optional(),
  regimeFiscal: z.enum(REGIMES).optional(),
  tauxRasBps: z.number().int().min(0).max(5000).optional(),
});
const zMandat = z.object({
  compagnieId: z.string().uuid().optional(),
  nouvelleCompagnie: z.string().trim().min(3).max(120).optional(),
  numeroMandat: z.string().trim().min(1).max(60),
  dateEffet: zDate,
  delaiReversementJ: z.number().int().min(1).max(120).default(30),
  compensationCommissions: z.boolean().default(false),
  accessoiresCommissionnes: z.boolean().default(false),
}).refine((m) => !!m.compagnieId !== !!m.nouvelleCompagnie, { message: 'Choisir une compagnie de la liste ou en saisir une nouvelle', path: ['compagnieId'] });
const zModifMandat = z.object({
  delaiReversementJ: z.number().int().min(1).max(120).optional(),
  compensationCommissions: z.boolean().optional(),
  accessoiresCommissionnes: z.boolean().optional(),
  statut: z.enum(['ACTIF', 'SUSPENDU', 'RESILIE']).optional(),
  dateFin: zDate.optional(),
});
const BRANCHES = ['AUTO_RC', 'AUTO_TOUS_RISQUES', 'AUTO_FLOTTE', 'SANTE_GROUPE', 'MRH', 'MR_PRO', 'INCENDIE', 'TRANSPORT_FACULTES_TERRESTRES', 'TRANSPORT_MARITIME_AERIEN',
  'TRANSPORT_MARCHANDISES_EXPORT', 'VIE_EPARGNE', 'RC_DECENNALE', 'AGRICOLE', 'ASSISTANCE_VOYAGE', 'RC_GENERALE'] as const;
const zBareme = z.object({
  dateEffet: zDate,
  lignes: z.array(z.object({
    branche: z.enum(BRANCHES).optional(),
    typeClient: z.enum(['PARTICULIER', 'ENTREPRISE', 'FLOTTE']).optional(),
    natureActe: z.enum(['AFFAIRE_NOUVELLE', 'RENOUVELLEMENT', 'AVENANT']).optional(),
    tauxBps: z.number().int().min(0).max(5000),
  })).min(1).max(100),
});
const zCompte = z.object({ libelle: z.string().trim().min(3).max(120).optional(), rib: z.string().max(40).nullable().optional() });

@Injectable()
export class ConfigurationService {
  constructor(private readonly prisma: PrismaService, private readonly sys: PrismaSysteme) {}

  async etat(c: Contexte) {
    const agence = await this.prisma.agence.findUniqueOrThrow({ where: { id: c.agenceId } });
    const mandats = await this.prisma.mandat.findMany({ where: { agenceId: c.agenceId }, include: { compagnie: true }, orderBy: { dateEffet: 'asc' } });
    const baremes = await this.prisma.baremeCommission.findMany({ where: { agenceId: c.agenceId }, orderBy: [{ dateEffet: 'desc' }] });
    const comptes = await this.prisma.compteTresorerie.findMany({ where: { agenceId: c.agenceId }, orderBy: { nature: 'desc' } });
    const membres = await this.prisma.utilisateur.count({ where: { agenceId: c.agenceId, actif: true } });
    const auj = aujourdhuiTunis();
    const enVigueur = (b: { dateEffet: Date; dateFin: Date | null }) => !b.dateFin || versISO(b.dateFin) >= auj;
    const adresse = agence.adresse as { ligne1?: string; codePostal?: string; ville?: string };
    const profilComplet = !!(adresse?.ligne1 && adresse.codePostal && adresse.ville && agence.telephone && agence.regimeFiscal !== 'A_CONFIRMER');
    const actifs = mandats.filter((m) => m.statut !== 'RESILIE');
    const { etapes, pret } = etapesConfiguration({
      profilComplet,
      mandats: actifs.map((m) => ({ id: m.id, compagnie: m.compagnie.nom, nbBaremes: baremes.filter((b) => b.compagnieId === m.compagnieId && enVigueur(b)).length })),
      comptes: comptes.map((k) => ({ nature: k.nature === 'TIERS_PRIMES_COMPAGNIE' ? 'TIERS' : 'PROPRE', rib: k.rib })),
      membres,
    });
    return {
      statut: agence.statut, configureeLe: agence.configureeLe, pret, etapes,
      profil: { raisonSociale: agence.raisonSociale, matriculeFiscal: agence.matriculeFiscal, numeroRegistreCGA: agence.numeroRegistreCGA, adresse, telephone: agence.telephone, emailContact: agence.emailContact, regimeFiscal: agence.regimeFiscal, tauxRasBps: agence.tauxRasBps },
      mandats: mandats.map((m) => ({
        id: m.id, compagnieId: m.compagnieId, compagnie: m.compagnie.nom, numeroMandat: m.numeroMandat, dateEffet: versISO(m.dateEffet), dateFin: m.dateFin ? versISO(m.dateFin) : null,
        statut: m.statut, delaiReversementJ: m.delaiReversementJ, compensationCommissions: m.compensationCommissions, accessoiresCommissionnes: m.accessoiresCommissionnes,
        bareme: baremes.filter((b) => b.compagnieId === m.compagnieId && enVigueur(b)).map((b) => ({ id: b.id, branche: b.branche, typeClient: b.typeClient, natureActe: b.natureActe, tauxBps: b.tauxBps, dateEffet: versISO(b.dateEffet) })),
      })),
      comptes: comptes.map((k) => ({ id: k.id, nature: k.nature === 'TIERS_PRIMES_COMPAGNIE' ? 'TIERS' : 'PROPRE', libelle: k.libelle, rib: k.rib, ribCleValide: k.rib ? validerRIB(k.rib).cleValide : null })),
    };
  }

  /** Référentiel des compagnies (commun à la plateforme). */
  compagnies() {
    return this.prisma.compagnie.findMany({ select: { id: true, nom: true }, orderBy: { nom: 'asc' } });
  }

  async profil(c: Contexte, body: unknown) {
    const d = zProfil.parse(body);
    await this.prisma.agence.update({ where: { id: c.agenceId }, data: d });
    return this.etat(c);
  }

  async ajouterMandat(c: Contexte, body: unknown) {
    const d = zMandat.parse(body);
    let compagnieId = d.compagnieId;
    if (d.nouvelleCompagnie) {
      // Compagnie absente du référentiel : ajoutée à la liste commune (le nom seul, aucune donnée du cabinet).
      const nom = d.nouvelleCompagnie.replace(/\s+/g, ' ');
      const existante = await this.sys.compagnie.findFirst({ where: { nom: { equals: nom, mode: 'insensitive' } } });
      compagnieId = (existante ?? (await this.sys.compagnie.create({ data: { nom } }))).id;
    } else if (!(await this.prisma.compagnie.findUnique({ where: { id: compagnieId! } }))) {
      throw new ErreurMetier('Compagnie introuvable', 404);
    }
    if (await this.prisma.mandat.findFirst({ where: { agenceId: c.agenceId, compagnieId, statut: { not: 'RESILIE' } } })) {
      throw new ErreurMetier('Mandat déjà enregistré', 409, 'Un mandat en cours existe déjà pour cette compagnie : modifiez-le.');
    }
    await this.prisma.mandat.create({
      data: { agenceId: c.agenceId, compagnieId: compagnieId!, numeroMandat: d.numeroMandat, dateEffet: depuisISO(d.dateEffet), delaiReversementJ: d.delaiReversementJ,
        compensationCommissions: d.compensationCommissions, accessoiresCommissionnes: d.accessoiresCommissionnes },
    });
    return this.etat(c);
  }

  async modifierMandat(c: Contexte, id: string, body: unknown) {
    const d = zModifMandat.parse(body);
    const m = await this.prisma.mandat.findFirst({ where: { id, agenceId: c.agenceId } });
    if (!m) throw new ErreurMetier('Mandat introuvable', 404);
    if (d.statut === 'RESILIE' && !d.dateFin) throw new ErreurMetier('Date de fin du mandat obligatoire', 422);
    await this.prisma.mandat.update({ where: { id }, data: { ...d, dateFin: d.dateFin ? depuisISO(d.dateFin) : undefined } });
    return this.etat(c);
  }

  /**
   * Nouveau barème du mandat à partir d'une date : les lignes en cours se terminent la veille,
   * celles qui commençaient à cette date ou après sont remplacées. Un taux général est obligatoire.
   */
  async bareme(c: Contexte, mandatId: string, body: unknown) {
    const d = zBareme.parse(body);
    const m = await this.prisma.mandat.findFirst({ where: { id: mandatId, agenceId: c.agenceId } });
    if (!m) throw new ErreurMetier('Mandat introuvable', 404);
    if (!d.lignes.some((l) => !l.branche && !l.typeClient && !l.natureActe)) {
      throw new ErreurMetier('Taux général manquant', 422, 'Saisir un taux applicable à toutes les branches ; les taux par branche le précisent ensuite.');
    }
    const cle = (l: { branche?: string | null; typeClient?: string | null; natureActe?: string | null }) => `${l.branche ?? ''}|${l.typeClient ?? ''}|${l.natureActe ?? ''}`;
    if (new Set(d.lignes.map(cle)).size !== d.lignes.length) throw new ErreurMetier('Ligne de barème en double', 422);
    const debut = depuisISO(d.dateEffet);
    await this.prisma.$transaction(async (tx) => {
      await tx.baremeCommission.deleteMany({ where: { agenceId: c.agenceId, compagnieId: m.compagnieId, dateEffet: { gte: debut } } });
      await tx.baremeCommission.updateMany({
        where: { agenceId: c.agenceId, compagnieId: m.compagnieId, OR: [{ dateFin: null }, { dateFin: { gte: debut } }] },
        data: { dateFin: depuisISO(addJours(d.dateEffet, -1)) },
      });
      await tx.baremeCommission.createMany({ data: d.lignes.map((l) => ({ ...l, agenceId: c.agenceId, compagnieId: m.compagnieId, dateEffet: debut })) });
    });
    return this.etat(c);
  }

  async compte(c: Contexte, id: string, body: unknown) {
    const d = zCompte.parse(body);
    const k = await this.prisma.compteTresorerie.findFirst({ where: { id, agenceId: c.agenceId } });
    if (!k) throw new ErreurMetier('Compte introuvable', 404);
    let rib: string | null | undefined = d.rib === undefined ? undefined : null;
    if (d.rib) {
      const v = validerRIB(d.rib);
      if (!v.ok) throw new ErreurMetier('RIB invalide', 422, v.erreur);
      rib = v.normalise;
    }
    await this.prisma.compteTresorerie.update({ where: { id }, data: { libelle: d.libelle, rib } });
    return this.etat(c);
  }

  async terminer(c: Contexte) {
    const e = await this.etat(c);
    if (e.statut === 'ACTIVE') return e;
    if (!e.pret) {
      throw new ErreurMetier('Démarrage incomplet', 422, e.etapes.filter((x) => x.obligatoire && !x.faite).map((x) => `${x.titre} : ${x.detail}`).join(' · '));
    }
    await this.prisma.agence.update({ where: { id: c.agenceId }, data: { statut: 'ACTIVE', configureeLe: new Date() } });
    return this.etat(c);
  }
}

@Controller('inscription')
export class InscriptionController {
  constructor(private readonly s: InscriptionService) {}
  @Public() @Post() @HttpCode(202) demander(@Body() b: unknown, @Req() r: Requete) { return this.s.demander(b, r); }
  @Public() @Post('confirmation') @HttpCode(201) confirmer(@Body() b: unknown, @Req() r: Requete) { return this.s.confirmer(b, r); }
}

@Controller('configuration')
export class ConfigurationController {
  constructor(private readonly s: ConfigurationService) {}
  @Get() etat(@Ctx() c: Contexte) { return this.s.etat(c); }
  @Get('compagnies') compagnies() { return this.s.compagnies(); }
  @Patch('profil') @Roles('AGENT_TITULAIRE') profil(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.profil(c, b); }
  @Post('mandats') @Roles('AGENT_TITULAIRE') mandat(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.ajouterMandat(c, b); }
  @Patch('mandats/:id') @Roles('AGENT_TITULAIRE') modifier(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.modifierMandat(c, id, b); }
  @Put('mandats/:id/bareme') @Roles('AGENT_TITULAIRE') bareme(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.bareme(c, id, b); }
  @Patch('comptes/:id') @Roles('AGENT_TITULAIRE') compte(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.compte(c, id, b); }
  @Post('terminer') @Roles('AGENT_TITULAIRE') @HttpCode(200) terminer(@Ctx() c: Contexte) { return this.s.terminer(c); }
}

@Module({ controllers: [InscriptionController, ConfigurationController], providers: [InscriptionService, ConfigurationService] })
export class InscriptionModule {}
