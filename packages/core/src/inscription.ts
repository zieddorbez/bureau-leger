/**
 * Inscription et démarrage d'un cabinet : contrôles de format (matricule fiscal, RIB) et
 * liste des étapes de configuration. Aucune règle légale n'est certifiée ici : les formats
 * sont des contrôles de saisie, à confirmer (voir README, hypothèses de la tranche 7).
 */

export interface ResultatMatricule {
  ok: boolean;
  /** Forme normalisée « 1234567/A/M/000 » (ou « 1234567A » si seul l'identifiant est saisi). */
  normalise?: string;
  erreur?: string;
}

/**
 * Matricule fiscal tunisien : 7 chiffres, une lettre clé, puis éventuellement le code TVA (lettre),
 * le code catégorie (lettre) et le numéro d'établissement (3 chiffres).
 * La lettre clé n'est PAS recalculée : son algorithme n'a pas été vérifié sur une source officielle.
 */
export function validerMatriculeFiscal(saisie: string): ResultatMatricule {
  const s = saisie.toUpperCase().replace(/[\s./-]/g, '');
  const m = /^(\d{7})([A-Z])(?:([A-Z])([A-Z])(\d{3}))?$/.exec(s);
  if (!m) {
    return { ok: false, erreur: 'Format attendu : 7 chiffres et une lettre (ex. 1234567A), éventuellement suivis du code TVA, de la catégorie et de l’établissement (ex. 1234567/A/M/000)' };
  }
  const [, chiffres, cle, tva, categorie, etab] = m;
  return { ok: true, normalise: tva ? `${chiffres}/${cle}/${tva}/${categorie}/${etab}` : `${chiffres}${cle}` };
}

/** Identifiant fiscal seul (7 chiffres + lettre), pour détecter un cabinet déjà inscrit quelle que soit la forme saisie. */
export function identifiantFiscal(matricule: string): string {
  return matricule.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 8);
}

export interface ResultatRib {
  ok: boolean;
  normalise?: string;
  /** false si la clé de contrôle ne correspond pas : simple avertissement (saisie probablement erronée). */
  cleValide?: boolean;
  codeBanque?: string;
  erreur?: string;
}

/**
 * RIB tunisien : 20 chiffres (banque 2, agence 3, compte 13, clé 2).
 * Clé calculée comme 97 − ((18 premiers chiffres × 100) mod 97). Formule usuelle, non vérifiée sur le texte
 * de la Banque centrale : une clé différente produit un avertissement, jamais un refus.
 */
export function validerRIB(saisie: string): ResultatRib {
  const s = saisie.replace(/[\s.-]/g, '');
  if (!/^\d{20}$/.test(s)) return { ok: false, erreur: 'Un RIB tunisien compte 20 chiffres (banque, agence, compte, clé)' };
  const attendu = 97n - ((BigInt(s.slice(0, 18)) * 100n) % 97n);
  return {
    ok: true,
    normalise: `${s.slice(0, 2)} ${s.slice(2, 5)} ${s.slice(5, 18)} ${s.slice(18)}`,
    cleValide: attendu === BigInt(s.slice(18)),
    codeBanque: s.slice(0, 2),
  };
}

/** Calcule la clé d'un RIB à partir de ses 18 premiers chiffres (utile pour les jeux d'essai). */
export function cleRIB(dixHuitChiffres: string): string {
  return String(97n - ((BigInt(dixHuitChiffres) * 100n) % 97n)).padStart(2, '0');
}

export interface EtatConfiguration {
  profilComplet: boolean;
  mandats: { id: string; compagnie: string; nbBaremes: number }[];
  comptes: { nature: 'TIERS' | 'PROPRE'; rib: string | null }[];
  membres: number;
}

export interface EtapeConfiguration {
  code: 'PROFIL' | 'MANDATS' | 'BAREMES' | 'COMPTES' | 'EQUIPE';
  titre: string;
  faite: boolean;
  obligatoire: boolean;
  detail: string;
}

/** Étapes du démarrage. Le cabinet devient « actif » quand toutes les étapes obligatoires sont faites. */
export function etapesConfiguration(e: EtatConfiguration): { etapes: EtapeConfiguration[]; pret: boolean } {
  const sansBareme = e.mandats.filter((m) => m.nbBaremes === 0);
  const sansRib = e.comptes.filter((k) => !k.rib);
  const etapes: EtapeConfiguration[] = [
    { code: 'PROFIL', titre: 'Profil du cabinet', faite: e.profilComplet, obligatoire: true,
      detail: e.profilComplet ? 'Matricule fiscal, registre CGA, adresse et régime fiscal renseignés' : 'Compléter l’adresse, le téléphone et le régime fiscal' },
    { code: 'MANDATS', titre: 'Compagnies mandantes', faite: e.mandats.length > 0, obligatoire: true,
      detail: e.mandats.length ? `${e.mandats.length} mandat${e.mandats.length > 1 ? 's' : ''} : ${e.mandats.map((m) => m.compagnie).join(', ')}` : 'Ajouter au moins un mandat d’agent général (Art. 69-70)' },
    { code: 'BAREMES', titre: 'Taux de commission', faite: e.mandats.length > 0 && sansBareme.length === 0, obligatoire: true,
      detail: sansBareme.length ? `Taux à saisir pour : ${sansBareme.map((m) => m.compagnie).join(', ')}` : e.mandats.length ? 'Un barème par mandat' : 'Après les mandats' },
    { code: 'COMPTES', titre: 'Comptes bancaires', faite: sansRib.length === 0, obligatoire: false,
      detail: sansRib.length ? 'RIB du compte tiers et du compte propre, pour le rapprochement bancaire' : 'Compte tiers et compte propre renseignés' },
    { code: 'EQUIPE', titre: 'Équipe', faite: e.membres > 1, obligatoire: false,
      detail: e.membres > 1 ? `${e.membres} personnes` : 'Inviter un assistant ou le cabinet comptable (facultatif)' },
  ];
  return { etapes, pret: etapes.filter((x) => x.obligatoire).every((x) => x.faite) };
}
