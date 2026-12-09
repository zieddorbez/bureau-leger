import { Body, Controller, Get, Injectable, Module, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { createHash } from 'crypto';
import { z } from 'zod';
import {
  formatDateFR, formatTND, lireBordereauCSV, rapprocher,
  type Adresse, type ChampBordereau, type NatureActe, type QuittanceBureau,
} from '@bureau/core';
import { PrismaService } from '../commun/prisma.service';
import { Ctx, type Contexte } from '../commun/contexte';
import { ErreurMetier } from '../commun/erreurs.filter';
import { aujourdhuiTunis, versISO } from '../commun/dates';
import { stockerDocument } from '../commun/stockage';
import { bornesMois } from '../commissions/commissions';
import { lettreReclamation, LIBELLES_ECART } from './reclamation';

const zImport = z.object({
  compagnieId: z.string().uuid(),
  periode: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Période attendue au format AAAA-MM'),
  nomFichier: z.string().min(1).max(200),
  contenu: z.string().min(1, 'Fichier vide').max(5_000_000, 'Fichier trop volumineux (5 Mo maximum)'),
});

const zTraitement = z.object({
  statut: z.enum(['REGLE', 'ACCEPTE', 'OUVERT']),
  commentaire: z.string().max(500).optional(),
});

const OUVERTS = ['OUVERT', 'RECLAME'];

/** Mapping d'en-têtes propre à la compagnie (JSON dans Compagnie.formatBordereau), sinon alias génériques. */
function mappingCompagnie(format: string | null): Partial<Record<ChampBordereau, string>> {
  if (!format) return {};
  try { return JSON.parse(format); } catch { return {}; }
}

@Injectable()
export class BordereauxService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Import + rapprochement automatique. Sont attendues sur le bordereau toutes les quittances
   * de la compagnie encaissées au plus tard en fin de période et dont la commission n'a pas
   * encore été rapprochée (une commission oubliée le mois précédent reste réclamable).
   */
  async importer(c: Contexte, body: unknown) {
    const d = zImport.parse(body);
    const compagnie = await this.prisma.compagnie.findFirst({ where: { id: d.compagnieId, mandats: { some: { agenceId: c.agenceId } } } });
    if (!compagnie) throw new ErreurMetier('Compagnie sans mandat pour cette agence', 404);
    const sha256 = createHash('sha256').update(d.contenu).digest('hex');
    const deja = await this.prisma.bordereau.findFirst({ where: { agenceId: c.agenceId, compagnieId: d.compagnieId, sha256 } });
    if (deja) throw new ErreurMetier(`Ce fichier a déjà été importé (bordereau ${deja.periode})`, 409, { bordereauId: deja.id });

    const lecture = lireBordereauCSV(d.contenu, mappingCompagnie(compagnie.formatBordereau));
    if (!lecture.lignes.length) throw new ErreurMetier('Aucune ligne exploitable dans le fichier', 422, lecture.erreurs);

    const { au } = bornesMois(d.periode);
    const quittances = await this.prisma.quittance.findMany({
      where: { agenceId: c.agenceId, police: { compagnieId: d.compagnieId }, commission: { statut: { not: 'RAPPROCHEE' } } },
      include: { police: true, commission: true, encaissements: true },
    });
    const candidates: QuittanceBureau[] = quittances.filter((q) => q.commission).map((q) => {
      const reprise = q.natureActe === 'ANNULATION' || q.natureActe === 'RISTOURNE';
      const dernierPaiement = q.encaissements.reduce<Date | null>((m, e) => (!m || e.date > m ? e.date : m), null);
      return {
        id: q.id, numeroQuittance: q.numero, numeroPolice: q.police.numero, dateEcheance: versISO(q.dateEcheance),
        natureActe: q.natureActe as NatureActe, primeNette: Number(q.assietteCommission),
        tauxAttendu: q.commission!.tauxBps, commissionAttendue: Number(q.commission!.brute),
        // Une annulation/ristourne émise au bureau (avenant, quittance négative) est justifiée.
        annulationJustifiee: reprise,
        attendueSurBordereau: !reprise && q.statut === 'PAYEE' && !!dernierPaiement && dernierPaiement <= au,
      };
    });
    const r = rapprocher(lecture.lignes, candidates);

    return this.prisma.$transaction(async (tx) => {
      const doc = await stockerDocument(tx, { agenceId: c.agenceId, categorie: 'BORDEREAU', prefixe: `bordereau-${d.periode}`, extension: 'csv', mime: 'text/csv', contenu: d.contenu });
      const b = await tx.bordereau.create({
        data: {
          agenceId: c.agenceId, compagnieId: d.compagnieId, periode: d.periode, fichierDocumentId: doc.id, sha256,
          totalRecu: BigInt(r.totalRecu), totalAttendu: BigInt(r.totalAttendu), nbLignes: lecture.lignes.length + lecture.erreurs.length,
          apparies: r.apparies, rejets: lecture.erreurs as any, importePar: c.utilisateurId,
          statut: r.ecarts.length || lecture.erreurs.length ? 'ECARTS' : 'RAPPROCHE',
        },
      });
      if (r.ecarts.length) {
        await tx.ecartBordereau.createMany({
          data: r.ecarts.map((e) => ({
            bordereauId: b.id, type: e.type, quittanceId: e.quittanceId, numeroPolice: e.numeroPolice, numeroQuittance: e.numeroQuittance,
            detail: e.detail, attendu: e.attendu === undefined ? null : BigInt(e.attendu), recu: e.recu === undefined ? null : BigInt(e.recu), impact: BigInt(e.impact),
          })),
        });
      }
      for (const a of r.appariements) {
        await tx.commission.update({ where: { quittanceId: a.quittanceId }, data: { statut: a.avecEcart ? 'ECART' : 'RAPPROCHEE', bordereauId: b.id } });
      }
      return b;
    }).then((b) => this.detail(c, b.id));
  }

  async lister(c: Contexte) {
    const bs = await this.prisma.bordereau.findMany({
      where: { agenceId: c.agenceId }, include: { compagnie: true, ecarts: true }, orderBy: [{ periode: 'desc' }, { importeLe: 'desc' }],
    });
    return bs.map(({ ecarts, ...b }) => ({
      ...b, compagnie: b.compagnie.nom,
      ecartsOuverts: ecarts.filter((e) => OUVERTS.includes(e.statut)).length,
      impactOuvert: ecarts.filter((e) => OUVERTS.includes(e.statut)).reduce((s, e) => s + Number(e.impact), 0),
    }));
  }

  async detail(c: Contexte, id: string) {
    const b = await this.prisma.bordereau.findFirstOrThrow({ where: { id, agenceId: c.agenceId }, include: { compagnie: true, ecarts: true } });
    const ecarts = [...b.ecarts].sort((x, y) => Math.abs(Number(y.impact)) - Math.abs(Number(x.impact)));
    const ouverts = ecarts.filter((e) => OUVERTS.includes(e.statut));
    return {
      ...b, compagnie: b.compagnie.nom, compagnieId: b.compagnieId,
      ecarts: ecarts.map((e) => ({ ...e, libelle: LIBELLES_ECART[e.type] ?? e.type })),
      synthese: {
        ecartsOuverts: ouverts.length,
        impactOuvert: ouverts.reduce((s, e) => s + Number(e.impact), 0),
        manqueAGagner: ouverts.filter((e) => e.impact < 0n).reduce((s, e) => s + Number(e.impact), 0),
        aReclamer: ouverts.filter((e) => e.statut === 'OUVERT' && e.impact < 0n).length,
      },
    };
  }

  /** Clôture d'un écart. Abandonner une somme (ACCEPTE) est une décision de l'agent titulaire. */
  async traiterEcart(c: Contexte, bordereauId: string, ecartId: string, body: unknown) {
    const d = zTraitement.parse(body);
    const e = await this.prisma.ecartBordereau.findFirstOrThrow({ where: { id: ecartId, bordereauId, bordereau: { agenceId: c.agenceId } } });
    if (d.statut === 'ACCEPTE' && e.impact < 0n && c.role !== 'AGENT_TITULAIRE') {
      throw new ErreurMetier('Renoncer à une commission est réservé à l’agent titulaire', 403);
    }
    if (d.statut === 'ACCEPTE' && !d.commentaire) throw new ErreurMetier('Motif obligatoire pour accepter un écart', 422);
    await this.prisma.$transaction(async (tx) => {
      await tx.ecartBordereau.update({ where: { id: e.id }, data: { statut: d.statut, commentaire: d.commentaire, traitePar: c.utilisateurId, traiteLe: new Date() } });
      if (e.quittanceId) {
        await tx.commission.update({ where: { quittanceId: e.quittanceId }, data: d.statut === 'OUVERT' ? { statut: 'ECART' } : { statut: 'RAPPROCHEE', bordereauId } });
      }
      const restants = await tx.ecartBordereau.count({ where: { bordereauId, statut: { in: OUVERTS } } });
      await tx.bordereau.update({ where: { id: bordereauId }, data: { statut: restants ? 'ECARTS' : 'RAPPROCHE' } });
    });
    return this.detail(c, bordereauId);
  }

  /** Courrier de réclamation pré-rempli regroupant les écarts défavorables encore ouverts. */
  async reclamer(c: Contexte, bordereauId: string, body: unknown) {
    const { ecartIds } = z.object({ ecartIds: z.array(z.string().uuid()).optional() }).parse(body ?? {});
    const b = await this.prisma.bordereau.findFirstOrThrow({ where: { id: bordereauId, agenceId: c.agenceId }, include: { compagnie: true, ecarts: true } });
    const cibles = b.ecarts.filter((e) => (ecartIds ? ecartIds.includes(e.id) : e.statut === 'OUVERT' && e.impact < 0n));
    if (!cibles.length) throw new ErreurMetier('Aucun écart à réclamer', 409);
    const agence = await this.prisma.agence.findUniqueOrThrow({ where: { id: c.agenceId } });
    const aujourdhui = aujourdhuiTunis();
    const html = lettreReclamation({
      agence: { nom: agence.raisonSociale, adresse: agence.adresse as unknown as Adresse, registreCGA: agence.numeroRegistreCGA },
      compagnie: b.compagnie.nom, periode: b.periode, date: formatDateFR(aujourdhui),
      ecarts: cibles.map((e) => ({
        type: LIBELLES_ECART[e.type] ?? e.type, police: e.numeroPolice, quittance: e.numeroQuittance ?? '—', detail: e.detail,
        attendu: e.attendu === null ? '—' : formatTND(Number(e.attendu)), recu: e.recu === null ? '—' : formatTND(Number(e.recu)), impact: formatTND(Number(e.impact)),
      })),
      total: formatTND(cibles.reduce((s, e) => s + Number(e.impact), 0)),
    });
    return this.prisma.$transaction(async (tx) => {
      const doc = await stockerDocument(tx, { agenceId: c.agenceId, categorie: 'RECLAMATION_COMPAGNIE', prefixe: `reclamation-${b.periode}`, extension: 'html', mime: 'text/html', contenu: html });
      await tx.ecartBordereau.updateMany({ where: { id: { in: cibles.map((e) => e.id) } }, data: { statut: 'RECLAME', reclamationDocumentId: doc.id } });
      return { documentId: doc.id, nbEcarts: cibles.length };
    });
  }
}

@Controller('bordereaux')
export class BordereauxController {
  constructor(private readonly s: BordereauxService) {}
  @Get() lister(@Ctx() c: Contexte) { return this.s.lister(c); }
  @Post() importer(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.importer(c, b); }
  @Get(':id') detail(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { return this.s.detail(c, id); }
  @Post(':id/reclamation') reclamer(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.reclamer(c, id, b); }
  @Patch(':id/ecarts/:ecartId') traiter(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Param('ecartId', ParseUUIDPipe) e: string, @Body() b: unknown) {
    return this.s.traiterEcart(c, id, e, b);
  }
}

@Module({ controllers: [BordereauxController], providers: [BordereauxService], exports: [BordereauxService] })
export class BordereauxModule {}

