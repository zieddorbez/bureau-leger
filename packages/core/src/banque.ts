/**
 * Relevés bancaires : lecture CSV, rapprochement automatique avec la trésorerie du cabinet,
 * état de rapprochement et écritures comptables.
 *
 * Convention de sens (identique à MouvementTresorerie) : CREDIT = entrée d'argent sur le compte,
 * DEBIT = sortie. Sur un relevé, la colonne « Crédit » de la banque est donc un CREDIT ici.
 */
import type { Millimes } from './money.ts';
import { decouperLigneCSV, lireDate, lireMontant, normaliserEntete, type ErreurLigne } from './import-bordereau.ts';

export type Sens = 'DEBIT' | 'CREDIT';

export interface LigneReleveLue {
  numeroLigne: number;
  date: string;
  dateValeur?: string;
  libelle: string;
  reference?: string;
  sens: Sens;
  montant: Millimes; // toujours > 0
}

export interface ReleveLu {
  lignes: LigneReleveLue[];
  erreurs: ErreurLigne[];
  du?: string;
  au?: string;
  totalCredits: Millimes;
  totalDebits: Millimes;
  /** Soldes lus dans la colonne « Solde » si elle existe (premier solde avant la 1re ligne, dernier solde). */
  soldeDebutLu?: Millimes;
  soldeFinLu?: Millimes;
}

type ChampReleve = 'date' | 'dateValeur' | 'libelle' | 'reference' | 'debit' | 'credit' | 'montant' | 'solde';

const ALIAS_RELEVE: Record<ChampReleve, string[]> = {
  date: ['date', 'dateoperation', 'dateop', 'dateoper', 'datecomptable'],
  dateValeur: ['datevaleur', 'valeur', 'dtvaleur'],
  libelle: ['libelle', 'libelleoperation', 'operation', 'designation', 'description', 'motif'],
  reference: ['reference', 'ref', 'refoperation', 'numero', 'nopiece', 'piece', 'numerocheque'],
  debit: ['debit', 'debits', 'montantdebit', 'sortie', 'retrait'],
  credit: ['credit', 'credits', 'montantcredit', 'entree', 'versement'],
  montant: ['montant', 'mouvement', 'somme'],
  solde: ['solde', 'soldeapres', 'soldecomptable', 'nouveausolde'],
};

/**
 * Lit un relevé exporté du site de la banque (CSV, séparateur ; , ou tabulation).
 * Colonnes reconnues : Date, Date valeur, Libellé, Référence, Débit / Crédit (ou Montant signé), Solde.
 * Les lignes d'en-tête de banque avant le tableau et les lignes « Solde initial / final » sont ignorées.
 */
