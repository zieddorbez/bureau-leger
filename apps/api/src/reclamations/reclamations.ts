import { Body, Controller, Get, Header, Injectable, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  controlerReponse, datesLimitesReclamation, echeanceReclamation, formatDateFR, numeroRegistre, trousDuRegistre,
  type Adresse, type StatutReclamation,
} from '@bureau/core';
import { PrismaService } from '../commun/prisma.service';
import { ParametresService } from '../commun/parametres.service';
import { Ctx, Roles, type Contexte } from '../commun/contexte';
import { ErreurMetier } from '../commun/erreurs.filter';
import { aujourdhuiTunis, depuisISO, versISO } from '../commun/dates';
import { zDate } from '../commun/zod';
import { stockerDocument } from '../commun/stockage';
import { libelleClient } from '../clients/clients';
import { accuseReclamation, reponseReclamation } from './courriers';

const CANAUX = ['GUICHET', 'TELEPHONE', 'COURRIER', 'EMAIL', 'WHATSAPP', 'COMPAGNIE'] as const;
const CATEGORIES = ['SINISTRE', 'PRIME_ENCAISSEMENT', 'CONTRAT', 'QUALITE_SERVICE', 'AUTRE'] as const;

const zReclamation = z.object({
  clientId: z.string().uuid(),
  dateReception: zDate,
  canal: z.enum(CANAUX),
  categorie: z.enum(CATEGORIES),
  objet: z.string().min(10, 'Objet trop court (au moins 10 caractères)').max(2000),
  policeId: z.string().uuid().optional(),
  sinistreId: z.string().uuid().optional(),
});
const zReponse = z.object({ reponse: z.string(), issue: z.string().optional(), date: zDate.optional() });

/**
 * Registre des réclamations (Règlement CGA 2023-01, délais = hypothèses paramétrées) :
 * numéro continu par agence et par année attribué sous verrou, aucune suppression,
 * accusé puis réponse motivée générés en FR ou AR selon la langue du client.
 */
@Injectable()
export class ReclamationsService {
  constructor(private readonly prisma: PrismaService, private readonly parametres: ParametresService) {}

  private async limites(reception: string) {
    const cal = await this.parametres.calendrier();
    const { params, version } = await this.parametres.reclamations(reception);
    return { ...datesLimitesReclamation(reception, cal, params), version };
  }

  async inscrire(c: Contexte, body: unknown) {
    const d = zReclamation.parse(body);
    const aujourdhui = aujourdhuiTunis();
    if (d.dateReception > aujourdhui) throw new ErreurMetier('Date de réception dans le futur', 422);
    const client = await this.prisma.client.findFirst({ where: { id: d.clientId, agenceId: c.agenceId } });
    if (!client) throw new ErreurMetier('Client introuvable', 404);
    if (d.policeId && !(await this.prisma.police.findFirst({ where: { id: d.policeId, clientId: client.id } }))) throw new ErreurMetier('Police sans rapport avec ce client', 422);
    if (d.sinistreId && !(await this.prisma.sinistre.findFirst({ where: { id: d.sinistreId, police: { clientId: client.id } } }))) throw new ErreurMetier('Sinistre sans rapport avec ce client', 422);
    const lim = await this.limites(d.dateReception);
    const annee = Number(d.dateReception.slice(0, 4));

    return this.prisma.$transaction(async (tx) => {
      // Verrou par agence et par année : deux inscriptions simultanées ne peuvent ni partager un numéro ni en sauter un.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`registre:${c.agenceId}:${annee}`}))`;
      const n = await tx.reclamation.count({ where: { agenceId: c.agenceId, numeroRegistre: { startsWith: `REC-${annee}-` } } });
      return tx.reclamation.create({
        data: {
          agenceId: c.agenceId, clientId: client.id, numeroRegistre: numeroRegistre(annee, n + 1), dateReception: depuisISO(d.dateReception),
          canal: d.canal, categorie: d.categorie, objet: d.objet, policeId: d.policeId, sinistreId: d.sinistreId,
          dateLimiteAccuse: depuisISO(lim.accuse), dateLimiteReponse: depuisISO(lim.reponse), traitePar: c.utilisateurId,
        },
      });
    });
  }

