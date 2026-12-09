import { Body, Controller, Get, Injectable, Module, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { controlerCertificatRAS, formatTND, totaliserPeriode, type CalculCommission } from '@bureau/core';
import { PrismaService } from '../commun/prisma.service';
import { Ctx, type Contexte } from '../commun/contexte';
import { ErreurMetier } from '../commun/erreurs.filter';
import { aujourdhuiTunis, depuisISO, versISO } from '../commun/dates';
import { zMillimes } from '../commun/zod';
import { stockerDocument } from '../commun/stockage';
import { libelleClient } from '../clients/clients';

const zMois = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois attendu au format AAAA-MM');
const zPeriodeRAS = z.string().regex(/^\d{4}(-(0[1-9]|1[0-2]))?$/, 'Période attendue : AAAA-MM (mensuel) ou AAAA (annuel)');

const zCertificat = z.object({
  compagnieId: z.string().uuid(),
  periode: zPeriodeRAS,
  montantRAS: zMillimes.min(0),
  fichier: z.object({
    nom: z.string().min(1),
    mime: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
    contenuBase64: z.string().min(1),
  }),
});

export function bornesMois(mois: string) {
  const [a, m] = mois.split('-').map(Number);
  const fin = new Date(Date.UTC(a, m, 0));
  return { du: depuisISO(`${mois}-01`), au: fin, auISO: versISO(fin) };
}

const versCalcul = (c: { assiette: bigint; tauxBps: number; brute: bigint; tauxRasBps: number; ras: bigint; nette: bigint }): CalculCommission => ({
  assiette: Number(c.assiette), taux: c.tauxBps, brute: Number(c.brute), tauxRAS: c.tauxRasBps, ras: Number(c.ras), nette: Number(c.nette),
});

/**
 * Commissions : constatées à l'émission de chaque quittance (barème + RAS),
 * puis confirmées par le rapprochement du bordereau compagnie.
 */
@Injectable()
export class CommissionsService {
  constructor(private readonly prisma: PrismaService) {}

  async lister(c: Contexte, mois: string, compagnieId?: string) {
    const { du, au } = bornesMois(mois);
    const agence = await this.prisma.agence.findUniqueOrThrow({ where: { id: c.agenceId } });
    const lignes = await this.prisma.commission.findMany({
      where: { quittance: { agenceId: c.agenceId, periodeDu: { gte: du, lte: au }, police: compagnieId ? { compagnieId } : undefined } },
      include: { quittance: { include: { police: { include: { client: true, compagnie: true } } } }, bordereau: true },
      orderBy: { quittance: { periodeDu: 'asc' } },
    });
    const parCompagnie = new Map<string, { compagnieId: string; compagnie: string; lignes: CalculCommission[]; statuts: Record<string, number> }>();
    for (const l of lignes) {
      const cpg = l.quittance.police.compagnie;
      const g = parCompagnie.get(cpg.id) ?? { compagnieId: cpg.id, compagnie: cpg.nom, lignes: [], statuts: {} };
      g.lignes.push(versCalcul(l));
      g.statuts[l.statut] = (g.statuts[l.statut] ?? 0) + 1;
      parCompagnie.set(cpg.id, g);
    }
    const synthese = [...parCompagnie.values()].map((g) => ({
      compagnieId: g.compagnieId, compagnie: g.compagnie, nb: g.lignes.length, statuts: g.statuts,
      ...totaliserPeriode(g.lignes, agence.tauxRasBps),
    }));
    const total = totaliserPeriode(lignes.map(versCalcul), agence.tauxRasBps);
    return {
      mois, tauxRasBps: agence.tauxRasBps, total, synthese,
      lignes: lignes.map((l) => ({
        id: l.id, quittanceId: l.quittanceId, quittance: l.quittance.numero, police: l.quittance.police.numero,
        client: libelleClient(l.quittance.police.client), clientId: l.quittance.police.clientId,
        compagnie: l.quittance.police.compagnie.nom, branche: l.quittance.police.branche, natureActe: l.quittance.natureActe,
        date: versISO(l.quittance.periodeDu), assiette: l.assiette, tauxBps: l.tauxBps, brute: l.brute, ras: l.ras, nette: l.nette,
        statut: l.statut, bordereau: l.bordereau ? { id: l.bordereau.id, periode: l.bordereau.periode } : null,
      })),
    };
  }

  /**
   * Certificat de retenue à la source émis par la compagnie : comparé à la RAS calculée
   * sur les commissions constatées dans les bordereaux de la même période (ligne à ligne
   * ou sur le total, la méthode la plus proche étant retenue pour éviter les faux écarts).
   */
  async enregistrerCertificat(c: Contexte, body: unknown) {
    const d = zCertificat.parse(body);
    const compagnie = await this.prisma.compagnie.findFirst({ where: { id: d.compagnieId, mandats: { some: { agenceId: c.agenceId } } } });
    if (!compagnie) throw new ErreurMetier('Compagnie sans mandat pour cette agence', 404);
    const agence = await this.prisma.agence.findUniqueOrThrow({ where: { id: c.agenceId } });
    const commissions = await this.prisma.commission.findMany({
      where: { quittance: { agenceId: c.agenceId }, bordereau: { compagnieId: d.compagnieId, periode: { startsWith: d.periode } } },
    });
    if (!commissions.length) throw new ErreurMetier(`Aucune commission rapprochée sur un bordereau ${compagnie.nom} pour ${d.periode} : importez d'abord le bordereau`, 422);
    const calc = totaliserPeriode(commissions.map(versCalcul), agence.tauxRasBps);
    const controle = controlerCertificatRAS(calc, d.montantRAS, 0);
    const buf = Buffer.from(d.fichier.contenuBase64, 'base64');
    if (!buf.length) throw new ErreurMetier('Fichier du certificat vide ou illisible', 422);

    return this.prisma.$transaction(async (tx) => {
      const ext = d.fichier.mime === 'application/pdf' ? 'pdf' : d.fichier.mime === 'image/png' ? 'png' : 'jpg';
      const doc = await stockerDocument(tx, { agenceId: c.agenceId, categorie: 'CERTIFICAT_RAS', prefixe: `ras-${d.periode}`, extension: ext, mime: d.fichier.mime, contenu: buf });
      const cert = await tx.certificatRAS.create({
        data: { agenceId: c.agenceId, compagnieId: d.compagnieId, periode: d.periode, montantRAS: BigInt(d.montantRAS), documentId: doc.id,
          rasCalculee: BigInt(d.montantRAS - controle.ecart), // méthode de calcul la plus proche du certificat
          ecart: BigInt(controle.ecart), conforme: controle.conforme },
      });
      return { ...cert, compagnie: compagnie.nom, calcul: calc, message: controle.conforme
        ? 'Certificat conforme à la RAS calculée'
        : `Écart de ${formatTND(controle.ecart)} entre le certificat et la RAS calculée : à réclamer à la compagnie` };
    });
  }

  async listerCertificats(c: Contexte) {
    const certs = await this.prisma.certificatRAS.findMany({ where: { agenceId: c.agenceId }, orderBy: [{ periode: 'desc' }] });
    const noms = new Map((await this.prisma.compagnie.findMany()).map((x) => [x.id, x.nom]));
    return certs.map((x) => ({ ...x, compagnie: noms.get(x.compagnieId) }));
  }
}

@Controller('commissions')
export class CommissionsController {
  constructor(private readonly s: CommissionsService) {}
  @Get() lister(@Ctx() c: Contexte, @Query('mois') mois?: string, @Query('compagnieId') compagnieId?: string) {
    return this.s.lister(c, zMois.parse(mois ?? aujourdhuiTunis().slice(0, 7)), compagnieId ? z.string().uuid().parse(compagnieId) : undefined);
  }
  @Get('certificats-ras') certificats(@Ctx() c: Contexte) { return this.s.listerCertificats(c); }
  @Post('certificats-ras') certificat(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.enregistrerCertificat(c, b); }
}

@Module({ controllers: [CommissionsController], providers: [CommissionsService] })
export class CommissionsModule {}