export function lireReleveCSV(texte: string): ReleveLu {
  const lignes = texte.replace(/^﻿/, '').split(/\r?\n/);
  // L'en-tête du tableau est la première ligne qui contient une colonne date ET (débit/crédit ou montant).
  let iEntete = -1;
  let sep = ';';
  let colonnes: Partial<Record<ChampReleve, number>> = {};
  for (let i = 0; i < Math.min(lignes.length, 30) && iEntete < 0; i++) {
    for (const s of [';', '\t', ',']) {
      const cellules = decouperLigneCSV(lignes[i], s).map(normaliserEntete);
      const c: Partial<Record<ChampReleve, number>> = {};
      cellules.forEach((cel, idx) => {
        for (const [champ, alias] of Object.entries(ALIAS_RELEVE) as [ChampReleve, string[]][]) {
          if (c[champ] === undefined && alias.includes(cel)) c[champ] = idx;
        }
      });
      if (c.date !== undefined && (c.montant !== undefined || (c.debit !== undefined && c.credit !== undefined))) {
        iEntete = i; sep = s; colonnes = c;
        break;
      }
    }
  }
  if (iEntete < 0) throw new RangeError('En-tête du relevé introuvable : il faut au moins les colonnes Date et Débit/Crédit (ou Montant)');

  const res: ReleveLu = { lignes: [], erreurs: [], totalCredits: 0, totalDebits: 0 };
  const soldes: { idx: number; solde: Millimes; montantSigne: Millimes }[] = [];
  for (let i = iEntete + 1; i < lignes.length; i++) {
    const brut = lignes[i];
    if (!brut.trim() || /^[;,\t\s]*$/.test(brut)) continue;
    const cel = decouperLigneCSV(brut, sep);
    const v = (c: ChampReleve) => (colonnes[c] !== undefined ? (cel[colonnes[c]!] ?? '').trim() : '');
    const libelle = v('libelle');
    if (!v('date') && /solde|total/i.test(brut)) continue;
    if (/^(solde|total|report)/i.test(libelle) && !v('debit') && !v('credit') && !v('montant')) continue;
    try {
      const date = lireDate(v('date'));
      let montantSigne: Millimes;
      if (colonnes.montant !== undefined && colonnes.debit === undefined) {
        montantSigne = lireMontant(v('montant'));
      } else {
        const d = v('debit') ? Math.abs(lireMontant(v('debit'))) : 0;
        const c = v('credit') ? Math.abs(lireMontant(v('credit'))) : 0;
        if (d && c) throw new RangeError('Débit et crédit renseignés sur la même ligne');
        montantSigne = c - d;
      }
      if (montantSigne === 0) throw new RangeError('Montant nul');
      const l: LigneReleveLue = {
        numeroLigne: i + 1, date, libelle: libelle || '(sans libellé)', sens: montantSigne > 0 ? 'CREDIT' : 'DEBIT', montant: Math.abs(montantSigne),
      };
      if (v('dateValeur')) l.dateValeur = lireDate(v('dateValeur'));
      if (v('reference')) l.reference = v('reference');
      res.lignes.push(l);
      if (l.sens === 'CREDIT') res.totalCredits += l.montant; else res.totalDebits += l.montant;
      if (v('solde')) soldes.push({ idx: res.lignes.length - 1, solde: lireMontant(v('solde')), montantSigne });
    } catch (e) {
      res.erreurs.push({ ligne: i + 1, message: (e as Error).message });
    }
  }
  if (res.lignes.length) {
    const dates = res.lignes.map((l) => l.date).sort();
    res.du = dates[0];
    res.au = dates[dates.length - 1];
  }
  if (soldes.length) {
    // Le relevé peut être trié du plus récent au plus ancien : on prend le solde de la ligne la plus ancienne et de la plus récente.
    const parDate = [...soldes].sort((a, b) => res.lignes[a.idx].date.localeCompare(res.lignes[b.idx].date) || a.idx - b.idx);
    const premier = parDate[0];
    const croissant = soldes[0].idx === premier.idx;
    res.soldeDebutLu = premier.solde - premier.montantSigne;
    res.soldeFinLu = (croissant ? soldes[soldes.length - 1] : soldes[0]).solde;
  }
  return res;
}

/** Solde d'ouverture + mouvements = solde de clôture ? Retourne l'écart (0 si cohérent). */
export function controlerSoldes(soldeDebut: Millimes, soldeFin: Millimes, lignes: readonly { sens: Sens; montant: Millimes }[]): Millimes {
  const net = lignes.reduce((s, l) => s + (l.sens === 'CREDIT' ? l.montant : -l.montant), 0);
  return soldeDebut + net - soldeFin;
}

// --- Rapprochement -------------------------------------------------------------

export interface EcritureCandidate {
  id: string;
  date: string;
  sens: Sens;
  montant: Millimes;
  categorie: string;
  /** Références à chercher dans le libellé bancaire : n° de chèque, référence de virement… */
  references: string[];
  /** Regroupement naturel côté cabinet : remise de chèques d'un même jour, versement d'espèces… */
  groupe?: string;
}

export interface LigneARapprocher {
  id: string;
  date: string;
  sens: Sens;
  montant: Millimes;
  libelle: string;
  reference?: string;
}

export type MotifAppariement = 'MONTANT_ET_REFERENCE' | 'MONTANT_ET_DATE' | 'REMISE_GROUPEE' | 'SOMME_D_ECRITURES';

