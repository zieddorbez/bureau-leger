import { Body, Controller, Get, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  addJours, composerReversement, dateLimiteReversement, formatDateFR, formatTND, joursAvant, moisDe, occurrencesMensuelles, projeter,
  type FluxPrevu, type LigneAReverser,
} from '@bureau/core';
import { PrismaService } from '../commun/prisma.service';
import { ParametresService } from '../commun/parametres.service';
import { Ctx, Roles, type Contexte } from '../commun/contexte';
import { ErreurMetier } from '../commun/erreurs.filter';
import { aujourdhuiTunis, depuisISO, versISO } from '../commun/dates';
import { zDate, zMillimes } from '../commun/zod';
import { stockerDocument } from '../commun/stockage';
import { Art11Module } from '../art11/art11.module';
import { Art11Service } from '../art11/art11.service';
import { libelleClient } from '../clients/clients';
import { etatReversement } from './etat-reversement';

const CATEGORIES_PROPRE = ['LOYER', 'SALAIRES', 'CNSS', 'IMPOTS', 'ABONNEMENTS', 'FOURNITURES', 'AUTRE_CHARGE', 'AUTRE_PRODUIT'] as const;
/** HYPOTHÈSE : délai de paiement des commissions par la compagnie après la fin de période du bordereau. */
const DELAI_PAIEMENT_COMMISSIONS_J = 30;

const zReversement = z.object({ compagnieId: z.string().uuid(), jusquau: zDate.optional() });
const zPaiement = z.object({ date: zDate, reference: z.string().min(3, 'Référence du virement ou du chèque obligatoire') });
const zValeur = z.object({
  action: z.enum(['REMETTRE', 'ENCAISSER', 'REJETER']),
  date: zDate,
  motif: z.string().min(3).optional(),
}).refine((v) => v.action !== 'REJETER' || v.motif, { message: 'Motif du rejet obligatoire (ex. provision insuffisante)', path: ['motif'] });
const zPerception = z.object({ date: zDate, montant: zMillimes.positive(), reference: z.string().min(3) });
const zMouvement = z.object({
  date: zDate, sens: z.enum(['DEBIT', 'CREDIT']), montant: zMillimes.positive(),
  categorie: z.enum(CATEGORIES_PROPRE), libelle: z.string().min(2).max(200),
});
const zCharge = z.object({
  categorie: z.enum(CATEGORIES_PROPRE), libelle: z.string().min(2).max(100), montant: zMillimes.positive(), jourDuMois: z.number().int().min(1).max(31),
});

type Tx = Prisma.TransactionClient;

/**
 * Trésorerie à deux poches. Règle d'or : une prime encaissée appartient à la compagnie
 * (compte TIERS) jusqu'à son reversement ; seules les commissions nettes alimentent le
 * compte PROPRE. Les deux soldes ne sont jamais additionnés (contrainte SQL en plus).
 */
@Injectable()
export class TresorerieService {
  constructor(private readonly prisma: PrismaService, private readonly parametres: ParametresService, private readonly art11: Art11Service) {}

  private async compte(db: Tx, agenceId: string, nature: 'TIERS_PRIMES_COMPAGNIE' | 'PROPRE_AGENCE') {
    const c = await db.compteTresorerie.findFirst({ where: { agenceId, nature } });
    if (!c) throw new ErreurMetier(`Compte ${nature} non configuré`, 422);
    return c;
  }

  async soldes(agenceId: string) {
    const rows = await this.prisma.mouvementTresorerie.groupBy({ by: ['compteId', 'sens'], where: { compte: { agenceId } }, _sum: { montant: true } });
    const comptes = await this.prisma.compteTresorerie.findMany({ where: { agenceId } });
    const solde = (nature: string) => {
      const ids = comptes.filter((c) => c.nature === nature).map((c) => c.id);
      return rows.filter((r) => ids.includes(r.compteId)).reduce((s, r) => s + (r.sens === 'CREDIT' ? 1 : -1) * Number(r._sum.montant ?? 0n), 0);
    };
    return { TIERS: solde('TIERS_PRIMES_COMPAGNIE'), PROPRE: solde('PROPRE_AGENCE') };
  }

