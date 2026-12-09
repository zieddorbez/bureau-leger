import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { addJours, balanceAgee, formatDateFR, formatTND, prioriser, type ActionCandidate } from '@bureau/core';
import { PrismaService } from '../commun/prisma.service';
import { Ctx, type Contexte } from '../commun/contexte';
import { aujourdhuiTunis, depuisISO, versISO } from '../commun/dates';
import { Art11Module } from '../art11/art11.module';
import { Art11Service } from '../art11/art11.service';
import { libelleClient, statutKyc } from '../clients/clients';
import { TresorerieModule, TresorerieService } from '../tresorerie/tresorerie';
import { SinistresModule, SinistresService } from '../sinistres/sinistres';
import { ReclamationsModule, ReclamationsService } from '../reclamations/reclamations';
import { MessagesModule, MessagesService } from '../messages/messages';

interface Envoi { clientId: string; objetType: 'POLICE' | 'VEHICULE' | 'VALEUR' | 'SINISTRE'; objetId: string }
interface Carte extends ActionCandidate { titre: string; detail: string; lien: string; boutons: { code: string; libelle: string; envoi?: Envoi }[]; dernierMessage?: { le: string; canal: string; statut: string } }

/**
 * Tableau de bord matinal « Action du Jour » : seules les décisions humaines remontent,
 * triées par poids réglementaire, urgence et montant (core/alertes.prioriser).
 */
@Injectable()
export class ActionDuJourService {
  constructor(private readonly prisma: PrismaService, private readonly art11: Art11Service, private readonly tresorerie: TresorerieService, private readonly sinistres: SinistresService, private readonly reclamations: ReclamationsService, private readonly messages: MessagesService) {}