  async lister(c: Contexte, filtre: { annee?: number; ouvertes?: boolean }, aujourdhui: string) {
    const rs = await this.prisma.reclamation.findMany({
      where: {
        agenceId: c.agenceId,
        numeroRegistre: filtre.annee ? { startsWith: `REC-${filtre.annee}-` } : undefined,
        statut: filtre.ouvertes ? { in: ['OUVERTE', 'ACCUSEE'] } : undefined,
      },
      include: { client: true },
      orderBy: { numeroRegistre: 'desc' },
    });
    return rs.map((r) => {
      const ech = echeanceReclamation(r.statut as StatutReclamation, { accuse: versISO(r.dateLimiteAccuse), reponse: versISO(r.dateLimiteReponse) });
      return {
        ...r, client: libelleClient(r.client),
        echeance: ech, enRetard: !!ech && ech < aujourdhui,
        joursRestants: ech ? Math.round((depuisISO(ech).getTime() - depuisISO(aujourdhui).getTime()) / 86_400_000) : null,
      };
    });
  }

  async detail(c: Contexte, id: string) {
    const r = await this.prisma.reclamation.findFirstOrThrow({ where: { id, agenceId: c.agenceId }, include: { client: true, sinistre: true } });
    return { ...r, client: { id: r.clientId, libelle: libelleClient(r.client), langueCourrier: r.client.langueCourrier } };
  }

  private async donneesCourrier(agenceId: string, r: { numeroRegistre: string; dateReception: Date; objet: string; client: any }) {
    const agence = await this.prisma.agence.findUniqueOrThrow({ where: { id: agenceId } });
    return {
      langue: r.client.langueCourrier === 'AR' ? 'AR' as const : 'FR' as const,
      agence: { nom: agence.raisonSociale, adresse: agence.adresse as unknown as Adresse, registreCGA: agence.numeroRegistreCGA },
      client: libelleClient(r.client), adresse: r.client.adresse as Adresse,
      numero: r.numeroRegistre, reception: formatDateFR(versISO(r.dateReception)), objet: r.objet, date: formatDateFR(aujourdhuiTunis()),
    };
  }

  async accuser(c: Contexte, id: string, body: unknown) {
    const { date } = z.object({ date: zDate.optional() }).parse(body ?? {});
    const r = await this.prisma.reclamation.findFirstOrThrow({ where: { id, agenceId: c.agenceId }, include: { client: true } });
    if (r.statut !== 'OUVERTE') throw new ErreurMetier('Accusé de réception déjà envoyé', 409);
    const html = accuseReclamation({ ...(await this.donneesCourrier(c.agenceId, r)), dateLimiteReponse: formatDateFR(versISO(r.dateLimiteReponse)) });
    return this.prisma.$transaction(async (tx) => {
      const doc = await stockerDocument(tx, { agenceId: c.agenceId, categorie: 'RECLAMATION', prefixe: `accuse-${r.numeroRegistre}`, extension: 'html', mime: 'text/html', contenu: html });
      return tx.reclamation.update({ where: { id }, data: { statut: 'ACCUSEE', dateAccuse: depuisISO(date ?? aujourdhuiTunis()), accuseDocumentId: doc.id } });
    });
  }

