import type { Adresse } from '@bureau/core';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

interface Base {
  langue: 'FR' | 'AR';
  agence: { nom: string; adresse: Adresse; registreCGA: string };
  client: string;
  adresse: Adresse;
  numero: string;
  reception: string;
  objet: string;
  date: string;
}

function page(langue: 'FR' | 'AR', titre: string, corps: string) {
  const ar = langue === 'AR';
  return `<!doctype html><html lang="${ar ? 'ar' : 'fr'}" dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${esc(titre)}</title>
<style>body{font:14px/1.7 ${ar ? "'IBM Plex Sans Arabic'," : ''}'IBM Plex Sans',Arial,sans-serif;max-width:760px;margin:40px auto;color:#1a1a1a}.ent{display:flex;justify-content:space-between;gap:24px}.ltr{direction:ltr;unicode-bidi:isolate}</style></head><body>${corps}</body></html>`;
}

const entete = (b: Base) => `<div class="ent"><div><strong>${esc(b.agence.nom)}</strong><br>${esc(b.agence.adresse.ligne1)}<br>${esc(b.agence.adresse.codePostal)} ${esc(b.agence.adresse.ville)}<br>CGA <span class="ltr">${esc(b.agence.registreCGA)}</span></div>
<div>${esc(b.client)}<br>${esc(b.adresse.ligne1)}<br>${esc(b.adresse.codePostal)} ${esc(b.adresse.ville)}</div></div>`;

/** Accusé de réception d'une réclamation (gabarit à faire valider, hypothèse README n° 15). */
export function accuseReclamation(b: Base & { dateLimiteReponse: string }): string {
  if (b.langue === 'AR') {
    return page('AR', `إشعار بالاستلام ${b.numero}`, `${entete(b)}
<p>تونس في <span class="ltr">${esc(b.date)}</span></p>
<p><strong>الموضوع : إشعار باستلام شكايتكم عدد <span class="ltr">${esc(b.numero)}</span></strong></p>
<p>سيدتي، سيدي،</p>
<p>نُعلمكم أننا تلقّينا بتاريخ <span class="ltr">${esc(b.reception)}</span> شكايتكم المتعلقة بـ : «${esc(b.objet)}». وقد تمّ تسجيلها بسجلّ الشكايات تحت العدد المذكور أعلاه.</p>
<p>سنوافيكم بردّ معلّل في أجل أقصاه <span class="ltr">${esc(b.dateLimiteReponse)}</span>.</p>
<p>مع فائق الاحترام،</p><p>${esc(b.agence.nom)}</p>`);
  }
  return page('FR', `Accusé de réception ${b.numero}`, `${entete(b)}
<p>Tunis, le ${esc(b.date)}</p>
<p><strong>Objet : accusé de réception de votre réclamation n° ${esc(b.numero)}</strong></p>
<p>Madame, Monsieur,</p>
<p>Nous avons bien reçu le ${esc(b.reception)} votre réclamation relative à : « ${esc(b.objet)} ». Elle est inscrite à notre registre des réclamations sous le numéro ci-dessus.</p>
<p>Nous vous adresserons une réponse motivée au plus tard le ${esc(b.dateLimiteReponse)}.</p>
<p>Veuillez agréer, Madame, Monsieur, l’expression de nos salutations distinguées.</p><p>${esc(b.agence.nom)}</p>`);
}

export function reponseReclamation(b: Base & { reponse: string; issue: string }): string {
  const paragraphes = b.reponse.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  if (b.langue === 'AR') {
    const issue = { FAVORABLE: 'قبول', PARTIELLEMENT_FAVORABLE: 'قبول جزئي', DEFAVORABLE: 'رفض' }[b.issue] ?? b.issue;
    return page('AR', `ردّ على الشكاية ${b.numero}`, `${entete(b)}
<p>تونس في <span class="ltr">${esc(b.date)}</span></p>
<p><strong>الموضوع : ردّ على شكايتكم عدد <span class="ltr">${esc(b.numero)}</span> بتاريخ <span class="ltr">${esc(b.reception)}</span></strong></p>
<p>سيدتي، سيدي،</p>${paragraphes}<p>القرار : <strong>${esc(issue)}</strong></p>
<p>مع فائق الاحترام،</p><p>${esc(b.agence.nom)}</p>`);
  }
  const issue = { FAVORABLE: 'favorable', PARTIELLEMENT_FAVORABLE: 'partiellement favorable', DEFAVORABLE: 'défavorable' }[b.issue] ?? b.issue;
  return page('FR', `Réponse à la réclamation ${b.numero}`, `${entete(b)}
<p>Tunis, le ${esc(b.date)}</p>
<p><strong>Objet : réponse à votre réclamation n° ${esc(b.numero)} du ${esc(b.reception)}</strong></p>
<p>Madame, Monsieur,</p>${paragraphes}<p>Issue de votre réclamation : <strong>${esc(issue)}</strong>.</p>
<p>Veuillez agréer, Madame, Monsieur, l’expression de nos salutations distinguées.</p><p>${esc(b.agence.nom)}</p>`);
}
