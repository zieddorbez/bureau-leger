/**
 * Lecture d'un bordereau de commissions exporté en CSV par une compagnie.
 *
 * Chaque compagnie a son propre gabarit : les en-têtes sont reconnus par alias
 * (insensibles à la casse, aux accents et à la ponctuation), et un mapping explicite
 * peut être fourni par compagnie (`Compagnie.formatBordereau`). Le résultat est le
 * format pivot `LigneBordereau` consommé par `rapprocher()`.
 *
 * Principe : aucune ligne n'est devinée. Une ligne illisible est rejetée avec son
 * numéro et le motif, pour que l'agent corrige le fichier ou réclame à la compagnie.
 */

import { parseTND, type Bps, type Millimes } from './money.ts';
import type { NatureActe } from './commissions.ts';
import type { LigneBordereau } from './bordereau.ts';

export type ChampBordereau = 'numeroQuittance' | 'numeroPolice' | 'dateEcheance' | 'natureActe' | 'primeNette' | 'taux' | 'commission';

/** Alias d'en-têtes reconnus, après normalisation (minuscules, sans accents ni ponctuation). */
export const ALIAS_COLONNES: Record<ChampBordereau, string[]> = {
  numeroQuittance: ['nquittance', 'noquittance', 'numquittance', 'numeroquittance', 'quittance', 'refquittance'],
  numeroPolice: ['npolice', 'nopolice', 'numpolice', 'numeropolice', 'police', 'ncontrat', 'contrat', 'numerocontrat'],
  dateEcheance: ['echeance', 'dateecheance', 'dateeffet', 'effet'],
  natureActe: ['nature', 'natureacte', 'typeacte', 'acte', 'mouvement'],
  primeNette: ['primenette', 'prime', 'assiette', 'primehorstaxes', 'pnette'],
  taux: ['taux', 'tauxcommission', 'tx', 'tauxcom'],
  commission: ['commission', 'montantcommission', 'com', 'commissionbrute'],
};

const OBLIGATOIRES: ChampBordereau[] = ['numeroPolice', 'primeNette', 'commission'];

/** Libellés de nature d'acte rencontrés dans les exports compagnies. */
const NATURES: Record<string, NatureActe> = {
  an: 'AFFAIRE_NOUVELLE', affairenouvelle: 'AFFAIRE_NOUVELLE', nouvelle: 'AFFAIRE_NOUVELLE', souscription: 'AFFAIRE_NOUVELLE',
  ren: 'RENOUVELLEMENT', renouvellement: 'RENOUVELLEMENT', terme: 'RENOUVELLEMENT', echeance: 'RENOUVELLEMENT',
  av: 'AVENANT', avenant: 'AVENANT',
  annulation: 'ANNULATION', resiliation: 'ANNULATION', ann: 'ANNULATION',
  ris: 'RISTOURNE', ristourne: 'RISTOURNE', remboursement: 'RISTOURNE',
};

export interface ErreurLigne {
  ligne: number; // numéro de ligne dans le fichier (1 = en-têtes)
  message: string;
}

export interface ResultatLecture {
  lignes: (LigneBordereau & { ligneFichier: number })[];
  erreurs: ErreurLigne[];
  separateur: string;
  colonnes: Partial<Record<ChampBordereau, number>>;
}