  /** Encaissements pas encore reversés (hors effets rejetés), avec la commission compensable de chaque quittance soldée. */
  private async encaissementsNonReverses(agenceId: string, compagnieId?: string, jusquau?: string) {
    const encs = await this.prisma.encaissement.findMany({
      where: {
        reversement: null, quittance: { agenceId, police: compagnieId ? { compagnieId } : undefined },
        date: jusquau ? { lte: depuisISO(jusquau) } : undefined,
        OR: [{ valeurId: null }, { valeur: { statut: { not: 'REJETE' } } }],
      },
      include: { quittance: { include: { commission: true, police: { include: { compagnie: true, client: true } } } } },
      orderBy: { date: 'asc' },
    });
    const dejaCompensees = new Set((await this.prisma.ligneReversement.findMany({ where: { commissionCompensee: { not: 0n }, quittance: { agenceId } }, select: { quittanceId: true } })).map((l) => l.quittanceId));
    return encs.map((e) => {
      const q = e.quittance;
      const compensable = q.statut === 'PAYEE' && q.commission && q.commission.statut !== 'PERCUE' && !dejaCompensees.has(q.id) ? Number(q.commission.nette) : undefined;
      return { e, ligne: { encaissementId: e.id, quittanceId: q.id, montant: Number(e.montant), commissionNetteCompensable: compensable } satisfies LigneAReverser };
    });
  }

  async aReverser(agenceId: string, aujourdhui: string) {
    const cal = await this.parametres.calendrier();
    const items = await this.encaissementsNonReverses(agenceId);
    const mandats = await this.prisma.mandat.findMany({ where: { agenceId, statut: 'ACTIF' } });
    const groupes = new Map<string, typeof items>();
    for (const it of items) groupes.set(it.e.quittance.police.compagnieId, [...(groupes.get(it.e.quittance.police.compagnieId) ?? []), it]);
    return [...groupes.entries()].map(([compagnieId, its]) => {
      const mandat = mandats.find((m) => m.compagnieId === compagnieId);
      const plusAncien = versISO(its[0].e.date);
      const dateLimite = dateLimiteReversement(moisDe(plusAncien).au, mandat?.delaiReversementJ ?? 30, cal);
      const r = composerReversement(its.map((x) => x.ligne), mandat?.compensationCommissions ?? false);
      return {
        compagnieId, compagnie: its[0].e.quittance.police.compagnie.nom, nbEncaissements: its.length,
        plusAncien, dateLimite, joursRestants: joursAvant(dateLimite, aujourdhui), compensation: mandat?.compensationCommissions ?? false, ...r,
      };
    }).sort((a, b) => a.dateLimite.localeCompare(b.dateLimite));
  }

  /** Prépare l'état de reversement (archivé) : rien ne sort du compte tiers avant l'enregistrement du virement. */
  async creerReversement(c: Contexte, body: unknown) {
    const d = zReversement.parse(body);
    const aujourdhui = aujourdhuiTunis();
    const jusquau = d.jusquau ?? aujourdhui;
    const mandat = await this.prisma.mandat.findFirst({ where: { agenceId: c.agenceId, compagnieId: d.compagnieId, statut: 'ACTIF' }, include: { compagnie: true } });
    if (!mandat) throw new ErreurMetier('Aucun mandat actif avec cette compagnie', 404);
    const items = await this.encaissementsNonReverses(c.agenceId, d.compagnieId, jusquau);
    if (!items.length) throw new ErreurMetier(`Aucune prime encaissée à reverser à ${mandat.compagnie.nom} au ${formatDateFR(jusquau)}`, 409);
    const cal = await this.parametres.calendrier();
    const plusAncien = versISO(items[0].e.date);
    const dateLimite = dateLimiteReversement(moisDe(plusAncien).au, mandat.delaiReversementJ, cal);
    const r = composerReversement(items.map((x) => x.ligne), mandat.compensationCommissions);
    const compensees = new Set(r.quittancesCompensees);
    const agence = await this.prisma.agence.findUniqueOrThrow({ where: { id: c.agenceId } });

    return this.prisma.$transaction(async (tx) => {
      const vues = new Set<string>();
      const lignes = items.map(({ e, ligne }) => {
        const compense = compensees.has(ligne.quittanceId) && !vues.has(ligne.quittanceId) ? ligne.commissionNetteCompensable ?? 0 : 0;
        vues.add(ligne.quittanceId);
        return { e, ligne, compense };
      });
      const html = etatReversement({
        agence: agence.raisonSociale, compagnie: mandat.compagnie.nom, mandat: mandat.numeroMandat, date: formatDateFR(aujourdhui),
        periode: `${formatDateFR(plusAncien)} au ${formatDateFR(jusquau)}`, dateLimite: formatDateFR(dateLimite),
        lignes: lignes.map(({ e, ligne, compense }) => ({
          date: formatDateFR(versISO(e.date)), police: e.quittance.police.numero, quittance: e.quittance.numero, client: libelleClient(e.quittance.police.client),
          recu: e.recuNumero, mode: e.mode, montant: formatTND(ligne.montant), commission: compense ? formatTND(compense) : '',
        })),
        brut: formatTND(r.brut), commissions: formatTND(r.commissionsCompensees), net: formatTND(r.net), compensation: mandat.compensationCommissions,
      });
      const doc = await stockerDocument(tx, { agenceId: c.agenceId, categorie: 'REVERSEMENT', prefixe: `reversement-${jusquau}`, extension: 'html', mime: 'text/html', contenu: html });
      return tx.reversement.create({
        data: {
          agenceId: c.agenceId, compagnieId: d.compagnieId, periodeDu: depuisISO(plusAncien), periodeAu: depuisISO(jusquau),
          montantBrut: BigInt(r.brut), commissionsCompensees: BigInt(r.commissionsCompensees), montantDu: BigInt(r.net),
          dateLimite: depuisISO(dateLimite), documentId: doc.id, creePar: c.utilisateurId,
          lignes: { create: lignes.map(({ e, ligne, compense }) => ({ quittanceId: ligne.quittanceId, encaissementId: e.id, montant: BigInt(ligne.montant), commissionCompensee: BigInt(compense) })) },
        },
        include: { compagnie: true },
      });
    });
  }

