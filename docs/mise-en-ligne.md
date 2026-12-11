# Mettre Bureau Léger en ligne

Ce guide installe la plateforme sur **un serveur Linux** avec Docker : la base PostgreSQL, l'API, le site,
le mandataire HTTPS (Caddy, certificat Let's Encrypt automatique) et les sauvegardes quotidiennes.
Taille indicative pour les premiers cabinets : 2 processeurs, 4 Go de mémoire, 40 Go de disque.

## 0. Essai sur votre ordinateur (localhost)

Prérequis : Docker Desktop (Windows, macOS) ou Docker sous Linux, démarré, et une copie du projet.

**Windows** : dans PowerShell, à la racine du projet :

```powershell
powershell -ExecutionPolicy Bypass -File deploiement\local.ps1          # 1er lancement (quelques minutes)
powershell -ExecutionPolicy Bypass -File deploiement\local.ps1 demo     # facultatif : cabinet de démonstration
powershell -ExecutionPolicy Bypass -File deploiement\local.ps1 arret    # arrêter ; les données restent
```

Si le projet a été cloné sous Windows avant le 12/12/2026, le recloner : les scripts avaient pris des fins de
ligne Windows (CRLF) qui les empêchaient de tourner dans Docker. Le fichier `.gitattributes` l'évite désormais.

**macOS, Linux** (ou Git Bash / WSL sous Windows) :

```sh
sh deploiement/local.sh          # 1er lancement : crée deploiement/.env, construit les images (quelques minutes)
sh deploiement/local.sh demo     # facultatif : cabinet de démonstration (agent@demo.tn / Demo-Bureau-2026)
sh deploiement/local.sh arret    # arrêter ; les données restent pour le prochain lancement
```

- Site : **https://localhost:8443**. Le certificat est local : le navigateur avertit la première fois, choisir
  « Continuer vers localhost ».
- Courriels de test (inscription, mot de passe oublié) : **http://localhost:8025**. Aucun courriel ne sort de la machine.
- Ports déjà pris ? Changer `PORT_HTTPS` (et `ADRESSE_PUBLIQUE` avec le même port) ou `PORT_COURRIELS` dans
  `deploiement/.env`, puis relancer. Les ports 8080 et 8090 ne sont pas utilisés.
- Les ports ne sont ouverts que sur cette machine (127.0.0.1), pas sur le réseau local.
- Le code à 6 chiffres se configure avec l'application d'authentification du téléphone, comme en production.
- Tout effacer pour repartir de zéro : `docker compose -f deploiement/docker-compose.yml -f deploiement/docker-compose.local.yml --env-file deploiement/.env down -v`, puis supprimer `deploiement/.env`.

## 1. Avant de commencer

- Un serveur avec Docker et le greffon `docker compose`. Hébergement en Tunisie ou à l'étranger : **à faire valider**
  au regard de la loi organique 2004-63 (transfert de données personnelles hors de Tunisie, autorisation de l'INPDP).
- Un nom de domaine (ex. `app.votre-domaine.tn`) dont l'enregistrement A pointe vers le serveur ; ports 80 et 443 ouverts.
- Un compte SMTP pour les courriels (inscription, mot de passe oublié) : sans lui, aucun cabinet ne peut s'inscrire.
- Facultatif : comptes Twilio (SMS) et Meta WhatsApp Business (voir le README, tranche 8).

## 2. Configuration

```sh
git clone <dépôt> bureau-leger && cd bureau-leger
cp deploiement/env.exemple deploiement/.env
chmod 600 deploiement/.env
openssl rand -hex 32   # à lancer quatre fois : MDP_PROPRIETAIRE, MDP_APPLICATION, CLE_CHIFFREMENT_HEX, CLE_HMAC_HEX
```

Remplir `deploiement/.env`. **Recopier `CLE_CHIFFREMENT_HEX` et `CLE_HMAC_HEX` dans un coffre (gestionnaire de mots de
passe, papier sous clé), hors du serveur.** Sans elles, les n° de CIN deviennent illisibles, même avec une sauvegarde.
Elles ne doivent jamais changer une fois des clients saisis.

## 3. Premier démarrage

```sh
docker compose -f deploiement/docker-compose.yml up -d --build
docker compose -f deploiement/docker-compose.yml ps      # api et web doivent passer « healthy »
```

Au démarrage, l'API :
1. **contrôle la configuration** et refuse de démarrer en cas d'oubli dangereux (même compte pour la base et l'application,
   clés absentes ou factices, adresse non https, pas de SMTP…) : le message exact est dans
   `docker compose -f deploiement/docker-compose.yml logs api` ;
2. applique les migrations de la base ;
3. active le compte applicatif `bureau_app` (soumis au cloisonnement entre cabinets) et installe le référentiel
   (paramètres légaux par défaut, jours fériés), sans jamais écraser une valeur existante.

Ouvrir `https://<DOMAINE>` : la page de connexion s'affiche, sans les comptes de démonstration.
Le premier cabinet s'inscrit par « Inscrire mon cabinet ». Les données de démonstration sont refusées en production.

## 4. Ce qui est exposé

| Adresse | Accès |
|---|---|
| `https://<DOMAINE>/…` | Le site (pages et formulaires) |
| `https://<DOMAINE>/api/v1/webhooks/…` | Accusés et réponses SMS/WhatsApp, authentifiés par signature |
| `https://<DOMAINE>/api/…` (le reste) | Fermé (404) : l'API n'est appelée que par le site, sur le réseau interne |
| Base de données, API, site | Réseau interne Docker uniquement |

Caddy remplace l'en-tête `X-Forwarded-For` par l'adresse réelle du visiteur : les limites des formulaires publics et le
journal d'audit voient la bonne adresse. Le site envoie HSTS, une politique de sécurité du contenu (aucun script tiers),
l'interdiction d'affichage dans un cadre et des cookies de session `Secure` et `HttpOnly`.

## 5. Sauvegardes

Le service `sauvegarde` exporte chaque jour à `HEURE_SAUVEGARDE` (heure de Tunis) la base (`bureau-AAAAMMJJ-HHMM.dump`,
relue après écriture) et les fichiers stockés (`stockage-….tar.gz`) dans `DOSSIER_SAUVEGARDES`, et supprime ceux de plus
de `RETENTION_JOURS` jours.

- Sauvegarde immédiate : `docker compose -f deploiement/docker-compose.yml exec sauvegarde sh /sauvegarde.sh maintenant`
- **Copie hors du serveur : à mettre en place** (rsync vers un second serveur, stockage objet chiffré…). Une sauvegarde
  qui reste sur le même disque ne protège pas d'une panne du serveur.
- **Restauration** (remplace toute la base, demande de taper `RESTAURER`) :
  ```sh
  sh deploiement/restaurer.sh deploiement/sauvegardes/bureau-AAAAMMJJ-HHMM.dump deploiement/sauvegardes/stockage-AAAAMMJJ-HHMM.tar.gz
  ```
  Sur un nouveau serveur : même `deploiement/.env` (mêmes clés), `docker compose … build`, puis la commande ci-dessus.
- Faire un **essai de restauration** chaque trimestre, sur un serveur de test.

## 6. Mises à jour

```sh
git pull
docker compose -f deploiement/docker-compose.yml exec sauvegarde sh /sauvegarde.sh maintenant
VERSION=$(git rev-parse --short HEAD) docker compose -f deploiement/docker-compose.yml up -d --build
```

Les migrations s'appliquent au redémarrage de l'API. Une coupure d'environ une minute est à prévoir : faire les mises à
jour hors des heures de bureau (et hors de 10 h, heure des relances automatiques).

## 7. Surveillance

- `GET /api/v1/sante` (interne) : base et stockage. Docker relance un conteneur qui ne répond plus.
- Journaux : `docker compose -f deploiement/docker-compose.yml logs -f api` (une ligne JSON par événement) et `caddy`.
- Tâches planifiées (dans l'API, une seule instance) : automate Article 11 à 0 h 05, relances SMS/WhatsApp à 10 h.
  **Ne lancer qu'un seul conteneur API**, sinon les tâches s'exécuteraient deux fois.
- À ajouter selon l'hébergeur : alerte en cas d'arrêt (sonde externe sur `https://<DOMAINE>/connexion`), surveillance de
  l'espace disque, alerte si aucune sauvegarde n'est apparue depuis 26 h.

## 8. Limites connues

- Un seul serveur, sans réplication de la base : une panne matérielle impose une restauration (perte possible
  jusqu'à 24 h de saisie). Pour réduire ce délai : archivage continu PostgreSQL (WAL) ou base gérée par l'hébergeur.
- Les polices de caractères viennent de Google Fonts (seul appel tiers des pages) ; elles peuvent être hébergées sur le
  serveur si l'avis juridique le demande.
- Le compte propriétaire de la base est le super-utilisateur de l'image PostgreSQL ; un compte propriétaire sans droits
  de super-utilisateur serait plus strict.