export function normaliserEntete(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Découpe une ligne CSV (guillemets doubles, "" échappé). */
export function decouperLigneCSV(ligne: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let dansGuillemets = false;
  for (let i = 0; i < ligne.length; i++) {
    const ch = ligne[i];
    if (dansGuillemets) {
      if (ch === '"' && ligne[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') dansGuillemets = false;
      else cur += ch;
    } else if (ch === '"') dansGuillemets = true;
    else if (ch === sep) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function detecterSeparateur(entete: string): string {
  const candidats = [';', '\t', ','];
  return candidats.map((s) => ({ s, n: decouperLigneCSV(entete, s).length })).sort((a, b) => b.n - a.n)[0].s;
}

/**
 * Montant d'export compagnie → millimes. Accepte « 1 420,000 », « 1.420,000 », « 1420.5 »,
 * « -40,000 », « (40,000) » (négatif comptable). Refuse plus de 3 décimales.
 */
export function lireMontant(brut: string): Millimes {
  let s = brut.replace(/[\s  ]/g, '').replace(/(DT|TND)$/i, '');
  let negatif = false;
  if (/^\(.*\)$/.test(s)) { negatif = true; s = s.slice(1, -1); }
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, ''); // « 1.420,000 »
  const m = parseTND(s);
  return negatif ? -Math.abs(m) : m;
}

/** Taux en pourcentage (« 12 », « 12,5 », « 12,50 % ») → bps. */
export function lireTaux(brut: string): Bps {
  const s = brut.replace(/[\s%]/g, '').replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) throw new RangeError(`Taux invalide : « ${brut} »`);
  const [ent, dec = ''] = s.split('.');
  return Number(ent) * 100 + Number(dec.padEnd(2, '0'));
}

/** Date JJ/MM/AAAA, JJ-MM-AAAA ou AAAA-MM-JJ → ISO. */
export function lireDate(brut: string): string {
  let m = /^(\d{2})[/.-](\d{2})[/.-](\d{4})$/.exec(brut);
  const iso = m ? `${m[3]}-${m[2]}-${m[1]}` : /^\d{4}-\d{2}-\d{2}$/.test(brut) ? brut : null;
  if (!iso) throw new RangeError(`Date invalide : « ${brut} »`);
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)!;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) throw new RangeError(`Date inexistante : « ${brut} »`);
  return iso;
}

export function lireNature(brut: string | undefined, commission: Millimes): NatureActe {
  if (!brut) return commission < 0 ? 'ANNULATION' : 'RENOUVELLEMENT';
  const n = NATURES[normaliserEntete(brut)];
  if (!n) throw new RangeError(`Nature d'acte inconnue : « ${brut} »`);
  return n;
}

export function lireBordereauCSV(
  texte: string,
  mapping: Partial<Record<ChampBordereau, string>> = {},
): ResultatLecture {
  const lignesFichier = texte.replace(/^﻿/, '').split(/\r?\n/);
  const idxEntete = lignesFichier.findIndex((l) => l.trim() !== '');
  if (idxEntete < 0) return { lignes: [], erreurs: [{ ligne: 1, message: 'Fichier vide' }], separateur: ';', colonnes: {} };
  const sep = detecterSeparateur(lignesFichier[idxEntete]);
  const entetes = decouperLigneCSV(lignesFichier[idxEntete], sep).map(normaliserEntete);

  const colonnes: Partial<Record<ChampBordereau, number>> = {};
  for (const champ of Object.keys(ALIAS_COLONNES) as ChampBordereau[]) {
    const alias = mapping[champ] ? [normaliserEntete(mapping[champ]!)] : ALIAS_COLONNES[champ];
    const i = entetes.findIndex((e) => alias.includes(e));
    if (i >= 0) colonnes[champ] = i;
  }
  const manquantes = OBLIGATOIRES.filter((c) => colonnes[c] === undefined);
  if (manquantes.length) {
    return { lignes: [], erreurs: [{ ligne: idxEntete + 1, message: `Colonnes obligatoires introuvables : ${manquantes.join(', ')}` }], separateur: sep, colonnes };
  }

  const lignes: ResultatLecture['lignes'] = [];
  const erreurs: ErreurLigne[] = [];
  for (let i = idxEntete + 1; i < lignesFichier.length; i++) {
    if (lignesFichier[i].trim() === '') continue;
    const cel = decouperLigneCSV(lignesFichier[i], sep);
    const v = (c: ChampBordereau) => (colonnes[c] !== undefined ? cel[colonnes[c]!] || undefined : undefined);
    // Lignes de total / sous-total en fin d'export : ignorées explicitement.
    if (!v('numeroPolice') && cel.some((x) => /^(sous-?)?total/i.test(x))) continue;
    try {
      if (!v('numeroPolice')) throw new RangeError('N° de police manquant');
      const commission = lireMontant(v('commission') ?? '');
      lignes.push({
        ligneFichier: i + 1,
        numeroQuittance: v('numeroQuittance'),
        numeroPolice: v('numeroPolice')!,
        dateEcheance: v('dateEcheance') ? lireDate(v('dateEcheance')!) : undefined,
        natureActe: lireNature(v('natureActe'), commission),
        primeNette: lireMontant(v('primeNette') ?? ''),
        commission,
        taux: v('taux') ? lireTaux(v('taux')!) : undefined,
      });
    } catch (e) {
      erreurs.push({ ligne: i + 1, message: (e as Error).message });
    }
  }
  return { lignes, erreurs, separateur: sep, colonnes };
}
