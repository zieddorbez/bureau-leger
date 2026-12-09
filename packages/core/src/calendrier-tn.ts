/**
 * Calendrier tunisien : jours ouvrables, jours fériés, arithmétique de dates.
 *
 * Les dates « métier » sont des chaînes ISO "AAAA-MM-JJ" (date civile en
 * Africa/Tunis, sans heure) : on évite ainsi toute dérive de fuseau horaire.
 * L'affichage se fait en JJ/MM/AAAA via formatDateFR().
 *
 * Fêtes religieuses : dates lunaires qui dépendent de l'observation du croissant.
 * Elles NE SONT PAS calculées : elles sont lues dans une table paramétrable
 * (table SQL `jour_ferie`), alimentée chaque année et corrigée par l'administrateur
 * lorsque le Mufti annonce la date définitive. Les valeurs ci-dessous sont des
 * prévisions publiées, marquées `confirme: false`.
 */

export type DateISO = string; // "AAAA-MM-JJ"

export interface JourFerie {
  date: DateISO;
  libelle: string;
  type: 'CIVIL' | 'RELIGIEUX';
  /** false = date prévisionnelle (fête lunaire non encore confirmée). */
  confirme: boolean;
}

/** Fêtes civiles fixes (MM-JJ). La Fête de la Révolution est le 17 décembre
 *  (le 14 janvier n'est plus férié depuis le décret présidentiel de décembre 2021). */
export const FERIES_FIXES: ReadonlyArray<{ mmjj: string; libelle: string }> = [
  { mmjj: '01-01', libelle: "Jour de l'An" },
  { mmjj: '03-20', libelle: "Fête de l'Indépendance" },
  { mmjj: '04-09', libelle: 'Journée des Martyrs' },
  { mmjj: '05-01', libelle: 'Fête du Travail' },
  { mmjj: '07-25', libelle: 'Fête de la République' },
  { mmjj: '08-13', libelle: 'Fête de la Femme' },
  { mmjj: '10-15', libelle: "Fête de l'Évacuation" },
  { mmjj: '12-17', libelle: 'Fête de la Révolution et de la Jeunesse' },
];

/**
 * Fêtes religieuses 2026 — calendrier prévisionnel publié fin décembre 2025
 * (Business News, 29/12/2025), « sous réserve de confirmation ».
 * Aïd al-Fitr : 3 jours ; Aïd al-Adha : 2 jours (selon cette source).
 */
export const FERIES_RELIGIEUX_2026: ReadonlyArray<JourFerie> = [
  { date: '2026-03-20', libelle: 'Aïd al-Fitr (1)', type: 'RELIGIEUX', confirme: false },
  { date: '2026-03-21', libelle: 'Aïd al-Fitr (2)', type: 'RELIGIEUX', confirme: false },
  { date: '2026-03-22', libelle: 'Aïd al-Fitr (3)', type: 'RELIGIEUX', confirme: false },
  { date: '2026-05-27', libelle: 'Aïd al-Adha (1)', type: 'RELIGIEUX', confirme: false },
  { date: '2026-05-28', libelle: 'Aïd al-Adha (2)', type: 'RELIGIEUX', confirme: false },
  { date: '2026-06-16', libelle: 'Ras El Am El Hijri', type: 'RELIGIEUX', confirme: false },
  { date: '2026-08-25', libelle: 'Mouled (Mawlid)', type: 'RELIGIEUX', confirme: false },
];

const MS_JOUR = 86_400_000;

export function parseISO(d: DateISO): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) throw new RangeError(`Date ISO invalide : ${d}`);
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (toISO(t) !== d) throw new RangeError(`Date inexistante : ${d}`);
  return t;
}

function toISO(t: number): DateISO {
  return new Date(t).toISOString().slice(0, 10);
}

export function addJours(d: DateISO, n: number): DateISO {
  return toISO(parseISO(d) + n * MS_JOUR);
}

