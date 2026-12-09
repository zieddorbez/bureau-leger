import { Body, Controller, Delete, Get, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import { z } from 'zod';
import {
  addJours, controlerDeclaration, controlerTransition, couvertureArt11, formatDateFR, piecesRequises, relanceSinistre, TRANSITIONS_SINISTRE,
  type Branche, type EtapeSinistre, type NatureSinistre,
} from '@bureau/core';
import { PrismaService, PrismaSysteme } from '../commun/prisma.service';
import { ParametresService } from '../commun/parametres.service';
import { Ctx, Public, type Contexte } from '../commun/contexte';
import { ErreurMetier } from '../commun/erreurs.filter';
import { aujourdhuiTunis, depuisISO, versISO } from '../commun/dates';
import { zDate, zMillimes } from '../commun/zod';
import { stockerDocument } from '../commun/stockage';
import { libelleClient } from '../clients/clients';

const NATURES = ['ACCIDENT', 'VOL', 'INCENDIE', 'DEGAT_EAUX', 'BRIS_GLACE', 'MALADIE', 'RESPONSABILITE', 'AUTRE'] as const;
const ETAPES = ['DECLARATION', 'DESIGNATION_EXPERT', 'EXPERTISE_DEVIS', 'RECOURS_IDA', 'VALIDATION_INDEMNITE', 'REGLEMENT', 'CLOTURE'] as const;
const DUREE_LIEN_JOURS = 30;
const MIMES = ['application/pdf', 'image/jpeg', 'image/png'] as const;

const zDeclaration = z.object({
  policeId: z.string().uuid(),
  nature: z.enum(NATURES),
  dateSurvenance: zDate,
  dateDeclaration: zDate.optional(),
  lieu: z.string().max(200).optional(),
  circonstances: z.string().min(10, 'Décrire les circonstances (au moins 10 caractères)').max(4000),
  corporel: z.boolean().default(false),
  tiersImplique: z.boolean().default(true),
  conventionIDA: z.boolean().default(false),
  montantEstime: zMillimes.min(0).optional(),
});
const zEtape = z.object({
  vers: z.enum(ETAPES),
  date: zDate.optional(),
  expertNom: z.string().min(2).optional(),
  numeroCompagnie: z.string().min(2).optional(),
  montantIndemnite: zMillimes.positive().optional(),
  motif: z.string().max(1000).optional(),
});
const zFichier = z.object({ nom: z.string().min(1), mime: z.enum(MIMES), contenuBase64: z.string().min(1) });

const hacher = (jeton: string) => createHash('sha256').update(jeton).digest('hex');

const inclure = {
  police: { include: { client: true, compagnie: true } },
  pieces: { orderBy: [{ obligatoire: 'desc' }, { code: 'asc' }] },
  evenements: { orderBy: { horodatage: 'asc' } },
  liensSuivi: { where: { revoqueLe: null }, orderBy: { expireLe: 'desc' } },
} satisfies Prisma.SinistreInclude;

/**
 * Sinistres : le cabinet est l'interface entre l'assuré et la compagnie. Le dossier vérifie
 * le délai de déclaration et la couverture (Art. 11) dès l'ouverture, réunit les pièces,
 * trace chaque étape dans un journal inaltérable et relance quand le dossier n'avance plus.
 */
@Injectable()
export class SinistresService {
  constructor(private readonly prisma: PrismaService, private readonly parametres: ParametresService, private readonly sys: PrismaSysteme) {}

  /** Périodes de suspension Art. 11 de la police, avec leur remise en vigueur (lendemain du paiement, hypothèse n° 6). */
  private async periodesSuspension(policeId: string) {
    const dossiers = await this.prisma.dossierArt11.findMany({
      where: { quittance: { policeId }, dateEffetSuspension: { not: null } },
      include: { evenements: { where: { type: 'PAIEMENT' }, orderBy: { horodatage: 'asc' } } },
    });
    return dossiers.map((d) => {
      const effet = versISO(d.dateEffetSuspension!);
      const paiementTotal = d.evenements.find((e) => e.etatApres === 'A_JOUR' && e.etatAvant !== 'A_JOUR');
      const datePaiement = paiementTotal ? (paiementTotal.payload as any)?.date as string | undefined : undefined;
      return { effetSuspension: effet, remiseEnVigueur: datePaiement ? addJours(datePaiement, 1) : undefined, resilie: d.etat === 'RESILIE' };
    });
  }

  async declarer(c: Contexte, body: unknown) {
    const d = zDeclaration.parse(body);
    const aujourdhui = aujourdhuiTunis();
    const dateDeclaration = d.dateDeclaration ?? aujourdhui;
    if (d.dateSurvenance > aujourdhui) throw new ErreurMetier('Date de survenance dans le futur', 422);
    if (dateDeclaration < d.dateSurvenance) throw new ErreurMetier('La déclaration ne peut pas précéder le sinistre', 422);
    const police = await this.prisma.police.findFirst({ where: { id: d.policeId, agenceId: c.agenceId }, include: { client: true } });
    if (!police) throw new ErreurMetier('Police introuvable', 404);
    const cal = await this.parametres.calendrier();
    const params = await this.parametres.sinistres(d.dateSurvenance);
    const controle = controlerDeclaration(d.dateSurvenance, dateDeclaration, d.nature, cal, params);

    // Couverture : période du contrat, puis suspension pour non-paiement (Art. 11).
    const alertes: string[] = [];
    if (d.dateSurvenance < versISO(police.dateEffet) || d.dateSurvenance > versISO(police.dateEcheance)) {
      alertes.push(`Sinistre hors de la période du contrat (${formatDateFR(versISO(police.dateEffet))} – ${formatDateFR(versISO(police.dateEcheance))})`);
    }
    const art11 = couvertureArt11(d.dateSurvenance, await this.periodesSuspension(police.id));
    if (!art11.couvert) alertes.push(art11.motif!);

    const pieces = piecesRequises(police.branche as Branche, d.nature as NatureSinistre, { corporel: d.corporel, tiers: d.tiersImplique });
    const s = await this.prisma.$transaction(async (tx) => {
      const s = await tx.sinistre.create({
        data: {
          policeId: police.id, nature: d.nature, dateSurvenance: depuisISO(d.dateSurvenance), dateDeclaration: depuisISO(dateDeclaration), dateEtape: depuisISO(dateDeclaration),
          lieu: d.lieu, circonstances: d.circonstances, corporel: d.corporel, tiersImplique: d.tiersImplique, conventionIDA: d.conventionIDA,
          montantEstime: d.montantEstime === undefined ? undefined : BigInt(d.montantEstime),
          dateLimiteDeclaration: depuisISO(controle.dateLimite), declarationHorsDelai: controle.horsDelai,
          alerteCouverture: alertes.length ? alertes.join(' · ') : null, creePar: c.utilisateurId,
          pieces: { create: pieces.map((p) => ({ code: p.code, libelle: p.libelle, obligatoire: p.obligatoire })) },
        },
      });
      await tx.evenementSinistre.create({ data: { sinistreId: s.id, type: 'CREATION', auteurId: c.utilisateurId, payload: { nature: d.nature, controle, alertes } as any } });
      return s;
    });
    return this.detail(c, s.id);
  }

  async lister(c: Contexte, filtre: { ouverts?: boolean; etape?: string }, aujourdhui: string) {
    const cal = await this.parametres.calendrier();
    const params = await this.parametres.sinistres(aujourdhui);
    const rows = await this.prisma.sinistre.findMany({
      where: { police: { agenceId: c.agenceId }, etape: filtre.etape ? (filtre.etape as EtapeSinistre) : filtre.ouverts ? { not: 'CLOTURE' } : undefined },
      include: { police: { include: { client: true, compagnie: true } }, pieces: true },
      orderBy: { dateSurvenance: 'desc' },
    });
    return rows.map((s) => {
      const manquantes = s.pieces.filter((p) => p.obligatoire && !p.documentId);
      return {
        id: s.id, etape: s.etape, nature: s.nature, dateSurvenance: versISO(s.dateSurvenance), dateDeclaration: versISO(s.dateDeclaration),
        dateEtape: versISO(s.dateEtape), numeroCompagnie: s.numeroCompagnie, montantEstime: s.montantEstime, montantIndemnite: s.montantIndemnite,
        declarationHorsDelai: s.declarationHorsDelai, alerteCouverture: s.alerteCouverture,
        police: { id: s.policeId, numero: s.police.numero, branche: s.police.branche, compagnie: s.police.compagnie.nom },
        client: { id: s.police.clientId, libelle: libelleClient(s.police.client) },
        piecesManquantes: manquantes.length,
        relance: relanceSinistre(s.etape as EtapeSinistre, versISO(s.dateEtape), aujourdhui, cal, params),
      };
    });
  }

  async detail(c: Contexte, id: string) {
    const s = await this.prisma.sinistre.findFirstOrThrow({ where: { id, police: { agenceId: c.agenceId } }, include: inclure });
    const aujourdhui = aujourdhuiTunis();
    const cal = await this.parametres.calendrier();
    const { donneesSanteEnc, ...reste } = s;
    return {
      ...reste, donneesSante: donneesSanteEnc ? 'protégées' : null,
      client: { id: s.police.clientId, libelle: libelleClient(s.police.client), telephone: s.police.client.telephone },
      relance: relanceSinistre(s.etape as EtapeSinistre, versISO(s.dateEtape), aujourdhui, cal, await this.parametres.sinistres(aujourdhui)),
      etapesPossibles: TRANSITIONS_SINISTRE[s.etape as EtapeSinistre],
      liensSuivi: s.liensSuivi.map(({ tokenHash, ...l }) => l),
      evenements: s.evenements.map((e) => ({ ...e, id: Number(e.id) })),
    };
  }

  async changerEtape(c: Contexte, id: string, body: unknown) {
    const d = zEtape.parse(body);
    const s = await this.prisma.sinistre.findFirstOrThrow({ where: { id, police: { agenceId: c.agenceId } }, include: { pieces: true } });
    const refus = controlerTransition(
      {
        etape: s.etape as EtapeSinistre, conventionIDA: s.conventionIDA, expertNom: s.expertNom ?? undefined,
        montantIndemnite: s.montantIndemnite === null ? undefined : Number(s.montantIndemnite),
        piecesObligatoiresManquantes: s.pieces.filter((p) => p.obligatoire && !p.documentId).map((p) => p.libelle || p.code),
      },
      { vers: d.vers, expertNom: d.expertNom, montantIndemnite: d.montantIndemnite, motif: d.motif },
    );
    if (refus.length) throw new ErreurMetier('Étape refusée', 422, refus.join(' · '));
    const date = d.date ?? aujourdhuiTunis();
    await this.prisma.$transaction(async (tx) => {
      await tx.sinistre.update({
        where: { id },
        data: {
          etape: d.vers, dateEtape: depuisISO(date), expertNom: d.expertNom ?? undefined, numeroCompagnie: d.numeroCompagnie ?? undefined,
          montantIndemnite: d.montantIndemnite === undefined ? undefined : BigInt(d.montantIndemnite),
          dateReglement: d.vers === 'REGLEMENT' ? depuisISO(date) : undefined,
          motifCloture: d.vers === 'CLOTURE' ? d.motif ?? (s.etape === 'REGLEMENT' ? 'Indemnité réglée' : undefined) : undefined,
        },
      });
      await tx.evenementSinistre.create({ data: { sinistreId: id, type: 'ETAPE', auteurId: c.utilisateurId, payload: { de: s.etape, vers: d.vers, date, expertNom: d.expertNom, montantIndemnite: d.montantIndemnite, motif: d.motif } as any } });
    });
    return this.detail(c, id);
  }

  private async deposer(agenceId: string, sinistreId: string, pieceId: string, fichier: unknown, auteurId: string | null) {
    const f = zFichier.parse(fichier);
    const buf = Buffer.from(f.contenuBase64, 'base64');
    if (!buf.length) throw new ErreurMetier('Fichier vide ou illisible', 422);
    if (buf.length > 5_000_000) throw new ErreurMetier('Fichier trop volumineux (5 Mo maximum)', 422);
    const piece = await this.prisma.pieceSinistre.findFirstOrThrow({ where: { id: pieceId, sinistreId } });
    return this.prisma.$transaction(async (tx) => {
      const ext = f.mime === 'application/pdf' ? 'pdf' : f.mime === 'image/png' ? 'png' : 'jpg';
      const doc = await stockerDocument(tx, { agenceId, categorie: 'SINISTRE', prefixe: `sinistre-${sinistreId}-${piece.code}`, extension: ext, mime: f.mime, contenu: buf });
      await tx.pieceSinistre.update({ where: { id: pieceId }, data: { documentId: doc.id, deposeParClient: auteurId === null, deposeLe: new Date() } });
      await tx.evenementSinistre.create({ data: { sinistreId, type: 'PIECE', auteurId, payload: { code: piece.code, nom: f.nom, sha256: doc.sha256, parClient: auteurId === null } } });
      return doc;
    });
  }

  async ajouterPiece(c: Contexte, id: string, pieceId: string, body: unknown) {
    await this.prisma.sinistre.findFirstOrThrow({ where: { id, police: { agenceId: c.agenceId } } });
    await this.deposer(c.agenceId, id, pieceId, body, c.utilisateurId);
    return this.detail(c, id);
  }

  /** Lien de suivi pour l'assuré : jeton aléatoire de 32 octets, seule son empreinte est stockée. */
  async creerLien(c: Contexte, id: string) {
    const s = await this.prisma.sinistre.findFirstOrThrow({ where: { id, police: { agenceId: c.agenceId } } });
    if (s.etape === 'CLOTURE') throw new ErreurMetier('Dossier clôturé : pas de lien de suivi', 409);
    const jeton = randomBytes(32).toString('base64url');
    const expireLe = new Date(Date.now() + DUREE_LIEN_JOURS * 86_400_000);
    await this.prisma.$transaction(async (tx) => {
      await tx.lienSuivi.updateMany({ where: { sinistreId: id, revoqueLe: null }, data: { revoqueLe: new Date() } });
      await tx.lienSuivi.create({ data: { sinistreId: id, tokenHash: hacher(jeton), expireLe } });
      await tx.evenementSinistre.create({ data: { sinistreId: id, type: 'LIEN_SUIVI', auteurId: c.utilisateurId, payload: { expireLe: expireLe.toISOString() } } });
    });
    return { jeton, chemin: `/suivi/${jeton}`, expireLe, message: 'Lien à transmettre au client (SMS ou WhatsApp). Il ne sera plus affiché.' };
  }

  async revoquerLiens(c: Contexte, id: string) {
    await this.prisma.sinistre.findFirstOrThrow({ where: { id, police: { agenceId: c.agenceId } } });
    const r = await this.prisma.lienSuivi.updateMany({ where: { sinistreId: id, revoqueLe: null }, data: { revoqueLe: new Date() } });
    return { revoques: r.count };
  }

  private async parJeton(jeton: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(jeton)) throw new ErreurMetier('Lien invalide', 404);
    const l = await this.prisma.lienSuivi.findUnique({ where: { tokenHash: hacher(jeton) }, include: { sinistre: { include: { pieces: true, police: { include: { compagnie: true } } } } } });
    if (!l || l.revoqueLe || l.expireLe < new Date()) throw new ErreurMetier('Lien expiré ou révoqué : contactez votre agence', 404);
    return l;
  }

  /**
   * Route publique : aucune session, donc aucune agence connue. On retrouve l'agence par l'empreinte du jeton
   * (client système, lecture d'une seule ligne), puis tout le traitement se fait sous RLS pour cette agence.
   */
  private async sousAgenceDuJeton<T>(jeton: string, fn: () => Promise<T>): Promise<T> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(jeton)) throw new ErreurMetier('Lien invalide', 404);
    const l = await this.sys.lienSuivi.findUnique({ where: { tokenHash: hacher(jeton) }, select: { sinistre: { select: { police: { select: { agenceId: true } } } } } });
    if (!l) throw new ErreurMetier('Lien expiré ou révoqué : contactez votre agence', 404);
    return this.prisma.avecAgence(l.sinistre.police.agenceId, fn);
  }

  suiviPublic(jeton: string) {
    return this.sousAgenceDuJeton(jeton, () => this.vuePublique(jeton));
  }

  /** Vue client minimale : étape, pièces attendues, contact. Ni montants, ni données de santé, ni identité. */
  private async vuePublique(jeton: string) {
    const { sinistre: s } = await this.parJeton(jeton);
    const agence = await this.prisma.agence.findFirstOrThrow({ where: { id: s.police.agenceId } });
    return {
      etape: s.etape, nature: s.nature, dateSurvenance: versISO(s.dateSurvenance), police: s.police.numero, compagnie: s.police.compagnie.nom,
      pieces: s.pieces.map((p) => ({ id: p.id, libelle: p.libelle || p.code, obligatoire: p.obligatoire, recue: !!p.documentId })),
      agence: { nom: agence.raisonSociale },
    };
  }

  depotPublic(jeton: string, pieceId: string, body: unknown) {
    return this.sousAgenceDuJeton(jeton, async () => {
      const l = await this.parJeton(jeton);
      await this.deposer(l.sinistre.police.agenceId, l.sinistreId, pieceId, body, null);
      return this.vuePublique(jeton);
    });
  }
}

