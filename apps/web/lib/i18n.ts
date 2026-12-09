import 'server-only';
import { cookies } from 'next/headers';

export type Langue = 'fr' | 'ar';

const T = {
  fr: {
    marque: 'Bureau Léger', nav: { jour: 'Action du Jour', clients: 'Clients & KYC', art11: 'Article 11', commissions: 'Commissions', bordereaux: 'Bordereaux', tresorerie: 'Trésorerie', banque: 'Banque', comptabilite: 'Comptabilité', messages: 'Messages', sinistres: 'Sinistres', reclamations: 'Réclamations', equipe: 'Équipe', compte: 'Mon compte', demarrage: 'Démarrage', parametres: 'Paramètres' },
    bonjour: (n: string, k: number) => `Bonjour ${n}, ${k} action${k > 1 ? 's' : ''} ce matin`,
    sousTitre: 'Seules les décisions humaines apparaissent ici ; le reste est automatisé.',
    kTiers: 'Compte tiers · à reverser', kCom: 'Commissions nettes · mois', kBrutes: 'Brutes', kImpayes: 'Impayés · balance âgée', kArt11: 'Dossiers Article 11 actifs',
    priorisees: 'Actions priorisées', triees: 'Triées par risque juridique, urgence et montant', rebours: 'Compte à rebours Article 11', jours: 'j',
    rien: 'Aucune action en attente. Tout est à jour.', deconnexion: 'Se déconnecter', demo: 'Données de démonstration',
  },
  ar: {
    marque: 'المكتب الخفيف', nav: { jour: 'مهام اليوم', clients: 'الحرفاء والهوية', art11: 'الفصل 11', commissions: 'العمولات', bordereaux: 'كشوفات الشركات', tresorerie: 'الخزينة', banque: 'البنك', comptabilite: 'المحاسبة', messages: 'الرسائل', sinistres: 'الحوادث', reclamations: 'الشكايات', equipe: 'الفريق', compte: 'حسابي', demarrage: 'الانطلاق', parametres: 'الإعدادات' },
    bonjour: (n: string, k: number) => `صباح الخير ${n}، ${k} مهام هذا الصباح`,
    sousTitre: 'تظهر هنا القرارات البشرية فقط، والبقية آلية.',
    kTiers: 'حساب الغير · للتحويل', kCom: 'العمولات الصافية · الشهر', kBrutes: 'الخام', kImpayes: 'المستحقات حسب الأقدمية', kArt11: 'ملفات الفصل 11 النشطة',
    priorisees: 'المهام حسب الأولوية', triees: 'حسب الخطر القانوني والاستعجال والمبلغ', rebours: 'العد التنازلي للفصل 11', jours: 'ي',
    rien: 'لا توجد مهام معلّقة.', deconnexion: 'الخروج', demo: 'بيانات توضيحية',
  },
};

export async function langue(): Promise<Langue> {
  return (await cookies()).get('langue')?.value === 'ar' ? 'ar' : 'fr';
}
export async function textes() {
  return T[await langue()];
}
