import { Body, Controller, Get, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { formatDateFR, resteDu } from "@bureau/core";
import { PrismaService } from '../commun/prisma.service';
import { ChiffrementService } from '../commun/chiffrement.service';
import { Ctx, type Contexte } from '../commun/contexte';
import { zAdresse, zDate } from '../commun/zod';
import { versISO } from '../commun/dates';

/**
 * KYC — Règlement CGA n° 2019-02 (LBC/FT).
 * Personne physique : CIN (Tunisien, 8 chiffres) ou pièce d'identité officielle (étranger),
 * profession, adresse ; adresse professionnelle et représentant légal le cas échéant.
 * Personne morale : dénomination, forme juridique, activité, siège, identifiant unique (RNE / MF),
 * dirigeants et principaux associés, signataire avec procuration.
 */
const zPhysique = z.object({
  type: z.literal('PERSONNE_PHYSIQUE'),
  nom: z.string().min(2),
  prenom: z.string().min(2),
  nomAr: z.string().optional(),
  dateNaissance: zDate,
  nationalite: z.string().length(2).default('TN'),
  cin: z.string().regex(/^\d{8}$/, 'CIN : 8 chiffres').optional(),
  pieceEtranger: z.object({ type: z.enum(['PASSEPORT', 'CARTE_SEJOUR']), numero: z.string().min(5) }).optional(),
  profession: z.string().min(2),
  adresseProfessionnelle: zAdresse.optional(),
  adresse: zAdresse,
  telephone: z.string().regex(/^(\+216)?\d{8}$/, 'Téléphone tunisien attendu (8 chiffres)'),
  whatsapp: z.string().optional(),
  email: z.string().email().optional(),
  langueCourrier: z.enum(['FR', 'AR']).default('FR'),
  representantLegal: z.object({ nom: z.string(), qualite: z.enum(['TUTEUR', 'MANDATAIRE']) }).optional(),
  ppe: z.boolean().default(false),
}).superRefine((c, ctx) => {
  if (c.nationalite === 'TN' && !c.cin) ctx.addIssue({ code: 'custom', path: ['cin'], message: 'CIN obligatoire pour un client tunisien' });
  if (c.nationalite !== 'TN' && !c.pieceEtranger) ctx.addIssue({ code: 'custom', path: ['pieceEtranger'], message: "Pièce d'identité officielle obligatoire pour un client étranger" });
  const age = (Date.now() - Date.parse(c.dateNaissance)) / (365.25 * 86_400_000);
  if (age < 18 && !c.representantLegal) ctx.addIssue({ code: 'custom', path: ['representantLegal'], message: 'Client mineur : tuteur / représentant légal obligatoire' });
});

const zMorale = z.object({
  type: z.literal('PERSONNE_MORALE'),
  denomination: z.string().min(2),
  formeJuridique: z.enum(['SARL', 'SUARL', 'SA', 'SNC', 'GIE', 'ASSOCIATION', 'AUTRE']),
  natureActivite: z.string().min(2),
  identifiantUnique: z.string().regex(/^\d{7}[A-Z]$/i, 'Identifiant unique RNE / matricule fiscal : 7 chiffres + 1 lettre (ex. 1234567A)'),
  siegeSocial: zAdresse,
  dirigeants: z.array(z.object({ nom: z.string().min(2), qualite: z.enum(['DIRIGEANT', 'ASSOCIE']), partCapitalPct: z.number().min(0).max(100).optional() })).min(1, 'Au moins un dirigeant'),
  signataire: z.object({ nom: z.string().min(2), procuration: z.boolean() }).refine((s) => s.procuration, 'Procuration écrite du signataire obligatoire'),
  telephone: z.string().regex(/^(\+216)?\d{8}$/),
  email: z.string().email().optional(),
  langueCourrier: z.enum(['FR', 'AR']).default('FR'),
});

export const zClient = z.discriminatedUnion('type', [zPhysique, zMorale]);

@Injectable()
export class ClientsService {
  constructor(private readonly prisma: PrismaService, private readonly crypto: ChiffrementService) {}

  async creer(c: Contexte, body: unknown) {
    const d = zClient.parse(body);
    if (d.type === 'PERSONNE_PHYSIQUE') {
      const ident = d.cin ?? `${d.pieceEtranger!.type}:${d.pieceEtranger!.numero}`;
      return this.prisma.client.create({
        data: {
          agenceId: c.agenceId, type: d.type, nom: d.nom, prenom: d.prenom, nomAr: d.nomAr,
          dateNaissance: new Date(d.dateNaissance), nationalite: d.nationalite,
          cinEnc: this.crypto.chiffrer(ident), cinHmac: this.crypto.empreinte(ident),
          profession: d.profession, adresseProfessionnelle: d.adresseProfessionnelle, adresse: d.adresse,
          telephone: d.telephone, whatsapp: d.whatsapp, email: d.email, langueCourrier: d.langueCourrier,
          ppe: d.ppe, niveauRisqueLBC: d.ppe ? 'ELEVE' : 'STANDARD',
          historiqueAdresses: { create: { adresse: d.adresse, valideDu: new Date(), source: 'SAISIE' } },
          representants: d.representantLegal ? { create: { nom: d.representantLegal.nom, qualite: d.representantLegal.qualite } } : undefined,
        },
        select: { id: true },
      });
    }
    return this.prisma.client.create({
      data: {
        agenceId: c.agenceId, type: d.type, denomination: d.denomination, formeJuridique: d.formeJuridique,
        natureActivite: d.natureActivite, identifiantUnique: d.identifiantUnique.toUpperCase(), siegeSocial: d.siegeSocial,
        adresse: d.siegeSocial, telephone: d.telephone, email: d.email, langueCourrier: d.langueCourrier,
        historiqueAdresses: { create: { adresse: d.siegeSocial, valideDu: new Date(), source: 'SAISIE' } },
        representants: {
          create: [
            ...d.dirigeants.map((x) => ({ nom: x.nom, qualite: x.qualite, partCapitalBps: x.partCapitalPct != null ? Math.round(x.partCapitalPct * 100) : null })),
            { nom: d.signataire.nom, qualite: 'MANDATAIRE' },
          ],
        },
      },
      select: { id: true },
    });
  }

  async lister(c: Contexte, q?: string) {
    const where: any = { agenceId: c.agenceId, supprimeLe: null };
    if (q && /^\d{8}$/.test(q)) where.cinHmac = this.crypto.empreinte(q);
    else if (q) where.OR = [{ nom: { contains: q, mode: 'insensitive' } }, { prenom: { contains: q, mode: 'insensitive' } }, { denomination: { contains: q, mode: 'insensitive' } }];
    const rows = await this.prisma.client.findMany({
      where, orderBy: { createdAt: 'desc' }, take: 100,
      select: { id: true, type: true, nom: true, prenom: true, denomination: true, telephone: true, adresse: true, _count: { select: { polices: true } } },
    });
    return rows.map((r) => ({ ...r, libelle: libelleClient(r), nbPolices: r._count.polices }));
  }

  async fiche(c: Contexte, id: string) {
    const cl = await this.prisma.client.findFirstOrThrow({
      where: { id, agenceId: c.agenceId },
      include: {
        piecesKyc: true, representants: true, consentements: true, reclamations: { orderBy: { dateReception: 'desc' } },
        historiqueAdresses: { orderBy: { valideDu: 'desc' } },
        polices: {
          orderBy: { dateEcheance: 'asc' },
          include: { compagnie: { select: { nom: true } }, sinistres: { orderBy: { dateSurvenance: 'desc' } }, quittances: { orderBy: { dateEcheance: 'desc' }, include: { dossierArt11: true, commission: true } } },
        },
      },
    });
    const ident = cl.cinEnc ? this.crypto.dechiffrer(cl.cinEnc) : undefined;
    const { cinEnc, cinHmac, ...reste } = cl;
    return {
      ...reste,
      libelle: libelleClient(cl),
      identifiantMasque: ident ? ChiffrementService.masquer(ident) : undefined,
      kyc: statutKyc(cl),
      polices: cl.polices.map((p) => ({
        ...p,
        quittances: p.quittances.map((q) => ({
          ...q,
          resteDu: resteDu({ montantDu: Number(q.primeTTC), montantPaye: Number(q.montantEncaisse) } as any),
          dossierArt11: q.dossierArt11 && { ...q.dossierArt11 },
        })),
      })),
    };
  }

  /** Changement d'adresse : l'historique est conservé ; c'est la nouvelle adresse qui fera foi pour les LRAR. */
  async changerAdresse(c: Contexte, id: string, body: unknown) {
    const adresse = zAdresse.parse(body);
    await this.prisma.client.findFirstOrThrow({ where: { id, agenceId: c.agenceId } });
    await this.prisma.client.update({
      where: { id },
      data: { adresse, historiqueAdresses: { create: { adresse, valideDu: new Date(), source: 'DECLARATION_CLIENT' } } },
    });
    return { ok: true };
  }
}

export function libelleClient(c: { type: string; nom?: string | null; prenom?: string | null; denomination?: string | null }) {
  return c.type === 'PERSONNE_MORALE' ? c.denomination ?? '' : `${c.nom ?? ''} ${c.prenom ?? ''}`.trim();
}

const PIECES_REQUISES: Record<string, string[][]> = {
  PERSONNE_PHYSIQUE: [['CIN', 'PASSEPORT', 'CARTE_SEJOUR']],
  PERSONNE_MORALE: [['EXTRAIT_RNE'], ['STATUTS'], ['PROCURATION']],
};

export function statutKyc(cl: { type: string; piecesKyc: { type: string; dateExpiration: Date | null }[] }, aujourdhui = new Date()) {
  const manquantes = PIECES_REQUISES[cl.type].filter((alt) => !cl.piecesKyc.some((p) => alt.includes(p.type))).map((alt) => alt.join(' / '));
  const expirees = cl.piecesKyc.filter((p) => p.dateExpiration && p.dateExpiration < aujourdhui).map((p) => `${p.type} expirée le ${formatDateFR(versISO(p.dateExpiration!))}`);
  return { complet: manquantes.length === 0 && expirees.length === 0, manquantes, expirees };
}

@Controller('clients')
export class ClientsController {
  constructor(private readonly s: ClientsService) {}
  @Post() creer(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.creer(c, b); }
  @Get() lister(@Ctx() c: Contexte, @Query('q') q?: string) { return this.s.lister(c, q); }
  @Get(':id') fiche(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { return this.s.fiche(c, id); }
  @Patch(':id/adresse') adresse(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.changerAdresse(c, id, b); }
}

@Module({ controllers: [ClientsController], providers: [ClientsService], exports: [ClientsService] })
export class ClientsModule {}

