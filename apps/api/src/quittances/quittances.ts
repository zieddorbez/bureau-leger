import { Body, Controller, Injectable, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import {
  calculerCommission, decomposerPrime, depassePlafondEspeces, formatTND, trouverTaux,
  type Branche, type LigneBareme, type NatureActe, type TypeClient,
} from '@bureau/core';
import { PrismaService } from '../commun/prisma.service';
import { ParametresService } from '../commun/parametres.service';
import { Ctx, type Contexte } from '../commun/contexte';
import { ErreurMetier } from '../commun/erreurs.filter';
import { aujourdhuiTunis, depuisISO, versISO } from '../commun/dates';
import { zDate, zMillimes } from '../commun/zod';
import { BRANCHES } from '../polices/polices';
import { Art11Module } from '../art11/art11.module';
import { Art11Service } from '../art11/art11.service';

const zSimulation = z.object({
  branche: z.enum(BRANCHES),
  primeNette: zMillimes,
  accessoires: zMillimes.min(0).default(0),
  date: zDate.optional(),
  exonerationContrat: z.string().optional(),
});

const zEmission = z.object({
  numero: z.string().min(3),
  natureActe: z.enum(['AFFAIRE_NOUVELLE', 'RENOUVELLEMENT', 'AVENANT', 'ANNULATION', 'RISTOURNE']),
  dateEcheance: zDate,
  periodeDu: zDate,
  periodeAu: zDate,
  primeNette: zMillimes,
  accessoires: zMillimes.min(0).default(0),
  exonerationContrat: z.string().optional(),
});

const zEncaissement = z.object({
  montant: zMillimes.positive(),
  mode: z.enum(['ESPECES', 'CHEQUE', 'TRAITE', 'VIREMENT', 'CARTE', 'E_DINAR']),
  date: zDate,
  valeur: z.object({ numero: z.string(), banque: z.string(), tireur: z.string(), dateEcheance: zDate }).optional(),
}).refine((e) => !['CHEQUE', 'TRAITE'].includes(e.mode) || e.valeur, { message: 'Références du chèque / de la traite obligatoires', path: ['valeur'] });

@Injectable()
export class QuittancesService {
  constructor(private readonly prisma: PrismaService, private readonly parametres: ParametresService, private readonly art11: Art11Service) {}

  async simuler(body: unknown) {
    const d = zSimulation.parse(body);
    const f = await this.parametres.fiscal(d.date ?? aujourdhuiTunis());
    const r = decomposerPrime({ ...d, baremeTUA: f.baremeTUA, timbre: f.timbre, contributions: f.contributions });
    return { ...r, affichage: { primeTTC: formatTND(r.primeTTC), tua: formatTND(r.tua) }, parametresVersion: f.version, tuaVerifiee: f.baremeTUA[d.branche as Branche].verifie };
  }

  async emettre(c: Contexte, policeId: string, body: unknown) {
    const d = zEmission.parse(body);
    const police = await this.prisma.police.findFirstOrThrow({ where: { id: policeId, agenceId: c.agenceId }, include: { client: true } });
    if (police.statut === 'RESILIEE') throw new ErreurMetier('Police résiliée : émission impossible', 409);
    const reprise = d.natureActe === 'ANNULATION' || d.natureActe === 'RISTOURNE';
    const primeNette = reprise ? -Math.abs(d.primeNette) : d.primeNette;
    const f = await this.parametres.fiscal(d.periodeDu);
    const dec = decomposerPrime({ branche: police.branche as Branche, primeNette, accessoires: reprise ? 0 : d.accessoires, exonerationContrat: d.exonerationContrat, baremeTUA: f.baremeTUA, timbre: f.timbre, contributions: f.contributions });

    // Commission sur prime nette (barème le plus spécifique), RAS au taux de l'agence.
    const agence = await this.prisma.agence.findUniqueOrThrow({ where: { id: c.agenceId } });
    // Barème du cabinet pour ce mandat s'il en a saisi un, sinon barème de référence de la plateforme.
    const toutes = await this.prisma.baremeCommission.findMany({ where: { compagnieId: police.compagnieId, OR: [{ agenceId: c.agenceId }, { agenceId: null }] } });
    const lignes = toutes.some((l) => l.agenceId) ? toutes.filter((l) => l.agenceId) : toutes;
    const bareme: LigneBareme[] = lignes.map((l) => ({
      id: l.id, compagnieId: l.compagnieId, branche: (l.branche ?? undefined) as Branche | undefined, typeClient: (l.typeClient ?? undefined) as TypeClient | undefined,
      natureActe: (l.natureActe ?? undefined) as NatureActe | undefined, taux: l.tauxBps, dateEffet: versISO(l.dateEffet), dateFin: l.dateFin ? versISO(l.dateFin) : undefined,
    }));
    const typeClient: TypeClient = police.typeContrat === 'FLOTTE' ? 'FLOTTE' : police.client.type === 'PERSONNE_MORALE' ? 'ENTREPRISE' : 'PARTICULIER';
    const { taux, ligneId } = trouverTaux(bareme, { compagnieId: police.compagnieId, branche: police.branche as Branche, typeClient, natureActe: d.natureActe, dateActe: d.periodeDu });
    const com = calculerCommission(dec.assietteCommission, taux, d.natureActe, agence.tauxRasBps);

    return this.prisma.quittance.create({
      data: {
        agenceId: c.agenceId, policeId, numero: d.numero, natureActe: d.natureActe,
        dateEcheance: depuisISO(d.dateEcheance), periodeDu: depuisISO(d.periodeDu), periodeAu: depuisISO(d.periodeAu),
        primeNette: BigInt(dec.primeNette), accessoires: BigInt(dec.accessoires), tauxTuaBps: dec.tauxTUA, tua: BigInt(dec.tua),
        contributions: dec.contributions as any, contributionsTotal: BigInt(dec.contributions.reduce((s, x) => s + x.montant, 0)),
        timbre: BigInt(dec.timbre), primeTTC: BigInt(dec.primeTTC), assietteCommission: BigInt(dec.assietteCommission),
        regleFiscaleVersion: f.version,
        statut: reprise ? 'ANNULEE' : 'EMISE',
        commission: { create: { baremeLigneId: ligneId, assiette: BigInt(com.assiette), tauxBps: com.taux, brute: BigInt(com.brute), tauxRasBps: com.tauxRAS, ras: BigInt(com.ras), nette: BigInt(com.nette) } },
        // L'automate Art. 11 ne concerne ni la vie (régime propre) ni les ristournes.
        dossierArt11: police.branche === 'VIE_EPARGNE' || reprise ? undefined : { create: { etat: 'A_JOUR', parametresVersion: 'ART11@emission' } },
      },
      include: { commission: true, dossierArt11: true },
    });
  }

  async encaisser(c: Contexte, id: string, body: unknown) {
    const d = zEncaissement.parse(body);
    const q = await this.prisma.quittance.findFirstOrThrow({ where: { id, agenceId: c.agenceId }, include: { dossierArt11: true } });
    const reste = Number(q.primeTTC - q.montantEncaisse);
    if (d.montant > reste) throw new ErreurMetier(`Montant supérieur au reste dû (${formatTND(reste)})`, 422);
    if (d.mode === 'ESPECES' && depassePlafondEspeces(d.montant, await this.parametres.plafondEspeces(d.date))) {
      throw new ErreurMetier('Paiement en espèces au-delà du plafond légal paramétré : exiger chèque, virement ou carte', 422);
    }
    const compteTiers = await this.prisma.compteTresorerie.findFirst({ where: { agenceId: c.agenceId, nature: 'TIERS_PRIMES_COMPAGNIE' } });
    if (!compteTiers) throw new ErreurMetier('Compte tiers « Primes compagnie » non configuré', 422);
    const nb = await this.prisma.encaissement.count({ where: { quittance: { agenceId: c.agenceId } } });

    return this.prisma.$transaction(async (tx) => {
      const valeur = d.valeur ? await tx.valeur.create({
        data: { agenceId: c.agenceId, type: d.mode === 'TRAITE' ? 'TRAITE' : 'CHEQUE', numero: d.valeur.numero, banque: d.valeur.banque, tireur: d.valeur.tireur, montant: BigInt(d.montant), dateEcheance: depuisISO(d.valeur.dateEcheance) },
      }) : null;
      const enc = await tx.encaissement.create({
        data: { quittanceId: id, mode: d.mode, montant: BigInt(d.montant), date: depuisISO(d.date), valeurId: valeur?.id, recuNumero: `R-${d.date.slice(0, 4)}-${String(nb + 1).padStart(5, '0')}`, saisiPar: c.utilisateurId },
      });
      const total = q.montantEncaisse + BigInt(d.montant);
      await tx.quittance.update({ where: { id }, data: { montantEncaisse: total, statut: total >= q.primeTTC ? 'PAYEE' : 'PARTIELLEMENT_PAYEE' } });
      // Règle d'or : la prime encaissée va au compte TIERS (dette envers la compagnie), jamais au compte propre.
      await tx.mouvementTresorerie.create({ data: { compteId: compteTiers.id, date: depuisISO(d.date), sens: 'CREDIT', montant: BigInt(d.montant), categorie: 'PRIME_ENCAISSEE', pieceRef: enc.recuNumero } });
      if (q.dossierArt11) await this.art11.appliquer(c.agenceId, q.dossierArt11.id, { type: 'PAIEMENT', date: d.date, montant: d.montant }, c.utilisateurId, tx);
      return { recu: enc.recuNumero, resteDu: Number(q.primeTTC - total) };
    });
  }
}

@Controller()
export class QuittancesController {
  constructor(private readonly s: QuittancesService) {}
  @Post('quittances/simulation') simuler(@Body() b: unknown) { return this.s.simuler(b); }
  @Post('polices/:id/quittances') emettre(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.emettre(c, id, b); }
  @Post('quittances/:id/encaissements') encaisser(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.encaisser(c, id, b); }
}

@Module({ imports: [Art11Module], controllers: [QuittancesController], providers: [QuittancesService] })
export class QuittancesModule {}