  /** Virement effectué : sortie du compte tiers ; la commission compensée passe au compte propre. */
  async payerReversement(c: Contexte, id: string, body: unknown) {
    const d = zPaiement.parse(body);
    const rv = await this.prisma.reversement.findFirstOrThrow({ where: { id, agenceId: c.agenceId }, include: { lignes: true } });
    if (rv.statut === 'PAYE') throw new ErreurMetier(`Reversement déjà payé le ${formatDateFR(versISO(rv.datePaiement!))}`, 409);
    return this.prisma.$transaction(async (tx) => {
      const tiers = await this.compte(tx, c.agenceId, 'TIERS_PRIMES_COMPAGNIE');
      const date = depuisISO(d.date);
      if (rv.montantDu > 0n) await tx.mouvementTresorerie.create({ data: { compteId: tiers.id, date, sens: 'DEBIT', montant: rv.montantDu, categorie: 'REVERSEMENT', pieceRef: d.reference } });
      if (rv.commissionsCompensees > 0n) {
        const propre = await this.compte(tx, c.agenceId, 'PROPRE_AGENCE');
        await tx.mouvementTresorerie.create({ data: { compteId: tiers.id, date, sens: 'DEBIT', montant: rv.commissionsCompensees, categorie: 'COMMISSION_COMPENSEE', pieceRef: d.reference } });
        await tx.mouvementTresorerie.create({ data: { compteId: propre.id, date, sens: 'CREDIT', montant: rv.commissionsCompensees, categorie: 'COMMISSION_NETTE', pieceRef: `Compensation ${d.reference}` } });
        const ids = rv.lignes.filter((l) => l.commissionCompensee > 0n).map((l) => l.quittanceId);
        await tx.commission.updateMany({ where: { quittanceId: { in: ids } }, data: { statut: 'PERCUE' } });
      }
      return tx.reversement.update({ where: { id }, data: { statut: 'PAYE', datePaiement: date, reference: d.reference } });
    });
  }

  async listerReversements(agenceId: string) {
    const rs = await this.prisma.reversement.findMany({ where: { agenceId }, include: { compagnie: true, _count: { select: { lignes: true } } }, orderBy: [{ statut: 'asc' }, { dateLimite: 'asc' }] });
    return rs.map(({ compagnie, _count, ...r }) => ({ ...r, compagnie: compagnie.nom, nbLignes: _count.lignes }));
  }

