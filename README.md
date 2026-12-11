# Bureau Léger — MVP (tranches 1 à 5)

SaaS de gestion de cabinet d'Agent Général d'Assurance en Tunisie. Cette tranche livre un premier
parcours complet et testé : **client KYC → police → quittance (décomposition de prime, commission,
RAS) → encaissement → automate Article 11 → tableau de bord « Action du Jour »**, puis (tranche 2)
**commissions du mois → import du bordereau compagnie → rapprochement → réclamation → contrôle du certificat de RAS**,
puis (tranche 3) **trésorerie à deux poches : reversements aux compagnies, chèques et traites, compte propre, prévisionnel 30/60/90 jours**,
puis (tranche 4) **sinistres (déclaration, pièces, étapes, lien de suivi pour l'assuré) et registre des réclamations clients**,
puis (tranche 5) **vraie connexion avec code à 6 chiffres et cloisonnement des données par agence dans PostgreSQL**.

```
packages/core   Règles métier pures (TND en millimes, TUA, Art. 11, commissions/RAS, bordereaux, calendrier tunisien)
apps/api        API REST NestJS + Prisma + PostgreSQL (port 4000, préfixe /api/v1)
apps/web        Interface Next.js 15 + Tailwind, FR / AR (RTL) (port 3000)
docs/           Dossier de conception (architecture, règles, API, maquette, plan de tests)
```

## Démarrer en local

Prérequis : Node.js ≥ 22.12, PostgreSQL 16 (ou `docker compose up -d`).

```bash
npm install
cp apps/api/.env.example apps/api/.env          # puis renseigner les 2 clés : openssl rand -hex 32
npm run build -w packages/core
cd apps/api && npx prisma migrate deploy        # crée aussi le rôle bureau_app (sans connexion)
psql -U postgres -c "ALTER ROLE bureau_app LOGIN PASSWORD 'changez-moi'"   # même mot de passe que DATABASE_URL
npm run build && npm run db:seed && npm start   # API sur :4000
cd apps/web && npm run build && npm start                                                   # Web sur :3000
```

Ouvrez http://localhost:3000 et connectez-vous avec `agent@demo.tn` (ou `assistant@demo.tn`, `comptable@demo.tn`),
mot de passe `Demo-Bureau-2026`. À la première connexion, scannez le QR code avec Google Authenticator,
Microsoft Authenticator ou Aegis, puis notez les 10 codes de secours.
Les données de démonstration sont **fictives** et datées par rapport au jour du seed : il y a toujours
une suspension « demain », un dossier résiliable, une LRAR à envoyer, un KYC expiré, etc.

## Tests

```bash
npm test -w packages/core        # 89 tests des règles métier (aucune dépendance)
# API : crée une base bureau_test (createdb bureau_test), copie .env en .env.test avec DATABASE_URL et DIRECT_URL vers bureau_test, puis
npm test -w apps/api             # 111 tests : 102 d'intégration sur une vraie base PostgreSQL + 6 sur la cryptographie (TOTP, scrypt) + 3 sur le contrôle de la configuration
```

Les tests d'intégration couvrent : RBAC (401/403, comptable en lecture seule), KYC (CIN, étranger,
mineur, personne morale, chiffrement et masquage de la CIN, doublons), mandat obligatoire (Art. 69-70),
décomposition au millime, barème + RAS, priorisation Action du Jour, Art. 11 de bout en bout
(J+20 couvert, J+21 suspendu, attestation refusée, paiement = remise en vigueur, résiliation réservée,
LRAR refusée si l'adresse a changé), plafond espèces, séparation des flux de trésorerie, journaux
inaltérables et chaîne d'audit vérifiable. Tranche 2 : rapprochement du bordereau d'exemple (chaque type
d'écart chiffré), import unique par fichier, refus motivé d'un fichier illisible, renonciation réservée à
l'agent avec motif, courrier de réclamation, certificat de RAS conforme ou non, cartes Action du Jour.
Tranche 4 : déclaration hors délai et sinistre pendant une suspension Art. 11, pièces obligatoires bloquant
l'étape suivante, lien de suivi (vue sans montant, jeton révoqué refusé), numérotation continue du registre
sous accès concurrent, réponse défavorable sans voie de recours refusée, export CSV du registre.
Tranche 5 : vecteurs officiels TOTP (RFC 4226 et 6238), même réponse pour une adresse inconnue et un
mauvais mot de passe, verrouillage après 5 échecs, code rejoué refusé, code de secours à usage unique,
révocation et expiration des sessions, mot de passe provisoire bloquant, coupure d'accès immédiate,
et le cloisonnement vérifié dans la base elle-même (aucune ligne sans agence, écriture pour une autre
agence refusée par PostgreSQL, secrets de connexion inaccessibles au rôle applicatif). Tous les tests
d'intégration des tranches 1 à 4 passent désormais par une vraie connexion et sous RLS.
Tranche 6 : relevé dont les soldes ne se suivent pas refusé, même fichier importé deux fois, période déjà
couverte, rupture de solde avec le relevé précédent, remise groupée de deux chèques reconnue et chèques
passés « encaissés », pointage manuel au montant exact, dépointage, frais bancaires seule écriture admise
sur le compte tiers, état de rapprochement équilibré, journal équilibré et export CSV, clôture refusée
tant que des lignes restent à traiter, puis mois figé par PostgreSQL même pour le propriétaire du schéma.
Tranche 7 : inscription sans rien créer avant confirmation, mot de passe jamais stocké en clair, même réponse
pour une adresse ou un cabinet déjà inscrits, lien à usage unique, démarrage refusé tant qu'il manque un mandat
ou un taux, taux général obligatoire, barème d'un cabinet invisible et non modifiable par un autre (RLS),
quittance calculée au barème du cabinet, mot de passe oublié (sessions fermées, code TOTP toujours exigé).

## Ce que fait la tranche 1

| Domaine | Fonctionnel |
|---|---|
| Clients & KYC | Création particulier/entreprise avec contrôles CGA 2019-02, CIN chiffrée (AES-256-GCM) et recherchable par empreinte, historique des adresses, statut KYC (pièces manquantes/expirées) |
| Polices | Création avec contrôle du mandat, déclaration de risque horodatée, véhicule et visite technique |
| Quittances | Simulation en direct, émission avec TUA/fonds/timbre paramétrés et versionnés, commission au barème le plus spécifique, RAS 15 % |
| Encaissements | Espèces (plafond), chèque/traite (portefeuille valeurs), virement, carte, e-Dinar ; reçu numéroté ; écriture au **compte tiers** |
| Article 11 | Automate quotidien (cron 00h05 Africa/Tunis), lettre de mise en demeure FR/AR archivée (SHA-256), enregistrement du recommandé, AR, suspension J+21, blocage des attestations, résiliation (agent titulaire), recouvrement, journal inaltérable |
| Action du Jour | Top 10 priorisé + indicateurs (compte tiers, commissions du mois, balance âgée, dossiers Art. 11) |
| Conformité technique | Journal d'audit chaîné et inaltérable (Loi 2004-63 art. 19), contraintes SQL (TTC cohérent, flux tiers), erreurs RFC 7807 |

## Ce qu'ajoute la tranche 2

| Domaine | Fonctionnel |
|---|---|
| Commissions | Écran mensuel : brutes, RAS, nettes, par compagnie et par quittance (reprises négatives incluses), statut Attendue / Rapprochée / Écart |
| Import de bordereau | CSV de la compagnie (séparateur `;` `,` ou tabulation, montants `1 420,000` / `1.420,000` / `(40,000)`, taux en %, dates JJ/MM/AAAA), en-têtes reconnus par alias ou mapping par compagnie (`Compagnie.formatBordereau`), lignes illisibles listées avec leur motif, fichier archivé (SHA-256) et importable une seule fois |
| Rapprochement | Attendues : quittances encaissées jusqu'à la fin de la période et pas encore rapprochées (un oubli du mois précédent reste réclamable). Écarts typés et chiffrés : commission manquante, taux erroné, assiette différente, ligne inconnue, reprise non justifiée, doublon |
| Suivi des écarts | Courrier de réclamation pré-rempli (un clic), statuts Ouvert / Réclamé / Régularisé / Accepté ; renoncer à une commission est réservé à l'agent titulaire, motif obligatoire |
| Certificat de RAS | Pièce archivée, montant comparé à la RAS calculée ligne à ligne et sur le total (la plus proche est retenue, pour éviter les faux écarts d'arrondi) |
| Action du Jour | Carte « Écarts bordereau » (montant en jeu) et « Certificat de RAS non conforme » |

Fichier d'exemple à importer sur la démo : `docs/exemples/bordereau-compagnie-demo-a.csv` (Compagnie Démo A, période du mois courant).

## Ce qu'ajoute la tranche 3

| Domaine | Fonctionnel |
|---|---|
| Reversements | Primes encaissées non reversées par compagnie, date limite = fin du mois du plus ancien encaissement + délai du mandat (avancée au jour ouvrable précédent), état de reversement archivé, virement enregistré par l'agent titulaire seulement. Compensation des commissions nettes si le mandat le prévoit (`Mandat.compensationCommissions`) |
| Chèques et traites | Coffre → remis en banque → encaissé, ou rejeté (motif obligatoire). Un rejet annule l'encaissement, rouvre l'Article 11, débite le compte tiers et avertit si la prime était déjà reversée |
| Compte propre | Commissions perçues sur bordereau (écart signalé), commissions compensées, dépenses et recettes du cabinet, charges fixes mensuelles |
| Prévisionnel | Projection jour par jour sur 30, 60 ou 90 jours, poches jamais additionnées, point bas du compte propre et alerte si négatif |
| Garde-fous en base | Primes, reversements et rejets interdits sur le compte propre ; charges interdites sur le compte tiers ; reversement jamais négatif ; un encaissement n'est reversé qu'une fois |
| Action du Jour | Cartes « Reversement en retard / à préparer », « Virement à effectuer », « Chèque rejeté » ; indicateur des effets à remettre |

Hypothèses de la tranche 3, à confirmer avec chaque compagnie et l'expert-comptable : délai de reversement (30 j par défaut, 15 j pour la Compagnie Démo B), compensation des commissions nettes de RAS, paiement des commissions 30 jours après la fin du mois du bordereau.

## Ce qu'ajoute la tranche 4

| Domaine | Fonctionnel |
|---|---|
| Déclaration de sinistre | Contrôle du délai de déclaration (jours ouvrables, plus court pour le vol), de la période du contrat et de la couverture Article 11 à la date du sinistre : une suspension ou une résiliation est signalée en rouge sur le dossier |
| Pièces | Liste des pièces requises selon la branche, la nature, le dommage corporel et la présence d'un tiers ; dépôt PDF/JPEG/PNG (5 Mo) archivé avec empreinte SHA-256 ; une pièce obligatoire manquante bloque le passage à l'étape suivante |
| Étapes | Déclaration → expert → expertise/devis → recours IDA (si convention) → validation de l'indemnité → règlement → clôture, avec seuil de relance par étape et historique inaltérable |
| Suivi par l'assuré | Lien personnel valable 30 jours (seule son empreinte est stockée, un nouveau lien révoque l'ancien) : l'assuré voit l'étape et envoie ses pièces depuis son téléphone, sans montant ni donnée personnelle |
| Registre des réclamations | Numéro continu par année (`REC-2026-0001`), aucune suppression ni modification des champs d'origine (garanti en base), accusé de réception et réponse motivée générés en français ou en arabe selon le client, réponse réservée à l'agent titulaire, export CSV avec signalement des trous de numérotation |
| Action du Jour | Cartes « Pièces sinistre à réclamer », « Sinistre à relancer » et « Réclamation : accusé / réponse à envoyer » (5 jours avant l'échéance ou en retard) |

Hypothèses de la tranche 4, à faire valider : délai de déclaration de 5 jours ouvrables (2 pour le vol), seuils de relance par étape, et pour les réclamations (circulaire CGA 2023-01) accusé sous 10 jours ouvrables et réponse sous 60 jours calendaires. Tous sont des paramètres modifiables (`SINISTRES`, `RECLAMATIONS`).

## Ce qu'ajoute la tranche 5

| Domaine | Fonctionnel |
|---|---|
| Connexion | E-mail + mot de passe (scrypt), puis code à 6 chiffres d'une application d'authentification (TOTP, standard RFC 6238, sans dépendance externe). Activation obligatoire à la première connexion par QR code, 10 codes de secours à usage unique. Même message pour une adresse inconnue et un mauvais mot de passe |
| Protection | Verrouillage 15 min après 5 échecs, 5 essais par étape de code, code déjà utilisé refusé, secret TOTP chiffré (AES-256-GCM), jetons jamais stockés en clair (empreinte SHA-256), chaque connexion et échec inscrit au journal d'audit |
| Sessions | Jeton opaque gardé par le serveur web dans un cookie httpOnly (le navigateur ne le voit jamais). Fin après 2 h d'inactivité ou 12 h au plus. Page « Mon compte » : changer son mot de passe (ferme les autres sessions), voir et fermer ses sessions, se déconnecter |
| Équipe | Page réservée à l'agent titulaire : ajouter un assistant ou un comptable (mot de passe provisoire affiché une fois, à changer avant tout accès), couper l'accès (déconnexion immédiate), réinitialiser un accès après perte de téléphone |
| Cloisonnement | Row Level Security PostgreSQL sur les 38 tables métier. L'API se connecte avec le rôle `bureau_app`, sans privilège de contournement ; chaque requête s'exécute dans une transaction limitée à l'agence de l'utilisateur. Un oubli de filtre dans le code ne peut plus exposer les données d'un autre cabinet. Les secrets de connexion et l'historique des migrations sont hors de portée du rôle applicatif |

Choix à noter : des sessions côté serveur plutôt que des JWT, pour pouvoir couper un accès instantanément (téléphone volé, départ d'un assistant). Les durées (2 h, 12 h, 5 essais, 15 min) sont des réglages de sécurité dans `apps/api/src/auth/securite.ts`, pas des obligations légales connues : à ajuster avec vous.

## Ce qu'ajoute la tranche 6

| Domaine | Fonctionnel |
|---|---|
| Import du relevé | Page « Banque » : CSV exporté depuis la banque en ligne, pour le compte tiers et le compte propre. Lignes d'en-tête de la banque ignorées, colonnes Débit/Crédit ou montant signé, dates JJ/MM/AAAA, montants « 1 234,567 ». Le solde de début plus les opérations doit donner le solde de fin, et le relevé doit suivre le précédent (sinon : relevé manquant signalé). Fichier d'origine archivé, import unique |
| Rapprochement automatique | Quatre passes : montant + référence (n° de reçu, de quittance ou de chèque dans le libellé), montant + date proche, remise de chèques du même bordereau, total de plusieurs écritures. Une correspondance ambiguë est « à confirmer », jamais validée seule. Un crédit en banque fait passer les chèques remis à « encaissé » |
| Lignes à traiter | Confirmer, refuser, pointer à la main (le total coché doit être exact), ou enregistrer l'écriture manquante depuis la ligne (frais bancaires, charge, produit). Sur le compte tiers, seuls les frais bancaires s'enregistrent ainsi : une prime reçue se saisit sur sa quittance |
| État de rapprochement | Solde banque, écritures du cabinet pas encore en banque (chèques au coffre signalés s'ils sont anciens), lignes non enregistrées, solde ajusté et écart. Au premier relevé d'un compte, l'historique est repris et l'écart d'ouverture affiché |
| Comptabilité | Page « Comptabilité » : journal de banque du mois en partie double (journaux BQT et BQP, OD pour la retenue à la source), balance par compte, téléchargement CSV (séparateur « ; », virgule décimale, compatible Excel) pour l'expert-comptable |
| Clôture mensuelle | Réservée à l'agent titulaire, une fois le mois écoulé, toutes les lignes traitées et l'écart à zéro. Le journal est archivé, et PostgreSQL refuse ensuite tout ajout, modification ou suppression d'écriture de ce mois, même hors application |
| Action du Jour | Carte « relevé à rapprocher » et rappel de clôture du mois écoulé |

Le seed importe un relevé de démonstration du compte tiers : trois lignes se rapprochent seules (remise groupée, chèque crédité puis impayé), deux restent à traiter (un versement à pointer, des frais de tenue de compte). Exemple de format : `docs/exemples/releve-bancaire-format.csv`.

Hypothèses de la tranche 6, à faire valider par votre expert-comptable avant le premier envoi : numéros de comptes (5321 banque compte tiers, 5322 banque compte propre, 4671 compagnies mandantes, 7061 commissions, 4365 retenue à la source subie, 6270 frais bancaires, 4710 compte d'attente…) inspirés du système comptable des entreprises, modifiables par le paramètre `PLAN_COMPTABLE` ; retenue à la source comptée le mois où les commissions sont perçues ; fenêtre de rapprochement de 10 jours avant et 3 jours après la date de banque. Formats de relevé testés sur un modèle générique : un export réel de votre banque permettra de vérifier la lecture.

## Ce qu'ajoute la tranche 7

| Domaine | Fonctionnel |
|---|---|
| Inscription | Page publique « Inscrire mon cabinet » (lien depuis la connexion) : raison sociale, matricule fiscal, n° du registre CGA, adresse, téléphone, agent titulaire et mot de passe. Rien n'est créé avant l'ouverture du lien reçu par courriel (24 h, usage unique, consommé au clic et non à l'ouverture de la page). Adresse ou cabinet déjà inscrits : même réponse à l'écran, explication par courriel |
| Démarrage | Le nouvel agent titulaire active son code à 6 chiffres, puis arrive sur l'assistant de démarrage : profil et régime fiscal, mandats (référentiel des compagnies ou compagnie ajoutée), taux de commission (taux général + taux par branche, datés), RIB des deux comptes (clé contrôlée en avertissement), équipe. Le tableau de bord s'ouvre une fois les étapes obligatoires faites. Page « Paramètres » ensuite |
| Barèmes par cabinet | Les taux sont désormais propres à chaque cabinet (cloisonnés par RLS) ; un nouveau barème daté clôt l'ancien la veille, les quittances passées gardent leur taux |
| Mot de passe oublié | Lien de 30 minutes à usage unique, même réponse si l'adresse est inconnue, toutes les sessions fermées après le changement, courriel d'avertissement, et le code à 6 chiffres reste exigé |
| Courriels | Envoi SMTP si `SMTP_URL` est renseigné (ex. `smtps://utilisateur:motdepasse@smtp.fournisseur.tn:465`, expéditeur `COURRIEL_EXPEDITEUR`), liens construits avec `URL_WEB`. Sans SMTP, les courriels restent dans la table `CourrielSortant` (lisible par le propriétaire du schéma uniquement) : en développement, `psql … -c 'select texte from "CourrielSortant" order by "creeLe" desc limit 1'` |

À la mise en ligne : placer un serveur mandataire (nginx, Caddy) devant le site, qui écrase l'en-tête `X-Forwarded-For` avec l'adresse réelle du visiteur. Les formulaires publics sont limités par adresse (10 inscriptions et 10 demandes de lien par heure) ; sans mandataire, toutes les demandes paraissent venir du serveur web et partagent cette limite.

Hypothèses de la tranche 7, à vérifier : format du matricule fiscal (7 chiffres + lettre clé, puis code TVA, catégorie et établissement ; la lettre clé n'est pas recalculée), formule de la clé RIB (97 − (18 premiers chiffres × 100) mod 97, en avertissement seulement), liste indicative des compagnies (migration `20261126111000_referentiel_compagnies`, à vérifier auprès du CGA), régimes fiscaux proposés (réel ou forfaitaire) et taux de retenue de 15 % par défaut, à confirmer par l'expert-comptable de chaque cabinet. Les conditions d'utilisation et la politique de confidentialité (loi organique 2004-63) restent à rédiger avec un juriste avant toute ouverture au public.

## Ce qu'ajoute la tranche 8

| Domaine | Fonctionnel |
|---|---|
| Consentement | Sur la fiche client, accord ou retrait par canal (SMS, WhatsApp) avec sa preuve (accord oral, autorisation signée, demande du client). Registre daté en ajout seul (`Consentement`, finalités `RELANCES_SMS` et `RELANCES_WHATSAPP`) : aucun message ne part sans accord pour le canal |
| Modèles FR/AR | Renouvellement, prime impayée, pièces de sinistre (avec un lien de dépôt neuf), visite technique, chèque ou traite rejeté, message libre. Langue du client, nom du cabinet en tête, « Répondez STOP » en fin de SMS. Les SMS en français sont ramenés à l'alphabet GSM (« n° » devient « no », « ê » devient « e ») pour tenir en 160 caractères ; l'arabe passe en 70 caractères par SMS. Compteur de SMS facturés à la saisie |
| Envoi | Bouton « Prévenir le client » sur les cartes de l'Action du Jour (renouvellement, visite technique, effet rejeté, pièces de sinistre), avec le dernier message envoyé ; message libre depuis la fiche client. Canal préféré du cabinet (WhatsApp puis SMS par défaut), repli sur l'autre canal, pas de SMS vers un fixe, pas de double envoi en 10 minutes |
| Relances automatiques | À activer dans « Messages » : chaque jour ouvrable à 10 h, dans la plage horaire du cabinet (9 h-19 h par défaut). Renouvellement J-30 et J-7, impayé J+3 et J+10 (arrêtées dès l'envoi de la mise en demeure Art. 11), visite technique J-15 et J-3, pièces de sinistre au plus une fois par semaine. Rattrapage de 2 jours après une interruption, jamais de doublon (clé objet + seuil). La liste des clients non relancés et la raison s'affichent |
| Suivi | Journal des envois (statut, coût en SMS, compteurs du mois), réponses des clients. Accusés de livraison et réponses reçus par webhooks signés. Une réponse STOP (STOP, ARRÊT, توقف…) inscrit le numéro sur la liste d'opposition de la plateforme et retire l'accord ; seul un nouvel accord recueilli par le cabinet la lève |

**Brancher les fournisseurs** (variables de `apps/api/.env`, sans elles les messages sont « Simulés ») :

- SMS par Twilio : `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_SMS_FROM` (nom d'expéditeur, numéro ou service `MG…`). Un agrégateur tunisien peut remplacer Twilio derrière la même interface (`apps/api/src/messages/fournisseurs.ts`).
- WhatsApp par l'API Cloud de Meta : `META_WA_TOKEN`, `META_WA_PHONE_ID`, `META_WA_APP_SECRET`, `META_WA_VERIFY_TOKEN`. Hors fenêtre de 24 h, Meta n'accepte que des modèles approuvés : déclarer chez Meta `bl_renouvellement`, `bl_impaye`, `bl_pieces_sinistre`, `bl_visite_technique`, `bl_effet_rejete` en `fr` et `ar`, avec les variables `{{1}}`, `{{2}}`… dans l'ordre de `MODELES` (`packages/core/src/messages.ts`). Autres noms : `META_WA_MODELES` (JSON).
- `URL_API_PUBLIQUE` : adresse publique de l'API. Le mandataire doit exposer `/api/v1/webhooks/` (seule partie de l'API ouverte à Internet) ; URL de rappel Twilio `…/api/v1/webhooks/twilio`, webhook Meta `…/api/v1/webhooks/meta`.

Hypothèses de la tranche 8, à vérifier : préfixes mobiles tunisiens 2, 4, 5 et 9 (paramètre `PREFIXES_MOBILES_TN`) ; consentement exigé par canal, au titre de la loi organique 2004-63 (à confirmer avec un juriste et l'INPDP) ; un STOP vaut pour tous les cabinets de la plateforme, qui partagent l'expéditeur ; textes arabes à faire relire par le cabinet. Un SMS ne remplace jamais la lettre recommandée de l'Article 11.

## Ce qu'ajoute la tranche 9 : mise en ligne

Guide complet : [docs/mise-en-ligne.md](docs/mise-en-ligne.md). **Essai sur son ordinateur : `sh deploiement/local.sh` (sous Windows, dans PowerShell : `powershell -ExecutionPolicy Bypass -File deploiement\local.ps1`), puis https://localhost:8443** (courriels de test sur http://localhost:8025). En résumé :

| Domaine | Fonctionnel |
|---|---|
| Installation | `Dockerfile` (cibles `api` et `web`) et `deploiement/docker-compose.yml` : PostgreSQL, API, site, Caddy (HTTPS automatique) et sauvegardes. Une commande : `docker compose -f deploiement/docker-compose.yml up -d --build` |
| Démarrage sûr | L'API refuse de démarrer en production si la configuration est dangereuse (cloisonnement contourné, clés absentes ou factices, adresse non https, pas de SMTP…), applique les migrations, active le compte `bureau_app` et installe le référentiel légal sans rien écraser. Données de démonstration refusées en production |
| Sécurité | Seul le site est exposé ; l'API n'est joignable de l'extérieur que pour les accusés SMS/WhatsApp signés. HSTS, politique de sécurité du contenu, cadres interdits, cookies `Secure`, adresse réelle du visiteur transmise à l'API (`TRUST_PROXY=uniquelocal`) |
| Exploitation | Sonde `/api/v1/sante` (base et stockage) utilisée par Docker, journaux JSON, arrêt propre |
| Sauvegardes | Base et fichiers chaque nuit, relues après écriture, conservées 14 jours ; script de restauration testé sur une installation entièrement effacée |

Essai réalisé dans Docker : installation à neuf, inscription d'un cabinet, démarrage, création d'un client ; sauvegarde ;
suppression de tous les conteneurs et volumes ; restauration ; reconnexion et client retrouvé (CIN toujours déchiffrable).

À décider ou mettre en place : hébergeur (en Tunisie ou non, au regard de la loi 2004-63), copie des sauvegardes hors du
serveur, supervision externe, et conservation des deux clés de chiffrement hors du serveur.

## Pas encore fait (tranches suivantes)

- Back-office de la plateforme (suspension d'un cabinet, facturation de l'abonnement), conditions d'utilisation et déclaration auprès de l'INPDP.
- Téléversement et OCR des pièces (CIN, carte grise, RNE), coffre-fort S3 chiffré.
- File BullMQ/Redis pour les tâches planifiées et les nouvelles tentatives d'envoi ; agrégateur SMS tunisien ; conversation WhatsApp bidirectionnelle dans l'application.
- Import de bordereaux et relevés Excel, PDF ou formats bancaires structurés (aujourd'hui : CSV ; un export Excel « Enregistrer sous CSV » suffit). Connexion directe aux banques.
- Traduction arabe complète des écrans (aujourd'hui : interface générale et lettres de mise en demeure).

## Hypothèses légales

Les taux et délais non vérifiés sur le texte officiel sont des **paramètres** (`ParametreLegal`,
`verifie = false`), à faire valider par un juriste et l'expert-comptable. Voir `docs/README.md`.
