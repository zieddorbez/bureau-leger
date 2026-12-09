import { Injectable } from '@nestjs/common';
import { CalendrierTN, PLAN_COMPTABLE_DEFAUT, type PlanComptable, PARAMS_ART11_DEFAUT, PARAMS_RECLAMATIONS_DEFAUT, PARAMS_SINISTRES_DEFAUT, type ParamsReclamations, type ParamsSinistres, PLAFOND_ESPECES_DEFAUT, TUA_DEFAUT, type Contribution, type JourFerie, type ParametresArt11 } from '@bureau/core';
import { PrismaService } from './prisma.service';
import { depuisISO, versISO } from './dates';

/**
 * Paramètres légaux et fiscaux versionnés (table ParametreLegal) : la valeur en vigueur
 * à une date donnée est celle dont la date d'effet est la plus récente ≤ date.
 * Les valeurs non vérifiées sur un texte officiel sont marquées `verifie = false`.
 */
@Injectable()
export class ParametresService {
  constructor(private readonly prisma: PrismaService) {}

  private async valeur<T>(cle: string, date: string, defaut: T): Promise<{ valeur: T; version: string }> {
    const p = await this.prisma.parametreLegal.findFirst({
      where: { cle, dateEffet: { lte: depuisISO(date) }, OR: [{ dateFin: null }, { dateFin: { gte: depuisISO(date) } }] },
      orderBy: { dateEffet: 'desc' },
    });
    return p ? { valeur: p.valeur as T, version: `${cle}@${versISO(p.dateEffet)}` } : { valeur: defaut, version: `${cle}@defaut` };
  }

  async fiscal(date: string) {
    const tua = await this.valeur('TUA', date, TUA_DEFAUT);
    const timbre = await this.valeur<number>('TIMBRE_QUITTANCE', date, 0);
    const contributions = await this.valeur<Contribution[]>('CONTRIBUTIONS', date, []);
    return {
      baremeTUA: tua.valeur,
      timbre: timbre.valeur,
      contributions: contributions.valeur,
      version: [tua.version, timbre.version, contributions.version].join(';'),
    };
  }

  async art11(date: string): Promise<{ params: ParametresArt11; version: string }> {
    const v = await this.valeur('ART11', date, PARAMS_ART11_DEFAUT);
    return { params: { ...PARAMS_ART11_DEFAUT, ...v.valeur }, version: v.version };
  }

  async sinistres(date: string): Promise<ParamsSinistres> {
    const v = (await this.valeur('SINISTRES', date, PARAMS_SINISTRES_DEFAUT)).valeur;
    return { ...PARAMS_SINISTRES_DEFAUT, ...v };
  }

  async reclamations(date: string): Promise<{ params: ParamsReclamations; version: string }> {
    const v = await this.valeur('RECLAMATIONS', date, PARAMS_RECLAMATIONS_DEFAUT);
    return { params: { ...PARAMS_RECLAMATIONS_DEFAUT, ...v.valeur }, version: v.version };
  }

  /** Plan de comptes de l'export comptable (à valider par l'expert-comptable). */
  async planComptable(date: string): Promise<{ plan: PlanComptable; version: string }> {
    const v = await this.valeur('PLAN_COMPTABLE', date, PLAN_COMPTABLE_DEFAUT);
    return { plan: { ...PLAN_COMPTABLE_DEFAUT, ...v.valeur, contreparties: { ...PLAN_COMPTABLE_DEFAUT.contreparties, ...v.valeur.contreparties }, libelles: { ...PLAN_COMPTABLE_DEFAUT.libelles, ...v.valeur.libelles } }, version: v.version };
  }

  async plafondEspeces(date: string): Promise<number> {
    return (await this.valeur('PLAFOND_ESPECES', date, PLAFOND_ESPECES_DEFAUT)).valeur;
  }

  /** Calendrier tunisien avec les fêtes religieuses saisies en base (dates confirmées ou prévisionnelles). */
  async calendrier(): Promise<CalendrierTN> {
    const rows = await this.prisma.jourFerie.findMany({ where: { type: 'RELIGIEUX' } });
    const feries: JourFerie[] = rows.map((r) => ({ date: versISO(r.date), libelle: r.libelle, type: 'RELIGIEUX', confirme: r.confirme }));
    return new CalendrierTN({ feriesVariables: feries });
  }
}