  /** Cycle de vie d'un chèque / d'une traite : coffre → remis en banque → encaissé, ou rejeté. */
  async valeur(c: Contexte, id: string, body: unknown) {
    const d = zValeur.parse(body);
    const v = await this.prisma.valeur.findFirstOrThrow({
      where: { id, agenceId: c.agenceId },
      include: { encaissements: { include: { quittance: { include: { dossierArt11: true } }, reversement: true } } },
    });
    const transitions: Record<string, string[]> = { REMETTRE: ['EN_COFFRE'], ENCAISSER: ['REMIS_ENCAISSEMENT'], REJETER: ['REMIS_ENCAISSEMENT', 'EN_COFFRE'] };
    if (!transitions[d.action].includes(v.statut)) throw new ErreurMetier(`Action ${d.action} impossible : effet au statut ${v.statut}`, 409);
    if (d.action === 'REMETTRE') return this.prisma.valeur.update({ where: { id }, data: { statut: 'REMIS_ENCAISSEMENT', dateRemise: depuisISO(d.date) } });
    if (d.action === 'ENCAISSER') return this.prisma.valeur.update({ where: { id }, data: { statut: 'ENCAISSE', dateEncaissement: depuisISO(d.date) } });

    // Rejet : l'encaissement est annulé (prime de nouveau due), l'Art. 11 est rouvert, le compte tiers est débité.
    const dejaReverse = v.encaissements.some((e) => e.reversement);
    await this.prisma.$transaction(async (tx) => {
      const tiers = await this.compte(tx, c.agenceId, 'TIERS_PRIMES_COMPAGNIE');
      for (const e of v.encaissements) {
        const q = e.quittance;
        if (q.dossierArt11) await this.art11.appliquer(c.agenceId, q.dossierArt11.id, { type: 'REJET_EFFET', date: d.date, montant: Number(e.montant) }, c.utilisateurId, tx);
        const reste = q.montantEncaisse - e.montant;
        await tx.quittance.update({ where: { id: q.id }, data: { montantEncaisse: reste, statut: reste <= 0n ? 'EMISE' : 'PARTIELLEMENT_PAYEE' } });
        await tx.mouvementTresorerie.create({ data: { compteId: tiers.id, date: depuisISO(d.date), sens: 'DEBIT', montant: e.montant, categorie: 'REJET_EFFET', pieceRef: `${v.type} ${v.numero}` } });
      }
      await tx.valeur.update({ where: { id }, data: { statut: 'REJETE', dateRejet: depuisISO(d.date), motifRejet: d.motif } });
    });
    return {
      statut: 'REJETE',
      avertissement: dejaReverse ? 'Cette prime a déjà été reversée à la compagnie : le montant est avancé par le cabinet jusqu’à régularisation par le client.' : undefined,
    };
  }

  async listerValeurs(agenceId: string, aujourdhui: string) {
    const vs = await this.prisma.valeur.findMany({
      where: { agenceId, OR: [{ statut: { in: ['EN_COFFRE', 'REMIS_ENCAISSEMENT'] } }, { statut: 'REJETE', dateRejet: { gte: depuisISO(addJours(aujourdhui, -60)) } }] },
      include: { encaissements: { include: { quittance: { include: { police: { include: { client: true } } } } } } },
      orderBy: { dateEcheance: 'asc' },
    });
    return vs.map(({ encaissements, ...v }) => {
      const q = encaissements[0]?.quittance;
      return {
        ...v, client: q ? libelleClient(q.police.client) : v.tireur, clientId: q?.police.clientId, quittance: q?.numero,
        resteDuQuittance: q ? Number(q.primeTTC - q.montantEncaisse) : 0,
        aRemettre: v.statut === 'EN_COFFRE' && versISO(v.dateEcheance) <= addJours(aujourdhui, 7),
      };
    });
  }

  /** Paiement des commissions d'un bordereau par la compagnie (hors compensation). */
  async percevoirCommissions(c: Contexte, bordereauId: string, body: unknown) {
    const d = zPerception.parse(body);
    const b = await this.prisma.bordereau.findFirstOrThrow({ where: { id: bordereauId, agenceId: c.agenceId }, include: { commissions: true } });
    if (b.commissionsPercuesLe) throw new ErreurMetier('Commissions de ce bordereau déjà perçues', 409);
    const attendu = b.commissions.filter((x) => x.statut !== 'PERCUE').reduce((s, x) => s + Number(x.nette), 0);
    return this.prisma.$transaction(async (tx) => {
      const propre = await this.compte(tx, c.agenceId, 'PROPRE_AGENCE');
      await tx.mouvementTresorerie.create({ data: { compteId: propre.id, date: depuisISO(d.date), sens: 'CREDIT', montant: BigInt(d.montant), categorie: 'COMMISSION_NETTE', pieceRef: d.reference } });
      await tx.commission.updateMany({ where: { bordereauId, statut: { in: ['RAPPROCHEE', 'ECART'] } }, data: { statut: 'PERCUE' } });
      await tx.bordereau.update({ where: { id: bordereauId }, data: { commissionsPercuesLe: depuisISO(d.date), commissionsPercues: BigInt(d.montant) } });
      const ecart = d.montant - attendu;
      return { attendu, percu: d.montant, ecart, message: ecart === 0 ? 'Montant conforme aux commissions nettes du bordereau' : `Écart de ${formatTND(ecart)} avec les commissions nettes attendues` };
    });
  }