  /** Réponse motivée : réservée à l'agent titulaire, qui engage le cabinet. */
  async repondre(c: Contexte, id: string, body: unknown) {
    const d = zReponse.parse(body);
    const r = await this.prisma.reclamation.findFirstOrThrow({ where: { id, agenceId: c.agenceId }, include: { client: true } });
    if (r.statut === 'REPONDUE' || r.statut === 'CLOTUREE') throw new ErreurMetier('Réclamation déjà traitée', 409);
    const refus = controlerReponse(d.reponse, d.issue);
    if (refus.length) throw new ErreurMetier('Réponse refusée', 422, refus.join(' · '));
    const html = reponseReclamation({ ...(await this.donneesCourrier(c.agenceId, r)), reponse: d.reponse.trim(), issue: d.issue! });
    return this.prisma.$transaction(async (tx) => {
      const doc = await stockerDocument(tx, { agenceId: c.agenceId, categorie: 'RECLAMATION', prefixe: `reponse-${r.numeroRegistre}`, extension: 'html', mime: 'text/html', contenu: html });
      return tx.reclamation.update({
        where: { id },
        data: {
          statut: 'REPONDUE', reponseMotivee: d.reponse.trim(), issue: d.issue, dateReponse: depuisISO(d.date ?? aujourdhuiTunis()), reponseDocumentId: doc.id,
          // Une réponse directe vaut accusé si celui-ci n'avait pas été envoyé.
          dateAccuse: r.dateAccuse ?? depuisISO(d.date ?? aujourdhuiTunis()), traitePar: c.utilisateurId,
        },
      });
    });
  }

  async cloturer(c: Contexte, id: string) {
    const r = await this.prisma.reclamation.findFirstOrThrow({ where: { id, agenceId: c.agenceId } });
    if (r.statut !== 'REPONDUE') throw new ErreurMetier('Seule une réclamation ayant reçu une réponse motivée peut être clôturée', 409);
    return this.prisma.reclamation.update({ where: { id }, data: { statut: 'CLOTUREE' } });
  }

  /** Export du registre pour inspection (CSV, séparateur « ; », dates JJ/MM/AAAA). */
  async registreCSV(c: Contexte, annee: number) {
    const rs = await this.prisma.reclamation.findMany({ where: { agenceId: c.agenceId, numeroRegistre: { startsWith: `REC-${annee}-` } }, include: { client: true }, orderBy: { numeroRegistre: 'asc' } });
    const trous = trousDuRegistre(rs.map((r) => r.numeroRegistre), annee);
    const d = (x: Date | null) => (x ? formatDateFR(versISO(x)) : '');
    const q = (s: string | null | undefined) => `"${(s ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
    const lignes = [
      'N° registre;Date de réception;Canal;Catégorie;Client;Objet;Limite accusé;Accusé le;Limite réponse;Répondu le;Issue;Statut',
      ...rs.map((r) => [r.numeroRegistre, d(r.dateReception), r.canal, r.categorie, q(libelleClient(r.client)), q(r.objet), d(r.dateLimiteAccuse), d(r.dateAccuse), d(r.dateLimiteReponse), d(r.dateReponse), r.issue ?? '', r.statut].join(';')),
    ];
    if (trous.length) lignes.push(`# ANOMALIE : numéros manquants ${trous.join(', ')}`);
    return '﻿' + lignes.join('\r\n') + '\r\n';
  }
}

@Controller('reclamations')
export class ReclamationsController {
  constructor(private readonly s: ReclamationsService) {}
  @Get() lister(@Ctx() c: Contexte, @Query('annee') annee?: string, @Query('ouvertes') ouvertes?: string) {
    return this.s.lister(c, { annee: annee ? z.coerce.number().int().min(2000).parse(annee) : undefined, ouvertes: ouvertes === '1' }, aujourdhuiTunis());
  }
  @Get('registre.csv') @Header('Content-Type', 'text/csv; charset=utf-8')
  registre(@Ctx() c: Contexte, @Query('annee') annee?: string) { return this.s.registreCSV(c, z.coerce.number().int().min(2000).parse(annee ?? aujourdhuiTunis().slice(0, 4))); }
  @Post() inscrire(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.inscrire(c, b); }
  @Get(':id') detail(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { return this.s.detail(c, id); }
  @Post(':id/accuse') accuser(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.accuser(c, id, b); }
  @Post(':id/reponse') @Roles('AGENT_TITULAIRE') repondre(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.repondre(c, id, b); }
  @Post(':id/cloture') cloturer(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { return this.s.cloturer(c, id); }
}

@Module({ controllers: [ReclamationsController], providers: [ReclamationsService], exports: [ReclamationsService] })
export class ReclamationsModule {}