  async construire(c: Contexte, aujourdhui: string, limite = 10) {
    const cartes: Carte[] = [];
    const dossiers = await this.art11.lister(c.agenceId, aujourdhui);
    for (const x of dossiers) {
      const base = { montant: x.resteDu, lien: `/art11/${x.id}` };
      if (x.etat === 'MISE_EN_DEMEURE_ENVOYEE' && x.joursAvantSuspension !== null && x.joursAvantSuspension <= 7) {
        cartes.push({ ...base, id: `s-${x.id}`, type: 'ART11_SUSPENSION_IMMINENTE', echeance: x.dateFinDelaiSuspension!,
          titre: x.joursAvantSuspension <= 1 ? `Suspension demain : ${x.client.libelle}` : `Suspension dans ${x.joursAvantSuspension} jours : ${x.client.libelle}`,
          detail: `Police ${x.police.numero} · reste dû ${formatTND(x.resteDu)} · LRAR du ${formatDateFR(x.lrar!.dateEnvoi)}`,
          boutons: [{ code: 'DOSSIER', libelle: 'Encaisser ou relancer' }] });
      } else if (x.etat === 'IMPAYE_CONSTATE') {
        cartes.push({ ...base, id: `l-${x.id}`, type: 'ART11_LRAR_A_ENVOYER', echeance: aujourdhui,
          titre: `Mise en demeure à envoyer : ${x.client.libelle}`,
          detail: `Police ${x.police.numero} · échéance ${formatDateFR(x.dateEcheance)} · ${formatTND(x.resteDu)}`,
          boutons: [{ code: 'LRAR', libelle: 'Générer la LRAR' }] });
      } else if (x.etat === 'RESILIABLE') {
        cartes.push({ ...base, id: `r-${x.id}`, type: 'ART11_DECISION', echeance: aujourdhui,
          titre: `Décision requise : résilier ou recouvrer · ${x.client.libelle}`,
          detail: `Garantie suspendue depuis le ${formatDateFR(x.dateEffetSuspension!)} · ${formatTND(x.resteDu)}`,
          boutons: [{ code: 'DOSSIER', libelle: 'Ouvrir le dossier' }] });
      }
    }

    const dans30 = depuisISO(addJours(aujourdhui, 30));
    const polices = await this.prisma.police.findMany({
      where: { agenceId: c.agenceId, statut: 'EN_VIGUEUR', dateEcheance: { gte: depuisISO(aujourdhui), lte: dans30 } },
      include: { client: true },
    });
    for (const p of polices) {
      cartes.push({ id: `p-${p.id}`, type: 'RENOUVELLEMENT', echeance: versISO(p.dateEcheance), lien: `/clients/${p.clientId}`,
        titre: `Renouvellement : ${libelleClient(p.client)}`, detail: `Police ${p.numero} (${p.branche}) · échéance ${formatDateFR(versISO(p.dateEcheance))}`,
        boutons: [{ code: 'DOSSIER', libelle: 'Préparer' }, { code: 'MESSAGE', libelle: 'Prévenir le client', envoi: { clientId: p.clientId, objetType: 'POLICE', objetId: p.id } }] });
    }
    const vt = await this.prisma.vehicule.findMany({
      where: { police: { agenceId: c.agenceId, statut: 'EN_VIGUEUR' }, validiteVisiteTechnique: { gte: depuisISO(aujourdhui), lte: dans30 } },
      include: { police: { include: { client: true } } },
    });
    for (const v of vt) {
      cartes.push({ id: `v-${v.id}`, type: 'VISITE_TECHNIQUE', echeance: versISO(v.validiteVisiteTechnique!), lien: `/clients/${v.police.clientId}`,
        titre: `Visite technique : ${v.immatriculation}`, detail: `${libelleClient(v.police.client)} · fin de validité ${formatDateFR(versISO(v.validiteVisiteTechnique!))}`,
        boutons: [{ code: 'MESSAGE', libelle: 'Prévenir le client', envoi: { clientId: v.police.clientId, objetType: 'VEHICULE', objetId: v.id } }, { code: 'DOSSIER', libelle: 'Ouvrir' }] });
    }
    const clients = await this.prisma.client.findMany({ where: { agenceId: c.agenceId, supprimeLe: null, polices: { some: { statut: 'EN_VIGUEUR' } } }, include: { piecesKyc: true } });
    for (const cl of clients) {
      const k = statutKyc(cl, depuisISO(aujourdhui));
      if (!k.complet) {
        cartes.push({ id: `k-${cl.id}`, type: k.expirees.length ? 'KYC_EXPIRE' : 'KYC_INCOMPLET', echeance: aujourdhui, lien: `/clients/${cl.id}`,
          titre: `KYC ${k.expirees.length ? 'expiré' : 'incomplet'} : ${libelleClient(cl)}`, detail: [...k.manquantes.map((m) => `manque ${m}`), ...k.expirees].join(' · '),
          boutons: [{ code: 'DOSSIER', libelle: 'Compléter' }] });
      }
    }

    // Trésorerie : reversements dus sous 5 jours (ou en retard) et effets rejetés non régularisés.
    for (const a of await this.tresorerie.aReverser(c.agenceId, aujourdhui)) {
      if (a.joursRestants > 5) continue;
      cartes.push({ id: `ra-${a.compagnieId}`, type: 'REVERSEMENT_COMPAGNIE', echeance: a.dateLimite, montant: a.brut, lien: '/tresorerie',
        titre: a.joursRestants < 0 ? `Reversement en retard : ${a.compagnie}` : `Reversement à préparer : ${a.compagnie}`,
        detail: `${a.nbEncaissements} encaissement${a.nbEncaissements > 1 ? 's' : ''} depuis le ${formatDateFR(a.plusAncien)} · limite ${formatDateFR(a.dateLimite)}`,
        boutons: [{ code: 'REVERSER', libelle: 'Préparer l’état' }] });
    }
    for (const r of await this.prisma.reversement.findMany({ where: { agenceId: c.agenceId, statut: 'A_REVERSER', dateLimite: { lte: depuisISO(addJours(aujourdhui, 5)) } }, include: { compagnie: true } })) {
      cartes.push({ id: `rv-${r.id}`, type: 'REVERSEMENT_COMPAGNIE', echeance: versISO(r.dateLimite), montant: Number(r.montantDu), lien: '/tresorerie',
        titre: `Virement à effectuer : ${r.compagnie.nom}`, detail: `État prêt · limite ${formatDateFR(versISO(r.dateLimite))} · ${formatTND(Number(r.montantDu))}`,
        boutons: [{ code: 'PAYER', libelle: 'Enregistrer le virement' }] });
    }
    for (const v of await this.tresorerie.listerValeurs(c.agenceId, aujourdhui)) {
      if (v.statut !== 'REJETE' || v.resteDuQuittance <= 0) continue;
      cartes.push({ id: `ej-${v.id}`, type: 'EFFET_REJETE', echeance: aujourdhui, montant: Number(v.montant), lien: v.clientId ? `/clients/${v.clientId}` : '/tresorerie',
        titre: `${v.type === 'CHEQUE' ? 'Chèque' : 'Traite'} rejeté : ${v.client}`, detail: `N° ${v.numero} (${v.banque}) · ${v.motifRejet ?? ''} · quittance ${v.quittance ?? ''} de nouveau due`,
        boutons: v.clientId ? [{ code: 'MESSAGE', libelle: 'Relancer le client', envoi: { clientId: v.clientId, objetType: 'VALEUR', objetId: v.id } }, { code: 'DOSSIER', libelle: 'Ouvrir' }] : [{ code: 'DOSSIER', libelle: 'Relancer le client' }] });
    }

    // Réclamations clients : délais du registre (accusé puis réponse motivée).
    for (const r of await this.reclamations.lister(c, { ouvertes: true }, aujourdhui)) {
      if (!r.echeance || r.joursRestants! > 5) continue;
      const accuse = r.statut === 'OUVERTE';
      cartes.push({ id: `rc-${r.id}`, type: 'RECLAMATION_DELAI', echeance: r.echeance, lien: `/reclamations/${r.id}`,
        titre: `${r.enRetard ? 'En retard · ' : ''}${accuse ? 'Accusé de réception' : 'Réponse motivée'} à envoyer : ${r.client}`,
        detail: `${r.numeroRegistre} · ${r.objet.slice(0, 80)} · limite ${formatDateFR(r.echeance)}`,
        boutons: [{ code: 'DOSSIER', libelle: accuse ? 'Envoyer l’accusé' : 'Répondre' }] });
    }
    // Sinistres immobiles au-delà du délai de leur étape.
    for (const s of await this.sinistres.lister(c, { ouverts: true }, aujourdhui)) {
      if (!s.relance?.due) continue;
      const pieces = s.etape === 'DECLARATION' && s.piecesManquantes > 0;
      cartes.push({ id: `si-${s.id}`, type: 'SINISTRE_DELAI_DEPASSE', echeance: aujourdhui, montant: Number(s.montantEstime ?? 0), lien: `/sinistres/${s.id}`,
        titre: pieces ? `Pièces sinistre à réclamer : ${s.client.libelle}` : `Sinistre à relancer : ${s.client.libelle}`,
        detail: `${s.police.compagnie} · police ${s.police.numero} · ${pieces ? `${s.piecesManquantes} pièce${s.piecesManquantes > 1 ? 's' : ''} manquante${s.piecesManquantes > 1 ? 's' : ''}` : `étape ${s.etape.toLowerCase().replace(/_/g, ' ')}`} depuis ${s.relance.joursOuvrables} j ouvrables`,
        boutons: pieces ? [{ code: 'MESSAGE', libelle: 'Envoyer le lien au client', envoi: { clientId: s.client.id, objetType: 'SINISTRE', objetId: s.id } }, { code: 'DOSSIER', libelle: 'Ouvrir' }] : [{ code: 'DOSSIER', libelle: 'Relancer' }] });
    }

    // Écarts de bordereau défavorables encore ouverts : un courrier de réclamation en un clic.
    const bordereaux = await this.prisma.bordereau.findMany({
      where: { agenceId: c.agenceId, ecarts: { some: { statut: 'OUVERT', impact: { lt: 0 } } } },
      include: { compagnie: true, ecarts: { where: { statut: 'OUVERT', impact: { lt: 0 } } } },
    });
    for (const b of bordereaux) {
      const manque = b.ecarts.reduce((s, e) => s + Number(e.impact), 0);
      cartes.push({ id: `b-${b.id}`, type: 'ECART_BORDEREAU', echeance: aujourdhui, montant: -manque, lien: `/bordereaux/${b.id}`,
        titre: `Écarts bordereau ${b.compagnie.nom} ${b.periode} : ${formatTND(manque)}`,
        detail: `${b.ecarts.length} écart${b.ecarts.length > 1 ? 's' : ''} défavorable${b.ecarts.length > 1 ? 's' : ''} à réclamer`,
        boutons: [{ code: 'RECLAMER', libelle: 'Réclamer' }] });
    }
    const certifs = await this.prisma.certificatRAS.findMany({ where: { agenceId: c.agenceId, conforme: false } });
    for (const x of certifs) {
      cartes.push({ id: `c-${x.id}`, type: 'ECART_BORDEREAU', echeance: aujourdhui, montant: Math.abs(Number(x.ecart ?? 0n)), lien: '/commissions',
        titre: `Certificat de RAS ${x.periode} non conforme`, detail: `Écart de ${formatTND(Number(x.ecart ?? 0n))} avec la retenue calculée`,
        boutons: [{ code: 'DOSSIER', libelle: 'Vérifier' }] });
    }

    // Banque : lignes de relevé à traiter, puis clôture du mois écoulé (rappel interne, échéance indicative le 15).
    const releves = await this.prisma.releveBancaire.findMany({
      where: { agenceId: c.agenceId, lignes: { some: { statut: { not: 'RAPPROCHEE' } } } },
      include: { compte: true, lignes: { where: { statut: { not: 'RAPPROCHEE' } }, select: { montant: true, date: true } } },
    });
    for (const r of releves) {
      const n = r.lignes.length;
      cartes.push({ id: `bq-${r.id}`, type: 'BANQUE_A_TRAITER', echeance: aujourdhui, montant: r.lignes.reduce((s, l) => s + Number(l.montant), 0), lien: `/banque/${r.id}`,
        titre: `Relevé bancaire : ${n} ligne${n > 1 ? 's' : ''} à rapprocher`, detail: `${r.compte.libelle} · relevé du ${formatDateFR(versISO(r.du))} au ${formatDateFR(versISO(r.au))}`,
        boutons: [{ code: 'DOSSIER', libelle: 'Rapprocher' }] });
    }
    const moisEcoule = addJours(`${aujourdhui.slice(0, 7)}-01`, -1).slice(0, 7);
    const aDesEcritures = await this.prisma.mouvementTresorerie.count({ where: { compte: { agenceId: c.agenceId }, date: { gte: depuisISO(`${moisEcoule}-01`), lt: depuisISO(`${aujourdhui.slice(0, 7)}-01`) } } });
    if (aDesEcritures && !(await this.prisma.periodeCloturee.findFirst({ where: { agenceId: c.agenceId, mois: moisEcoule } }))) {
      cartes.push({ id: `cl-${moisEcoule}`, type: 'BANQUE_A_TRAITER', echeance: `${aujourdhui.slice(0, 7)}-15`, lien: `/comptabilite?mois=${moisEcoule}`,
        titre: `Clôturer le mois ${moisEcoule.slice(5, 7)}/${moisEcoule.slice(0, 4)}`, detail: 'Rapprocher les relevés, puis transmettre le journal à l’expert-comptable',
        boutons: [{ code: 'DOSSIER', libelle: 'Voir la clôture' }] });
    }

    const top = prioriser(cartes, aujourdhui, limite) as (Carte & { score: number })[];
    // Dernier SMS / WhatsApp envoyé pour l'objet de la carte : évite de relancer deux fois le même client.
    const derniers = await this.messages.derniersParObjet(c.agenceId, top.flatMap((t) => t.boutons.map((b) => b.envoi?.objetId).filter(Boolean) as string[]));
    for (const t of top) {
      const m = t.boutons.map((b) => b.envoi && derniers.get(b.envoi.objetId)).find(Boolean);
      if (m) t.dernierMessage = { le: m.creeLe.toISOString(), canal: m.canal, statut: m.statut };
    }
    return { date: aujourdhui, actions: top, totalCandidates: cartes.length, indicateurs: await this.indicateurs(c, aujourdhui) };
  }

