import { Body, Controller, Get, Header, Headers, HttpCode, Injectable, Logger, Module, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { z } from 'zod';
import {
  addJours, choisirCanal, dansPlageEnvoi, estDemandeArret, formatDateFR, formatTND, MODELES, normaliserTelephone, PARAMS_RELANCES_DEFAUT, rendreMessage, segmentsSMS, seuilRelance, ErreurModele,
  type Canal, type CodeModele, type Consentement, type LangueMessage, type ParamsRelances,
} from '@bureau/core';
import { PrismaService, PrismaSysteme } from '../commun/prisma.service';
import { ParametresService } from '../commun/parametres.service';
import { Ctx, Public, Roles, type Contexte } from '../commun/contexte';
import { ErreurMetier } from '../commun/erreurs.filter';
import { URL_WEB } from '../commun/courriel';
import { aujourdhuiTunis, depuisISO, versISO } from '../commun/dates';
import { libelleClient } from '../clients/clients';
import { SinistresModule, SinistresService } from '../sinistres/sinistres';
import { envoyerVersFournisseur, fournisseurConfigure, statutDepuisFournisseur, URL_API, verifierMeta, verifierTwilio } from './fournisseurs';

export const FINALITES: Record<Canal, string> = { SMS: 'RELANCES_SMS', WHATSAPP: 'RELANCES_WHATSAPP' };
const CANAUX: Canal[] = ['SMS', 'WHATSAPP'];
const TYPES_OBJET = ['POLICE', 'QUITTANCE', 'SINISTRE', 'VEHICULE', 'VALEUR'] as const;
type TypeObjet = (typeof TYPES_OBJET)[number];
/** Modèle naturel de chaque objet relancé. */
const MODELE_OBJET: Record<TypeObjet, CodeModele> = { POLICE: 'RENOUVELLEMENT', QUITTANCE: 'IMPAYE', SINISTRE: 'PIECES_SINISTRE', VEHICULE: 'VISITE_TECHNIQUE', VALEUR: 'EFFET_REJETE' };
const RANG = { EN_ATTENTE: 0, NON_CONFIGURE: 0, ENVOYE: 1, ECHEC: 2, DELIVRE: 3, LU: 4 } as const;
export const HEURE_TUNIS = () => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Tunis' }).format(new Date()));

const zEnvoi = z.object({
  clientId: z.string().uuid(),
  modele: z.enum(['RENOUVELLEMENT', 'IMPAYE', 'PIECES_SINISTRE', 'VISITE_TECHNIQUE', 'EFFET_REJETE', 'LIBRE']).optional(),
  objetType: z.enum(TYPES_OBJET).optional(),
  objetId: z.string().uuid().optional(),
  texte: z.string().trim().min(3).max(600).optional(),
  canal: z.enum(['SMS', 'WHATSAPP']).optional(),
  langue: z.enum(['FR', 'AR']).optional(),
}).superRefine((d, ctx) => {
  if (d.modele === 'LIBRE') { if (!d.texte) ctx.addIssue({ code: 'custom', path: ['texte'], message: 'Texte du message manquant' }); return; }
  if (!d.objetType || !d.objetId) ctx.addIssue({ code: 'custom', path: ['objetType'], message: 'Indiquer le dossier relancé (contrat, quittance, sinistre, véhicule ou chèque)' });
});

const zConsentement = z.object({
  canal: z.enum(['SMS', 'WHATSAPP']),
  accorde: z.boolean(),
  source: z.enum(['ORAL_AGENCE', 'SIGNATURE_PAPIER', 'FORMULAIRE', 'DEMANDE_CLIENT']),
});

const zJours = z.array(z.number().int().min(0).max(120)).min(1).max(4);
const zParametres = z.object({
  actif: z.boolean(),
  canalPrefere: z.enum(['SMS', 'WHATSAPP']),
  renouvellement: z.boolean(), impaye: z.boolean(), visiteTechnique: z.boolean(), piecesSinistre: z.boolean(),
  delais: z.object({
    renouvellement: zJours, impaye: zJours, visiteTechnique: zJours,
    piecesSinistreTousLesJours: z.number().int().min(2).max(30),
    heureDebut: z.number().int().min(6).max(20), heureFin: z.number().int().min(7).max(22),
  }).refine((d) => d.heureFin > d.heureDebut, { message: 'L’heure de fin doit suivre l’heure de début' }),
});

interface Prepare {
  client: { id: string; libelle: string; langue: LangueMessage };
  modele: CodeModele;
  langue: LangueMessage;
  choix: ReturnType<typeof choisirCanal>;
  variables: Record<string, string>;
  texte?: string;
  segments?: ReturnType<typeof segmentsSMS>;
}

/** Contexte des traitements automatiques (aucun utilisateur). */
const systeme = (agenceId: string): Contexte => ({ agenceId, utilisateurId: null as unknown as string, role: 'AGENT_TITULAIRE' });

@Injectable()
export class MessagesService {
  private readonly log = new Logger('Relances');
  constructor(private readonly prisma: PrismaService, private readonly sys: PrismaSysteme, private readonly parametres: ParametresService, private readonly sinistres: SinistresService) {}

  // ---------------------------------------------------------------- consentement

  async consentements(clientId: string): Promise<Record<Canal, { etat: Consentement; depuis?: string; source?: string }>> {
    const rows = await this.prisma.consentement.findMany({ where: { clientId, finalite: { in: Object.values(FINALITES) } }, orderBy: { horodatage: 'desc' } });
    const r = {} as Record<Canal, { etat: Consentement; depuis?: string; source?: string }>;
    for (const canal of CANAUX) {
      const x = rows.find((y) => y.finalite === FINALITES[canal]);
      r[canal] = x ? { etat: x.accorde ? 'ACCORDE' : 'RETIRE', depuis: x.horodatage.toISOString(), source: x.canal } : { etat: 'INCONNU' };
    }
    return r;
  }

  /** Registre append-only : chaque changement est une nouvelle ligne datée (preuve du consentement et de son retrait). */
  async changerConsentement(c: Contexte, clientId: string, body: unknown) {
    const d = zConsentement.parse(body);
    const client = await this.prisma.client.findFirst({ where: { id: clientId, agenceId: c.agenceId, supprimeLe: null } });
    if (!client) throw new ErreurMetier('Client introuvable', 404);
    await this.prisma.consentement.create({ data: { clientId, finalite: FINALITES[d.canal], accorde: d.accorde, canal: d.source } });
    // Un nouvel accord recueilli par le cabinet (par écrit ou de vive voix) lève l'opposition d'un ancien STOP sur ce numéro.
    if (d.accorde) {
      const n = normaliserTelephone(d.canal === 'WHATSAPP' ? client.whatsapp || client.telephone : client.telephone);
      if (n) await this.sys.oppositionMessage.deleteMany({ where: { canal: d.canal, numero: n.e164 } });
    }
    return this.consentements(clientId);
  }

  // ---------------------------------------------------------------- préparation

  private async agence(agenceId: string) {
    return this.prisma.agence.findUniqueOrThrow({ where: { id: agenceId }, select: { raisonSociale: true, telephone: true } });
  }

  private async opposition(numeros: string[]) {
    const rows = await this.sys.oppositionMessage.findMany({ where: { numero: { in: numeros } } });
    return new Set(rows.map((r) => `${r.canal}:${r.numero}`));
  }

  /**
   * Prépare un message : client, canal (consentement, numéro, opposition), variables tirées de la base
   * (jamais du navigateur) et texte. `lienReel` : pour un sinistre, crée un nouveau lien de dépôt
   * des pièces (l'ancien est révoqué) ; sinon un lien fictif de même longueur sert à l'aperçu.
   */
  async preparer(c: Contexte, d: z.infer<typeof zEnvoi>, opts: { lienReel: boolean; canalPrefere?: Canal; aujourdhui?: string }): Promise<Prepare> {
    const client = await this.prisma.client.findFirst({ where: { id: d.clientId, agenceId: c.agenceId, supprimeLe: null } });
    if (!client) throw new ErreurMetier('Client introuvable', 404);
    const consent = await this.consentements(client.id);
    const numeros = [client.telephone, client.whatsapp].map((t) => normaliserTelephone(t)?.e164).filter(Boolean) as string[];
    const contact = { telephone: client.telephone, whatsapp: client.whatsapp, consentements: { SMS: consent.SMS.etat, WHATSAPP: consent.WHATSAPP.etat } };
    const opp = await this.opposition(numeros);
    let choix = choisirCanal(contact, d.canal ?? opts.canalPrefere ?? 'WHATSAPP', opp);
    if (d.canal && choix.canal && choix.canal !== d.canal) {
      const seul = choisirCanal({ ...contact, consentements: { [d.canal]: contact.consentements[d.canal] } }, d.canal, opp);
      choix = seul.canal ? seul : { canal: null, motif: (seul as { motif: string }).motif };
    }
    const langue: LangueMessage = d.langue ?? (client.langueCourrier as LangueMessage);
    const modele: CodeModele = d.modele ?? MODELE_OBJET[d.objetType!];
    const ag = await this.agence(c.agenceId);
    const v: Record<string, string> = { cabinet: ag.raisonSociale, telephone: ag.telephone ?? '' };
    const ar = langue === 'AR' ? 'ar' : 'fr';
    const date = (x: Date) => formatDateFR(versISO(x));
    const base = { id: client.id, libelle: libelleClient(client), langue: client.langueCourrier as LangueMessage };

    if (modele === 'LIBRE') {
      v.texte = d.texte ?? '';
    } else if (d.objetType === 'POLICE') {
      const p = await this.prisma.police.findFirst({ where: { id: d.objetId, agenceId: c.agenceId, clientId: client.id } });
      if (!p) throw new ErreurMetier('Contrat introuvable pour ce client', 404);
      Object.assign(v, { police: p.numero, date: date(p.dateEcheance) });
    } else if (d.objetType === 'QUITTANCE') {
      const q = await this.prisma.quittance.findFirst({ where: { id: d.objetId, agenceId: c.agenceId, police: { clientId: client.id } }, include: { police: true } });
      if (!q) throw new ErreurMetier('Quittance introuvable pour ce client', 404);
      const reste = Number(q.primeTTC - q.montantEncaisse);
      if (reste <= 0) throw new ErreurMetier('Cette quittance est soldée : rien à relancer', 409);
      Object.assign(v, { police: q.police.numero, montant: formatTND(reste, ar), date: date(q.dateEcheance) });
    } else if (d.objetType === 'VEHICULE') {
      const x = await this.prisma.vehicule.findFirst({ where: { id: d.objetId, police: { agenceId: c.agenceId, clientId: client.id } } });
      if (!x?.validiteVisiteTechnique) throw new ErreurMetier('Véhicule introuvable ou sans date de visite technique', 404);
      Object.assign(v, { immatriculation: x.immatriculation, date: date(x.validiteVisiteTechnique) });
    } else if (d.objetType === 'VALEUR') {
      const x = await this.prisma.valeur.findFirst({ where: { id: d.objetId, agenceId: c.agenceId } });
      if (!x) throw new ErreurMetier('Chèque ou traite introuvable', 404);
      Object.assign(v, { numero: x.numero, montant: formatTND(Number(x.montant), ar) });
    } else if (d.objetType === 'SINISTRE') {
      const s = await this.prisma.sinistre.findFirst({ where: { id: d.objetId, police: { agenceId: c.agenceId, clientId: client.id } }, include: { police: true, pieces: true } });
      if (!s) throw new ErreurMetier('Sinistre introuvable pour ce client', 404);
      const manquantes = s.pieces.filter((p) => p.obligatoire && !p.documentId).length;
      if (!manquantes) throw new ErreurMetier('Toutes les pièces obligatoires sont reçues', 409);
      Object.assign(v, { police: s.police.numero, nombre: String(manquantes), lien: `${URL_WEB}/suivi/${'x'.repeat(43)}` });
      if (opts.lienReel && choix.canal) v.lien = `${URL_WEB}${(await this.sinistres.creerLien(c, s.id)).chemin}`;
    }

    if (!choix.canal) return { client: base, modele, langue, choix, variables: v };
    if (!v.telephone && MODELES[modele].variables.includes('telephone')) throw new ErreurMetier('Le téléphone du cabinet n’est pas renseigné : complétez le profil du cabinet avant d’envoyer ce message', 422);
    let texte: string;
    try { texte = rendreMessage(modele, langue, v, choix.canal); } catch (e) {
      if (e instanceof ErreurModele) throw new ErreurMetier(e.message, 422);
      throw e;
    }
    return { client: base, modele, langue, choix, variables: v, texte, segments: segmentsSMS(texte) };
  }

  async apercu(c: Contexte, q: Record<string, string | undefined>) {
    const d = zEnvoi.parse({ ...q, texte: q.texte || undefined, canal: q.canal || undefined, modele: q.modele || undefined });
    const p = await this.preparer(c, d, { lienReel: false, canalPrefere: (await this.reglages(c.agenceId)).canalPrefere });
    return { ...p, fournisseur: p.choix.canal ? fournisseurConfigure(p.choix.canal) ?? 'JOURNAL' : null };
  }

  // ---------------------------------------------------------------- envoi

  /** Écrit le message (client système : la trace survit même si la requête échoue ensuite), l'envoie, puis note le résultat. */
  private async expedier(agenceId: string, p: Prepare & { texte: string }, m: { objetType?: string; objetId?: string; cle?: string; automatique: boolean; envoyeParId?: string }) {
    const canal = p.choix.canal!;
    const numero = (p.choix as { numero: string }).numero;
    let ligne;
    try {
      ligne = await this.sys.messageSortant.create({ data: {
        agenceId, clientId: p.client.id, canal, modele: p.modele, langue: p.langue, destinataire: numero, texte: p.texte,
        segments: canal === 'SMS' ? p.segments!.segments : 1, fournisseur: fournisseurConfigure(canal) ?? 'JOURNAL',
        objetType: m.objetType, objetId: m.objetId, cle: m.cle, automatique: m.automatique, envoyeParId: m.envoyeParId,
      } });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') return null; // relance déjà faite (clé d'idempotence)
      throw e;
    }
    const r = await envoyerVersFournisseur({ canal, a: numero, texte: p.texte, modele: p.modele, langue: p.langue, variables: p.variables });
    return this.sys.messageSortant.update({ where: { id: ligne.id }, data: {
      statut: r.statut, fournisseur: r.fournisseur, idFournisseur: r.idFournisseur, erreur: r.erreur,
      envoyeLe: r.statut === 'ENVOYE' ? new Date() : undefined,
    } });
  }

  async envoyer(c: Contexte, body: unknown) {
    const d = zEnvoi.parse(body);
    if (d.objetId) {
      const recent = await this.prisma.messageSortant.findFirst({ where: { agenceId: c.agenceId, objetId: d.objetId, creeLe: { gte: new Date(Date.now() - 10 * 60_000) }, statut: { not: 'ECHEC' } } });
      if (recent) throw new ErreurMetier('Un message a déjà été envoyé pour ce dossier il y a moins de 10 minutes', 409);
    }
    const p = await this.preparer(c, d, { lienReel: true, canalPrefere: (await this.reglages(c.agenceId)).canalPrefere });
    if (!p.choix.canal) throw new ErreurMetier(`Envoi impossible : ${(p.choix as { motif: string }).motif}`, 422, { motif: (p.choix as { motif: string }).motif });
    const m = await this.expedier(c.agenceId, p as Prepare & { texte: string }, { objetType: d.objetType, objetId: d.objetId, automatique: false, envoyeParId: c.utilisateurId });
    return { message: m, ...(m?.statut === 'ECHEC' ? { avertissement: `Le fournisseur a refusé le message : ${m.erreur}` } : {}) };
  }

  // ---------------------------------------------------------------- relances automatiques

  async reglages(agenceId: string) {
    const r = await this.prisma.parametresMessages.findUnique({ where: { agenceId } });
    return {
      actif: r?.actif ?? false, canalPrefere: (r?.canalPrefere ?? 'WHATSAPP') as Canal,
      renouvellement: r?.renouvellement ?? true, impaye: r?.impaye ?? true, visiteTechnique: r?.visiteTechnique ?? true, piecesSinistre: r?.piecesSinistre ?? true,
      delais: { ...PARAMS_RELANCES_DEFAUT, ...((r?.delais ?? {}) as Partial<ParamsRelances>) } as ParamsRelances,
      fournisseurs: { SMS: fournisseurConfigure('SMS'), WHATSAPP: fournisseurConfigure('WHATSAPP') },
    };
  }

  async enregistrerReglages(c: Contexte, body: unknown) {
    const d = zParametres.parse(body);
    const data = { ...d, delais: d.delais as object };
    await this.prisma.parametresMessages.upsert({ where: { agenceId: c.agenceId }, create: { agenceId: c.agenceId, ...data }, update: data });
    return this.reglages(c.agenceId);
  }

  /** Passage quotidien, tous cabinets ayant activé les relances. */
  @Cron('0 10 * * *', { name: 'messages.relances', timeZone: 'Africa/Tunis', disabled: process.env.CRON_DESACTIVE === '1' })
  async quotidien() {
    const jour = aujourdhuiTunis();
    for (const a of await this.sys.parametresMessages.findMany({ where: { actif: true }, select: { agenceId: true } })) {
      try {
        const r = await this.prisma.avecAgence(a.agenceId, () => this.relancer(systeme(a.agenceId), jour, HEURE_TUNIS()));
        this.log.log(`relances ${a.agenceId} : ${r.envoyes} envoyées, ${r.sansCanal.length} sans canal`);
      } catch (e) {
        this.log.error(`relances ${a.agenceId} : ${(e as Error).message}`);
      }
    }
  }

  /**
   * Relances du jour pour un cabinet. Idempotent : la clé (modèle, objet, seuil) empêche tout second
   * envoi si le passage est rejoué. Ne part qu'un jour ouvrable, dans la plage horaire du cabinet.
   */
  async relancer(c: Contexte, aujourdhui: string, heure: number) {
    const r = await this.reglages(c.agenceId);
    const cal = await this.parametres.calendrier();
    const rapport = { date: aujourdhui, envoyes: 0, dejaFaits: 0, echecs: 0, sansCanal: [] as { client: string; objet: string; motif: string }[], horsPlage: false };
    if (!dansPlageEnvoi(heure, cal.estOuvrable(aujourdhui), r.delais)) return { ...rapport, horsPlage: true };
    const D = r.delais;
    const cands: { clientId: string; objetType: TypeObjet; objetId: string; seuil: number | string; libelle: string }[] = [];
    const jour = depuisISO(aujourdhui);
    const avant = (j: readonly number[]) => depuisISO(addJours(aujourdhui, Math.max(...j)));

    if (r.renouvellement) {
      for (const p of await this.prisma.police.findMany({ where: { agenceId: c.agenceId, statut: 'EN_VIGUEUR', dateEcheance: { gte: jour, lte: avant(D.renouvellement) } } })) {
        const s = seuilRelance(versISO(p.dateEcheance), aujourdhui, D.renouvellement, -1);
        if (s !== undefined) cands.push({ clientId: p.clientId, objetType: 'POLICE', objetId: p.id, seuil: s, libelle: `contrat ${p.numero}` });
      }
    }
    if (r.impaye) {
      const qs = await this.prisma.quittance.findMany({
        where: { agenceId: c.agenceId, statut: { in: ['EMISE', 'PARTIELLEMENT_PAYEE', 'IMPAYEE'] }, dateEcheance: { gte: depuisISO(addJours(aujourdhui, -(Math.max(...D.impaye) + 2))), lte: depuisISO(addJours(aujourdhui, -Math.min(...D.impaye))) } },
        include: { police: true, dossierArt11: true },
      });
      for (const q of qs) {
        // Une fois la mise en demeure partie, la procédure de l'Art. 11 prend le relais : plus de relance de courtoisie.
        if (q.dossierArt11 && ['MISE_EN_DEMEURE_ENVOYEE', 'GARANTIE_SUSPENDUE', 'RESILIABLE', 'RESILIE', 'RECOUVREMENT_FORCE'].includes(q.dossierArt11.etat)) continue;
        if (q.primeTTC <= q.montantEncaisse) continue;
        const s = seuilRelance(versISO(q.dateEcheance), aujourdhui, D.impaye, 1);
        if (s !== undefined) cands.push({ clientId: q.police.clientId, objetType: 'QUITTANCE', objetId: q.id, seuil: s, libelle: `quittance ${q.numero}` });
      }
    }
    if (r.visiteTechnique) {
      const vs = await this.prisma.vehicule.findMany({ where: { police: { agenceId: c.agenceId, statut: 'EN_VIGUEUR' }, validiteVisiteTechnique: { gte: jour, lte: avant(D.visiteTechnique) } }, include: { police: true } });
      for (const v of vs) {
        const s = seuilRelance(versISO(v.validiteVisiteTechnique!), aujourdhui, D.visiteTechnique, -1);
        if (s !== undefined) cands.push({ clientId: v.police.clientId, objetType: 'VEHICULE', objetId: v.id, seuil: s, libelle: `véhicule ${v.immatriculation}` });
      }
    }
    if (r.piecesSinistre) {
      for (const s of await this.sinistres.lister(c, { ouverts: true }, aujourdhui)) {
        if (s.etape !== 'DECLARATION' || !s.piecesManquantes || !s.relance?.due) continue;
        const recent = await this.prisma.messageSortant.findFirst({ where: { agenceId: c.agenceId, objetId: s.id, statut: { not: 'ECHEC' }, creeLe: { gte: depuisISO(addJours(aujourdhui, -(D.piecesSinistreTousLesJours - 1))) } } });
        if (!recent) cands.push({ clientId: s.client.id, objetType: 'SINISTRE', objetId: s.id, seuil: aujourdhui, libelle: `sinistre police ${s.police.numero}` });
      }
    }

    for (const k of cands) {
      const cle = `${k.objetType}:${k.objetId}:${k.seuil}`;
      if (await this.prisma.messageSortant.findFirst({ where: { agenceId: c.agenceId, cle } })) { rapport.dejaFaits++; continue; }
      let p: Prepare;
      try {
        p = await this.preparer(c, { clientId: k.clientId, objetType: k.objetType, objetId: k.objetId }, { lienReel: true, canalPrefere: r.canalPrefere, aujourdhui });
      } catch (e) {
        if (!(e instanceof ErreurMetier)) throw e;
        rapport.sansCanal.push({ client: '', objet: k.libelle, motif: e.message });
        continue;
      }
      if (!p.choix.canal) { rapport.sansCanal.push({ client: p.client.libelle, objet: k.libelle, motif: (p.choix as { motif: string }).motif }); continue; }
      const m = await this.expedier(c.agenceId, p as Prepare & { texte: string }, { objetType: k.objetType, objetId: k.objetId, cle, automatique: true });
      if (!m) rapport.dejaFaits++;
      else if (m.statut === 'ECHEC') rapport.echecs++;
      else rapport.envoyes++;
    }
    return rapport;
  }

  // ---------------------------------------------------------------- journal

  async journal(c: Contexte, f: { clientId?: string; statut?: string; page?: number }) {
    const where = { agenceId: c.agenceId, ...(f.clientId ? { clientId: f.clientId } : {}), ...(f.statut ? { statut: f.statut as never } : {}) };
    const [messages, total, reponses, compteurs] = await Promise.all([
      this.prisma.messageSortant.findMany({ where, include: { client: true }, orderBy: { creeLe: 'desc' }, take: 50, skip: ((f.page ?? 1) - 1) * 50 }),
      this.prisma.messageSortant.count({ where }),
      this.prisma.messageEntrant.findMany({ where: { agenceId: c.agenceId }, orderBy: { recuLe: 'desc' }, take: 20 }),
      this.prisma.messageSortant.groupBy({ by: ['canal', 'statut'], where: { agenceId: c.agenceId, creeLe: { gte: depuisISO(`${aujourdhuiTunis().slice(0, 7)}-01`) } }, _count: true, _sum: { segments: true } }),
    ]);
    return {
      total,
      messages: messages.map(({ client, ...m }) => ({ ...m, client: client ? { id: client.id, libelle: libelleClient(client) } : null })),
      reponses,
      mois: compteurs.map((x) => ({ canal: x.canal, statut: x.statut, nb: x._count, segments: x._sum.segments ?? 0 })),
    };
  }

  /** Derniers messages par objet (pour afficher « relancé le … » dans l'Action du Jour). */
  async derniersParObjet(agenceId: string, objetIds: string[]) {
    if (!objetIds.length) return new Map<string, { creeLe: Date; canal: string; statut: string }>();
    const rows = await this.prisma.messageSortant.findMany({ where: { agenceId, objetId: { in: objetIds } }, orderBy: { creeLe: 'desc' } });
    const m = new Map<string, { creeLe: Date; canal: string; statut: string }>();
    for (const r of rows) if (r.objetId && !m.has(r.objetId)) m.set(r.objetId, r);
    return m;
  }

  // ---------------------------------------------------------------- webhooks (client système)

  async majStatut(idFournisseur: string, statutFournisseur: string, erreur?: string) {
    const s = statutDepuisFournisseur(statutFournisseur);
    if (!s || !idFournisseur) return;
    const m = await this.sys.messageSortant.findFirst({ where: { idFournisseur } });
    if (!m) return;
    // Les accusés arrivent parfois dans le désordre : on n'avance jamais à rebours (un « sent » tardif n'efface pas « delivered »).
    if (RANG[s] <= RANG[m.statut]) return;
    await this.sys.messageSortant.update({ where: { id: m.id }, data: {
      statut: s, erreur: s === 'ECHEC' ? (erreur ?? 'Non distribué') : m.erreur,
      delivreLe: s === 'DELIVRE' || s === 'LU' ? (m.delivreLe ?? new Date()) : m.delivreLe,
    } });
  }

  /**
   * Réponse d'un client. Elle est rattachée au cabinet qui a écrit en dernier à ce numéro. Un STOP inscrit le
   * numéro sur la liste d'opposition (aucun cabinet ne pourra plus lui écrire sur ce canal) et retire le
   * consentement des clients concernés dans le registre.
   */
  async recu(canal: Canal, de: string, texte: string, fournisseur: string) {
    const n = normaliserTelephone(de.replace(/^whatsapp:/, '').replace(/^(?!\+)/, '+'));
    const numero = n?.e164 ?? de;
    const dernier = await this.sys.messageSortant.findFirst({ where: { destinataire: numero }, orderBy: { creeLe: 'desc' } });
    const arret = estDemandeArret(texte);
    await this.sys.messageEntrant.create({ data: { agenceId: dernier?.agenceId, canal, de: numero, texte: texte.slice(0, 1000), fournisseur, arret } });
    if (!arret) return { arret };
    await this.sys.oppositionMessage.upsert({ where: { canal_numero: { canal, numero } }, create: { canal, numero, source: 'REPONSE_STOP' }, update: {} });
    const clients = await this.sys.messageSortant.findMany({ where: { destinataire: numero, canal, clientId: { not: null } }, distinct: ['clientId'], select: { clientId: true } });
    for (const x of clients) await this.sys.consentement.create({ data: { clientId: x.clientId!, finalite: FINALITES[canal], accorde: false, canal: 'REPONSE_STOP' } });
    return { arret };
  }
}

