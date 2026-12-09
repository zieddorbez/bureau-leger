import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import {
  transitionArt11, joursAvantSuspension, formatTND, formatDateFR,
  type Adresse, type Branche, type DossierArt11 as DossierCore, type Effet, type EvenementArt11,
} from '@bureau/core';
import { PrismaService, PrismaSysteme } from '../commun/prisma.service';
import { ParametresService } from '../commun/parametres.service';
import { depuisISO, versISO } from '../commun/dates';
import { ErreurMetier } from '../commun/erreurs.filter';
import { libelleClient } from '../clients/clients';
import { lettreMiseEnDemeure } from './lettre';

const inclure = { quittance: { include: { police: { include: { client: true, compagnie: true } } } } } satisfies Prisma.DossierArt11Include;
type DossierDb = Prisma.DossierArt11GetPayload<{ include: typeof inclure }>;

const d = (x: Date | null | undefined) => (x ? versISO(x) : undefined);

@Injectable()
export class Art11Service {
  constructor(private readonly prisma: PrismaService, private readonly parametres: ParametresService, private readonly sys: PrismaSysteme) {}

  /** Projection base → modèle pur de l'automate. */
  private versCore(x: DossierDb): DossierCore {
    const q = x.quittance;
    return {
      quittanceId: q.id,
      branche: q.police.branche as Branche,
      dateEcheance: versISO(q.dateEcheance),
      montantDu: Number(q.primeTTC),
      montantPaye: Number(q.montantEncaisse),
      etat: x.etat,
      dernierDomicileConnu: q.police.client.adresse as unknown as Adresse,
      dateFinDelaiSuspension: d(x.dateFinDelaiSuspension),
      dateEffetSuspension: d(x.dateEffetSuspension),
      dateResiliablePartir: d(x.dateResiliablePartir),
      lrar: x.lrarDateEnvoi ? {
        numeroEnvoi: x.lrarNumeroEnvoi!, dateEnvoi: versISO(x.lrarDateEnvoi), adresse: x.lrarAdresseSnapshot as unknown as Adresse,
        langue: x.lrarLangue ?? 'FR', documentId: x.lrarDocumentId!, dateAccuseReception: d(x.lrarDateAR),
      } : undefined,
    };
  }

  async charger(agenceId: string, id: string): Promise<DossierDb> {
    return this.prisma.dossierArt11.findFirstOrThrow({ where: { id, quittance: { agenceId } }, include: inclure });
  }

  /**
   * Applique un événement : calcule la transition (règle pure), persiste l'état, ajoute
   * l'événement au journal append-only, puis exécute les effets (statut police, alertes).
   */
  async appliquer(agenceId: string, id: string, ev: EvenementArt11, auteurId: string | null, tx: Prisma.TransactionClient = this.prisma) {
    const x = await tx.dossierArt11.findFirstOrThrow({ where: { id, quittance: { agenceId } }, include: inclure });
    const cal = await this.parametres.calendrier();
    const dateRef = ev.type === 'TICK' ? ev.aujourdhui : ev.type === 'LRAR_ENVOYEE' ? ev.lrar.dateEnvoi : ev.date;
    const { params, version } = await this.parametres.art11(dateRef);
    const avant = this.versCore(x);
    const { dossier: apres, effets } = transitionArt11(avant, ev, cal, params);

    if (apres.etat === avant.etat && effets.length === 0 && ev.type === 'TICK') return { dossier: x, effets };

    await tx.dossierArt11.update({
      where: { id },
      data: {
        etat: apres.etat,
        parametresVersion: version,
        dateConstatImpaye: apres.etat === 'IMPAYE_CONSTATE' && !x.dateConstatImpaye ? depuisISO(dateRef) : undefined,
        lrarNumeroEnvoi: apres.lrar?.numeroEnvoi ?? null,
        lrarDateEnvoi: apres.lrar ? depuisISO(apres.lrar.dateEnvoi) : null,
        lrarAdresseSnapshot: (apres.lrar?.adresse ?? x.lrarAdresseSnapshot ?? Prisma.JsonNull) as any,
        lrarLangue: apres.lrar?.langue ?? x.lrarLangue,
        lrarDocumentId: apres.lrar?.documentId ?? x.lrarDocumentId,
        lrarDateAR: apres.lrar?.dateAccuseReception ? depuisISO(apres.lrar.dateAccuseReception) : null,
        dateFinDelaiSuspension: apres.dateFinDelaiSuspension ? depuisISO(apres.dateFinDelaiSuspension) : null,
        dateEffetSuspension: apres.dateEffetSuspension ? depuisISO(apres.dateEffetSuspension) : null,
        dateResiliablePartir: apres.dateResiliablePartir ? depuisISO(apres.dateResiliablePartir) : null,
      },
    });
    await tx.evenementArt11.create({
      data: { dossierId: id, type: ev.type, payload: ev as any, etatAvant: avant.etat, etatApres: apres.etat, auteurId },
    });
    await this.executerEffets(tx, x, effets, dateRef);
    // Après une résiliation, la police est close même sans effet « bloquer ».
    if (apres.etat === 'RESILIE') await tx.police.update({ where: { id: x.quittance.policeId }, data: { statut: 'RESILIEE' } });
    return { dossier: await tx.dossierArt11.findUniqueOrThrow({ where: { id } }), effets };
  }