  async mouvement(c: Contexte, body: unknown) {
    const d = zMouvement.parse(body);
    if ((d.categorie === 'AUTRE_PRODUIT') !== (d.sens === 'CREDIT')) throw new ErreurMetier('Sens incohérent avec la catégorie (charge = débit, produit = crédit)', 422);
    const propre = await this.compte(this.prisma, c.agenceId, 'PROPRE_AGENCE');
    return this.prisma.mouvementTresorerie.create({ data: { compteId: propre.id, date: depuisISO(d.date), sens: d.sens, montant: BigInt(d.montant), categorie: d.categorie, pieceRef: d.libelle } });
  }

  async creerCharge(c: Contexte, body: unknown) {
    const d = zCharge.parse(body);
    return this.prisma.chargeFixe.create({ data: { agenceId: c.agenceId, ...d, montant: BigInt(d.montant) } });
  }

  async basculerCharge(c: Contexte, id: string, body: unknown) {
    const { actif } = z.object({ actif: z.boolean() }).parse(body);
    await this.prisma.chargeFixe.findFirstOrThrow({ where: { id, agenceId: c.agenceId } });
    return this.prisma.chargeFixe.update({ where: { id }, data: { actif } });
  }

  async tableau(c: Contexte, aujourdhui: string, horizon: number) {
    const [soldes, aReverser, reversements, valeurs, charges, bordereaux, mouvements] = await Promise.all([
      this.soldes(c.agenceId), this.aReverser(c.agenceId, aujourdhui), this.listerReversements(c.agenceId), this.listerValeurs(c.agenceId, aujourdhui),
      this.prisma.chargeFixe.findMany({ where: { agenceId: c.agenceId }, orderBy: { jourDuMois: 'asc' } }),
      this.prisma.bordereau.findMany({ where: { agenceId: c.agenceId, commissionsPercuesLe: null }, include: { compagnie: true, commissions: true } }),
      this.prisma.mouvementTresorerie.findMany({ where: { compte: { agenceId: c.agenceId } }, include: { compte: true }, orderBy: [{ date: 'desc' }], take: 40 }),
    ]);
    const fin = addJours(aujourdhui, horizon);
    const flux: FluxPrevu[] = [];
    for (const r of reversements.filter((x) => x.statut === 'A_REVERSER')) {
      const date = versISO(r.dateLimite);
      flux.push({ date, poche: 'TIERS', montant: -Number(r.montantBrut), libelle: `Reversement ${r.compagnie}` });
      if (r.commissionsCompensees > 0n) flux.push({ date, poche: 'PROPRE', montant: Number(r.commissionsCompensees), libelle: `Commissions compensées ${r.compagnie}` });
    }
    for (const a of aReverser) {
      flux.push({ date: a.dateLimite, poche: 'TIERS', montant: -a.brut, libelle: `Primes à reverser ${a.compagnie} (état à préparer)` });
      if (a.commissionsCompensees) flux.push({ date: a.dateLimite, poche: 'PROPRE', montant: a.commissionsCompensees, libelle: `Commissions compensées ${a.compagnie}` });
    }
    for (const b of bordereaux) {
      const nette = b.commissions.filter((x) => x.statut === 'RAPPROCHEE').reduce((s, x) => s + Number(x.nette), 0);
      if (nette > 0) flux.push({ date: addJours(moisDe(`${b.periode}-01`).au, DELAI_PAIEMENT_COMMISSIONS_J), poche: 'PROPRE', montant: nette, libelle: `Commissions ${b.compagnie.nom} ${b.periode}` });
    }
    // Commissions des quittances encaissées pas encore vues sur un bordereau (hors compensation) : estimation prudente.
    const estimees = await this.prisma.commission.findMany({
      where: { statut: 'ATTENDUE', bordereauId: null, brute: { gt: 0 }, quittance: { agenceId: c.agenceId, statut: 'PAYEE', police: { compagnie: { mandats: { some: { agenceId: c.agenceId, compensationCommissions: false } } } } } },
      include: { quittance: { include: { encaissements: true, police: { include: { compagnie: true } } } } },
    });
    const parMois = new Map<string, { date: string; montant: number; compagnie: string }>();
    for (const x of estimees) {
      const derniere = x.quittance.encaissements.reduce((m, e) => (versISO(e.date) > m ? versISO(e.date) : m), '0000-00-00');
      const cle = `${x.quittance.police.compagnie.nom}|${derniere.slice(0, 7)}`;
      const g = parMois.get(cle) ?? { date: addJours(moisDe(derniere).au, 2 * DELAI_PAIEMENT_COMMISSIONS_J), montant: 0, compagnie: x.quittance.police.compagnie.nom };
      g.montant += Number(x.nette);
      parMois.set(cle, g);
    }
    for (const g of parMois.values()) flux.push({ date: g.date, poche: 'PROPRE', montant: g.montant, libelle: `Commissions estimées ${g.compagnie} (bordereau non reçu)` });
    for (const ch of charges.filter((x) => x.actif)) {
      for (const date of occurrencesMensuelles(ch.jourDuMois, addJours(aujourdhui, 1), fin)) flux.push({ date, poche: 'PROPRE', montant: -Number(ch.montant), libelle: ch.libelle || ch.categorie });
    }
    const projection = projeter(soldes, flux, aujourdhui, horizon);
    flux.sort((a, b) => a.date.localeCompare(b.date));
    return {
      date: aujourdhui, soldes, aReverser, reversements, valeurs, charges, projection,
      fluxPrevus: flux.filter((f) => f.date <= fin).slice(0, 40),
      mouvements: {
        TIERS: mouvements.filter((m) => m.compte.nature === 'TIERS_PRIMES_COMPAGNIE').slice(0, 12).map(({ compte, ...m }) => m),
        PROPRE: mouvements.filter((m) => m.compte.nature === 'PROPRE_AGENCE').slice(0, 12).map(({ compte, ...m }) => m),
      },
      bordereauxNonPercus: bordereaux.map((b) => ({ id: b.id, compagnie: b.compagnie.nom, periode: b.periode, netteAttendue: b.commissions.filter((x) => x.statut !== 'PERCUE').reduce((s, x) => s + Number(x.nette), 0) })),
    };
  }
}