const zEtat = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), heure: z.number().int().min(0).max(23).optional() });

@Controller('messages')
export class MessagesController {
  constructor(private readonly s: MessagesService) {}

  @Get() journal(@Ctx() c: Contexte, @Query('clientId') clientId?: string, @Query('statut') statut?: string, @Query('page') page?: string) {
    return this.s.journal(c, { clientId, statut, page: Math.max(1, Number(page) || 1) });
  }

  @Get('modeles') modeles() { return Object.values(MODELES); }

  @Get('apercu') apercu(@Ctx() c: Contexte, @Query() q: Record<string, string>) { return this.s.apercu(c, q); }

  @Post() @Roles('AGENT_TITULAIRE', 'ASSISTANT_POLYVALENT')
  envoyer(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.envoyer(c, b); }

  @Get('consentements/:clientId') consentements(@Param('clientId', ParseUUIDPipe) id: string) { return this.s.consentements(id); }

  @Post('consentements/:clientId') @Roles('AGENT_TITULAIRE', 'ASSISTANT_POLYVALENT')
  consentir(@Ctx() c: Contexte, @Param('clientId', ParseUUIDPipe) id: string, @Body() b: unknown) { return this.s.changerConsentement(c, id, b); }

  @Get('parametres') reglages(@Ctx() c: Contexte) { return this.s.reglages(c.agenceId); }

