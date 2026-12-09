/** Dates civiles (Africa/Tunis) ↔ colonnes PostgreSQL DATE. */
export type DateISO = string;

export function versISO(d: Date): DateISO {
  return d.toISOString().slice(0, 10);
}

export function depuisISO(s: DateISO): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`Date invalide : ${s}`);
  return new Date(`${s}T00:00:00Z`);
}

/** Date du jour à Tunis (et non en UTC) : un délai légal se compte en jours civils tunisiens. */
export function aujourdhuiTunis(maintenant: Date = new Date()): DateISO {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis', year: 'numeric', month: '2-digit', day: '2-digit' }).format(maintenant);
}