export interface Appariement {
  ligneId: string;
  ecritureIds: string[];
  motif: MotifAppariement;
  /** Sûr : appliqué automatiquement. À confirmer : plusieurs combinaisons possibles ou date éloignée. */
  certitude: 'SUR' | 'A_CONFIRMER';
}

export interface ParamsRapprochement {
  /** L'écriture du cabinet précède la banque de N jours au plus (délai d'encaissement d'une remise). */
  joursAvant: number;
  /** La banque peut précéder l'écriture du cabinet (saisie tardive) de N jours au plus. */
  joursApres: number;
  /** Nombre maximal d'écritures dans une combinaison recherchée par somme. */
  maxCombinaison: number;
}

export const PARAMS_RAPPROCHEMENT_DEFAUT: ParamsRapprochement = { joursAvant: 10, joursApres: 3, maxCombinaison: 8 };

function ecartJours(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

function normRef(s: string): string {
  return s.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

function contientReference(l: LigneARapprocher, e: EcritureCandidate): boolean {
  const texte = normRef(`${l.libelle} ${l.reference ?? ''}`);
  return e.references.some((r) => {
    const n = normRef(r);
    return n.length >= 4 && texte.includes(n);
  });
}

/** Toutes les combinaisons (taille ≥ 2) dont la somme vaut `cible`. Recherche bornée. */
function combinaisons(items: EcritureCandidate[], cible: Millimes, max: number, limite = 3): EcritureCandidate[][] {
  const trouvees: EcritureCandidate[][] = [];
  const tries = [...items].sort((a, b) => b.montant - a.montant);
  const pile: EcritureCandidate[] = [];
  let essais = 0;
  const explorer = (debut: number, reste: Millimes) => {
    if (trouvees.length >= limite || essais++ > 200_000) return;
    if (reste === 0 && pile.length >= 2) { trouvees.push([...pile]); return; }
    if (reste <= 0 || pile.length >= max) return;
    for (let i = debut; i < tries.length; i++) {
      if (tries[i].montant > reste) continue;
      pile.push(tries[i]);
      explorer(i + 1, reste - tries[i].montant);
      pile.pop();
    }
  };
  explorer(0, cible);
  return trouvees;
}

/**
 * Rapproche des lignes de relevé et des écritures du cabinet, dans cet ordre de confiance :
 * 1. même sens, même montant, référence (n° de chèque, de virement…) retrouvée dans le libellé ;
 * 2. même sens, même montant, date compatible, une seule écriture possible ;
 * 3. remise groupée : un groupe complet (chèques remis le même jour) dont le total égale la ligne ;
 * 4. somme d'écritures (versement d'espèces de plusieurs reçus) : appliquée seulement si une seule combinaison existe.
 * Une écriture ne sert qu'une fois. Les cas ambigus sont proposés « à confirmer », jamais appliqués d'office.
 */
export function rapprocherReleve(lignes: readonly LigneARapprocher[], ecritures: readonly EcritureCandidate[], p: ParamsRapprochement = PARAMS_RAPPROCHEMENT_DEFAUT): Appariement[] {
  const libres = new Map(ecritures.map((e) => [e.id, e]));
  const resultat: Appariement[] = [];
  const fenetre = (l: LigneARapprocher, e: EcritureCandidate) => {
    const d = ecartJours(e.date, l.date); // > 0 : l'écriture précède la banque
    return d <= p.joursAvant && d >= -p.joursApres;
  };
  const candidats = (l: LigneARapprocher) => [...libres.values()].filter((e) => e.sens === l.sens && fenetre(l, e));
  const prendre = (l: LigneARapprocher, es: EcritureCandidate[], motif: MotifAppariement, certitude: Appariement['certitude']) => {
    es.forEach((e) => libres.delete(e.id));
    resultat.push({ ligneId: l.id, ecritureIds: es.map((e) => e.id), motif, certitude });
  };
  const restantes = [...lignes].sort((a, b) => a.date.localeCompare(b.date) || b.montant - a.montant);
  const passe = (f: (l: LigneARapprocher) => boolean) => {
    for (let i = restantes.length - 1; i >= 0; i--) if (f(restantes[i])) restantes.splice(i, 1);
  };
  // Passe 1 : montant + référence (la référence prime sur la date, mais reste dans une fenêtre élargie).
  passe((l) => {
    const c = [...libres.values()].filter((e) => e.sens === l.sens && e.montant === l.montant && Math.abs(ecartJours(e.date, l.date)) <= 45 && contientReference(l, e));
    if (c.length !== 1) return false;
    prendre(l, c, 'MONTANT_ET_REFERENCE', 'SUR');
    return true;
  });
  // Passe 2 : montant exact, une seule écriture dans la fenêtre de dates.
  passe((l) => {
    const c = candidats(l).filter((e) => e.montant === l.montant);
    if (c.length === 0) return false;
    if (c.length === 1) { prendre(l, c, 'MONTANT_ET_DATE', 'SUR'); return true; }
    // Plusieurs écritures identiques : la plus proche en date, à confirmer.
    c.sort((a, b) => Math.abs(ecartJours(a.date, l.date)) - Math.abs(ecartJours(b.date, l.date)));
    prendre(l, [c[0]], 'MONTANT_ET_DATE', 'A_CONFIRMER');
    return true;
  });
  // Passe 3 : remise groupée complète.
  passe((l) => {
    const groupes = new Map<string, EcritureCandidate[]>();
    for (const e of candidats(l)) if (e.groupe) groupes.set(e.groupe, [...(groupes.get(e.groupe) ?? []), e]);
    const ok = [...groupes.values()].filter((g) => g.length >= 2 && g.reduce((s, e) => s + e.montant, 0) === l.montant);
    if (ok.length !== 1) return false;
    prendre(l, ok[0], 'REMISE_GROUPEE', 'SUR');
    return true;
  });
  // Passe 4 : somme d'écritures quelconques.
  passe((l) => {
    const c = combinaisons(candidats(l), l.montant, p.maxCombinaison);
    if (c.length === 0) return false;
    prendre(l, c[0], 'SOMME_D_ECRITURES', c.length === 1 ? 'SUR' : 'A_CONFIRMER');
    return true;
  });
  return resultat;
}

/** Suggestion pour une ligne de relevé restée sans écriture. */
export function suggererLigne(l: { sens: Sens; libelle: string; montant: Millimes }, compte: 'TIERS' | 'PROPRE'): { categorie?: string; message: string } {
  const lib = normaliserEntete(l.libelle);
  const frais = /frais|commission|com|agios|interet|tva|timbre|cotisation|abonnement|tenuedecompte|carte/.test(lib);
  if (l.sens === 'DEBIT' && frais) {
    return compte === 'TIERS'
      ? { categorie: 'FRAIS_BANCAIRES', message: 'Frais bancaires prélevés sur le compte tiers : ils sont à la charge du cabinet. Enregistrez-les puis compensez-les par un virement depuis le compte propre.' }
      : { categorie: 'FRAIS_BANCAIRES', message: 'Frais bancaires : à enregistrer en charge du cabinet.' };
  }
  if (l.sens === 'CREDIT' && compte === 'TIERS') {
    return { message: 'Entrée non expliquée sur le compte tiers : virement d’un assuré non encore enregistré ? Saisissez l’encaissement sur la quittance concernée.' };
  }
  if (l.sens === 'CREDIT') return { categorie: 'AUTRE_PRODUIT', message: 'Entrée sur le compte propre : commissions perçues (à enregistrer sur le bordereau) ou autre produit.' };
  return { categorie: 'AUTRE_CHARGE', message: 'Sortie non expliquée : charge du cabinet à enregistrer, ou opération à contester auprès de la banque.' };
}

// --- État de rapprochement ----------------------------------------------------

export interface EtatRapprochement {
  soldeBanque: Millimes;
  soldeComptable: Millimes;
  /** Écritures du cabinet pas encore passées en banque (chèques remis non crédités, virements émis non débités). */
  creditsEnTransit: Millimes;
  debitsEnTransit: Millimes;
  /** Lignes bancaires pas encore enregistrées par le cabinet. */
  creditsBanqueNonEnregistres: Millimes;
  debitsBanqueNonEnregistres: Millimes;
  soldeBanqueAjuste: Millimes;
  ecart: Millimes;
}

/**
 * Méthode classique : solde banque + écritures cabinet en transit − lignes banque non enregistrées = solde comptable.
 * Un écart non nul signale une erreur de saisie ou une ligne mal rapprochée.
 */
export function etatRapprochement(
  soldeBanque: Millimes,
  soldeComptable: Millimes,
  ecrituresNonPointees: readonly { sens: Sens; montant: Millimes }[],
  lignesNonRapprochees: readonly { sens: Sens; montant: Millimes }[],
): EtatRapprochement {
  const s = (xs: readonly { sens: Sens; montant: Millimes }[], sens: Sens) => xs.filter((x) => x.sens === sens).reduce((t, x) => t + x.montant, 0);
  const e = {
    soldeBanque, soldeComptable,
    creditsEnTransit: s(ecrituresNonPointees, 'CREDIT'), debitsEnTransit: s(ecrituresNonPointees, 'DEBIT'),
    creditsBanqueNonEnregistres: s(lignesNonRapprochees, 'CREDIT'), debitsBanqueNonEnregistres: s(lignesNonRapprochees, 'DEBIT'),
  };
  const soldeBanqueAjuste = soldeBanque + e.creditsEnTransit - e.debitsEnTransit - e.creditsBanqueNonEnregistres + e.debitsBanqueNonEnregistres;
  return { ...e, soldeBanqueAjuste, ecart: soldeBanqueAjuste - soldeComptable };
}

// --- Écritures comptables -------------------------------------------------------

export interface PlanComptable {
  /** Compte de banque par nature de compte de trésorerie. */
  banque: { TIERS: string; PROPRE: string };
  /** Compte de contrepartie par catégorie de mouvement. */
  contreparties: Record<string, string>;
  /** Contrepartie par défaut si une catégorie n'est pas paramétrée. */
  attente: string;
  /** Retenue à la source subie sur commissions (créance sur l'État) et produit de commissions. */
  rasSubie: string;
  commissions: string;
  libelles: Record<string, string>;
}

/**
 * Plan proposé — À FAIRE VALIDER par l'expert-comptable (Système comptable des entreprises tunisien,
 * numéros et intitulés non vérifiés). Paramètre `PLAN_COMPTABLE`.
 */
export const PLAN_COMPTABLE_DEFAUT: PlanComptable = {
  banque: { TIERS: '5321', PROPRE: '5322' },
  contreparties: {
    PRIME_ENCAISSEE: '4671', REVERSEMENT: '4671', COMMISSION_COMPENSEE: '4671', REMBOURSEMENT_CLIENT: '4671', REJET_EFFET: '4671',
    COMMISSION_NETTE: '7061', AUTRE_PRODUIT: '7580',
    LOYER: '6132', SALAIRES: '6400', CNSS: '6470', IMPOTS: '6600', ABONNEMENTS: '6260', FOURNITURES: '6060', FRAIS_BANCAIRES: '6270', AUTRE_CHARGE: '6580',
  },
  attente: '4710',
  rasSubie: '4365',
  commissions: '7061',
  libelles: {
    '5321': 'Banque — compte tiers (primes des compagnies)', '5322': 'Banque — compte propre', '4671': 'Compagnies mandantes — primes à reverser',
    '7061': 'Commissions d’intermédiation', '7580': 'Autres produits', '6132': 'Loyers', '6400': 'Salaires', '6470': 'Charges sociales (CNSS)', '6600': 'Impôts et taxes',
    '6260': 'Abonnements et télécommunications', '6060': 'Fournitures', '6270': 'Services bancaires', '6580': 'Autres charges', '4710': 'Compte d’attente à régulariser',
    '4365': 'État — retenues à la source subies',
  },
};

export interface MouvementComptable {
  id: string;
  date: string;
  nature: 'TIERS' | 'PROPRE';
  sens: Sens;
  montant: Millimes;
  categorie: string;
  piece?: string;
}

export interface LigneJournal {
  journal: 'BQT' | 'BQP' | 'OD';
  date: string;
  piece: string;
  compte: string;
  libelle: string;
  debit: Millimes;
  credit: Millimes;
}

/**
 * Écritures en partie double d'un mois : chaque mouvement de trésorerie donne deux lignes (banque / contrepartie),
 * puis une écriture d'opérations diverses ramène les commissions au brut en constatant la RAS subie.
 */
export function ecrituresDuMois(mouvements: readonly MouvementComptable[], rasDuMois: Millimes, finDeMois: string, plan: PlanComptable = PLAN_COMPTABLE_DEFAUT): { lignes: LigneJournal[]; totalDebit: Millimes; totalCredit: Millimes; enAttente: number } {
  const lignes: LigneJournal[] = [];
  let enAttente = 0;
  const tries = [...mouvements].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const m of tries) {
    const banque = plan.banque[m.nature];
    let contre = plan.contreparties[m.categorie];
    if (!contre) { contre = plan.attente; enAttente++; }
    const journal = m.nature === 'TIERS' ? 'BQT' : 'BQP';
    const piece = m.piece || m.id.slice(0, 8);
    const libelle = `${LIBELLES_CATEGORIES[m.categorie] ?? m.categorie}${m.piece ? ` ${m.piece}` : ''}`.slice(0, 80);
    const entree = m.sens === 'CREDIT';
    lignes.push({ journal, date: m.date, piece, compte: banque, libelle, debit: entree ? m.montant : 0, credit: entree ? 0 : m.montant });
    lignes.push({ journal, date: m.date, piece, compte: contre, libelle, debit: entree ? 0 : m.montant, credit: entree ? m.montant : 0 });
  }
  if (rasDuMois > 0) {
    const piece = `RAS-${finDeMois.slice(0, 7)}`;
    lignes.push({ journal: 'OD', date: finDeMois, piece, compte: plan.rasSubie, libelle: 'Retenue à la source sur commissions perçues', debit: rasDuMois, credit: 0 });
    lignes.push({ journal: 'OD', date: finDeMois, piece, compte: plan.commissions, libelle: 'Retenue à la source sur commissions perçues', debit: 0, credit: rasDuMois });
  }
  const totalDebit = lignes.reduce((s, l) => s + l.debit, 0);
  const totalCredit = lignes.reduce((s, l) => s + l.credit, 0);
  return { lignes, totalDebit, totalCredit, enAttente };
}

export const LIBELLES_CATEGORIES: Record<string, string> = {
  PRIME_ENCAISSEE: 'Prime encaissée', REVERSEMENT: 'Reversement compagnie', COMMISSION_COMPENSEE: 'Commission compensée', REMBOURSEMENT_CLIENT: 'Remboursement client',
  REJET_EFFET: 'Effet rejeté', COMMISSION_NETTE: 'Commissions nettes', AUTRE_PRODUIT: 'Autre produit', LOYER: 'Loyer', SALAIRES: 'Salaires', CNSS: 'CNSS',
  IMPOTS: 'Impôts et taxes', ABONNEMENTS: 'Abonnements', FOURNITURES: 'Fournitures', FRAIS_BANCAIRES: 'Frais bancaires', AUTRE_CHARGE: 'Autre charge',
};

/** Montant en millimes → « 1234,567 » (format attendu par les logiciels comptables tunisiens courants). */
export function montantComptable(m: Millimes): string {
  const signe = m < 0 ? '-' : '';
  const a = Math.abs(m);
  return `${signe}${Math.floor(a / 1000)},${String(a % 1000).padStart(3, '0')}`;
}

/** Export CSV du journal (séparateur ;, BOM pour Excel). */
export function journalCSV(lignes: readonly LigneJournal[], plan: PlanComptable = PLAN_COMPTABLE_DEFAUT): string {
  const q = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const iso = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const entete = 'Journal;Date;Pièce;Compte;Intitulé du compte;Libellé;Débit;Crédit';
  const corps = lignes.map((l) => [l.journal, iso(l.date), q(l.piece), l.compte, q(plan.libelles[l.compte] ?? ''), q(l.libelle), l.debit ? montantComptable(l.debit) : '', l.credit ? montantComptable(l.credit) : ''].join(';'));
  return `﻿${[entete, ...corps].join('\r\n')}\r\n`;
}
