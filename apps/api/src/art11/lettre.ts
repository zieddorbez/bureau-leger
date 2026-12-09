import type { Adresse } from '@bureau/core';

interface DonneesLettre {
  agence: { nom: string; adresse: Adresse; registreCGA: string };
  compagnie: string;
  client: string;
  adresse: Adresse;
  police: string;
  quittance: string;
  echeance: string;
  montant: string;
  date: string;
  delai: number;
  delaiResiliation: number;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const adr = (a: Adresse) => `${esc(a.ligne1)}<br>${esc(a.codePostal)} ${esc(a.ville)}`;

/**
 * Gabarit de lettre de mise en demeure (Art. 11 du Code des assurances).
 * ⚠ Texte à faire valider par un juriste avant usage réel (voir README, hypothèses 1 à 6).
 */
export function lettreMiseEnDemeure(langue: 'FR' | 'AR', d: DonneesLettre): string {
  const fr = langue === 'FR';
  const corps = fr
    ? `<p>Madame, Monsieur,</p>
<p>Sauf erreur de notre part, la prime de votre contrat n° <b>${esc(d.police)}</b> souscrit auprès de <b>${esc(d.compagnie)}</b>,
échue le <b>${esc(d.echeance)}</b> (quittance n° ${esc(d.quittance)}), reste impayée à ce jour pour un montant de <b class="num">${esc(d.montant)}</b>.</p>
<p>Conformément à l'article 11 du Code des assurances, nous vous mettons en demeure de régler cette somme.
À défaut de paiement dans un délai de <b>${d.delai} jours</b> à compter de l'envoi de la présente lettre, la garantie de votre
contrat sera <b>suspendue</b>. L'assureur pourra ensuite résilier le contrat ${d.delaiResiliation} jours après l'expiration de ce délai.</p>
<p>Le paiement peut être effectué à notre bureau ou par virement en rappelant la référence de quittance.</p>
<p>Veuillez agréer, Madame, Monsieur, l'expression de nos salutations distinguées.</p>`
    : `<p>سيدتي، سيدي،</p>
<p>نعلمكم أن قسط عقد التأمين عدد <b>${esc(d.police)}</b> المبرم مع <b>${esc(d.compagnie)}</b>،
الحال أجله في <b class="num">${esc(d.echeance)}</b> (الوصل عدد ${esc(d.quittance)})، لم يقع خلاصه إلى حد هذا التاريخ، والمبلغ المتخلد قدره <b class="num">${esc(d.montant)}</b>.</p>
<p>وطبقًا للفصل 11 من مجلة التأمين، نتولى بمقتضى هذه الرسالة التنبيه عليكم بخلاص المبلغ المذكور.
وفي صورة عدم الخلاص في أجل <b>${d.delai} يومًا</b> من تاريخ إرسال هذه الرسالة، يقع <b>تعليق الضمان</b>،
ويمكن للمؤمن فسخ العقد بعد ${d.delaiResiliation} أيام من انقضاء هذا الأجل.</p>
<p>يمكن الخلاص بمكتبنا أو عن طريق تحويل بنكي مع ذكر مرجع الوصل.</p>
<p>وتفضلوا بقبول فائق الاحترام.</p>`;
  return `<!doctype html><html lang="${fr ? 'fr' : 'ar'}" dir="${fr ? 'ltr' : 'rtl'}"><head><meta charset="utf-8">
<title>${fr ? 'Mise en demeure' : 'تنبيه'} ${esc(d.quittance)}</title>
<style>body{font-family:"IBM Plex Sans","IBM Plex Sans Arabic",Arial,sans-serif;max-width:720px;margin:40px auto;line-height:1.6;color:#111}
.entete{display:flex;justify-content:space-between;gap:24px}.dest{margin:32px 0;${fr ? 'margin-left:50%' : 'margin-right:50%'}}
.num{direction:ltr;unicode-bidi:isolate}h1{font-size:18px;text-transform:uppercase}small{color:#555}</style></head><body>
<div class="entete"><div><b>${esc(d.agence.nom)}</b><br>${adr(d.agence.adresse)}<br><small>${fr ? 'Agent général · Registre CGA n°' : 'وكيل عام · سجل الهيئة العامة للتأمين عدد'} ${esc(d.agence.registreCGA)}</small></div>
<div>${fr ? 'Le' : 'في'} <span class="num">${esc(d.date)}</span></div></div>
<div class="dest"><b>${fr ? 'LETTRE RECOMMANDÉE AVEC ACCUSÉ DE RÉCEPTION' : 'رسالة مضمونة الوصول مع الإعلام بالبلوغ'}</b><br><br>${esc(d.client)}<br>${adr(d.adresse)}</div>
<h1>${fr ? 'Objet : mise en demeure de payer (article 11 du Code des assurances)' : 'الموضوع: تنبيه بالخلاص (الفصل 11 من مجلة التأمين)'}</h1>
${corps}
<p style="margin-top:48px">${esc(d.agence.nom)}</p></body></html>`;
}