  private async executerEffets(tx: Prisma.TransactionClient, x: DossierDb, effets: Effet[], date: string) {
    const police = x.quittance.police;
    for (const e of effets) {
      switch (e.type) {
        case 'BLOQUER_ATTESTATIONS':
          await tx.police.update({ where: { id: police.id }, data: { statut: 'SUSPENDUE_ART11' } });
          break;
        case 'DEBLOQUER_ATTESTATIONS':
          await tx.police.update({ where: { id: police.id }, data: { statut: 'EN_VIGUEUR' } });
          break;
        case 'GENERER_LRAR':
        case 'ALERTE':
        case 'NOTIFIER_COMPAGNIE': {
          const type = e.type === 'ALERTE' ? e.code : e.type === 'GENERER_LRAR' ? 'ART11_LRAR_A_ENVOYER' : `COMPAGNIE_${e.code}`;
          await tx.alerte.upsert({
            where: { objetType_objetId_type_seuil: { objetType: 'DossierArt11', objetId: x.id, type, seuil: 0 } },
            create: { agenceId: police.agenceId, type, objetType: 'DossierArt11', objetId: x.id, seuil: 0, echeance: depuisISO(date), score: 0 },
            update: { statut: 'OUVERTE', echeance: depuisISO(date) },
          });
          break;
        }
      }
    }
  }

  /** Job quotidien (00h05 Africa/Tunis) : fait avancer tous les dossiers ouverts. Idempotent. */
  /**
   * Passage quotidien. Depuis une requête : l'agence de l'utilisateur seulement.
   * Depuis la tâche planifiée : chaque agence tour à tour, chacune dans sa transaction cloisonnée.
   */
  async tick(aujourdhui: string): Promise<{ traites: number; transitions: number }> {
    if (this.prisma.agenceCourante()) return this.tickAgence(aujourdhui);
    const agences = await this.sys.agence.findMany({ select: { id: true } });
    const total = { traites: 0, transitions: 0 };
    for (const a of agences) {
      const r = await this.prisma.avecAgence(a.id, () => this.tickAgence(aujourdhui));
      total.traites += r.traites;
      total.transitions += r.transitions;
    }
    return total;
  }

  private async tickAgence(aujourdhui: string): Promise<{ traites: number; transitions: number }> {
    const ouverts = await this.prisma.dossierArt11.findMany({
      where: { etat: { notIn: ['RESILIE', 'RECOUVREMENT_FORCE'] }, quittance: { statut: { not: 'ANNULEE' } } },
      select: { id: true, etat: true, quittance: { select: { agenceId: true, primeTTC: true, montantEncaisse: true } } },
    });
    let transitions = 0;
    for (const o of ouverts) {
      if (o.etat === 'A_JOUR' && o.quittance.montantEncaisse >= o.quittance.primeTTC) continue;
      const r = await this.prisma.$transaction((tx) => this.appliquer(o.quittance.agenceId, o.id, { type: 'TICK', aujourdhui }, null, tx));
      if (r.dossier.etat !== o.etat) transitions++;
    }
    return { traites: ouverts.length, transitions };
  }

  async lister(agenceId: string, aujourdhui: string, etat?: string) {
    const rows = await this.prisma.dossierArt11.findMany({
      where: { quittance: { agenceId }, ...(etat ? { etat: etat as any } : { etat: { not: 'A_JOUR' } }) },
      include: inclure, orderBy: [{ dateEffetSuspension: 'asc' }],
    });
    return rows.map((x) => this.resume(x, aujourdhui));
  }