@Controller('sinistres')
export class SinistresController {
  constructor(private readonly s: SinistresService) {}
  @Get() lister(@Ctx() c: Contexte, @Query('ouverts') ouverts?: string, @Query('etape') etape?: string) {
    return this.s.lister(c, { ouverts: ouverts === '1', etape: etape ? z.enum(ETAPES).parse(etape) : undefined }, aujourdhuiTunis());
  }
  @Post() declarer(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.declarer(c, b); }
  @Get(':id') detail(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { return this.s.detail(c, id); }
  @Patch(':id/etape') etape(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.changerEtape(c, id, b); }
  @Post(':id/pieces/:pieceId') piece(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Param('pieceId', ParseUUIDPipe) p: string, @Body() b: unknown) { return this.s.ajouterPiece(c, id, p, b); }
  @Post(':id/lien-suivi') lien(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { return this.s.creerLien(c, id); }
  @Delete(':id/lien-suivi') revoquer(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { return this.s.revoquerLiens(c, id); }
}

/** Portail client : accès par jeton uniquement, aucune session. */
@Controller('public/suivi')
@Public()
export class SuiviPublicController {
  constructor(private readonly s: SinistresService) {}
  @Get(':jeton') voir(@Param('jeton') jeton: string) { return this.s.suiviPublic(jeton); }
  @Post(':jeton/pieces/:pieceId') deposer(@Param('jeton') jeton: string, @Param('pieceId', ParseUUIDPipe) p: string, @Body() b: unknown) { return this.s.depotPublic(jeton, p, b); }
}

@Module({ controllers: [SinistresController, SuiviPublicController], providers: [SinistresService], exports: [SinistresService] })
export class SinistresModule {}