  async indicateurs(c: Contexte, aujourdhui: string) {
    const tiers = await this.prisma.mouvementTresorerie.groupBy({
      by: ['sens'], where: { compte: { agenceId: c.agenceId, nature: 'TIERS_PRIMES_COMPAGNIE' } }, _sum: { montant: true },
    });
    const sum = (s: string) => Number(tiers.find((t) => t.sens === s)?._sum.montant ?? 0n);
    const impayees = await this.prisma.quittance.findMany({
      where: { agenceId: c.agenceId, statut: { in: ['EMISE', 'PARTIELLEMENT_PAYEE', 'IMPAYEE'] }, dateEcheance: { lte: depuisISO(aujourdhui) } },
      include: { police: true },
    });
    const balance = balanceAgee(impayees.map((q) => ({ clientId: q.police.clientId, branche: q.police.branche, dateEcheance: versISO(q.dateEcheance), reste: Number(q.primeTTC - q.montantEncaisse) })), aujourdhui);
    const debutMois = depuisISO(`${aujourdhui.slice(0, 7)}-01`);
    const com = await this.prisma.commission.aggregate({ where: { quittance: { agenceId: c.agenceId, periodeDu: { gte: debutMois, lte: depuisISO(aujourdhui) } } }, _sum: { brute: true, ras: true, nette: true } });
    const art11Actifs = await this.prisma.dossierArt11.count({ where: { quittance: { agenceId: c.agenceId }, etat: { in: ['MISE_EN_DEMEURE_ENVOYEE', 'GARANTIE_SUSPENDUE', 'RESILIABLE', 'IMPAYE_CONSTATE'] } } });
    const valeurs = await this.tresorerie.listerValeurs(c.agenceId, aujourdhui);
    const aRemettre = valeurs.filter((v) => v.aRemettre);
    return {
      valeursARemettre: { nb: aRemettre.length, montant: aRemettre.reduce((s, v) => s + Number(v.montant), 0) },
      compteTiersAReverser: sum('CREDIT') - sum('DEBIT'),
      balanceAgee: balance,
      commissionsMois: { brute: Number(com._sum.brute ?? 0n), ras: Number(com._sum.ras ?? 0n), nette: Number(com._sum.nette ?? 0n) },
      dossiersArt11Actifs: art11Actifs,
    };
  }
}

@Controller('me')
export class ActionDuJourController {
  constructor(private readonly s: ActionDuJourService) {}
  @Get('action-du-jour') get(@Ctx() c: Contexte, @Query('date') date?: string, @Query('limite') limite?: string) {
    // 10 actions par défaut (objectif < 30 min) ; « voir tout » jusqu'à 50.
    return this.s.construire(c, date ?? aujourdhuiTunis(), limite ? Math.min(50, Math.max(1, Number(limite) || 10)) : 10);
  }
}

@Module({ imports: [Art11Module, TresorerieModule, SinistresModule, ReclamationsModule, MessagesModule], controllers: [ActionDuJourController], providers: [ActionDuJourService] })
export class ActionDuJourModule {}