/** Différence en jours calendaires (b - a). */
export function diffJours(a: DateISO, b: DateISO): number {
  return Math.round((parseISO(b) - parseISO(a)) / MS_JOUR);
}

export function formatDateFR(d: DateISO): string {
  const [a, m, j] = d.split('-');
  return `${j}/${m}/${a}`;
}

export function parseDateFR(s: string): DateISO {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s.trim());
  if (!m) throw new RangeError(`Date JJ/MM/AAAA invalide : ${s}`);
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  parseISO(iso);
  return iso;
}

/** 0 = dimanche … 6 = samedi */
export function jourSemaine(d: DateISO): number {
  return new Date(parseISO(d)).getUTCDay();
}

export class CalendrierTN {
  private readonly feries = new Map<DateISO, JourFerie>();
  /** Jours de repos hebdomadaire (par défaut samedi + dimanche). */
  private readonly repos: ReadonlySet<number>;

  constructor(opts: { feriesVariables?: readonly JourFerie[]; joursRepos?: number[] } = {}) {
    this.repos = new Set(opts.joursRepos ?? [0, 6]);
    for (const f of opts.feriesVariables ?? FERIES_RELIGIEUX_2026) this.feries.set(f.date, f);
  }

  private fixe(d: DateISO): JourFerie | undefined {
    const mmjj = d.slice(5);
    const f = FERIES_FIXES.find((x) => x.mmjj === mmjj);
    return f && { date: d, libelle: f.libelle, type: 'CIVIL', confirme: true };
  }

  ferie(d: DateISO): JourFerie | undefined {
    return this.feries.get(d) ?? this.fixe(d);
  }

  estFerie(d: DateISO): boolean {
    return this.ferie(d) !== undefined;
  }

  estOuvrable(d: DateISO): boolean {
    return !this.repos.has(jourSemaine(d)) && !this.estFerie(d);
  }

  /** Premier jour ouvrable ≥ d. */
  prochainOuvrable(d: DateISO): DateISO {
    let x = d;
    for (let i = 0; i < 30 && !this.estOuvrable(x); i++) x = addJours(x, 1);
    return x;
  }

  /** Dernier jour ouvrable ≤ d (pour programmer un envoi « au plus tard »). */
  precedentOuvrable(d: DateISO): DateISO {
    let x = d;
    for (let i = 0; i < 30 && !this.estOuvrable(x); i++) x = addJours(x, -1);
    return x;
  }

  /** Ajoute n jours OUVRABLES (n ≥ 0). Le jour de départ n'est pas compté. */
  addOuvrables(d: DateISO, n: number): DateISO {
    if (n < 0) throw new RangeError('n doit être ≥ 0');
    let x = d;
    let restant = n;
    while (restant > 0) {
      x = addJours(x, 1);
      if (this.estOuvrable(x)) restant--;
    }
    return x;
  }

  /** Nombre de jours ouvrables dans ]a ; b]. */
  ouvrablesEntre(a: DateISO, b: DateISO): number {
    let n = 0;
    for (let x = addJours(a, 1); parseISO(x) <= parseISO(b); x = addJours(x, 1)) {
      if (this.estOuvrable(x)) n++;
    }
    return n;
  }
}

/**
 * Délai légal exprimé en jours calendaires.
 * - Le jour de l'événement (dies a quo) n'est PAS compté : le délai court à partir du lendemain.
 * - Le délai expire à la fin (24h00) du dernier jour (dies ad quem).
 * - prorogation : si `prorogerSiNonOuvrable`, un dernier jour férié/week-end est reporté
 *   au premier jour ouvrable suivant.
 *
 * Retourne la date du DERNIER JOUR du délai (inclus).
 */
export function finDelaiCalendaire(
  depart: DateISO,
  jours: number,
  cal: CalendrierTN,
  prorogerSiNonOuvrable = false,
): DateISO {
  const fin = addJours(depart, jours);
  return prorogerSiNonOuvrable ? cal.prochainOuvrable(fin) : fin;
}
