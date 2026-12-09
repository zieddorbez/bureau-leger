import { Body, Controller, Get, Header, Injectable, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { createHash } from 'crypto';
import { z } from 'zod';
import {
  addJours, controlerSoldes, ecrituresDuMois, etatRapprochement, journalCSV, lireReleveCSV, PARAMS_RAPPROCHEMENT_DEFAUT, rapprocherReleve, suggererLigne,
  type EcritureCandidate, type Sens,
} from '@bureau/core';
import { PrismaService } from '../commun/prisma.service';
import { ParametresService } from '../commun/parametres.service';
import { Ctx, Roles, type Contexte } from '../commun/contexte';
import { ErreurMetier } from '../commun/erreurs.filter';
import { aujourdhuiTunis, depuisISO, versISO } from '../commun/dates';
import { zMillimes } from '../commun/zod';
import { stockerDocument } from '../commun/stockage';

type Nature = 'TIERS' | 'PROPRE';
const nature = (n: string): Nature => (n === 'TIERS_PRIMES_COMPAGNIE' ? 'TIERS' : 'PROPRE');
const n = (b: bigint | number) => Number(b);
const zMois = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois au format AAAA-MM');

const zImport = z.object({
  compteId: z.string().uuid(),
  nomFichier: z.string().max(200).default('releve.csv'),
  contenu: z.string().min(10).max(5_000_000),
  // Si le fichier n'a pas de colonne Solde, l'utilisateur recopie les soldes imprimés sur le relevé.
  soldeDebut: zMillimes.optional(),
  soldeFin: zMillimes.optional(),
});

const CATEGORIES_PROPRE = ['FRAIS_BANCAIRES', 'AUTRE_CHARGE', 'AUTRE_PRODUIT', 'LOYER', 'SALAIRES', 'CNSS', 'IMPOTS', 'ABONNEMENTS', 'FOURNITURES', 'COMMISSION_NETTE'] as const;

export function bornesMoisISO(mois: string) {
  const [a, m] = mois.split('-').map(Number);
  const fin = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
  return { debut: `${mois}-01`, fin };
}

@Injectable()
export class BanqueService {
  constructor(private readonly prisma: PrismaService, private readonly parametres: ParametresService) {}

  private async soldeComptable(compteId: string, au: string): Promise<number> {
    const r = await this.prisma.mouvementTresorerie.groupBy({ by: ['sens'], where: { compteId, date: { lte: depuisISO(au) } }, _sum: { montant: true } });
    return r.reduce((s, x) => s + (x.sens === 'CREDIT' ? 1 : -1) * n(x._sum.montant ?? 0n), 0);
  }

  async comptes(c: Contexte) {
    const comptes = await this.prisma.compteTresorerie.findMany({ where: { agenceId: c.agenceId }, orderBy: { nature: 'desc' } });
    const auj = aujourdhuiTunis();
    return Promise.all(comptes.map(async (k) => {
      const dernier = await this.prisma.releveBancaire.findFirst({ where: { compteId: k.id }, orderBy: { au: 'desc' } });
      return {
        id: k.id, nature: nature(k.nature), libelle: k.libelle, rib: k.rib, soldeComptable: await this.soldeComptable(k.id, auj),
        dernierReleve: dernier ? { id: dernier.id, du: versISO(dernier.du), au: versISO(dernier.au), soldeFin: n(dernier.soldeFin) } : null,
        nonPointees: await this.prisma.mouvementTresorerie.count({ where: { compteId: k.id, rapproche: false } }),
      };
    }));
  }

  async lister(c: Contexte) {
    const rs = await this.prisma.releveBancaire.findMany({ where: { agenceId: c.agenceId }, orderBy: [{ au: 'desc' }], include: { compte: true, lignes: { select: { statut: true } } } });
    return rs.map((r) => ({
      id: r.id, compte: nature(r.compte.nature), compteLibelle: r.compte.libelle, du: versISO(r.du), au: versISO(r.au), soldeDebut: n(r.soldeDebut), soldeFin: n(r.soldeFin),
      nbLignes: r.nbLignes, rapprochees: r.lignes.filter((l) => l.statut === 'RAPPROCHEE').length, aTraiter: r.lignes.filter((l) => l.statut !== 'RAPPROCHEE').length, importeLe: r.importeLe,
    }));
  }

  /** Import : lecture, contrôle des soldes et de la continuité avec le relevé précédent, archivage, rapprochement automatique. */
  async importer(c: Contexte, body: unknown) {
    const d = zImport.parse(body);
    const compte = await this.prisma.compteTresorerie.findFirst({ where: { id: d.compteId, agenceId: c.agenceId } });
    if (!compte) throw new ErreurMetier('Compte introuvable', 404);
    let lu;
    try {
      lu = lireReleveCSV(d.contenu);
    } catch (e) {
      throw new ErreurMetier('Relevé illisible', 422, (e as Error).message);
    }
    if (!lu.lignes.length) throw new ErreurMetier('Relevé vide', 422, lu.erreurs.map((e) => `ligne ${e.ligne} : ${e.message}`).join(' · ') || 'Aucune opération trouvée');
    if (lu.erreurs.length) throw new ErreurMetier('Lignes illisibles dans le relevé', 422, lu.erreurs.slice(0, 10).map((e) => `ligne ${e.ligne} : ${e.message}`).join(' · '));
    const soldeDebut = d.soldeDebut ?? lu.soldeDebutLu;
    const soldeFin = d.soldeFin ?? lu.soldeFinLu;
    if (soldeDebut === undefined || soldeFin === undefined) throw new ErreurMetier('Soldes manquants', 422, 'Le fichier n’a pas de colonne Solde : saisissez le solde de début et le solde de fin imprimés sur le relevé.');
    const ecartSoldes = controlerSoldes(soldeDebut, soldeFin, lu.lignes);
    if (ecartSoldes !== 0) throw new ErreurMetier('Relevé incomplet', 422, `Solde de début + opérations ≠ solde de fin (écart ${(ecartSoldes / 1000).toFixed(3)} DT). Vérifiez que l’export couvre toute la période.`);
    const sha256 = createHash('sha256').update(d.contenu).digest('hex');
    if (await this.prisma.releveBancaire.findFirst({ where: { agenceId: c.agenceId, compteId: compte.id, sha256 } })) throw new ErreurMetier('Relevé déjà importé', 409);
    const precedent = await this.prisma.releveBancaire.findFirst({ where: { compteId: compte.id }, orderBy: { au: 'desc' } });
    if (precedent) {
      if (lu.du! <= versISO(precedent.au)) throw new ErreurMetier('Période déjà couverte', 409, `Le relevé précédent va jusqu’au ${versISO(precedent.au)} ; celui-ci commence le ${lu.du}.`);
      if (n(precedent.soldeFin) !== soldeDebut) throw new ErreurMetier('Rupture de continuité', 422, `Le solde de début (${(soldeDebut / 1000).toFixed(3)}) ne correspond pas au solde de fin du relevé précédent (${(n(precedent.soldeFin) / 1000).toFixed(3)}). Un relevé intermédiaire manque peut-être.`);
    }

    const releve = await this.prisma.$transaction(async (tx) => {
      const doc = await stockerDocument(tx, { agenceId: c.agenceId, categorie: 'RELEVE_BANCAIRE', prefixe: `releve-${nature(compte.nature).toLowerCase()}-${lu.du}`, extension: 'csv', mime: 'text/csv', contenu: d.contenu });
      let ecartOuverture = 0;
      if (!precedent) {
        // Premier relevé du compte : écritures antérieures à l'ouverture. Les plus récentes restent candidates
        // (chèque remis fin du mois précédent, crédité au début de celui-ci) ; les autres sont reprises comme déjà rapprochées.
        const limite = addJours(lu.du!, -PARAMS_RAPPROCHEMENT_DEFAUT.joursAvant);
        await tx.mouvementTresorerie.updateMany({ where: { compteId: compte.id, rapproche: false, ligneReleveId: null, date: { lt: depuisISO(limite) } }, data: { rapproche: true } });
        const enTransit = await tx.mouvementTresorerie.findMany({ where: { compteId: compte.id, rapproche: false, date: { lt: depuisISO(lu.du!) } } });
        const transit = enTransit.reduce((s, m) => s + (m.sens === 'CREDIT' ? 1 : -1) * n(m.montant), 0);
        ecartOuverture = soldeDebut + transit - (await this.soldeComptable(compte.id, addJours(lu.du!, -1)));
      }
      return tx.releveBancaire.create({
        data: {
          agenceId: c.agenceId, compteId: compte.id, du: depuisISO(lu.du!), au: depuisISO(lu.au!), soldeDebut: BigInt(soldeDebut), soldeFin: BigInt(soldeFin), ecartOuverture: BigInt(ecartOuverture),
          sha256, fichierDocumentId: doc.id, nbLignes: lu.lignes.length, importePar: c.utilisateurId,
          lignes: { create: lu.lignes.map((l, i) => ({ numero: i + 1, date: depuisISO(l.date), dateValeur: l.dateValeur ? depuisISO(l.dateValeur) : null, libelle: l.libelle, reference: l.reference, sens: l.sens, montant: BigInt(l.montant) })) },
        },
      });
    });
    await this.rapprocherAuto(c, releve.id);
    return this.detail(c, releve.id);
  }

  /** Écritures du cabinet candidates, avec leurs références (reçu, quittance, n° de chèque) et leur regroupement naturel. */
  private async candidates(compteId: string, du: string, au: string): Promise<EcritureCandidate[]> {
    const ms = await this.prisma.mouvementTresorerie.findMany({
      where: { compteId, ligneReleveId: null, rapproche: false, date: { gte: depuisISO(addJours(du, -45)), lte: depuisISO(addJours(au, PARAMS_RAPPROCHEMENT_DEFAUT.joursApres)) } },
    });
    const recus = ms.filter((m) => m.categorie === 'PRIME_ENCAISSEE' && m.pieceRef).map((m) => m.pieceRef!);
    const encs = recus.length
      ? await this.prisma.encaissement.findMany({ where: { recuNumero: { in: recus } }, include: { valeur: true, quittance: { select: { numero: true } } } })
      : [];
    const parRecu = new Map(encs.map((e) => [e.recuNumero, e]));
    return ms.map((m) => {
      const e = m.pieceRef ? parRecu.get(m.pieceRef) : undefined;
      const refs = [m.pieceRef ?? '', e?.quittance.numero ?? '', e?.valeur?.numero ?? ''].filter(Boolean);
      // Un chèque n'arrive en banque qu'après sa remise : on rapproche à partir de la date de remise.
      const dateRemise = e?.valeur?.dateRemise ? versISO(e.valeur.dateRemise) : undefined;
      return {
        id: m.id, date: dateRemise ?? versISO(m.date), sens: m.sens as Sens, montant: n(m.montant), categorie: m.categorie, references: refs,
        groupe: dateRemise ? `REMISE:${dateRemise}` : undefined,
      };
    });
  }

  async rapprocherAuto(c: Contexte, releveId: string) {
    const r = await this.prisma.releveBancaire.findFirstOrThrow({ where: { id: releveId, agenceId: c.agenceId } });
    const lignes = await this.prisma.ligneReleve.findMany({ where: { releveId, statut: 'NON_RAPPROCHEE' } });
    const ecritures = await this.candidates(r.compteId, versISO(r.du), versISO(r.au));
    const appariements = rapprocherReleve(
      lignes.map((l) => ({ id: l.id, date: versISO(l.date), sens: l.sens as Sens, montant: n(l.montant), libelle: l.libelle, reference: l.reference ?? undefined })),
      ecritures,
    );
    const MOTIFS: Record<string, string> = { MONTANT_ET_REFERENCE: 'Montant et référence identiques', MONTANT_ET_DATE: 'Même montant, date proche', REMISE_GROUPEE: 'Remise de chèques du même jour', SOMME_D_ECRITURES: 'Total de plusieurs écritures' };
    for (const a of appariements) {
      const sur = a.certitude === 'SUR';
      await this.prisma.ligneReleve.update({ where: { id: a.ligneId }, data: { statut: sur ? 'RAPPROCHEE' : 'A_CONFIRMER', motif: MOTIFS[a.motif], traiteLe: sur ? new Date() : null } });
      await this.prisma.mouvementTresorerie.updateMany({ where: { id: { in: a.ecritureIds } }, data: { ligneReleveId: a.ligneId, rapproche: sur } });
      if (sur) await this.confirmerValeurs(a.ligneId);
    }
    return { appariements: appariements.length, surs: appariements.filter((a) => a.certitude === 'SUR').length };
  }

  /** Le crédit en banque prouve l'encaissement effectif des chèques et traites remis. */
  private async confirmerValeurs(ligneId: string) {
    const l = await this.prisma.ligneReleve.findUniqueOrThrow({ where: { id: ligneId }, include: { ecritures: true } });
    if (l.sens !== 'CREDIT') return;
    const recus = l.ecritures.filter((e) => e.categorie === 'PRIME_ENCAISSEE' && e.pieceRef).map((e) => e.pieceRef!);
    if (!recus.length) return;
    const encs = await this.prisma.encaissement.findMany({ where: { recuNumero: { in: recus }, valeurId: { not: null } }, select: { valeurId: true } });
    await this.prisma.valeur.updateMany({ where: { id: { in: encs.map((e) => e.valeurId!) }, statut: 'REMIS_ENCAISSEMENT' }, data: { statut: 'ENCAISSE', dateEncaissement: l.date } });
  }

  private async etat(compteId: string, releve: { au: Date; soldeFin: bigint }) {
    const au = versISO(releve.au);
    const premier = await this.prisma.releveBancaire.findFirst({ where: { compteId }, orderBy: { du: 'asc' } });
    const nonPointees = await this.prisma.mouvementTresorerie.findMany({ where: { compteId, rapproche: false, date: { lte: depuisISO(au) } }, orderBy: { date: 'asc' } });
    const lignesOuvertes = await this.prisma.ligneReleve.findMany({ where: { releve: { compteId, au: { lte: releve.au } }, statut: { not: 'RAPPROCHEE' } } });
    const e = etatRapprochement(
      n(releve.soldeFin), await this.soldeComptable(compteId, au),
      nonPointees.map((m) => ({ sens: m.sens as Sens, montant: n(m.montant) })),
      lignesOuvertes.map((l) => ({ sens: l.sens as Sens, montant: n(l.montant) })),
    );
    const ouverture = n(premier?.ecartOuverture ?? 0n);
    return {
      ...e, ecartOuverture: ouverture, ecart: e.ecart - ouverture,
      enTransit: nonPointees.map((m) => ({ id: m.id, date: versISO(m.date), sens: m.sens, montant: n(m.montant), categorie: m.categorie, piece: m.pieceRef, ancien: versISO(m.date) < addJours(au, -PARAMS_RAPPROCHEMENT_DEFAUT.joursAvant) })),
    };
  }

  async detail(c: Contexte, id: string) {
    const r = await this.prisma.releveBancaire.findFirstOrThrow({
      where: { id, agenceId: c.agenceId },
      include: { compte: true, lignes: { orderBy: [{ date: 'asc' }, { numero: 'asc' }], include: { ecritures: { orderBy: { date: 'asc' } } } } },
    });
    const nat = nature(r.compte.nature);
    const libres = await this.prisma.mouvementTresorerie.findMany({
      where: { compteId: r.compteId, rapproche: false, ligneReleveId: null, date: { lte: depuisISO(addJours(versISO(r.au), PARAMS_RAPPROCHEMENT_DEFAUT.joursApres)) } },
      orderBy: { date: 'desc' }, take: 200,
    });
    return {
      id: r.id, compte: { id: r.compteId, nature: nat, libelle: r.compte.libelle }, du: versISO(r.du), au: versISO(r.au),
      soldeDebut: n(r.soldeDebut), soldeFin: n(r.soldeFin), fichierDocumentId: r.fichierDocumentId,
      lignes: r.lignes.map((l) => ({
        id: l.id, date: versISO(l.date), libelle: l.libelle, reference: l.reference, sens: l.sens, montant: n(l.montant), statut: l.statut, motif: l.motif,
        ecritures: l.ecritures.map((e) => ({ id: e.id, date: versISO(e.date), categorie: e.categorie, piece: e.pieceRef, montant: n(e.montant) })),
        suggestion: l.statut === 'NON_RAPPROCHEE' ? suggererLigne({ sens: l.sens as Sens, libelle: l.libelle, montant: n(l.montant) }, nat) : undefined,
      })),
      ecrituresLibres: libres.map((e) => ({ id: e.id, date: versISO(e.date), sens: e.sens, categorie: e.categorie, piece: e.pieceRef, montant: n(e.montant) })),
      etat: await this.etat(r.compteId, r),
    };
  }

  private async ligne(c: Contexte, id: string) {
    const l = await this.prisma.ligneReleve.findFirst({ where: { id, releve: { agenceId: c.agenceId } }, include: { releve: { include: { compte: true } }, ecritures: true } });
    if (!l) throw new ErreurMetier('Ligne introuvable', 404);
    return l;
  }

  /** Pointage manuel : les écritures choisies doivent totaliser exactement la ligne. */
  async pointer(c: Contexte, id: string, body: unknown) {
    const { ecritureIds } = z.object({ ecritureIds: z.array(z.string().uuid()).min(1).max(50) }).parse(body);
    const l = await this.ligne(c, id);
    const es = await this.prisma.mouvementTresorerie.findMany({ where: { id: { in: ecritureIds }, compteId: l.releve.compteId } });
    if (es.length !== new Set(ecritureIds).size) throw new ErreurMetier('Écriture introuvable sur ce compte', 422);
    if (es.some((e) => e.sens !== l.sens)) throw new ErreurMetier('Sens différent', 422, 'Une entrée en banque se rapproche d’entrées du cabinet, une sortie de sorties.');
    if (es.some((e) => e.ligneReleveId && e.ligneReleveId !== l.id)) throw new ErreurMetier('Écriture déjà pointée sur une autre ligne', 409);
    const total = es.reduce((s, e) => s + n(e.montant), 0);
    if (total !== n(l.montant)) throw new ErreurMetier('Montants différents', 422, `Total des écritures ${(total / 1000).toFixed(3)} DT, ligne ${(n(l.montant) / 1000).toFixed(3)} DT.`);
    await this.prisma.mouvementTresorerie.updateMany({ where: { ligneReleveId: l.id, id: { notIn: ecritureIds } }, data: { ligneReleveId: null, rapproche: false } });
    await this.prisma.mouvementTresorerie.updateMany({ where: { id: { in: ecritureIds } }, data: { ligneReleveId: l.id, rapproche: true } });
    await this.prisma.ligneReleve.update({ where: { id: l.id }, data: { statut: 'RAPPROCHEE', motif: 'Pointage manuel', traitePar: c.utilisateurId, traiteLe: new Date() } });
    await this.confirmerValeurs(l.id);
    return this.detail(c, l.releveId);
  }

  async confirmer(c: Contexte, id: string) {
    const l = await this.ligne(c, id);
    if (l.statut !== 'A_CONFIRMER') throw new ErreurMetier('Rien à confirmer sur cette ligne', 409);
    await this.prisma.mouvementTresorerie.updateMany({ where: { ligneReleveId: l.id }, data: { rapproche: true } });
    await this.prisma.ligneReleve.update({ where: { id: l.id }, data: { statut: 'RAPPROCHEE', traitePar: c.utilisateurId, traiteLe: new Date() } });
    await this.confirmerValeurs(l.id);
    return this.detail(c, l.releveId);
  }

  /** Annule un rapprochement (proposé ou validé) : les écritures redeviennent libres. */
  async depointer(c: Contexte, id: string) {
    const l = await this.ligne(c, id);
    await this.prisma.mouvementTresorerie.updateMany({ where: { ligneReleveId: l.id }, data: { ligneReleveId: null, rapproche: false } });
    await this.prisma.ligneReleve.update({ where: { id: l.id }, data: { statut: 'NON_RAPPROCHEE', motif: null, traitePar: c.utilisateurId, traiteLe: new Date() } });
    return this.detail(c, l.releveId);
  }

  /** Enregistre l'écriture manquante (frais bancaires, charge, produit) à partir de la ligne, et la pointe. */
  async creerEcriture(c: Contexte, id: string, body: unknown) {
    const { categorie } = z.object({ categorie: z.enum(CATEGORIES_PROPRE) }).parse(body);
    const l = await this.ligne(c, id);
    if (l.statut === 'RAPPROCHEE') throw new ErreurMetier('Ligne déjà rapprochée', 409);
    const nat = nature(l.releve.compte.nature);
    if (nat === 'TIERS' && categorie !== 'FRAIS_BANCAIRES') {
      throw new ErreurMetier('Catégorie interdite sur le compte tiers', 422, 'Seuls les frais bancaires s’enregistrent depuis le relevé du compte tiers. Une prime reçue s’enregistre sur la quittance.');
    }
    const ok = l.sens === 'DEBIT' ? categorie !== 'AUTRE_PRODUIT' && categorie !== 'COMMISSION_NETTE' : ['AUTRE_PRODUIT', 'COMMISSION_NETTE'].includes(categorie);
    if (!ok) throw new ErreurMetier('Catégorie incohérente avec le sens de la ligne', 422);
    await this.prisma.mouvementTresorerie.create({
      data: { compteId: l.releve.compteId, date: l.date, sens: l.sens, montant: l.montant, categorie, pieceRef: `Relevé : ${l.libelle}`.slice(0, 120), ligneReleveId: l.id, rapproche: true },
    });
    await this.prisma.ligneReleve.update({ where: { id: l.id }, data: { statut: 'RAPPROCHEE', motif: 'Écriture créée depuis le relevé', traitePar: c.utilisateurId, traiteLe: new Date() } });
    return this.detail(c, l.releveId);
  }

  // --- Comptabilité ------------------------------------------------------------------

  private async rasDuMois(agenceId: string, debut: string, fin: string) {
    const r = await this.prisma.commission.aggregate({
      where: { bordereau: { agenceId, commissionsPercuesLe: { gte: depuisISO(debut), lte: depuisISO(fin) } } },
      _sum: { ras: true },
    });
    return n(r._sum.ras ?? 0n);
  }

  async journal(c: Contexte, mois: string) {
    const { debut, fin } = bornesMoisISO(mois);
    const ms = await this.prisma.mouvementTresorerie.findMany({ where: { compte: { agenceId: c.agenceId }, date: { gte: depuisISO(debut), lte: depuisISO(fin) } }, include: { compte: true } });
    const { plan, version } = await this.parametres.planComptable(fin);
    const r = ecrituresDuMois(
      ms.map((m) => ({ id: m.id, date: versISO(m.date), nature: nature(m.compte.nature), sens: m.sens as Sens, montant: n(m.montant), categorie: m.categorie, piece: m.pieceRef ?? undefined })),
      await this.rasDuMois(c.agenceId, debut, fin), fin, plan,
    );
    const cloture = await this.prisma.periodeCloturee.findFirst({ where: { agenceId: c.agenceId, mois } });
    return { ...r, plan, versionPlan: version, mois, cloture: cloture ? { le: cloture.clotureLe, synthese: cloture.synthese } : null };
  }

  async resume(c: Contexte, mois: string) {
    const j = await this.journal(c, mois);
    const balance = new Map<string, { debit: number; credit: number }>();
    for (const l of j.lignes) {
      const b = balance.get(l.compte) ?? { debit: 0, credit: 0 };
      b.debit += l.debit; b.credit += l.credit;
      balance.set(l.compte, b);
    }
    return {
      mois, cloture: j.cloture, totalDebit: j.totalDebit, totalCredit: j.totalCredit, nbEcritures: j.lignes.length / 2, enAttente: j.enAttente, versionPlan: j.versionPlan,
      balance: [...balance.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([compte, b]) => ({ compte, intitule: j.plan.libelles[compte] ?? '', ...b, solde: b.debit - b.credit })),
      controles: await this.controlesCloture(c, mois),
    };
  }

  /** Conditions pour clôturer un mois, compte par compte. */
  async controlesCloture(c: Contexte, mois: string) {
    const { debut, fin } = bornesMoisISO(mois);
    const comptes = await this.prisma.compteTresorerie.findMany({ where: { agenceId: c.agenceId } });
    const res = [];
    for (const k of comptes) {
      const mouvements = await this.prisma.mouvementTresorerie.count({ where: { compteId: k.id, date: { gte: depuisISO(debut), lte: depuisISO(fin) } } });
      const releve = await this.prisma.releveBancaire.findFirst({ where: { compteId: k.id, au: { gte: depuisISO(fin) }, du: { lte: depuisISO(fin) } } })
        ?? await this.prisma.releveBancaire.findFirst({ where: { compteId: k.id, au: { gte: depuisISO(fin) } }, orderBy: { au: 'asc' } });
      const problemes: string[] = [];
      let etat: Awaited<ReturnType<BanqueService['etat']>> | undefined;
      if (!releve) {
        if (mouvements) problemes.push(`Aucun relevé importé jusqu’au ${fin}`);
      } else {
        const ouvertes = await this.prisma.ligneReleve.count({ where: { releve: { compteId: k.id }, date: { lte: depuisISO(fin) }, statut: { not: 'RAPPROCHEE' } } });
        if (ouvertes) problemes.push(`${ouvertes} ligne${ouvertes > 1 ? 's' : ''} de relevé à traiter`);
        etat = await this.etat(k.id, releve);
        if (etat.ecart !== 0) problemes.push(`Écart de rapprochement de ${(etat.ecart / 1000).toFixed(3)} DT`);
      }
      res.push({ compteId: k.id, compte: nature(k.nature), libelle: k.libelle, mouvements, releveId: releve?.id ?? null, ecart: etat?.ecart ?? null, problemes });
    }
    return res;
  }

  async cloturer(c: Contexte, body: unknown) {
    const { mois } = z.object({ mois: zMois }).parse(body);
    const { fin } = bornesMoisISO(mois);
    if (fin >= aujourdhuiTunis()) throw new ErreurMetier('Mois non terminé', 422, 'Un mois se clôture une fois écoulé.');
    if (await this.prisma.periodeCloturee.findFirst({ where: { agenceId: c.agenceId, mois } })) throw new ErreurMetier('Mois déjà clôturé', 409);
    const controles = await this.controlesCloture(c, mois);
    const bloquants = controles.filter((x) => x.problemes.length);
    if (bloquants.length) throw new ErreurMetier('Clôture impossible', 422, bloquants.map((b) => `${b.libelle} : ${b.problemes.join(', ')}`).join(' · '));
    const j = await this.journal(c, mois);
    if (j.totalDebit !== j.totalCredit) throw new ErreurMetier('Journal déséquilibré', 500);
    const csv = journalCSV(j.lignes, j.plan);
    return this.prisma.$transaction(async (tx) => {
      const doc = await stockerDocument(tx, { agenceId: c.agenceId, categorie: 'EXPORT_COMPTABLE', prefixe: `journal-${mois}`, extension: 'csv', mime: 'text/csv; charset=utf-8', contenu: csv });
      return tx.periodeCloturee.create({ data: { agenceId: c.agenceId, mois, cloturePar: c.utilisateurId, exportDocumentId: doc.id, synthese: { controles, totalDebit: j.totalDebit, totalCredit: j.totalCredit, versionPlan: j.versionPlan } as any } });
    });
  }

  async clotures(c: Contexte) {
    return this.prisma.periodeCloturee.findMany({ where: { agenceId: c.agenceId }, orderBy: { mois: 'desc' }, select: { id: true, mois: true, clotureLe: true, exportDocumentId: true } });
  }
}

@Controller('banque')
export class BanqueController {
  constructor(private readonly s: BanqueService) {}
  @Get('comptes') comptes(@Ctx() c: Contexte) { return this.s.comptes(c); }
  @Get('releves') lister(@Ctx() c: Contexte) { return this.s.lister(c); }
  @Post('releves') importer(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.importer(c, b); }
  @Get('releves/:id') detail(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { return this.s.detail(c, id); }
  @Post('releves/:id/rapprochement') async auto(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { await this.s.rapprocherAuto(c, id); return this.s.detail(c, id); }
  @Post('lignes/:id/pointage') pointer(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.pointer(c, id, b); }
  @Post('lignes/:id/confirmation') confirmer(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { return this.s.confirmer(c, id); }
  @Post('lignes/:id/depointage') depointer(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) { return this.s.depointer(c, id); }
  @Post('lignes/:id/ecriture') ecriture(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.creerEcriture(c, id, b); }
}

@Controller('comptabilite')
export class ComptabiliteController {
  constructor(private readonly s: BanqueService) {}
  @Get() resume(@Ctx() c: Contexte, @Query('mois') mois: string) { return this.s.resume(c, zMois.parse(mois)); }
  @Get('journal.csv') @Header('Content-Type', 'text/csv; charset=utf-8')
  async csv(@Ctx() c: Contexte, @Query('mois') mois: string) {
    const j = await this.s.journal(c, zMois.parse(mois));
    return journalCSV(j.lignes, j.plan);
  }
  @Get('clotures') clotures(@Ctx() c: Contexte) { return this.s.clotures(c); }
  @Post('clotures') @Roles('AGENT_TITULAIRE') cloturer(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.cloturer(c, b); }
}

@Module({ controllers: [BanqueController, ComptabiliteController], providers: [BanqueService], exports: [BanqueService] })
export class BanqueModule {}
