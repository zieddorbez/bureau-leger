import { Body, Controller, Delete, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import type { Role } from '@prisma/client';
import { z } from 'zod';
import { ChiffrementService } from '../commun/chiffrement.service';
import { Compte, Ctx, Public, Roles, type Contexte } from '../commun/contexte';
import { ErreurMetier } from '../commun/erreurs.filter';
import { PrismaService, PrismaSysteme } from '../commun/prisma.service';
import { journaliser } from '../commun/audit.interceptor';
import { CourrielService, Limiteur, URL_WEB } from '../commun/courriel';
import {
  base32Decoder as base32Decode, base32Encoder, controlerMotDePasse, empreinte, hacherMotDePasse, motDePasseProvisoire, normaliserCodeSecours, nouveauJeton,
  nouveauSecretTotp, nouveauxCodesSecours, urlOtpauth, verifierMotDePasse, verifierTotp,
} from './secrets';

export { SECURITE } from './securite';
import { SECURITE } from './securite';

const ERREUR_IDENTIFIANTS = 'Adresse e-mail ou mot de passe incorrect';
const zConnexion = z.object({ email: z.string().trim().toLowerCase().email().max(200), motDePasse: z.string().min(1).max(200) });
const zDefi = z.object({ defi: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Étape de connexion invalide'), code: z.string().trim().min(6).max(20) });
const zMdp = z.object({ actuel: z.string().min(1).max(200), nouveau: z.string().min(1).max(200) });

type Requete = { ip?: string; headers: Record<string, string | string[] | undefined> };
const origine = (r: Requete) => ({ ip: r.ip, userAgent: String(r.headers['user-agent'] ?? '').slice(0, 300) });
const minutes = (n: number) => new Date(Date.now() + n * 60_000);

@Injectable()
export class AuthService {
  private readonly oublisParIp = new Limiteur(10, 3_600_000);
  constructor(private readonly sys: PrismaSysteme, private readonly chiffrement: ChiffrementService, private readonly courriel: CourrielService) {}

  private async tracer(u: { id: string; agenceId: string; role: string }, action: string, r: Requete) {
    await journaliser(this.sys, { agenceId: u.agenceId, acteurId: u.id, acteurRole: u.role, action, entite: 'auth', entiteId: u.id, champs: [], ...origine(r) });
  }

  private async echec(u: { id: string; agenceId: string; role: string; echecsConnexion: number }, r: Requete) {
    const echecs = u.echecsConnexion + 1;
    const verrou = echecs >= SECURITE.echecsAvantVerrou;
    await this.sys.utilisateur.update({
      where: { id: u.id },
      data: verrou ? { echecsConnexion: 0, verrouilleJusquA: minutes(SECURITE.verrouMinutes) } : { echecsConnexion: echecs },
    });
    await this.tracer(u, verrou ? 'LOGIN_VERROUILLE' : 'LOGIN_ECHEC', r);
  }

  private verrouille(u: { verrouilleJusquA: Date | null }) {
    if (u.verrouilleJusquA && u.verrouilleJusquA > new Date()) {
      throw new ErreurMetier('Compte temporairement verrouillé', 429, `Trop d'essais. Réessayez après ${u.verrouilleJusquA.toLocaleTimeString('fr-FR', { timeZone: 'Africa/Tunis', hour: '2-digit', minute: '2-digit' })}.`);
    }
  }

  /** Étape 1 : e-mail + mot de passe. Ne révèle jamais si l'adresse existe. */
  async connexion(body: unknown, r: Requete) {
    const d = zConnexion.parse(body);
    const u = await this.sys.utilisateur.findUnique({ where: { email: d.email } });
    const ok = await verifierMotDePasse(d.motDePasse, u?.motDePasseHash);
    if (!u || !u.actif || u.role === 'CLIENT_PORTAIL') throw new ErreurMetier(ERREUR_IDENTIFIANTS, 401);
    this.verrouille(u);
    if (!ok) {
      await this.echec(u, r);
      throw new ErreurMetier(ERREUR_IDENTIFIANTS, 401);
    }
    const defi = nouveauJeton();
    const enrolement = !u.totpActif || !u.totpSecretEnc;
    const secret = enrolement ? nouveauSecretTotp() : undefined;
    await this.sys.defiConnexion.create({
      data: {
        utilisateurId: u.id, tokenHash: empreinte(defi), type: enrolement ? 'ENROLEMENT' : 'CODE', expireLe: minutes(SECURITE.dureeDefiMinutes),
        secretEnc: secret ? this.chiffrement.chiffrer(base32Encoder(secret)) : undefined,
      },
    });
    return { etape: enrolement ? 'ENROLEMENT' : 'CODE', defi, expireDans: SECURITE.dureeDefiMinutes * 60 };
  }

  private async lireDefi(jeton: string) {
    const d = await this.sys.defiConnexion.findUnique({ where: { tokenHash: empreinte(jeton) }, include: { utilisateur: true } });
    if (!d || d.consommeLe || d.expireLe < new Date() || d.tentatives >= SECURITE.tentativesDefi) {
      throw new ErreurMetier('Étape de connexion expirée', 401, 'Recommencez la connexion avec votre mot de passe.');
    }
    if (!d.utilisateur.actif) throw new ErreurMetier(ERREUR_IDENTIFIANTS, 401);
    this.verrouille(d.utilisateur);
    return d;
  }

  /** Enrôlement : secret à scanner dans l'application d'authentification. */
  async infosEnrolement(jeton: string) {
    const d = await this.lireDefi(jeton);
    if (d.type !== 'ENROLEMENT' || !d.secretEnc) throw new ErreurMetier('Aucun enrôlement en cours', 409);
    const secretB32 = this.chiffrement.dechiffrer(d.secretEnc);
    return { email: d.utilisateur.email, secret: secretB32.replace(/(.{4})/g, '$1 ').trim(), otpauth: urlOtpauth(base32Decode(secretB32), d.utilisateur.email) };
  }

  private async ouvrirSession(u: { id: string; agenceId: string; role: Role; nom: string; doitChangerMotDePasse: boolean }, r: Requete) {
    const jeton = nouveauJeton();
    const expireLe = new Date(Date.now() + SECURITE.dureeSessionHeures * 3_600_000);
    await this.sys.sessionUtilisateur.create({ data: { utilisateurId: u.id, tokenHash: empreinte(jeton), expireLe, ...origine(r) } });
    await this.sys.utilisateur.update({ where: { id: u.id }, data: { echecsConnexion: 0, verrouilleJusquA: null, derniereConnexion: new Date() } });
    await this.tracer(u, 'LOGIN', r);
    return { session: jeton, expireLe, utilisateur: { nom: u.nom, role: u.role }, doitChangerMotDePasse: u.doitChangerMotDePasse };
  }

  private async refuserCode(d: { id: string; utilisateur: { id: string; agenceId: string; role: string; echecsConnexion: number } }, r: Requete): Promise<never> {
    await this.sys.defiConnexion.update({ where: { id: d.id }, data: { tentatives: { increment: 1 } } });
    await this.echec(d.utilisateur, r);
    throw new ErreurMetier('Code incorrect', 401, 'Vérifiez l’heure de votre téléphone et saisissez le code affiché maintenant.');
  }

  /** Étape 2 (compte déjà enrôlé) : code TOTP à 6 chiffres ou code de secours. */
  async verifierCode(body: unknown, r: Requete) {
    const { defi, code } = zDefi.parse(body);
    const d = await this.lireDefi(defi);
    if (d.type !== 'CODE') throw new ErreurMetier('Enrôlement requis', 409);
    const u = d.utilisateur;
    const brut = code.replace(/\s/g, '');
    if (/^\d{6}$/.test(brut)) {
      const secret = base32Decode(this.chiffrement.dechiffrer(u.totpSecretEnc!));
      const pas = verifierTotp(secret, brut, Date.now(), u.totpDernierPas);
      if (pas === null) return this.refuserCode(d, r);
      // Anti-rejeu atomique : deux requêtes simultanées avec le même code ne peuvent pas réussir toutes les deux.
      const maj = await this.sys.utilisateur.updateMany({ where: { id: u.id, OR: [{ totpDernierPas: null }, { totpDernierPas: { lt: pas } }] }, data: { totpDernierPas: pas } });
      if (maj.count !== 1) return this.refuserCode(d, r);
    } else {
      const h = empreinte(normaliserCodeSecours(brut));
      const maj = await this.sys.codeSecours.updateMany({ where: { utilisateurId: u.id, codeHash: h, utiliseLe: null }, data: { utiliseLe: new Date() } });
      if (maj.count !== 1) return this.refuserCode(d, r);
      await this.tracer(u, 'LOGIN_CODE_SECOURS', r);
    }
    await this.sys.defiConnexion.update({ where: { id: d.id }, data: { consommeLe: new Date() } });
    const restants = await this.sys.codeSecours.count({ where: { utilisateurId: u.id, utiliseLe: null } });
    return { ...(await this.ouvrirSession(u, r)), codesSecoursRestants: restants };
  }

  /** Étape 2 (premier accès ou 2FA réinitialisée) : confirmer le secret avec un premier code, recevoir les codes de secours. */
  async activer(body: unknown, r: Requete) {
    const { defi, code } = zDefi.parse(body);
    const d = await this.lireDefi(defi);
    if (d.type !== 'ENROLEMENT' || !d.secretEnc) throw new ErreurMetier('Aucun enrôlement en cours', 409);
    const secretB32 = this.chiffrement.dechiffrer(d.secretEnc);
    const pas = verifierTotp(base32Decode(secretB32), code.replace(/\s/g, ''), Date.now());
    if (pas === null) return this.refuserCode({ id: d.id, utilisateur: d.utilisateur }, r);
    const codes = nouveauxCodesSecours();
    await this.sys.$transaction([
      this.sys.utilisateur.update({ where: { id: d.utilisateurId }, data: { totpSecretEnc: this.chiffrement.chiffrer(secretB32), totpActif: true, totpDernierPas: pas } }),
      this.sys.codeSecours.deleteMany({ where: { utilisateurId: d.utilisateurId } }),
      this.sys.codeSecours.createMany({ data: codes.map((c) => ({ utilisateurId: d.utilisateurId, codeHash: empreinte(normaliserCodeSecours(c)) })) }),
      this.sys.defiConnexion.update({ where: { id: d.id }, data: { consommeLe: new Date() } }),
    ]);
    await this.tracer(d.utilisateur, '2FA_ACTIVEE', r);
    return { ...(await this.ouvrirSession(d.utilisateur, r)), codesSecours: codes };
  }

  async deconnexion(c: Contexte) {
    await this.sys.sessionUtilisateur.update({ where: { id: c.sessionId }, data: { revoqueLe: new Date(), motifRevocation: 'DECONNEXION' } });
    return { ok: true };
  }

  async sessions(c: Contexte) {
    const s = await this.sys.sessionUtilisateur.findMany({
      where: { utilisateurId: c.utilisateurId, revoqueLe: null, expireLe: { gt: new Date() } },
      orderBy: { derniereActivite: 'desc' },
      select: { id: true, creeLe: true, derniereActivite: true, expireLe: true, ip: true, userAgent: true },
    });
    return s.map((x) => ({ ...x, courante: x.id === c.sessionId }));
  }

  async revoquerSession(c: Contexte, id: string) {
    const r = await this.sys.sessionUtilisateur.updateMany({ where: { id, utilisateurId: c.utilisateurId, revoqueLe: null }, data: { revoqueLe: new Date(), motifRevocation: 'REVOQUEE_PAR_UTILISATEUR' } });
    if (!r.count) throw new ErreurMetier('Session introuvable', 404);
    return { ok: true };
  }

  async changerMotDePasse(c: Contexte, body: unknown, r: Requete) {
    const d = zMdp.parse(body);
    const u = await this.sys.utilisateur.findUniqueOrThrow({ where: { id: c.utilisateurId } });
    if (!(await verifierMotDePasse(d.actuel, u.motDePasseHash))) throw new ErreurMetier('Mot de passe actuel incorrect', 422);
    const refus = controlerMotDePasse(d.nouveau, u.email);
    if (d.nouveau === d.actuel) refus.push('différent du mot de passe actuel');
    if (refus.length) throw new ErreurMetier('Mot de passe trop faible', 422, `Le mot de passe doit contenir ${refus.join(', ')}.`);
    await this.sys.$transaction([
      this.sys.utilisateur.update({ where: { id: u.id }, data: { motDePasseHash: await hacherMotDePasse(d.nouveau), motDePasseChangeLe: new Date(), doitChangerMotDePasse: false } }),
      // Les autres sessions (autre poste, téléphone perdu…) sont fermées.
      this.sys.sessionUtilisateur.updateMany({ where: { utilisateurId: u.id, revoqueLe: null, id: { not: c.sessionId } }, data: { revoqueLe: new Date(), motifRevocation: 'MOT_DE_PASSE_CHANGE' } }),
    ]);
    await this.tracer(u, 'MOT_DE_PASSE_CHANGE', r);
    return { ok: true };
  }

  /**
   * Mot de passe oublié : un lien à usage unique (30 min) part par courriel si le compte existe.
   * La réponse est toujours la même. Le code à 6 chiffres reste exigé à la connexion suivante.
   */
  async demanderReinitialisation(body: unknown, r: Requete) {
    const { email } = z.object({ email: z.string().trim().toLowerCase().email().max(200) }).parse(body);
    const reponse = { envoye: true, message: 'Si un compte existe pour cette adresse, un lien de réinitialisation vient d’être envoyé. Il est valable 30 minutes.' };
    if (!this.oublisParIp.accepter(r.ip ?? 'inconnue')) throw new ErreurMetier('Trop de demandes', 429, 'Réessayez dans une heure.');
    const u = await this.sys.utilisateur.findUnique({ where: { email } });
    if (!u || !u.actif || u.role === 'CLIENT_PORTAIL') return reponse;
    const recents = await this.sys.jetonReinitialisation.count({ where: { utilisateurId: u.id, creeLe: { gt: minutes(-60) } } });
    if (recents >= 3) return reponse;
    const jeton = nouveauJeton();
    await this.sys.jetonReinitialisation.create({ data: { utilisateurId: u.id, tokenHash: empreinte(jeton), expireLe: minutes(SECURITE.dureeLienReinitialisationMinutes), ip: r.ip } });
    await this.tracer(u, 'REINITIALISATION_DEMANDEE', r);
    await this.courriel.envoyer({ a: u.email, agenceId: u.agenceId, sujet: 'Bureau Léger : choisir un nouveau mot de passe', texte:
      `Bonjour ${u.nom},\n\nPour choisir un nouveau mot de passe, ouvrez ce lien (valable ${SECURITE.dureeLienReinitialisationMinutes} minutes, utilisable une fois) :\n\n` +
      `${URL_WEB}/reinitialiser?jeton=${jeton}\n\nLe code à 6 chiffres de votre application vous sera toujours demandé.\n` +
      `Si vous n’êtes pas à l’origine de cette demande, ignorez ce message : votre mot de passe actuel reste valable.` });
    return reponse;
  }

  async reinitialiser(body: unknown, r: Requete) {
    const d = z.object({ jeton: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Lien invalide'), motDePasse: z.string().min(1).max(200) }).parse(body);
    const j = await this.sys.jetonReinitialisation.findUnique({ where: { tokenHash: empreinte(d.jeton) }, include: { utilisateur: true } });
    if (!j || j.utiliseLe || j.expireLe < new Date() || !j.utilisateur.actif) throw new ErreurMetier('Lien expiré ou déjà utilisé', 410, 'Demandez un nouveau lien.');
    const u = j.utilisateur;
    const refus = controlerMotDePasse(d.motDePasse, u.email);
    if (refus.length) throw new ErreurMetier('Mot de passe trop faible', 422, `Le mot de passe doit contenir ${refus.join(', ')}.`);
    const maintenant = new Date();
    await this.sys.$transaction([
      this.sys.utilisateur.update({ where: { id: u.id }, data: { motDePasseHash: await hacherMotDePasse(d.motDePasse), motDePasseChangeLe: maintenant, doitChangerMotDePasse: false, echecsConnexion: 0, verrouilleJusquA: null } }),
      // Le lien sert une fois ; les autres liens en cours et toutes les sessions ouvertes sont annulés.
      this.sys.jetonReinitialisation.updateMany({ where: { utilisateurId: u.id, utiliseLe: null }, data: { utiliseLe: maintenant } }),
      this.sys.sessionUtilisateur.updateMany({ where: { utilisateurId: u.id, revoqueLe: null }, data: { revoqueLe: maintenant, motifRevocation: 'REINITIALISATION' } }),
    ]);
    await this.tracer(u, 'MOT_DE_PASSE_REINITIALISE', r);
    await this.courriel.envoyer({ a: u.email, agenceId: u.agenceId, sujet: 'Bureau Léger : mot de passe modifié', texte:
      `Bonjour ${u.nom},\n\nLe mot de passe de votre compte vient d’être changé et toutes vos sessions ont été fermées.\n` +
      `Si vous n’êtes pas à l’origine de ce changement, prévenez immédiatement l’agent titulaire du cabinet.` });
    return { ok: true, email: u.email };
  }

  async moi(c: Contexte) {
    const u = await this.sys.utilisateur.findUniqueOrThrow({
      where: { id: c.utilisateurId },
      select: { id: true, nom: true, email: true, role: true, langue: true, doitChangerMotDePasse: true, derniereConnexion: true, agence: { select: { raisonSociale: true, numeroRegistreCGA: true, statut: true } } },
    });
    const codesSecoursRestants = await this.sys.codeSecours.count({ where: { utilisateurId: c.utilisateurId, utiliseLe: null } });
    return { ...u, codesSecoursRestants };
  }
}


// --- Équipe du cabinet (agent titulaire) --------------------------------------------

const zMembre = z.object({
  nom: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(200),
  role: z.enum(['ASSISTANT_POLYVALENT', 'COMPTABLE_LECTURE']),
});

@Injectable()
export class EquipeService {
  constructor(private readonly prisma: PrismaService, private readonly sys: PrismaSysteme) {}

  async lister(c: Contexte) {
    // Lecture via le client RLS : seuls les membres de l'agence sont visibles.
    const us = await this.prisma.utilisateur.findMany({
      where: { agenceId: c.agenceId, role: { not: 'CLIENT_PORTAIL' } },
      orderBy: [{ actif: 'desc' }, { nom: 'asc' }],
      select: { id: true, nom: true, email: true, role: true, actif: true, totpActif: true, doitChangerMotDePasse: true, derniereConnexion: true, verrouilleJusquA: true, createdAt: true },
    });
    return us.map((u) => ({ ...u, verrouille: !!u.verrouilleJusquA && u.verrouilleJusquA > new Date(), moi: u.id === c.utilisateurId }));
  }

  async ajouter(c: Contexte, body: unknown) {
    const d = zMembre.parse(body);
    const provisoire = motDePasseProvisoire();
    const u = await this.prisma.utilisateur.create({
      data: { agenceId: c.agenceId, nom: d.nom, email: d.email, role: d.role, motDePasseHash: await hacherMotDePasse(provisoire), doitChangerMotDePasse: true },
      select: { id: true, nom: true, email: true, role: true },
    });
    return { ...u, motDePasseProvisoire: provisoire, message: 'Mot de passe provisoire à transmettre de vive voix : il ne sera plus affiché. Il devra être changé à la première connexion, après activation du code à 6 chiffres.' };
  }

  /** Vérifie, via le client RLS, que le membre appartient bien à l'agence avant toute opération système. */
  private async membre(c: Contexte, id: string) {
    const u = await this.prisma.utilisateur.findFirst({ where: { id, agenceId: c.agenceId } });
    if (!u) throw new ErreurMetier('Membre introuvable', 404);
    if (u.id === c.utilisateurId) throw new ErreurMetier('Action impossible sur votre propre compte', 422, 'Utilisez la page « Mon compte ».');
    return u;
  }

  async modifier(c: Contexte, id: string, body: unknown) {
    const d = z.object({ actif: z.boolean() }).parse(body);
    await this.membre(c, id);
    await this.prisma.utilisateur.update({ where: { id }, data: { actif: d.actif } });
    if (!d.actif) await this.sys.sessionUtilisateur.updateMany({ where: { utilisateurId: id, revoqueLe: null }, data: { revoqueLe: new Date(), motifRevocation: 'COMPTE_DESACTIVE' } });
    return { ok: true };
  }

  /** Téléphone perdu ou mot de passe oublié : nouveau mot de passe provisoire, 2FA à réactiver, sessions fermées. */
  async reinitialiser(c: Contexte, id: string) {
    await this.membre(c, id);
    const provisoire = motDePasseProvisoire();
    await this.prisma.utilisateur.update({
      where: { id },
      data: { motDePasseHash: await hacherMotDePasse(provisoire), doitChangerMotDePasse: true, totpActif: false, totpSecretEnc: null, totpDernierPas: null, echecsConnexion: 0, verrouilleJusquA: null },
    });
    await this.sys.$transaction([
      this.sys.sessionUtilisateur.updateMany({ where: { utilisateurId: id, revoqueLe: null }, data: { revoqueLe: new Date(), motifRevocation: 'REINITIALISATION' } }),
      this.sys.codeSecours.deleteMany({ where: { utilisateurId: id } }),
      this.sys.defiConnexion.updateMany({ where: { utilisateurId: id, consommeLe: null }, data: { consommeLe: new Date() } }),
    ]);
    return { motDePasseProvisoire: provisoire, message: 'Nouveau mot de passe provisoire (affiché une seule fois). Le code à 6 chiffres devra être réactivé.' };
  }
}

@Controller('auth')
export class AuthController {
  constructor(private readonly s: AuthService) {}

  @Public() @Post('connexion') @HttpCode(200) connexion(@Body() b: unknown, @Req() r: Requete) { return this.s.connexion(b, r); }
  @Public() @Post('code') @HttpCode(200) code(@Body() b: unknown, @Req() r: Requete) { return this.s.verifierCode(b, r); }
  @Public() @Post('enrolement') @HttpCode(200) enrolement(@Body() b: unknown) {
    return this.s.infosEnrolement(z.object({ defi: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).parse(b).defi);
  }
  @Public() @Post('activation') @HttpCode(200) activer(@Body() b: unknown, @Req() r: Requete) { return this.s.activer(b, r); }
  @Public() @Post('mot-de-passe-oublie') @HttpCode(202) oubli(@Body() b: unknown, @Req() r: Requete) { return this.s.demanderReinitialisation(b, r); }
  @Public() @Post('reinitialisation') @HttpCode(200) reinit(@Body() b: unknown, @Req() r: Requete) { return this.s.reinitialiser(b, r); }

  @Compte() @Get('moi') moi(@Ctx() c: Contexte) { return this.s.moi(c); }
  @Compte() @Post('deconnexion') @HttpCode(200) deconnexion(@Ctx() c: Contexte) { return this.s.deconnexion(c); }
  @Compte() @Get('sessions') sessions(@Ctx() c: Contexte) { return this.s.sessions(c); }
  @Compte() @Delete('sessions/:id') revoquer(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { return this.s.revoquerSession(c, id); }
  @Compte() @Post('mot-de-passe') @HttpCode(200) mdp(@Ctx() c: Contexte, @Body() b: unknown, @Req() r: Requete) { return this.s.changerMotDePasse(c, b, r); }
}

@Controller('equipe')
@Roles('AGENT_TITULAIRE')
export class EquipeController {
  constructor(private readonly s: EquipeService) {}
  @Get() lister(@Ctx() c: Contexte) { return this.s.lister(c); }
  @Post() ajouter(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.ajouter(c, b); }
  @Patch(':id') modifier(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.modifier(c, id, b); }
  @Post(':id/reinitialisation') reinit(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { return this.s.reinitialiser(c, id); }
}

@Module({ controllers: [AuthController, EquipeController], providers: [AuthService, EquipeService] })
export class AuthModule {}