@Controller()
export class TresorerieController {
  constructor(private readonly s: TresorerieService) {}
  @Get('tresorerie') tableau(@Ctx() c: Contexte, @Query('date') date?: string, @Query('horizon') horizon?: string) {
    return this.s.tableau(c, zDate.optional().parse(date) ?? aujourdhuiTunis(), z.coerce.number().int().refine((h) => [30, 60, 90].includes(h), 'Horizon : 30, 60 ou 90 jours').parse(horizon ?? 90));
  }
  @Get('tresorerie/soldes') soldes(@Ctx() c: Contexte) { return this.s.soldes(c.agenceId); }
  @Post('tresorerie/mouvements') mouvement(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.mouvement(c, b); }
  @Post('tresorerie/charges') @Roles('AGENT_TITULAIRE') charge(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.creerCharge(c, b); }
  @Patch('tresorerie/charges/:id') @Roles('AGENT_TITULAIRE') basculer(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.basculerCharge(c, id, b); }
  @Get('reversements/a-faire') aFaire(@Ctx() c: Contexte) { return this.s.aReverser(c.agenceId, aujourdhuiTunis()); }
  @Get('reversements') reversements(@Ctx() c: Contexte) { return this.s.listerReversements(c.agenceId); }
  @Post('reversements') creer(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.creerReversement(c, b); }
  @Post('reversements/:id/paiement') @Roles('AGENT_TITULAIRE') payer(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.payerReversement(c, id, b); }
  @Get('valeurs') valeurs(@Ctx() c: Contexte) { return this.s.listerValeurs(c.agenceId, aujourdhuiTunis()); }
  @Patch('valeurs/:id') valeur(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.valeur(c, id, b); }
  @Post('bordereaux/:id/perception') percevoir(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.percevoirCommissions(c, id, b); }
}

@Module({ imports: [Art11Module], controllers: [TresorerieController], providers: [TresorerieService], exports: [TresorerieService] })
export class TresorerieModule {}
