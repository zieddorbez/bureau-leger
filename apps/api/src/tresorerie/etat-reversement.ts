interface DonneesEtat {
  agence: string;
  compagnie: string;
  mandat: string;
  date: string;
  periode: string;
  dateLimite: string;
  lignes: { date: string; police: string; quittance: string; client: string; recu: string; mode: string; montant: string; commission: string }[];
  brut: string;
  commissions: string;
  net: string;
  compensation: boolean;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** État de reversement des primes encaissées, joint au virement à la compagnie. */
export function etatReversement(d: DonneesEtat): string {
  const lignes = d.lignes.map((l) => `<tr><td>${esc(l.date)}</td><td>${esc(l.police)}</td><td>${esc(l.quittance)}</td><td>${esc(l.client)}</td><td>${esc(l.recu)} · ${esc(l.mode)}</td><td class="n">${esc(l.montant)}</td>${d.compensation ? `<td class="n">${esc(l.commission)}</td>` : ''}</tr>`).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>État de reversement ${esc(d.compagnie)}</title>
<style>body{font:13px/1.5 'IBM Plex Sans',Arial,sans-serif;max-width:900px;margin:32px auto;color:#1a1a1a}table{border-collapse:collapse;width:100%;margin:16px 0}th,td{border:1px solid #ccc;padding:5px 7px;text-align:start}th{background:#f3f3f3}.n{text-align:end;font-family:'IBM Plex Mono',monospace;white-space:nowrap}</style></head><body>
<h1 style="font-size:18px">État de reversement des primes encaissées</h1>
<p><strong>${esc(d.agence)}</strong> → <strong>${esc(d.compagnie)}</strong> · mandat n° ${esc(d.mandat)}<br>
Encaissements du ${esc(d.periode)} · établi le ${esc(d.date)} · à reverser au plus tard le <strong>${esc(d.dateLimite)}</strong></p>
<table><thead><tr><th>Encaissé le</th><th>Police</th><th>Quittance</th><th>Client</th><th>Reçu · mode</th><th class="n">Prime encaissée</th>${d.compensation ? '<th class="n">Commission retenue</th>' : ''}</tr></thead>
<tbody>${lignes}</tbody></table>
<table style="width:auto;margin-inline-start:auto"><tr><th>Total des primes encaissées</th><td class="n">${esc(d.brut)}</td></tr>
${d.compensation ? `<tr><th>Commissions nettes retenues (compensation)</th><td class="n">− ${esc(d.commissions)}</td></tr>` : ''}
<tr><th>Montant du virement</th><td class="n"><strong>${esc(d.net)}</strong></td></tr></table>
${d.compensation ? '<p style="font-size:12px;color:#555">Compensation des commissions selon la clause du mandat. Commissions nettes de la retenue à la source.</p>' : ''}
</body></html>`;
}