  resume(x: DossierDb, aujourdhui: string) {
    const core = this.versCore(x);
    return {
      id: x.id, etat: x.etat, quittanceId: x.quittanceId, quittanceNumero: x.quittance.numero,
      police: { id: x.quittance.policeId, numero: x.quittance.police.numero, branche: x.quittance.police.branche, statut: x.quittance.police.statut },
      client: { id: x.quittance.police.clientId, libelle: libelleClient(x.quittance.police.client), adresse: x.quittance.police.client.adresse },
      dateEcheance: core.dateEcheance, resteDu: core.montantDu - core.montantPaye,
      lrar: core.lrar, lettreGenereeId: x.lrarDocumentId, dateFinDelaiSuspension: core.dateFinDelaiSuspension,
      dateEffetSuspension: core.dateEffetSuspension, dateResiliablePartir: core.dateResiliablePartir,
      joursAvantSuspension: joursAvantSuspension(core, aujourdhui) ?? null,
    };
  }

  async detail(agenceId: string, id: string, aujourdhui: string) {
    const x = await this.charger(agenceId, id);
    const evenements = await this.prisma.evenementArt11.findMany({ where: { dossierId: id }, orderBy: { id: 'asc' } });
    return { ...this.resume(x, aujourdhui), evenements: evenements.map((e) => ({ ...e, id: Number(e.id) })) };
  }

  /**
   * Génère la mise en demeure (FR ou AR) au dernier domicile connu, l'archive (empreinte SHA-256)
   * et fige l'adresse utilisée. Si l'adresse du client change avant l'envoi, l'envoi sera refusé.
   */
  async genererLettre(agenceId: string, id: string, langue: 'FR' | 'AR', aujourdhui: string) {
    const x = await this.charger(agenceId, id);
    if (!['IMPAYE_CONSTATE', 'ECHUE_NON_PAYEE'].includes(x.etat)) throw new ErreurMetier(`Lettre de mise en demeure inutile à l'état ${x.etat}`, 409);
    const agence = await this.prisma.agence.findUniqueOrThrow({ where: { id: agenceId } });
    const { params } = await this.parametres.art11(aujourdhui);
    const client = x.quittance.police.client;
    const adresse = client.adresse as unknown as Adresse;
    const html = lettreMiseEnDemeure(langue, {
      agence: { nom: agence.raisonSociale, adresse: agence.adresse as unknown as Adresse, registreCGA: agence.numeroRegistreCGA },
      compagnie: x.quittance.police.compagnie.nom,
      client: libelleClient(client), adresse,
      police: x.quittance.police.numero, quittance: x.quittance.numero,
      echeance: formatDateFR(versISO(x.quittance.dateEcheance)),
      montant: formatTND(Number(x.quittance.primeTTC - x.quittance.montantEncaisse), langue === 'AR' ? 'ar' : 'fr'),
      date: formatDateFR(aujourdhui), delai: params.delaiSuspensionJours, delaiResiliation: params.delaiResiliationJours,
    });
    const sha256 = createHash('sha256').update(html).digest('hex');
    const dir = process.env.STOCKAGE_DIR ?? join(process.cwd(), 'stockage');
    await mkdir(join(dir, agenceId), { recursive: true });
    const cle = `${agenceId}/lrar-${x.id}-${langue}-${sha256.slice(0, 12)}.html`;
    await writeFile(join(dir, cle), html);
    const doc = await this.prisma.document.upsert({
      where: { cleStockage: cle },
      create: { agenceId, categorie: 'LRAR', cleStockage: cle, sha256, mime: 'text/html', taille: Buffer.byteLength(html) },
      update: {},
    });
    await this.prisma.dossierArt11.update({ where: { id }, data: { lrarDocumentId: doc.id, lrarAdresseSnapshot: adresse as any, lrarLangue: langue } });
    return { documentId: doc.id, sha256, html };
  }

  async enregistrerEnvoi(agenceId: string, id: string, b: { numeroEnvoi: string; dateEnvoi: string }, auteurId: string) {
    const x = await this.charger(agenceId, id);
    if (!x.lrarDocumentId || !x.lrarAdresseSnapshot) throw new ErreurMetier("Générez d'abord la lettre de mise en demeure", 409);
    return this.prisma.$transaction((tx) => this.appliquer(agenceId, id, {
      type: 'LRAR_ENVOYEE',
      lrar: { numeroEnvoi: b.numeroEnvoi, dateEnvoi: b.dateEnvoi, adresse: x.lrarAdresseSnapshot as unknown as Adresse, langue: x.lrarLangue ?? 'FR', documentId: x.lrarDocumentId! },
    }, auteurId, tx));
  }
}
