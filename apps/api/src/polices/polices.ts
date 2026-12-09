import { libelleClient } from '../clients/clients';
import { Body, Controller, Get, Injectable, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../commun/prisma.service';
import { Ctx, type Contexte } from '../commun/contexte';
import { ErreurMetier } from '../commun/erreurs.filter';
import { depuisISO, zDateIso } from './util';

export const BRANCHES = [
  'AUTO_RC', 'AUTO_TOUS_RISQUES', 'AUTO_FLOTTE', 'SANTE_GROUPE', 'MRH', 'MR_PRO', 'INCENDIE',
  'TRANSPORT_FACULTES_TERRESTRES', 'TRANSPORT_MARITIME_AERIEN', 'TRANSPORT_MARCHANDISES_EXPORT',
  'VIE_EPARGNE', 'RC_DECENNALE', 'AGRICOLE', 'ASSISTANCE_VOYAGE', 'RC_GENERALE',
] as const;

const zPolice = z.object({
  clientId: z.string().uuid(),
  compagnieId: z.string().uuid(),
  numero: z.string().min(3),
  branche: z.enum(BRANCHES),
  typeContrat: z.enum(['INDIVIDUEL', 'COLLECTIF', 'FLOTTE']).default('INDIVIDUEL'),
  dateEffet: zDateIso,
  dateEcheance: zDateIso,
  periodicite: z.enum(['ANNUELLE', 'SEMESTRIELLE', 'TRIMESTRIELLE', 'MENSUELLE', 'TEMPORAIRE']),
  tacitReconduction: z.boolean().default(true),
  /** Déclaration du risque signée (Art. 7) : questionnaire figé et horodaté. */
  declarationRisque: z.record(z.string(), z.unknown()).refine((o) => Object.keys(o).length > 0, 'Déclaration du risque obligatoire (Art. 7)'),
  vehicule: z.object({
    immatriculation: z.string().min(4), marque: z.string().optional(), puissanceFiscale: z.number().int().positive().optional(),
    dateMiseCirculation: zDateIso.optional(), validiteVisiteTechnique: zDateIso.optional(),
  }).optional(),
}).refine((p) => p.dateEcheance > p.dateEffet, { message: "L'échéance doit suivre la date d'effet", path: ['dateEcheance'] });

@Injectable()
export class PolicesService {
  constructor(private readonly prisma: PrismaService) {}

  async creer(c: Contexte, body: unknown) {
    const d = zPolice.parse(body);
    await this.prisma.client.findFirstOrThrow({ where: { id: d.clientId, agenceId: c.agenceId } });
    // Art. 69-70 : l'agent ne peut placer un contrat que pour une compagnie qui l'a mandaté.
    const mandat = await this.prisma.mandat.findFirst({
      where: { agenceId: c.agenceId, compagnieId: d.compagnieId, statut: 'ACTIF', dateEffet: { lte: depuisISO(d.dateEffet) }, OR: [{ dateFin: null }, { dateFin: { gte: depuisISO(d.dateEffet) } }] },
    });
    if (!mandat) throw new ErreurMetier('Aucun mandat actif auprès de cette compagnie à la date d’effet', 422);
    if (d.branche.startsWith('AUTO') && !d.vehicule) throw new ErreurMetier('Véhicule obligatoire pour une police automobile', 422);
    return this.prisma.police.create({
      data: {
        agenceId: c.agenceId, clientId: d.clientId, compagnieId: d.compagnieId, numero: d.numero, branche: d.branche,
        typeContrat: d.typeContrat, dateEffet: depuisISO(d.dateEffet), dateEcheance: depuisISO(d.dateEcheance),
        periodicite: d.periodicite, tacitReconduction: d.tacitReconduction,
        declarationRisque: { ...d.declarationRisque, _signeeLe: new Date().toISOString(), _saisiePar: c.utilisateurId } as any,
        vehicules: d.vehicule ? { create: {
          immatriculation: d.vehicule.immatriculation, marque: d.vehicule.marque, puissanceFiscale: d.vehicule.puissanceFiscale,
          dateMiseCirculation: d.vehicule.dateMiseCirculation ? depuisISO(d.vehicule.dateMiseCirculation) : undefined,
          validiteVisiteTechnique: d.vehicule.validiteVisiteTechnique ? depuisISO(d.vehicule.validiteVisiteTechnique) : undefined,
        } } : undefined,
      },
      select: { id: true },
    });
  }

  async lire(c: Contexte, id: string) {
    return this.prisma.police.findFirstOrThrow({
      where: { id, agenceId: c.agenceId },
      include: { client: true, compagnie: true, vehicules: true, quittances: { include: { dossierArt11: true, commission: true } } },
    });
  }

  /** Attestation / carte verte : refusée tant que la garantie est suspendue (Art. 11). */
  async attestation(c: Contexte, id: string) {
    const p = await this.prisma.police.findFirstOrThrow({ where: { id, agenceId: c.agenceId }, include: { client: true, vehicules: true, compagnie: true } });
    if (p.statut !== 'EN_VIGUEUR') throw new ErreurMetier(`Attestation impossible : police ${p.statut === 'SUSPENDUE_ART11' ? 'suspendue (Art. 11)' : p.statut.toLowerCase()}`, 409);
    return { police: p.numero, compagnie: p.compagnie.nom, du: p.dateEffet, au: p.dateEcheance, vehicules: p.vehicules.map((v) => v.immatriculation) };
  }

  /** Liste courte pour les sélecteurs (déclaration de sinistre, réclamation). */
  async lister(c: Contexte) {
    const ps = await this.prisma.police.findMany({ where: { agenceId: c.agenceId, statut: { not: 'RESILIEE' } }, include: { client: true, compagnie: true }, orderBy: { numero: 'asc' } });
    return ps.map((p) => ({ id: p.id, numero: p.numero, branche: p.branche, statut: p.statut, compagnie: p.compagnie.nom, clientId: p.clientId, client: libelleClient(p.client) }));
  }

  compagnies(c: Contexte) {
    return this.prisma.compagnie.findMany({ where: { mandats: { some: { agenceId: c.agenceId, statut: 'ACTIF' } } }, select: { id: true, nom: true }, orderBy: { nom: 'asc' } });
  }
}

@Controller()
export class PolicesController {
  constructor(private readonly s: PolicesService) {}
  @Post('polices') creer(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.creer(c, b); }
  @Get('polices') lister(@Ctx() c: Contexte) { return this.s.lister(c); }
  @Get('polices/:id') lire(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { return this.s.lire(c, id); }
  @Get('polices/:id/attestation') attestation(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { return this.s.attestation(c, id); }
  @Get('compagnies') compagnies(@Ctx() c: Contexte) { return this.s.compagnies(c); }
}

@Module({ controllers: [PolicesController], providers: [PolicesService] })
export class PolicesModule {}
