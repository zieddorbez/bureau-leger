/** Paramètres de sécurité (à ajuster avec le responsable sécurité ; pas d'exigence légale connue sur ces valeurs). */
export const SECURITE = {
  dureeSessionHeures: 12, // une journée de travail, puis reconnexion
  inactiviteMinutes: 120,
  dureeDefiMinutes: 10,
  tentativesDefi: 5,
  echecsAvantVerrou: 5,
  verrouMinutes: 15,
  dureeLienReinitialisationMinutes: 30,
};
