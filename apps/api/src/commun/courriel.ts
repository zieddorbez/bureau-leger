import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { PrismaSysteme } from './prisma.service';

/** Adresse publique de l'application web, pour les liens envoyés par courriel. */
export const URL_WEB = (process.env.URL_WEB ?? 'http://localhost:3000').replace(/\/$/, '');

/**
 * Envoi des courriels de la plateforme (confirmation d'inscription, mot de passe oublié).
 * Chaque courriel est d'abord tracé dans CourrielSortant (table inaccessible au rôle applicatif, car
 * elle contient des liens secrets), puis envoyé par SMTP si `SMTP_URL` est configuré
 * (ex. smtps://utilisateur:motdepasse@smtp.fournisseur.tn:465). Sans SMTP (développement), le courriel
 * reste dans la table au statut NON_CONFIGURE et son sujet est écrit dans le journal du serveur.
 */
@Injectable()
export class CourrielService {
  private readonly log = new Logger('Courriel');
  private readonly transport?: Transporter = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : undefined;
  private readonly expediteur = process.env.COURRIEL_EXPEDITEUR ?? 'Bureau Léger <ne-pas-repondre@bureau-leger.tn>';

  constructor(private readonly sys: PrismaSysteme) {}

  async envoyer(m: { a: string; sujet: string; texte: string; agenceId?: string }) {
    const c = await this.sys.courrielSortant.create({ data: { destinataire: m.a, sujet: m.sujet, texte: m.texte, agenceId: m.agenceId } });
    if (!this.transport) {
      this.log.log(`(SMTP non configuré) à ${m.a} : ${m.sujet}`);
      await this.sys.courrielSortant.update({ where: { id: c.id }, data: { statut: 'NON_CONFIGURE' } });
      return;
    }
    try {
      await this.transport.sendMail({ from: this.expediteur, to: m.a, subject: m.sujet, text: m.texte });
      await this.sys.courrielSortant.update({ where: { id: c.id }, data: { statut: 'ENVOYE', envoyeLe: new Date() } });
    } catch (e) {
      // L'échec est tracé ; la réponse à l'utilisateur reste identique (ne révèle rien sur l'adresse).
      this.log.error(`Échec d'envoi à ${m.a} : ${(e as Error).message}`);
      await this.sys.courrielSortant.update({ where: { id: c.id }, data: { statut: 'ECHEC', erreur: (e as Error).message.slice(0, 500) } });
    }
  }
}

/** Limiteur simple en mémoire (par adresse IP) pour les formulaires publics. Un proxy en production doit compléter. */
export class Limiteur {
  private readonly coups = new Map<string, number[]>();
  constructor(private readonly max: number, private readonly fenetreMs: number) {}
  accepter(cle: string): boolean {
    const maintenant = Date.now();
    const recents = (this.coups.get(cle) ?? []).filter((t) => maintenant - t < this.fenetreMs);
    if (recents.length >= this.max) { this.coups.set(cle, recents); return false; }
    recents.push(maintenant);
    this.coups.set(cle, recents);
    return true;
  }
}
