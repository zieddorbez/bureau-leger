import type { Adresse } from '@bureau/core';

export const LIBELLES_ECART: Record<string, string> = {
  COMMISSION_MANQUANTE: 'Commission manquante',
  LIGNE_INCONNUE: 'Ligne inconnue au cabinet',
  TAUX_ERRONE: 'Taux de commission erroné',
  ASSIETTE_DIFFERENTE: 'Assiette (prime nette) différente',
  MONTANT_COMMISSION: 'Montant de commission différent',
  ANNULATION_NON_JUSTIFIEE: 'Reprise de commission non justifiée',
  DOUBLON: 'Ligne en double',
};

interface DonneesReclamation {
  agence: { nom: string; adresse: Adresse; registreCGA: string };
  compagnie: string;
  periode: string;
  date: string;
  ecarts: { type: string; police: string; quittance: string; detail: string; attendu: string; recu: string; impact: string }[];
  total: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Courrier de réclamation à la compagnie mandante, prêt à imprimer ou à joindre à un e-mail. */
export function lettreReclamation(d: DonneesReclamation): string {
  const lignes = d.ecarts.map((e) => `<tr><td>${esc(e.type)}</td><td>${esc(e.police)}</td><td>${esc(e.quittance)}</td><td class="n">${esc(e.attendu)}</td><td class="n">${esc(e.recu)}</td><td class="n">${esc(e.impact)}</td></tr><tr class="d"><td colspan="6">${esc(e.detail)}</td></tr>`).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Réclamation bordereau ${esc(d.periode)}</title>
<style>body{font:14px/1.5 'IBM Plex Sans',Arial,sans-serif;max-width:800px;margin:40px auto;color:#1a1a1a}table{border-collapse:collapse;width:100%;margin:16px 0}th,td{border:1px solid #ccc;padding:6px 8px;text-align:start}th{background:#f3f3f3}.n{text-align:end;font-family:'IBM Plex Mono',monospace;white-space:nowrap}.d td{border-top:0;color:#555;font-size:12px}.ent{display:flex;justify-content:space-between}</style></head><body>
<div class="ent"><div><strong>${esc(d.agence.nom)}</strong><br>${esc(d.agence.adresse.ligne1)}<br>${esc(d.agence.adresse.codePostal)} ${esc(d.agence.adresse.ville)}<br>Agent général, registre CGA n° ${esc(d.agence.registreCGA)}</div>
<div>À l’attention du service Commissions<br><strong>${esc(d.compagnie)}</strong></div></div>
<p>Tunis, le ${esc(d.date)}</p>
<p><strong>Objet : réclamation sur le bordereau de commissions de la période ${esc(d.periode)}</strong></p>
<p>Madame, Monsieur,</p>
<p>Le rapprochement de votre bordereau avec nos quittances fait apparaître les écarts suivants, que nous vous remercions de bien vouloir régulariser sur le prochain bordereau ou de nous justifier :</p>
<table><thead><tr><th>Nature de l’écart</th><th>Police</th><th>Quittance</th><th class="n">Attendu</th><th class="n">Reçu</th><th class="n">Impact</th></tr></thead><tbody>${lignes}</tbody>
<tfoot><tr><th colspan="5">Total réclamé</th><th class="n">${esc(d.total)}</th></tr></tfoot></table>
<p>Les montants s’entendent en commissions brutes, avant retenue à la source. Le détail de nos quittances et les justificatifs d’encaissement sont à votre disposition.</p>
<p>Veuillez agréer, Madame, Monsieur, l’expression de nos salutations distinguées.</p>
<p style="margin-top:48px">${esc(d.agence.nom)}</p>
</body></html>`;
}
