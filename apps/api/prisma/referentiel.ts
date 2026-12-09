/**
 * Référentiel commun à toute la plateforme (paramètres légaux par défaut, jours fériés religieux),
 * installé au démarrage en production comme dans les données de démonstration. Idempotent : une valeur
 * déjà présente (éventuellement corrigée après vérification par un juriste) n'est jamais écrasée.
 */
import type { PrismaClient } from '@prisma/client';
import { FERIES_RELIGIEUX_2026, PARAMS_ART11_DEFAUT, PARAMS_RECLAMATIONS_DEFAUT, PARAMS_SINISTRES_DEFAUT, PLAFOND_ESPECES_DEFAUT, TUA_DEFAUT } from '@bureau/core';
import { depuisISO } from '../src/commun/dates';

const SRC = 'Hypothèse de conception — à valider (README, tableau des hypothèses)';

export const PARAMETRES_DEFAUT = [
  { cle: 'TUA', valeur: TUA_DEFAUT as any, dateEffet: '2018-01-01', source: 'LF 2018 art. 43 (rapporté par la presse) — ' + SRC },
  { cle: 'TIMBRE_QUITTANCE', valeur: 0, dateEffet: '2018-01-01', source: 'Montant inconnu — ' + SRC },
  { cle: 'CONTRIBUTIONS', valeur: [], dateEffet: '2018-01-01', source: 'FGA et autres fonds : taux inconnus — ' + SRC },
  { cle: 'ART11', valeur: PARAMS_ART11_DEFAUT as any, dateEffet: '1992-03-09', source: 'Loi 92-24, art. 11 — délais hors 20 j : ' + SRC },
  { cle: 'PLAFOND_ESPECES', valeur: PLAFOND_ESPECES_DEFAUT, dateEffet: '2019-01-01', source: SRC },
  { cle: 'SINISTRES', valeur: PARAMS_SINISTRES_DEFAUT as any, dateEffet: '1992-03-09', source: 'Délai de déclaration (5 j ouvrables, vol 2 j) et délais de relance — ' + SRC },
  { cle: 'RECLAMATIONS', valeur: PARAMS_RECLAMATIONS_DEFAUT as any, dateEffet: '2023-01-01', source: 'Règlement CGA 2023-01 non consulté : accusé 10 j ouvrables, réponse 60 j — ' + SRC },
];

export async function installerReferentiel(prisma: PrismaClient) {
  const p = await prisma.parametreLegal.createMany({ data: PARAMETRES_DEFAUT.map((x) => ({ ...x, dateEffet: depuisISO(x.dateEffet) })), skipDuplicates: true });
  const f = await prisma.jourFerie.createMany({
    data: FERIES_RELIGIEUX_2026.map((x) => ({ date: depuisISO(x.date), libelle: x.libelle, type: 'RELIGIEUX', confirme: x.confirme })), skipDuplicates: true,
  });
  return { parametres: p.count, joursFeries: f.count };
}