  @Put('parametres') @Roles('AGENT_TITULAIRE')
  enregistrer(@Ctx() c: Contexte, @Body() b: unknown) { return this.s.enregistrerReglages(c, b); }

  /** Lancer les relances du jour sans attendre le passage de 10 h (ou rejouer une date en démonstration). */
  @Post('relances') @Roles('AGENT_TITULAIRE')
  relancer(@Ctx() c: Contexte, @Body() b: unknown) {
    const d = zEtat.parse(b ?? {});
    return this.s.relancer(c, d.date ?? aujourdhuiTunis(), d.heure ?? HEURE_TUNIS());
  }
}

/** Accusés de livraison et réponses des fournisseurs : publics, authentifiés par signature. */
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly s: MessagesService) {}

  @Public() @Post('twilio') @HttpCode(200) @Header('Content-Type', 'text/xml')
  async twilio(@Headers('x-twilio-signature') sig: string | undefined, @Body() b: Record<string, string>) {
    if (!verifierTwilio(sig, `${URL_API}/api/v1/webhooks/twilio`, b ?? {})) throw new ErreurMetier('Signature invalide', 403);
    if (b.MessageSid && b.MessageStatus && !b.Body) await this.s.majStatut(b.MessageSid, b.MessageStatus, b.ErrorCode ? `Code ${b.ErrorCode}` : undefined);
    else if (b.From && b.Body !== undefined) await this.s.recu(b.From.startsWith('whatsapp:') ? 'WHATSAPP' : 'SMS', b.From, b.Body, 'TWILIO');
    return '<Response/>';
  }

  /** Vérification de l'abonnement par Meta (GET avec hub.challenge). */
  @Public() @Get('meta') @Header('Content-Type', 'text/plain')
  verifierMeta(@Query('hub.mode') mode: string, @Query('hub.verify_token') jeton: string, @Query('hub.challenge') defi: string) {
    if (mode !== 'subscribe' || !process.env.META_WA_VERIFY_TOKEN || jeton !== process.env.META_WA_VERIFY_TOKEN) throw new ErreurMetier('Jeton de vérification invalide', 403);
    return defi;
  }

  @Public() @Post('meta') @HttpCode(200)
  async meta(@Req() req: { rawBody?: Buffer }, @Headers('x-hub-signature-256') sig: string | undefined, @Body() b: any) {
    if (!verifierMeta(sig, req.rawBody)) throw new ErreurMetier('Signature invalide', 403);
    for (const e of b?.entry ?? []) {
      for (const ch of e.changes ?? []) {
        const v = ch.value ?? {};
        for (const st of v.statuses ?? []) await this.s.majStatut(st.id, st.status, st.errors?.[0] ? `${st.errors[0].code} ${st.errors[0].title ?? ''}`.trim() : undefined);
        for (const m of v.messages ?? []) {
          const texte = m.type === 'text' ? m.text?.body : m.type === 'button' ? m.button?.text : undefined;
          if (texte !== undefined) await this.s.recu('WHATSAPP', m.from, texte, 'META');
        }
      }
    }
    return { ok: true };
  }
}

@Module({ imports: [SinistresModule], controllers: [MessagesController, WebhooksController], providers: [MessagesService], exports: [MessagesService] })
export class MessagesModule {}
