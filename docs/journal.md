# Journal de développement

Chaque étape est consignée ici : ce qui a été fait, pourquoi, et comment le vérifier.

## 2026-12-26 — Démarrage

### Analyse et choix techniques
- Analyse du cahier des charges (19 slides). Synthèse et décisions dans [architecture.md](architecture.md).
- Stack retenue selon les compétences de l'équipe (JS/TS, Node, Angular, PHP) :
  NestJS 12 + Angular 22 + PostgreSQL 17 + Drizzle + Socket.IO ; Electron pour la borne ;
  Ionic/Capacitor pour le mobile (phase 2) ; Python pour la voix (phase 3).
- Hébergement cloud : VPS KVM Hostinger (Docker). L'hébergement mutualisé ne convient pas.
- Secteurs pilotes : banque, hôpital, clinique.

### Mise en place du dépôt
- Monorepo npm workspaces : `apps/api` (Nest CLI), `apps/web` (Angular CLI), `packages/shared`.
- `docker-compose.yml` : PostgreSQL 17 pour le développement.
- Retrait de **NestJS Observe** ajouté par défaut par le Nest CLI : il envoie traces et journaux
  à un service SaaS externe, incompatible avec le fonctionnement hors ligne et la protection
  des données bancaires et médicales (loi L/2016/037/AN).
- **Drizzle** préféré à Prisma : plus léger sur le mini-PC, SQL explicite, verrous de ligne
  (`SELECT … FOR UPDATE`) pour la numérotation des tickets.
- Travail découpé en deux lots : voir [lots.md](lots.md).

### Lot 1.1 — Paquet partagé `@qms/shared` (tests écrits avant le code)
- `domain.ts` : langues (fr, sus, emk, fuf), secteurs, rôles, statuts, priorités, canaux.
- `ticket-state.ts` : machine à états du ticket (slide 3). 10 tests.
- `queue-order.ts` : ordre de passage avec bonus de priorité borné (l'urgence passe toujours
  devant ; un client normal qui attend longtemps n'est jamais oublié) et estimation d'attente.
  10 tests.
- `templates/` : modèles banque, hôpital, clinique. 12 tests.
- Vérification : `npm test -w @qms/shared` → **32 tests, 32 réussis**.

### Lot 1.2 à 1.6 — API (tests écrits avant le code)
- **Schéma** (`apps/api/src/db/schema.ts`) : 14 tables, migration `drizzle/0000_init.sql`.
  Numérotation par `daily_sequences` (upsert sous verrou de ligne) ; journal `ticket_events` ;
  `outbox` pour la synchronisation cloud (le téléphone n'y figure jamais).
- **Paramétrage** (`OrgService.provisionFromTemplate`) : un client complet en une opération.
- **File** (`QueueService`) : prise de ticket, proposition à l'agent libre (verrou consultatif
  par agence), accepter / rejeter (commentaire obligatoire ; retour en file, transfert ou
  annulation), relance après 30 s (`OfferExpiryScheduler`, toutes les 5 s), 3 appels maximum,
  début, clôture, absence, mise en attente, transfert avec étapes, annulation.
- **Règles métier fixées pendant les tests :**
  - un agent qui refuse ou ignore un ticket ne se le voit plus reproposer à cette étape ;
  - un ticket transféré par un agent ne lui est pas reproposé ;
  - un agent n'ouvre qu'un guichet à la fois ; il ne peut quitter son guichet avec un ticket
    appelé ou en cours ; fermer ou mettre en pause rend à la file le ticket qui lui était proposé.
- **Guichets** (`CounterService`) : ouverture, pause, fermeture.
- **Authentification** : JWT, garde globale « tout est protégé sauf `@Public()` », rôles,
  cloisonnement par agence / organisation, argon2id, message identique que le compte existe ou non.
- **HTTP + Swagger** : 26 routes documentées, DTO validés (`class-validator`). Voir [api.md](api.md).
- **Temps réel** : passerelle Socket.IO, salles agent / agence / affichage ; aucun téléphone
  ni donnée personnelle dans les messages.
- **Démonstration** : `npm run db:seed` crée banque, hôpital et clinique avec leurs comptes.
- Base de développement sur le port 5433 (remplacé ensuite par 3005, voir ci-dessous).
- Vérification : `npm test` → paquet partagé **32/32**, API **44/44** (dont 500 tickets
  simultanés sans doublon, alerte agent < 2 s). `tsc --noEmit` sans erreur. Serveur réel
  démarré : `/api/health` OK, Swagger servi, connexion OK.

### Incident corrigé — performance en forte affluence
- Constat : le test de recette « 500 tickets simultanés » dépassait 30 s. Chaque prise de
  ticket prenait le verrou d'agence de la proposition aux agents, même sans guichet ouvert.
- Correctif (`637c8ed`) : sortie rapide sans verrou s'il n'y a aucun guichet ouvert avec un
  agent, et calcul de position limité aux colonnes utiles. Résultat : ~10 s pour 500 tickets,
  ni perte ni doublon.
- Le commit précédent (`ba2bf0b`) avait été enregistré alors que ce test échouait. Désormais,
  chaque commit n'est fait que si `npm test` réussit (vérification du code de sortie).

### Ports et utilisateur de la base (validés le 2026-12-26)
- **API : port 3004** ; **PostgreSQL : port 3005** (d'autres projets utilisent le 3000 sur le poste).
- Utilisateur PostgreSQL : **djibril** (mot de passe de développement `djibril_dev`,
  modifiable avec la variable `QMS_DB_PASSWORD` de docker compose).
- `docker/initdb/01-test-db.sql` crée automatiquement la base de test `qms_test`.
- Conteneur recréé, migrations appliquées, démonstration rechargée.
- Vérification : `npm test` → 32/32 et 44/44 ; `http://localhost:3004/api/health` OK ; Swagger servi.

### Lot 1.7 — Administration et audit (tests écrits avant le code)
- `UsersController` : créer, lister, modifier (rôles, agence, activation), réinitialiser le
  mot de passe. Un administrateur ne peut ni attribuer `SUPER_ADMIN`, ni agir sur un autre
  client, ni désactiver son propre compte. Un compte désactivé ne peut plus se connecter.
- `SettingsController` : modifier un service (libellés par langue, durée, quota, activation),
  affecter les services d'un guichet, ajouter un motif de rejet ; lecture des guichets et des
  motifs pour le poste agent.
- `AuditService` : journal en ajout seul ; chaque action d'administration est tracée, sans
  mot de passe. Lisible par `ADMIN` et `AUDITOR`, cloisonné par client.
- Limite connue : un jeton déjà émis reste valable jusqu'à son expiration (12 h) après
  désactivation du compte. À traiter si besoin (liste de révocation ou contrôle à chaque requête).
- Vérification : `npm test` → 32/32 et **60/60**.

### Lot 1.8 — Équipements (tests écrits avant le code)
- `@qms/shared/device.ts` : état d'un équipement, détection des problèmes (papier bas ou
  absent, bourrage, capot ouvert, imprimante hors ligne), règle « hors ligne après 60 s ».
- `DevicesService` : appairage par jeton aléatoire (seule l'empreinte SHA-256 est stockée),
  signe de vie, alerte temps réel `device.alert` à l'apparition d'un problème (pas de répétition).
- **Borne verrouillée** (réglage par agence, migration `0001`) : borne et affichages réservés
  aux équipements de l'agence, en HTTP (`X-Device-Token`) comme en Socket.IO (`deviceToken`).
  Désactivé par défaut pour l'installation et les démonstrations ; à activer en production.
- Vérification : `npm test` → **37/37** et **70/70**.

### Lot 1.9 — Tableau de bord et rapports (tests écrits avant le code)
- `ReportsService` : indicateurs calculés en SQL à partir des étapes (`ticket_steps`) et du
  journal (`ticket_events`) : arrivées, servis, absents, annulés, transférés, attente et durée
  moyennes ; par agent : servis, rejets, **propositions ignorées 30 s**, absents (slide 18).
- Exports : Excel (`exceljs`, feuilles Services et Agents) et PDF A4 (`pdfkit`, sans navigateur
  embarqué : léger pour le mini-PC). Moyennes au format français (24,0).
- Incident : `npm install <paquet> -w` plante (bug npm « reading 'location' ») ; contourné en
  déclarant les dépendances dans `package.json` puis `npm install`.
- Test de recette ajouté : redémarrage du serveur sans perte, numérotation continue.
- Vérification : `npm test` → **37/37** et **80/80**. Rendu PDF contrôlé visuellement.

### Bilan du lot 1
Tous les livrables 1.1 à 1.9 sont faits et testés. Voir le tableau de recette dans [lots.md](lots.md).

### Lot 2.1 à 2.4 — Borne, écrans, connexion, poste agent (tests écrits avant le code)
- Branche `lot2/frontend`. Angular 22 (composants autonomes, signaux, sans zone.js), tests
  Vitest. Serveur de développement sur le port **4204** (3000 laissé aux autres projets),
  avec un proxy vers l'API 3004 (`apps/web/proxy.conf.json`).
- **Direction visuelle : la signalétique.** Bleu nuit `#1b2a4a`, jaune `#ffc72c` réservé aux
  numéros sur fond sombre (lisible de loin, comme au grand écran), rouge pour les urgences,
  vert pour la validation. Police Atkinson Hyperlegible, conçue pour la lisibilité, embarquée
  dans l'application (aucune dépendance à Internet). Pictogrammes SVG intégrés.
- **Langues locales** : la borne propose Français, Sosoxui, Maninkakan et Pular (nom de chaque
  langue dans la langue elle-même). Les textes en langues locales **ne sont pas inventés** :
  ils seront fournis et validés par des locuteurs natifs ; en attendant, la borne affiche le
  français et les pictogrammes. Même règle pour les annonces vocales (voix enregistrées).
- Borne : langue → service → priorité → ticket ; retour à l'accueil après 30 s sans contact ;
  impression par le pont Electron `window.qmsKiosk` ou, à défaut, l'impression du navigateur
  (gabarit 80 mm).
- Grand écran : appel en cours et 4 précédents, carillon puis annonce en français si une voix
  française est disponible. Sur le mini-PC, lancer Chromium avec
  `--autoplay-policy=no-user-gesture-required`. Indicateur « hors ligne » et rechargement
  complet à chaque reconnexion.
- Écran de guichet : nouvelle route API `GET /agencies/{id}/counters/{id}/display` (test d'abord).
- Poste agent : choix d'un guichet libre, carte « Une personne vous attend » avec signal sonore
  et compte à rebours de 30 s, rejet avec commentaire obligatoire et motif (retour en file,
  transfert ou annulation), rappel limité à 3 appels, « Le client est là », absent, terminer,
  transférer. Pause et fermeture bloquées pendant un appel ou un service. Nouvelle route API
  `GET /agencies/{id}/services` pour le personnel (la route de la borne est refusée quand la
  borne est verrouillée).
- Routes avec contrôle de rôle ; un test a montré qu'il fallait activer la liaison des
  paramètres d'URL aux composants dans la configuration de test, comme dans l'application.
- Vérification : `npm test` lance désormais aussi les tests web → API **83/83**, web **41/41**.

### Lot 2.6 — Supervision en direct (tests écrits avant le code)
- Page `/supervision` : nombre de personnes qui attendent (mis en avant, jaune sur sombre),
  au guichet, servis, absents, attente et durée de service moyennes, guichets ouverts ; file en
  cours (urgences surlignées, minutes d'attente) ; tableaux par service et par agent (dont
  propositions ignorées 30 s) ; équipements hors ligne ou en panne ; bandeau d'alerte à chaque
  `device.alert` ; téléchargement du rapport Excel ou PDF de la période choisie.
- Mise à jour : `queue.changed` regroupé sur 500 ms, plus un rafraîchissement de secours toutes
  les 30 s. Selon le rôle : l'accueil voit la file seulement, l'audit n'a pas les équipements.
- API (tests d'abord) : `GET /api/agencies` (agences accessibles) et message Socket.IO
  `agency.watch` pour qu'un administrateur du client suive l'agence de son choix.
- **Incident corrigé** : la garde d'authentification globale s'appliquait aussi aux messages
  Socket.IO ; ne trouvant pas d'en-tête HTTP, elle rejetait le message sans réponse. La garde
  ne contrôle désormais que les requêtes HTTP ; la connexion Socket.IO est authentifiée par la
  passerelle et chaque message vérifie ses droits.
- Tests : les faux minuteurs bloquent l'ordonnanceur d'Angular (lui aussi sur `setTimeout`) ;
  les tests attendent réellement le regroupement de 500 ms.
- Vérification : `npm test` → API **85/85**, web **52/52**.

### Lot 2.5 — Administration (tests écrits avant le code)
- Page `/admin`, une section par onglet :
  - **Utilisateurs** : personnel de l'agence et comptes du client ; création (rôles, rattachement
    à l'agence ou au client, mot de passe provisoire de 8 caractères au moins), désactivation,
    nouveau mot de passe. On ne peut pas désactiver son propre compte.
  - **Services** : nom affiché, durée moyenne (sert à l'estimation d'attente), quota journalier,
    présence à la borne ; enregistrement dès qu'on quitte le champ.
  - **Guichets** : services traités ; un guichet garde au moins un service.
  - **Motifs de rejet** : communs aux agences du client ; ajout.
  - **Équipements** : enregistrement, **jeton affiché une seule fois** avec l'adresse
    d'appairage (`/borne/…?jeton=`, `/ecran/…?jeton=`, `/ecran/…/guichet/…?jeton=`), retrait
    après confirmation, verrouillage de la borne et des écrans.
- Utilitaire de test commun `src/testing/render-page.ts` (utilisateur connecté, faux serveur).
- Vérification : `npm test` → API **85/85**, web **68/68**.

### Lot 2.7 — Application Electron de la borne (tests écrits avant le code)
- `apps/kiosk` : fenêtre plein écran verrouillée sur la page de la borne du serveur local,
  pont `window.qmsKiosk.printTicket` (contrat `KioskBridge` déplacé dans `@qms/shared`, commun
  à la page Angular et à Electron).
- Impression **ESC/POS sans dépendance** : numéro en 4 × 4, service, personnes devant, attente,
  date, coupe partielle ; accents en CP858. Imprimante réseau (port 9100) ou partagée sous
  Windows.
- **État de l'imprimante** lu par `DLE EOT 1-4` (papier bas ou épuisé, capot ouvert, erreur de
  coupe, hors ligne) et envoyé dans le signe de vie toutes les 15 s : l'alerte arrive en
  supervision (lot 1.8).
- Robustesse : nouvel essai toutes les 5 s si le serveur est injoignable, rechargement si la
  page plante, pas de veille d'écran, une seule instance, navigation limitée au serveur.
- **L'API sert l'application web** (test d'abord) : fichiers à empreinte en cache un an,
  `index.html` jamais en cache, `/api` et `/socket.io` intacts. Tout fonctionne depuis le
  serveur de l'agence, sans Internet.
- Tests sous `node --test` : le mode « suppression des types » de Node refuse les propriétés
  de paramètre de constructeur ; écrites en champs explicites.
- npm bloque ici les scripts d'installation : l'exécutable Electron n'est pas téléchargé tant
  que `npm approve-scripts electron` n'a pas été lancé. La logique de la borne est testée sans
  lui ; **l'essai sur la borne et l'imprimante réelles reste à faire** à la réception du matériel.
- Vérification : `npm test` → partagé **37/37**, API **88/88**, web **68/68**, borne **20/20**.

### Vérification dans un navigateur (API réelle, données de démonstration)
- Supervision, poste agent (propositions successives après expiration de 30 s, appel), grand
  écran et borne contrôlés sur `http://localhost:4204` avec l'API sur 3004.

### Essai de la borne Electron sur ce poste, sans matériel
- Electron installé (script d'installation autorisé dans `allowScripts`).
- Outils ajoutés : **imprimante simulée** (`apps/kiosk/src/tools/fake-printer.ts` : port RAW
  9100, état réglable ok / low / out / cover / jam / offline, tickets enregistrés en texte) et
  **essai automatique** (`smoke.ts` : pilote la fenêtre par le protocole de débogage, prend un
  ticket, vérifie l'affichage, captures d'écran ; `SMOKE_SIZE=1080x1920` pour une borne en portrait).
- Vérifié dans la vraie fenêtre Electron, contre l'API et l'imprimante simulée : pont
  d'impression présent, jeton rangé puis retiré de l'adresse, ticket pris en moins de 2 s
  (pilotage automatique), ticket imprimé avec accents et coupe, signe de vie toutes les 15 s,
  « Plus de papier » visible en supervision puis effacé quand le papier revient.
- **Défauts trouvés et corrigés** :
  - numéro du ticket coupé au tiret (« C- » / « 003 ») et bouton « Terminé » hors de l'écran
    sur un écran large et bas : numéro sur une ligne, taille selon la largeur et la hauteur ;
  - imprimante sans papier : elle acceptait les octets, la borne affichait « Prenez votre
    ticket ». La borne lit désormais l'état avant d'imprimer, refuse si papier épuisé, capot
    ouvert, bourrage ou hors ligne, et la page affiche « Le ticket n'a pas pu être imprimé.
    Notez votre numéro » (le ticket reste valable) ;
  - erreur non traitée au démarrage (réglage du zoom avant le chargement de la page) ;
  - signe de vie : au premier lancement, la supervision voyait la borne hors ligne ; après
    correction et relance, il passe toutes les 15 s. Cause non établie avec certitude ; le
    signe de vie est désormais journalisé (`[borne] signe de vie …`) pour le dépannage.
- Vérification : `npm test` → partagé **37/37**, API **88/88**, web **69/69**, borne **24/24**.

### Compléments de la version de base (tests écrits avant le code)
- **Mise en attente** (slide 3, « absent après 3 appels : mise en attente ») : bouton au poste
  agent pendant l'appel ou le service, motif facultatif ; le client garde sa place (heure
  d'arrivée conservée). En supervision, liste « Mis de côté » : l'accueil et le chef d'agence
  remettent en file ou annulent (motif obligatoire) ; l'audit voit la liste sans agir.
- **Adresses des équipements** dans Administration > Équipements : identifiant de l'agence,
  adresse de la borne, du grand écran et de chaque écran de guichet, avec bouton Copier.
- Vérification : `npm test` → partagé **37/37**, API **88/88**, web **73/73**, borne **24/24**.

### Synchronisation agence → cloud (tests écrits avant le code)
- **Envoi** (serveur d'agence, `CLOUD_URL` + `SYNC_TOKEN`) : toutes les 30 s, lots de 200 lignes de
  l'outbox ; chaque lot porte l'état actuel des tickets, leurs étapes, leur journal et le paramétrage
  de l'agence. Échec : lignes gardées, `attempts` + 1, délai doublé jusqu'à 10 min.
- **Réception** (serveur central, `APP_MODE=cloud`) : jeton par agence délivré par le
  super-administrateur (empreinte SHA-256 en base, table `sync_credentials`) ; tout le lot doit
  appartenir à l'agence du jeton ; copie idempotente en une transaction.
- **Choix** : le serveur d'agence reste maître de sa file et de son paramétrage ; le cloud est en
  lecture seule pour eux (`409`). Les agents y sont des fiches inactives (nom, rôles) sans e-mail ni
  mot de passe ; un compte propre au cloud n'est jamais modifié par une agence. Le téléphone des
  clients ne part pas (et le cloud l'ignorerait). L'expiration des propositions ne tourne pas dans le
  cloud. Limite des requêtes JSON portée à 2 Mo.
- **Interfaces** : la supervision affiche l'état de l'envoi (à jour, en attente, en échec) ;
  Administration → Équipements montre l'identifiant du client en plus de celui de l'agence.
- **Essai réel** : cloud sur le port 3006 (base `qms_cloud`), agence sur 3004 avec les données de
  démonstration. 17 tickets et 25 événements recopiés en 5 s, aucun téléphone ; tableau de bord du
  cloud identique à celui de l'agence ; écriture refusée sur le cloud (409). Cloud arrêté : la borne
  délivre toujours ses tickets, la supervision indique « Cloud injoignable », 2 événements en
  attente ; cloud relancé : envoyés au tour suivant, bases identiques (20 tickets, 28 événements).
- Vérification : `npm test` → partagé **37/37**, API **105/105**, web **76/76**, borne **24/24**.

### Connexions chiffrées sur le réseau de l'agence (tests écrits avant le code)
- **API** : HTTPS (et WSS) sur le même port quand `TLS_CERT_FILE` et `TLS_KEY_FILE` sont donnés ;
  l'un sans l'autre est refusé au démarrage, un fichier illisible est nommé.
- **Certificats** : `scripts/tls/creer-certificats.sh` crée une autorité propre à l'agence et le
  certificat du serveur pour ses adresses ; relancé, il renouvelle le certificat sans changer
  l'autorité. Certificats factices des tests dans `apps/api/test/tls` ; `*.key` exclu du dépôt ailleurs.
- **Borne** : clé `caFile` ; la page et le signe de vie (désormais par `net.fetch`, même session)
  n'acceptent que le certificat du serveur configuré, signé par cette autorité, valide et couvrant
  l'adresse ; sinon vérification normale du système.
- **Essai réel** : voir [https.md](https.md). Défaut trouvé : la borne lancée par `electron apps/kiosk`
  exécute `dist/` ; il faut `npm run build -w @qms/kiosk` après une modification.
- **Point noté** : quand le chargement échoue, Electron écrit l'adresse de la borne dans son journal,
  jeton compris (journal local du poste seulement).
- Vérification : `npm test` → partagé **37/37**, API **114/114**, web **76/76**, borne **30/30**.

### Écran du super-administrateur : créer un client (tests écrits avant le code)
- **API** : `GET /api/organizations` (clients, agences, guichets, administrateurs actifs) ;
  `POST /api/organizations/provision` crée désormais aussi le **premier administrateur** du client,
  dans la même transaction (e-mail pris → `409`, rien n'est créé) ; `POST /api/organizations/{id}/agencies`
  ajoute une agence avec les services du secteur. Audit sans mot de passe.
- **Choix** : un client se crée sur le serveur de l'agence (maître de ses données) ; le cloud refuse
  la création (`409`) et sert à relier l'agence. Le super-administrateur arrive sur `/clients` après
  connexion ; lien « Clients » dans l'administration.
- **Écran** : formulaire en trois parties, aperçu des services du modèle choisi, mot de passe proposé
  (sans caractères ambigus), récapitulatif à transmettre montré une fois ; ajout d'agence par client ;
  client sans administrateur signalé. Dans le cloud : relier une agence (jeton montré une fois, lignes
  `CLOUD_URL` / `SYNC_TOKEN` prêtes à copier), agences reliées et dernier contact.
- **Essai dans le navigateur** : client « Hôpital d'essai de Donka » créé (secteur hôpital, 6 services,
  8 guichets), son administrateur se connecte aussitôt ; agence « Hôpital Ignace Deen » ajoutée. Défauts
  trouvés et corrigés : champs Code / Nom de l'agence qui se chevauchaient ; dans le cloud, « Aucun
  administrateur » inquiétait à tort (devenu « Aucun compte sur le serveur central ») ; la date du
  dernier envoi ne bougeait pas pour une agence calme : le cloud note désormais chaque contact.
- Vérification : `npm test` → partagé **37/37**, API **123/123**, web **86/86**, borne **30/30**.

### Sessions du personnel en base, cookie HttpOnly (tests écrits avant le code)
- **Demande** : des sessions en base portées par un cookie, à la place du JWT gardé dans le
  navigateur ; priorité au serveur local.
- **API** : table `sessions` (migration `0003_sessions`) qui ne garde que l'empreinte SHA-256 du
  secret ; `POST /api/auth/login` pose `qms_session` (HttpOnly, SameSite=Strict, Path=/, 12 h,
  `Secure` en HTTPS ou avec `COOKIE_SECURE=true`) et ne renvoie que `{ user }` ; `POST /api/auth/logout`
  (`204`) ; la garde relit session et compte à chaque requête (rôle changé = effet immédiat).
  Compte désactivé ou mot de passe changé par l'administrateur : toutes ses sessions supprimées et
  ses connexions Socket.IO coupées. Purge horaire des sessions expirées. Anti-CSRF : origine
  différente sur POST/PATCH/PUT/DELETE → `403`. CORS retiré, `@nestjs/jwt` et `JWT_SECRET` supprimés.
  Swagger : schéma `cookie` à la place de `bearer`.
- **Web** : plus rien dans le navigateur (l'ancien jeton `qms.session` est effacé au chargement) ;
  la session est retrouvée par `GET /api/auth/me` avant la première navigation ; déconnexion par
  `POST /api/auth/logout` ; temps réel du personnel sans jeton (cookie de la poignée de main).
- **Essai dans le navigateur** : connexion agent, cookie invisible pour la page, session retrouvée
  après rechargement, déconnexion → `401` puis retour à la page de connexion ; supervision connectée
  en temps réel à travers le proxy de développement.
- Vérification : `npm test` → partagé **37/37**, API **135/135**, web **92/92**, borne **30/30**.

### Code de connexion par e-mail (Brevo) (tests écrits avant le code)
- **Demande** : lier la connexion à un code envoyé par e-mail via Brevo (compte Brevo à brancher
  par l'utilisateur à la fin).
- **API** : `POST /api/auth/login` → `202` avec un défi quand `OTP_MODE=email` ;
  `POST /api/auth/otp/verify`, `POST /api/auth/otp/resend`. Tables `login_challenges` et
  `trusted_devices` (migration `0004_otp`), empreintes seulement. 5 essais, renvoi après 60 s,
  5 envois. Postes de confiance 30 jours (cookie `qms_trusted`, plusieurs agents par poste) : la
  connexion reste possible sans Internet. Limite de 10 tentatives par minute et par adresse
  (`@nestjs/throttler`). Module `mail` : Brevo (`POST /v3/smtp/email`, clé dans `api-key`), journal
  (développement), aucun. Configuration validée au démarrage.
- **Choix** : client Brevo écrit en une fonction (`fetch`) plutôt qu'une dépendance : un seul appel,
  testé contre un faux serveur Brevo. Le code n'est jamais dans l'objet du message (écran verrouillé).
- **Web** : écran de connexion refait (panneau d'appel à gauche, formulaire à droite), afficher le
  mot de passe, deuxième étape avec adresse masquée, code en gros chiffres, décompte de renvoi,
  case « poste de confiance », changer de compte.
- Guide : [otp-brevo.md](otp-brevo.md).

### Agent sur l'écran de guichet : prénom et photo (tests écrits avant le code)
- **Réglage par agence** (Administration → Guichets) : rien (par défaut), le prénom (« Mariama D. »),
  ou le prénom et la photo. Respect de la vie privée : jamais le nom complet, rien par défaut.
- **Photo** : envoyée par l'administrateur (Utilisateurs → Photo) ou par l'agent lui-même
  (`PUT /api/users/me/photo`) ; recadrée au carré et réduite à 320 px dans le navigateur ; le
  serveur vérifie le vrai format (premiers octets : JPEG, PNG, WebP) et la taille (300 Ko). Table
  `user_photos` (migration `0005_agent_photo`) : la photo reste sur le serveur de l'agence, jamais
  synchronisée. Servie à l'écran par `GET /api/agencies/{id}/counters/{id}/agent-photo` seulement
  si le guichet est ouvert ou en pause et le réglage sur « photo » (borne verrouillée : jeton requis).
- **Écran de guichet** refait : état en pastille (ouvert, en pause, fermé), numéro appelé en très
  grand, message utile quand le guichet est libre ou fermé, agent présent en bas (photo ou initiale).

### Test de charge : une journée de 3000 tickets, 50 guichets
- **Scénarios** ([charge.md](charge.md)) : rafale (3000 tickets d'affilée par 12 bornes, saturation
  volontaire) et heure de pointe (120 tickets/min à rythme fixe, 24 fois la moyenne). Vrai serveur
  dans son propre processus, base dédiée `qms_charge`, 50 agents en temps réel, chef d'agence qui
  recharge son tableau de bord.
- **Premier passage** : justesse parfaite, mais 203 tickets/min et prise de ticket à p95 5,4 s. La
  répartition relisait toute la file pour chaque guichet, sous le verrou de l'agence, même sans
  agent libre.
- **Optimisations** : file lue une fois par passage ; sortie rapide sans verrou ; demandes
  simultanées regroupées par agence (une en cours, une en attente), avec un test qui vérifie
  qu'aucun ticket n'est oublié.
- **Résultat** : 0 perte, 0 doublon, 0 double service ; 1096 tickets/min ; à 120 tickets/min,
  prise de ticket p95 130 ms, alerte agent p95 24 ms, tableau de bord p95 100 ms.

### Installation du serveur d'agence (Docker)
- `deploy/agence/` : `docker-compose.yml` (PostgreSQL non exposé ; API et web ; conteneur de
  sauvegarde), image multi-étapes Node 24, migrations puis API au démarrage, contrôle de santé.
- Scripts : `installer.sh` (Docker au démarrage, `.env` à mot de passe aléatoire, certificats de
  l'agence), `creer-super-admin.sh` (mot de passe affiché une fois), `sauvegarder.sh`,
  `restaurer.sh` (confirmation, sauvegarde de sécurité d'abord), `mettre-a-jour.sh`.
- **Essai d'installation** : démarrage à froid en 13 s ; redémarrage de tous les services en 11 s ;
  reprise après plantage de l'API en 19 s (exigence : moins de 3 min) ; sauvegarde puis
  restauration vérifiées. Guide : [installation-agence.md](installation-agence.md).

### Installateur Windows de la borne
- `npm run dist -w @qms/kiosk` produit `QMS-Borne-Setup-0.1.0.exe` (NSIS, français, installation
  pour toute la machine). Démarrage automatique à l'ouverture de toute session, raccourci
  « Configurer la borne ».
- **Premier démarrage** : une fenêtre demande le lien d'appairage (Administration → Équipements)
  et l'imprimante, puis écrit `C:\ProgramData\QMS\borne\config.json`. Plus aucun fichier à éditer.

### Refonte visuelle des postes du personnel
- **Bandeau commun** (bleu nuit) : marque, espaces permis par le rôle (poste agent, supervision,
  administration, clients), état de la connexion, compte (initiales, nom, rôle), déconnexion. Au
  poste agent, la déconnexion est bloquée pendant un client et ferme le guichet.
- **Barre de contexte** sous le bandeau : titre, agence, actions du guichet. Onglets
  d'administration avec pictogrammes.
- **Poste agent** : tuiles de guichet avec les lettres de service, état « à l'écoute » animé
  (désactivé si l'animation est réduite), chargement en squelette.
- **Supervision** : lettres de service à leur couleur (ajoutée au tableau de bord), « en direct »
  avec l'heure de mise à jour, état vide qui explique la suite.
- **Borne** : accueil en panneau de signalétique (bleu nuit, ticket jaune, invitation à choisir
  sa langue).

### Bilan du lot 2
Livrables 2.1 à 2.7 faits et testés. Restent pour la recette : essai sur le matériel (borne,
imprimante, écrans), prise de ticket chronométrée au tactile, textes et voix en soussou,
maninka et poular fournis par des locuteurs natifs, puis pilote de 2 semaines.

### Vérification finale (26/12/2026)
- `npm test` : partagé **37/37**, API **163/163** (PostgreSQL), web **109/109**, borne **34/34**.
- `npm run test:charge -w @qms/api` : 2/2 (voir [charge.md](charge.md)).
- Build de production web : 288 ko au chargement initial (78 ko compressés).

### Tableau de bord du personnel : menu de gauche, compte, profil (26/12/2026)
- **Menu de gauche** (bleu nuit) : espaces permis par le rôle ; sous l'administration, ses
  rubriques (utilisateurs, services, guichets, motifs, équipements) remplacent les onglets et
  suivent l'adresse (`?section=`). En bas : « Mon profil » et « Déconnexion ». Sous 960 px, le menu
  devient un tiroir ouvert par le bouton ☰.
- **En-tête** : agence et client, menu du compte (photo ou initiales, nom, rôle) avec « Mon profil »,
  « Sécurité et appareils », « Déconnexion ». Échap ferme menus et fenêtres.
- **Déconnexion confirmée** dans une fenêtre. Au poste agent, elle annonce la fermeture du guichet,
  et elle est refusée (avec l'explication) tant qu'un client est appelé ou au guichet.
- **Mon profil** (`/profil`) : photo (changer, retirer), nom modifiable, e-mail en lecture seule,
  changement de mot de passe (jauge de solidité, confirmation ; les autres appareils sont
  déconnectés), liste des appareils connectés avec déconnexion à distance.
- **API** `/api/me` (voir [api.md](api.md)) ; fermer une session coupe aussi sa connexion temps
  réel (salon Socket.IO par session).
- **Tests** : API 9 nouveaux (172 au total), web 3 fichiers (133 au total) : cadre et menus,
  déconnexion, page profil et ses outils.
- Les tests ne peuvent plus envoyer d'e-mail réel : `OTP_MODE=off` et aucun transport forcés dans
  les configurations Vitest, quel que soit le `.env` du poste.
- Corrigé au passage : les libellés invisibles (lecteurs d'écran) des tableaux élargissaient la page
  sur téléphone.

### Hébergement sur Internet (26/12/2026)
Hypothèse retenue pour commencer : Internet et courant disponibles, plateforme en ligne.
- **Bornes et écrans appairés d'office** (`KIOSK_LOCK_FORCED=true`) : sans jeton d'équipement,
  aucune borne, aucun ticket, aucun écran, pour toutes les agences ; en administration, la case
  « verrouillée » est cochée, grisée et expliquée.
- **Prise de ticket limitée** (`TICKET_RATE_LIMIT`, 30 par minute) par borne, sinon par adresse ;
  la limite de connexion du personnel est séparée.
- **Adresse réelle** derrière le proxy (`TRUST_PROXY=1`) ; sans proxy déclaré, l'en-tête est
  ignoré (pas d'usurpation d'adresse).
- **Déploiement VPS** (`deploy/web`) : Caddy (HTTPS Let's Encrypt, HSTS) seule porte d'entrée,
  base et API internes, sauvegardes quotidiennes, scripts d'installation, de mise à jour et de
  restauration. Guide : [hebergement-web.md](hebergement-web.md).
- **Tests** : API 11 nouveaux (`test/hebergement.e2e-spec.ts`), web 1 (case imposée).
- **Essai réel** sur ce poste (domaine `localhost`) : redirection HTTPS, HSTS, ports 80/443
  seuls, borne refusée sans jeton, faux `X-Forwarded-For` ignoré, cookie `Secure`, sauvegarde ;
  essai démonté ensuite.

### Création des clients et accès par e-mail (26/12/2026)
Demande : l'éditeur crée le compte de la banque (ou de la clinique) et son administrateur ; c'est
la banque qui crée ses agences et son personnel ; aucun mot de passe écrit ni affiché.
- `POST /api/organizations` remplace `/provision` : client et administrateur seulement, en une
  transaction qui inclut l'envoi de l'e-mail (échec d'envoi → `502`, rien n'est créé).
- Création d'agence ouverte à l'administrateur du client (sans agence) ; `403` pour un autre client
  ou un administrateur d'agence.
- Création de compte et « Nouveau mot de passe » : mot de passe généré, envoyé avec le lien
  (`PUBLIC_URL`), absent des réponses, de l'objet de l'e-mail et du journal d'audit.
- Web : section « Agences » (première visite d'un nouveau client), formulaires sans mot de passe,
  confirmation avant d'envoyer un nouveau mot de passe.
- Tests : les e-mails sont captés en mémoire (`RecordingMailer`), aucun envoi réel. API 15
  nouveaux (`acces-par-email.e2e-spec.ts`) et suites adaptées ; web 4 + 6.
- Résultats : API 199/199, web 138/138, build de production OK.

### Premier compte défini au déploiement (26/12/2026)
Demande : le super-administrateur se définit dans Dokploy, rien ne s'affiche dans une console.
- Variables `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_NAME`, `SUPER_ADMIN_PASSWORD` (12 caractères au
  moins, adresse et mot de passe ensemble) ; compte créé au démarrage s'il n'existe pas, jamais
  modifié ensuite ; seule l'adresse apparaît dans le journal.
- Supprimés : `create-super-admin.ts` et les scripts `creer-super-admin.sh` (ils affichaient le
  mot de passe).
- Nouveau : `deploy/dokploy/` (Compose pour Dokploy, HTTPS par Traefik, domaine réglé dans Dokploy).
- Tests : 5 (`super-admin-deploiement.e2e-spec.ts`), dont l'absence du mot de passe dans tout ce
  qui est écrit au démarrage.

### Notifications passagères (toasts) (26/12/2026)
Demande : des toasts partout où il en faut, avec des messages clairs.
- `core/toast.ts` (service) et `ui/toasts.ts` (affichage, posé une fois à la racine) : succès,
  information, attention, erreur ; titre + détail ; durée, pause au survol, croix, pas de doublon.
- Branchés sur : comptes (création, désactivation, photo, nouveau mot de passe), services (nom,
  durée, quota, borne ; valeur refusée expliquée), guichets, motifs, équipements (enregistrement,
  retrait, verrouillage, copie), agences, poste agent (guichet, chaque action sur le ticket, avec
  son numéro), supervision (remise en file, annulation, rapport), clients, profil, déconnexion,
  nouveau code, session terminée, connexion rétablie.
- Corrigé au passage : un rapport refusé affichait le message technique d'Angular au lieu de
  celui du serveur (réponse en fichier, désormais lue).
- Vérifié dans le navigateur : copie d'adresse, création refusée (adresse déjà prise),
  déconnexion. Web 154/154, build de production OK.

### Espace de l'éditeur et dossier du client (26/12/2026)
- Le super-administrateur voyait Supervision et Administration (agences, guichets, équipements…) :
  écrans du client, retirés de son menu et fermés (retour à Clients). Il garde Clients et Mon profil.
- Dossier du client : liste de pièces proposée par secteur (RCCM, NIF, statuts, agrément BCRG,
  autorisation de la Santé, acte de création, pièce d'identité du représentant, lettre de
  désignation de l'administrateur, contrat, liste des sites), à valider avec le juridique.
  Cochées à la création puis sur la fiche du client ; date de réception et journal d'audit.
- Migration `0006_client_documents` (colonne `documents` des organisations), appliquée en local.
- Tests : partagé 5, API 5 (`dossier-client.e2e-spec.ts`), web 8. API 209/209, web 162/162.

### Dossier du client : vrais fichiers, création bloquée (26/12/2026)
- Demande : bloquer la création tant que les fichiers ne sont pas déposés, avec des messages clairs,
  et limiter la taille. Liste des pièces validée.
- Cases à cocher remplacées par le dépôt des fichiers. `POST /api/organizations` devient un
  formulaire multipart (un fichier par pièce, nommé par son code) ; refus `400` qui nomme les pièces
  obligatoires manquantes, `413` pour un fichier de plus de 5 Mo, `400` pour un fichier vide ou qui
  n'est ni PDF, ni JPEG, ni PNG (reconnu au contenu). Tout dans la même transaction que le client et
  son administrateur : en cas d'échec, y compris de l'e-mail, rien n'est gardé.
- Fiche du client : déposer, remplacer, ouvrir (`nosniff`, `sandbox`), retirer une pièce conseillée.
- Réception par multer (en mémoire, limites, noms accentués en UTF-8) ; règles communes dans le
  paquet partagé (`MAX_DOCUMENT_BYTES`, `documentType`, `formatSize`), appliquées aussi par le
  navigateur avant tout envoi.
- Migration `0007_client_document_files` : table `client_documents` (contenu en `bytea`), retrait de
  la colonne `organizations.documents`. Appliquée en local.
- Vérifié dans le navigateur (API de test sans e-mail) : refus sur place d'un fichier de 6 Mo et d'un
  `.docx`, encadré « Joignez encore 2 pièces obligatoires… » et bouton grisé, envoi complet accepté
  par le serveur (puis `502` sans e-mail : rien créé), dépôt d'une pièce sur une fiche, nom accentué
  conservé, téléchargement en PDF. Pièces de test retirées ensuite de la base locale.
- Tests : partagé 45, API 217/217 (dont 13 sur le dossier), web 167/167 ; builds OK.

### Notifications sans message technique (26/12/2026)
- Remarque : pendant le test, une notification affichait la raison technique de l'échec de
  l'e-mail (nom de la variable de configuration).
- Serveur : e-mail non envoyé → « L’e-mail d’accès n’a pas pu être envoyé à … : rien n’a été créé.
  Réessayez dans quelques minutes ; si le problème persiste, contactez le support de la
  plateforme. » La raison va au journal du serveur. Synchronisation : « serveur central
  injoignable… » ou « accès refusé… : le jeton de l’agence est absent, invalide ou retiré… », sans
  code HTTP. Validation : messages français, sinon phrase générale (détail dans `details`).
  Pièce hors liste : nommée par son libellé, plus par son code.
- Web : `apiMessage` (désormais `core/api-message.ts`) écarte tout message technique (anglais du
  serveur ou du navigateur, variable de configuration, code système, adresse, trace) et le remplace
  par une phrase selon le statut (400, 401, 403, 404, 409, 413, 429, 5xx, réseau).
  « Réglages copiés » ne parle plus de fichier `.env` ni d'API.
- Tests : API 217/217 (messages vérifiés : e-mail, synchronisation, validation, pièce hors liste),
  web 172/172 (5 tests sur les messages).

### Tableau de bord de l'éditeur (26/12/2026)
- Demande : un vrai tableau de bord pour le super-administrateur, avec les chiffres par secteur,
  un endroit pour créer les clients, un onglet Paramètres et un menu dépliant avec des icônes.
- Menu : Tableau de bord, **Clients** (dépliant : tous, banques, hôpitaux, cliniques avec leur
  nombre, nouveau client), Paramètres. Bouton « Réduire le menu » : barre d'icônes, choix gardé.
- `/editeur` (page d'accueil) : total et une tuile par secteur (agences, guichets) qui ouvre la
  liste filtrée ; agences, guichets, administrateurs, dossiers complets ; dossiers à compléter
  (bouton « Compléter » qui ouvre le dossier) ; derniers clients.
- `/clients` : filtres par secteur, recherche (sans tenir compte des accents), fiches avec un
  monogramme par client. `/clients/nouveau` : le formulaire de création, en trois étapes, avec la
  barre « Créer le client » toujours visible.
- `/parametres` et `GET /api/platform/settings` : serveur, e-mails (prêt / mode essai / non
  configuré), connexion et sécurité, règles du dossier ; aucun secret renvoyé.
  `POST /api/platform/test-email` n'écrit qu'à l'adresse du super-administrateur connecté.
- Vérifié dans le navigateur (API de test sans e-mail) : tableau de bord, menu dépliant et réduit,
  filtre Banques, page de création (blocage par pièces manquantes), Paramètres. Corrigé : marges
  des panneaux, monogramme limité à deux lettres, en-tête des fiches sur deux lignes.
- Tests : API 223/223 (6 sur les paramètres), web 194/194.

### Secteurs d'activité et couleurs des clients (26/12/2026)
- Demande : pouvoir ajouter d'autres secteurs (une école par exemple) depuis un onglet Secteurs des
  Paramètres ; connaître à la création les couleurs du client et les appliquer à ses interfaces.
- Étape 1, une seule liste dans le code : `packages/shared/src/sectors.ts` (`DEFAULT_SECTORS`,
  pictogrammes, `sectorCode`, `documentCode`). Le menu, le tableau de bord, les filtres et la
  création lisent tous cette liste au lieu de la répéter.
- Étape 2, secteurs en base : table `sectors` (migration `0008`), module `SectorsService` / `/api/sectors`.
  Banque, hôpital et clinique semés au démarrage. Écran `/parametres/secteurs` : fiches, éditeur
  (nom, pluriel proposé, pictogramme, teinte, services, priorités, parcours, pièces), désactivation,
  suppression confirmée pour un secteur ajouté sans client.
- Couleurs : `brandPalette` (paquet partagé) calcule texte lisible, accent et survol à partir de la
  couleur principale. Sélecteur avec palette et aperçu en direct à la création (étape « Couleurs de
  sa charte ») et sur la fiche du client. `BrandTheme` pose les variables CSS sur l'espace du
  personnel (`/api/me` → `brand`), la borne et les écrans (`/api/agencies/{id}/brand`).
- Vérifié dans le navigateur (API de test sans e-mail) : secteur « École » créé depuis l'écran,
  visible au menu, au tableau de bord et à la création ; aperçu rouge / blanc lisible ; éditeur de
  couleurs d'une fiche. Secteur de test supprimé ensuite. Corrigé : classes en conflit avec le style
  global des services, largeur des pastilles de couleur.
- Tests : paquet partagé 57/57, API 236/236 (13 nouveaux), web 210/210.

### Services du client et écran des situations à la borne (26/12/2026)
- Demande : le client doit pouvoir ajouter ses propres services ; à la borne, que faire si l'on
  n'est ni âgé, ni enceinte, ni handicapé ?
- `POST /api/agencies/{id}/services` et `DELETE /api/services/{id}` (administrateur du client) ;
  formulaire « Ajouter un service » : nom, lettre proposée d'après le nom, durée, quota, couleur,
  pictogramme, guichets. Un service qui a servi ne se supprime pas : il se désactive.
- Borne : le bouton « Aucune priorité » devient « Non, prendre mon ticket — Aucune de ces
  situations », en premier et en grand ; les situations suivent sous « Oui, je suis : ».
- Tests : API 7 nouveaux (53/53 sur les fichiers touchés), web 216/216.

### Démonstration Banque Exemple : ticket court et lisibilité (26/12/2026)
- Démonstration en direct : client « Banque Exemple » créé par le super-administrateur (couleurs,
  dossier), agence de Kaloum, service « Western Union », personnel, borne et grand écran.
- Ticket : une petite feuille au lieu d'une page A4. Navigateur : `@page` 80 × 45 mm (Chrome ignorait
  `80mm auto` et prenait l'A4). Borne Electron : agence, numéro en 4 × 4, service, heure, coupe après
  une ligne. L'attente n'est plus imprimée : elle change dès le ticket suivant ; l'écran la montre.
- Lettre d'un service : texte blanc ou foncé selon sa couleur (W sur jaune illisible en blanc).
- Tests : borne 0 échec, web 217/217.

### Démonstration Banque Exemple : deux défauts corrigés au guichet (27/12/2026)
- Cycle complet joué en direct avec les comptes du client : ticket C-004 (personne âgée) proposé
  avant C-003, C-002 transféré vers « Transfert d'argent » (qui remplace « Western Union », nom
  incompris), rapport du chef par service et par agent.
- Défaut 1 (serveur) : un ticket laissé passer 30 s n'était plus jamais reproposé au même agent.
  Avec un seul agent au guichet, il attendait sans fin. Désormais, si personne d'autre ne peut le
  prendre, il revient à cet agent ; un ticket rejeté ou transféré par lui ne lui revient pas.
- Défaut 2 (poste agent) : quand le client suivant était proposé (temps réel) avant la réponse de
  « Terminer » ou « Transférer », cette réponse effaçait la proposition. Elle reste affichée.
- Les statistiques « aujourd'hui » et les rapports comptent un ticket au jour où il a été émis.
- Tests : API file d'attente 27/27 (3 nouveaux), temps réel, rapports, guichets 57/57 ; web 219/219.

### Corrections demandées pendant la démonstration (27/12/2026)
- Code de connexion : six cases, un chiffre par case (passage automatique à la suivante, retour
  arrière, code collé réparti, flèches). La case « Ne plus demander de code sur ce poste… » est
  retirée : le code est demandé à chaque connexion. Décision du client : on développe d'abord la
  plateforme web, les agences ont Internet chaque jour (D24). Sans `autocomplete="one-time-code"` : Chrome
  grisait la première case.
- Adresse e-mail corrigée par l'administrateur : `POST /api/users/{id}/email`, bouton « Corriger
  l'e-mail » dans Utilisateurs. Le nouvel accès part à la bonne adresse seulement ; plus besoin de
  désactiver puis recréer le compte.
- Notifications en bas à droite : elles ne cachent plus « Ajouter un service / un utilisateur ».
- Textes : exemple « Transfert d'argent » au lieu de « Western Union » ; « 1 guichet ouvert, 1 en
  pause » (plus d'espace avant la virgule, singulier) ; message de désactivation neutre.
- Tests : API accès par e-mail 19/19 (4 nouveaux), admin, sessions, code 46/46 ; web 225/225.

### Borne : tous les services et voix en français (27/12/2026)
- Demande : l'écran des services doit s'adapter, les services diffèrent de l'hôpital à la banque.
  Avant, au-delà de 6 à 8 services, les tuiles sortaient de l'écran (une borne ne défile pas).
- Grille calculée (`kiosk-layout.ts`) : grandes tuiles jusqu'à 6, moyennes jusqu'à 9, compactes
  jusqu'à 12 (pictogramme à gauche du nom), puis pages équilibrées : 14 → 7 + 7, 22 → 11 + 11.
  Boutons « Autres services » / « Services précédents », « Page 1 sur 2 ». Borne en hauteur :
  colonnes et lignes échangées. Écran bas : pictogrammes réduits, l'accueil tient aussi.
- Voix (`core/kiosk-voice.ts`) : en français, après le choix « Français » ; lit la question et les
  services de la page, les situations prioritaires, puis le numéro (dit deux fois), le service et
  les personnes devant ; invite à retenir le numéro si l'impression échoue. Bouton « Réécouter ».
  Muette dans les autres langues (voix natives en phase 3) et sans voix française installée.
  Vérifié dans Chrome sous Windows : voix « Microsoft Hortense » (fr-FR) choisie.
- Vu à l'écran : 5 services (Banque Exemple), 14 et 22 services simulés ; écran du ticket. Borne en
  hauteur non vue (Chrome refuse cette taille de fenêtre ici).
- Tests : web 240/240 (15 nouveaux).
- Retour du client : « Que venez-vous faire ? » ne va pas avec une liste de services comme
  « Accueil » ou « Radiologie ». La borne dit désormais « Choisissez votre service » (titre et
  voix), valable pour la banque comme pour l'hôpital. Web 241/241.

### Plus de service « Accueil » sur la borne (27/12/2026)
- Question du client : le visiteur doit-il toucher « Accueil » alors qu'il est déjà à l'accueil ?
  Non : la borne est l'accueil, c'est là qu'il prend son ticket. Les modèles hôpital et clinique
  ne proposent plus ce service (il venait de la slide 4 du cahier des charges).
- Migration `0009_sans_service_accueil` : retire « Accueil » des secteurs hôpital et clinique déjà
  en base, sans toucher aux autres services ni aux agences existantes (leur administrateur peut
  retirer ce service). Appliquée à la base de développement.
- À la demande du client, « Accueil » supprimé aussi des 4 agences d'essai de la base de
  développement (Hôpital central, Clinique de Ratoma, Hôpital de Donka, Hôpital Ignace Deen) :
  aucun ticket ne l'utilisait ; 4 services et leurs 23 liens aux guichets supprimés.
- Tests : paquet partagé 58/58 (1 nouveau), API secteurs, organisations, clients, file 62/62,
  web 241/241.

### Essai de déploiement Dokploy en local (27/12/2026)
- Image construite depuis `deploy/agence/Dockerfile` (498 Mo), lancée comme dans
  `deploy/dokploy/docker-compose.yml` (base neuve, réglages imposés sur Internet), valeurs factices,
  sans e-mail.
- Résultats : 10 migrations appliquées ; premier compte créé depuis `SUPER_ADMIN_*`, son mot de
  passe absent du journal ; secteurs banque 4, hôpital 5, clinique 3 services ; pages servies
  (accueil, connexion, borne) ; connexion 201 avec cookie `HttpOnly; Secure; SameSite=Strict`,
  rôle super-administrateur ; mauvais mot de passe 401 ; requête d'une autre origine 403 ;
  borne non appairée 401 (verrouillage imposé). Conteneurs et image d'essai supprimés ensuite.
- Corrigé : filtre « cloud en lecture seule » déclaré avec `{*path}` au lieu de `*` (avertissement
  de Nest, refusé par sa prochaine version). Tests sync et http 32/32.
- Reste pour la mise en ligne : un dépôt Git que Dokploy peut lire, le domaine, la clé Brevo
  (domaine d'envoi authentifié).

### Visites et rendez-vous : partie serveur (27/12/2026)
- Demande du client : la personne visitée donne rendez-vous, le visiteur présente une carte à QR
  code, la personne est prévenue dès l'arrivée et choisit recevoir, patienter ou refuser, depuis la
  plateforme ou sa boîte mail. Choix validés : tout le personnel peut recevoir ; boutons dans
  l'e-mail ; arrivée à la borne et à l'accueil ; visiteurs sans rendez-vous sur demande (D26).
- Ajouté : tables `visits` et `notifications` (migration `0010_visites`, appliquée à la base de
  développement), module `visits` (13 routes), e-mails (carte avec QR code en pièce jointe,
  annulation, arrivée avec boutons), pièces jointes Brevo, événements temps réel `visit.alert` et
  `visit.updated`. Dépendance : `qrcode`.
- Tests écrits avant le code : visites 19/19 (dont le journal d’audit), paquet partagé 61/61 (3 nouveaux) ; suite complète de l’API verte (25 fichiers).
- Précisions du client, appliquées : e-mail du visiteur obligatoire (la carte part par e-mail,
  pas de SMS) ; pas de carte perdue ni de seconde carte (route de renvoi retirée) ; la date est
  stricte (jour passé : « n'est plus valable », jour à venir : « présentez-vous ce jour-là ») ;
  l'heure ne bloque pas, l'hôte reçoit l'écart (en avance, en retard) et décide ; à la borne,
  « J'ai un rendez-vous » : scanner le QR code ou taper le code. Tests visites 22/22.
- Borne : bouton « J'ai un rendez-vous » sur l'écran d'accueil ; écran à deux cadres (« Scannez
  votre QR code » avec l'image de la caméra, « Ou tapez votre code » avec 8 cases et un clavier) ;
  un lecteur USB marche aussi. Lecture du QR code par jsQR (Chrome sous Windows n'a pas de lecteur
  intégré). Borne Windows : seule la caméra est accordée, à la page du serveur configuré.
- Vérifié dans le navigateur avec une caméra simulée qui montre le QR code d'un rendez-vous
  d'essai : lu en moins de 3 s, « Bienvenue, … », l'hôte reçoit « Prévu à 12:00, arrivé(e) à
  18:38 : en retard de 6 h 39 min ». Code d'un jour à venir : « présentez-vous ce jour-là ». Écran
  bas (650 px) : en-tête resserré, touches de 118 × 55 px, message d'erreur sous le viseur pour ne
  pas écraser le clavier. Rendez-vous d'essai supprimés de la base ensuite ; aucun e-mail envoyé.
- Tests : web 248/248 (7 nouveaux), borne Windows 38/38 (4 nouveaux).
### Écran « Mes visiteurs » (27/12/2026)
- Menu « Mes visiteurs » pour tout le personnel d'un client (pas l'éditeur), avec la pastille des
  messages non lus. Un visiteur qui arrive est annoncé par une notification sur toutes les pages
  (poste agent, supervision…), grâce à une seule connexion temps réel pour l'application.
- En tête de page, « À l'accueil maintenant » : nom, heure d'arrivée et heure prévue, l'écart dans
  une pastille (« en retard de 1 h 26 min »), motif, téléphone, puis Recevoir, Patienter 10, 20 ou
  30 min, Refuser (motif obligatoire, transmis par l'accueil). Réponse déjà donnée depuis l'e-mail :
  message du serveur et liste rechargée.
- Nouveau rendez-vous : nom, téléphone, e-mail obligatoire (« Sans e-mail, pas de carte »), motif,
  date, heure ; l'administrateur du client choisit l'agence. Rendez-vous par jour (Aujourd'hui,
  Demain, puis la date) ; annulation confirmée (« … sera prévenu par e-mail »).
- Messages : copie des e-mails d'arrivée, non lus en évidence, « Marquer comme lu » ; répondre
  marque aussi le message comme lu. À la déconnexion, connexion et messages sont oubliés.
- « en avance / en retard » calculé par une seule fonction partagée (`arrivalGap`), pour l'e-mail
  comme pour l'écran.
- Vérifié dans le navigateur avec un compte d'essai temporaire (mot de passe jamais affiché) :
  patienter, recevoir, refus d'envoi quand l'e-mail ne part pas (rendez-vous non créé). Corrigé :
  écart coupé en deux lignes (boutons placés sous les informations), formulaire ouvert hors écran
  (défilement et curseur dans le premier champ). Compte et données d'essai supprimés ensuite.
- Tests : web 263/263 (15 nouveaux), partagé 62/62, API visites 22/22.
- Suite : écran « Accueil des visiteurs » (attendus du jour, arrivée par code, visiteur sans
  rendez-vous, reparti), page de réponse `/visite/…` ouverte depuis l'e-mail ; relance de l'hôte après 5 min sans réponse.

### Règles de saisie : nom, e-mail, téléphone guinéen (27/12/2026)
- Demande : prénom et nom avec un minimum, e-mail valide, numéro guinéen au bon format avec ou
  sans +224 (ajouté par défaut), tirets entre les nombres (625-45-33-44), dans toute l'application.
- Règles écrites une fois dans `@qms/shared` (`contact.ts`) et utilisées par le serveur (décorateurs
  de `apps/api/src/contact-rules.ts` sur les comptes, l'administrateur d'un client, le profil, la
  connexion, les visiteurs et le téléphone du ticket) et par les formulaires (utilisateurs, nouveau
  client, profil, nouveau rendez-vous). Décision D27.
- Téléphone : champ `app-phone-field` avec « +224 » devant, tirets placés pendant la saisie, numéro
  collé avec +224 ou 00224 remis en forme ; enregistré « +224 625-45-33-44 ».
- Messages sous le champ, une fois quitté (`TouchedFields`), reliés au champ pour les lecteurs
  d'écran ; le serveur renvoie le même texte au lieu du message générique.
- Tests : partagé 67/67 (5 nouveaux), API 278/278 (nouvelle suite `regles-de-saisie`, 6 tests ;
  un test de `clients` ajusté au message précis), web 264/264. Des données d'essai à nom d'un seul
  mot (« A B », « Xavier ») ont été corrigées dans les tests.

### Écran « Accueil des visiteurs » (27/12/2026)
- Route `/accueil-visiteurs` (accueil, chef d'agence, administrateur, direction), entrée de menu
  « Accueil des visiteurs ». Nouvelle route serveur `GET /api/agencies/{id}/visits/hosts` : la
  liste des personnes que l'on peut demander, pour l'accueil (noms seulement, agence vérifiée).
- Le geste principal en tête : un grand champ « Code de la carte » aux couleurs du client, prêt
  dès l'ouverture ; le lecteur QR USB tape le code puis Entrée ; `O`/`0`, `I`/`L`/`1`, minuscules
  et tirets sont corrigés. Après l'arrivée, le champ se vide et garde le curseur pour la carte
  suivante ; un code refusé (autre jour, déjà utilisé, inconnu) affiche la raison du serveur sous
  le champ et reste à corriger.
- « À l'accueil » : une consigne par visiteur selon la réponse de l'hôte, d'abord ce qui demande
  d'agir (refus à transmettre avec le motif, visiteur reçu à accompagner), puis ceux qui attendent
  (réponse attendue, « patienter jusqu'à… ») ; écart à l'heure prévue ; bouton « Reparti ».
  Puis « Attendus aujourd'hui » et « Terminés ».
- Visiteur sans rendez-vous : personne demandée, prénom et nom, téléphone (+224, tirets
  automatiques), motif ; mêmes règles de saisie que partout (D27).
- En direct : `visit.updated` recharge la liste (rafales regroupées), `agency.watch` pour
  l'administrateur du client qui change d'agence, rechargement de secours toutes les 30 s.
- Vérifié dans le navigateur avec un compte d'accueil temporaire (mot de passe tiré au hasard,
  jamais affiché ; e-mails coupés) : arrivée par code, code déjà utilisé, visiteur sans
  rendez-vous enregistré « +224 622-00-00-02 ». Corrigé : bouton aligné sur le champ, « la
  réponse d'Aminata » (élision), ordre des présents, ancienne erreur effacée à l'ouverture du
  formulaire. Comptes, visites et messages d'essai supprimés ensuite. À noter : après un
  changement de `@qms/shared`, vider `apps/web/.angular/cache` si `ng serve` sert l'ancienne
  version (page blanche, « does not provide an export named … »).
- Tests : web 275/275 (10 nouveaux pour l'écran, 1 pour la route, menu de l'accueil), API
  visites 23/23.
- Suite : page `/visite/{jeton}` ouverte depuis les boutons de l'e-mail de l'hôte.

### Page de réponse `/visite/…` (27/12/2026)
- Les boutons de l'e-mail de l'hôte (Recevoir, Patienter …, Refuser) ouvrent
  `/visite/<jeton>?choix=…`, page publique : le jeton du lien suffit, pas de connexion.
- Le choix du bouton est présélectionné, mais **rien n'est envoyé sans « Confirmer »** : un
  antivirus de messagerie qui ouvre le lien ne répond jamais à la place de l'hôte. Les cinq
  réponses sont proposées (Recevoir, Patienter 10, 20 ou 30 min, Refuser) ; le refus demande un
  motif, que l'accueil transmet ; bouton de refus rouge plein.
- La page montre le visiteur, le motif, l'heure d'arrivée et l'écart avec l'heure prévue ; elle
  prend les couleurs du client de l'agence. Serveur : la réponse du lien donne maintenant
  `scheduledAt` et `agencyId` (toujours sans le téléphone du visiteur).
- Après « patienter », les choix restent ouverts (« Vous pouvez encore répondre ») ; déjà
  répondu, annulé, reparti, pas encore arrivé : la situation est dite, sans choix ; lien inconnu :
  « Ce lien n'est plus valable » avec un lien vers la connexion. Réponse donnée entre-temps
  ailleurs : message du serveur et état réel rechargé.
- Production : l'adresse `/visite/…` ouverte directement renvoie bien l'application (test ajouté).
- Vérifié dans le navigateur (visites d'essai, hôte temporaire sans connexion, e-mails coupés) :
  patienter 20 min puis recevoir, lien rouvert après la réponse, refus avec motif, lien inconnu.
  Corrigé : bouton de refus désactivé illisible, « Visite d'Alpha Bah » (élision). Données
  d'essai supprimées ensuite.
- Tests : web 284/284 (8 nouveaux pour la page, 1 pour la route), API 279/279.

### E-mail de l'hôte : les délais définis dans l'application (27/12/2026)
- Demande : l'e-mail doit reprendre le nombre de minutes défini. Les boutons « Patienter » étaient
  écrits en dur (10 et 30 min) alors que la plateforme et la page de réponse proposent 10, 20 et
  30 min. Ils sont maintenant produits à partir de `VISIT_WAIT_MINUTES` (`@qms/shared`), comme le
  texte brut de l'e-mail (« patienter 10, 20, 30 min ») : changer cette liste change partout les
  choix proposés et les délais acceptés par le serveur.
- Test : l'e-mail d'arrivée porte exactement un bouton par délai défini, avec le bon lien
  (`?choix=patienter-N`). Aperçu vérifié : cinq boutons sur deux lignes, lisibles.
- Tests : API visites 23/23.

### Relance de l'hôte qui ne répond pas (27/12/2026)
- Règles (`VISIT_FOLLOW_UP`, `@qms/shared`) : visiteur arrivé sans réponse → rappel à l'hôte après
  5 min, accueil prévenu après 10 min ; après « patienter », rappel dès la fin du délai demandé,
  accueil 5 min plus tard. Décision D28.
- Serveur : `VisitsService.followUp()` et la tâche `VisitFollowUpScheduler` (toutes les 30 s,
  coupée en test et sur le serveur central). Rappel : e-mail « Rappel : X est à l'accueil » qui
  dit pourquoi (« attend depuis 7 min », « délai de patience écoulé »), avec **son propre lien**
  (le lien du premier e-mail reste valable), message dans la messagerie, alerte temps réel marquée
  `reminder`. Accueil : `escalatedAt` et `visit.updated`. Journal d'audit `visit.remind`,
  `visit.escalate`. Migration `0011_relance_hote` (`reminder_token_hash`, `link_base_url`),
  appliquée à la base de développement.
- Web : chez l'hôte, un rappel s'affiche en avertissement sur toute page ; à l'accueil, l'hôte
  signalé fait apparaître « Pas de réponse de X — Appelez X : Y attend à l'accueil. », le
  visiteur passe en tête (après refus et reçus) avec une bordure d'alerte.
- Vérifié avec la vraie tâche (horloge réelle, e-mails coupés) : visiteur arrivé depuis 6 min →
  rappel seul ; depuis 11 min → rappel et accueil prévenu. Données d'essai et lignes d'audit de
  l'essai supprimées ensuite.
- Tests : API 283/283 (4 nouveaux), web 286/286 (3 nouveaux), partagé 67/67.

### Borne : visiteur sans rendez-vous (27/12/2026)
- Accueil de la borne : « Je viens voir quelqu'un — Sans rendez-vous : nous prévenons la
  personne », à côté de « J'ai un rendez-vous » (l'un sous l'autre en portrait).
- Composant `KioskWalkInPanel` (`features/kiosk/kiosk-walkin.*`), une question par écran,
  quatre points d'avancement : 1. qui venez-vous voir (6 noms au plus, recherche par début de
  mot, accents ignorés : « ma c » trouve Mamadou Camara) ; 2. prénom et nom (capitale en début de
  mot, règle `personNameError`) ; 3. téléphone au pavé numérique, « +224 » affiché, tirets placés
  seuls, numéro non guinéen refusé ; 4. motif tapé ou touché (Réunion, Livraison, Entretien,
  Remise de documents, Visite personnelle). Récapitulatif avec « Modifier » sur chaque ligne
  (après une modification, retour direct au récapitulatif), puis « Prévenir X ».
- Clavier AZERTY à l'écran avec É, È, apostrophe et trait d'union ; clavier physique accepté
  (Entrée continue, ou choisit la personne quand un seul nom correspond). « Retour » revient à
  l'étape précédente ; consigne vocale en français à chaque étape (`walkIn…Phrase`).
- Serveur inchangé : routes `…/kiosk/hosts` et `…/kiosk/visits/walk-in` déjà en place et testées.
- Vérifié au navigateur (e-mails coupés, hôte d'essai) : visite enregistrée `WALK_IN`, « +224
  620-00-00-02 », motif « Remise de documents » ; données d'essai supprimées ensuite. Corrigé au
  passage : points d'avancement tous pleins (classe `.dot` déjà définie ailleurs).
- Tests : web 298/298 (12 nouveaux).

### Refonte, lot 1 : français et anglais, nouvelle connexion (29/12/2026)
- Projet renommé MonTour, dépôt public `montour` ; CI GitHub (Gitleaks, toutes les suites sur un
  PostgreSQL jetable, build, image Docker) et déploiement Dokploy prêt mais éteint (`DEPLOY_ACTIVE`).
- Langue de l'interface : français ou anglais (`core/i18n.ts`, un fichier de textes par langue ;
  le compilateur refuse une clé anglaise manquante). Le changement s'applique aussitôt, dates
  comprises. Choisie sur la page de connexion, elle est enregistrée sur le compte à la connexion ;
  ensuite celle du compte s'applique sur tout appareil (`PUT /api/me/language`, colonne
  `users.ui_language`, migration 0012). Soussou, maninka et poular restent dans les données, non
  proposés tant qu'ils n'ont ni textes ni voix.
- Connexion redessinée « tableau des départs » : numéro en tuiles coupées en deux (`ui/flaps.ts`,
  réutilisé par les lots suivants), formulaire au bord perforé, bascule Français / English, état du
  serveur de l'agence (`/api/health`), « Mot de passe oublié ? » qui renvoie vers l'administrateur
  (seul l'administrateur réinitialise un mot de passe).
- Menu, en-tête, menu du compte, déconnexion et « Mon profil » traduits ; marque MonTour.
- Pas encore traduits (lots suivants) : borne, écrans, poste agent, visiteurs, supervision,
  administration ; messages d'erreur renvoyés par le serveur ; titres d'onglet.
- Vérifié : shared 67, borne 38, API 284, web 317 ; build ; rendu vérifié dans le navigateur
  (connexion en anglais, langue retrouvée dans le profil et en base).

### Refonte, lot 2 : la borne en français et en anglais (29/12/2026)
- Accueil de la borne en français et en anglais à la fois (« Bienvenue / Welcome »), deux grands
  boutons Français et English ; ensuite tout suit la langue choisie : textes, voix, ticket. Retour
  au français à l'accueil. Langue du visiteur distincte de celle du personnel (`core/kiosk-language.ts`).
- La borne ne propose que fr et en (`kioskConfig` → `UI_LANGUAGES`) ; `Language` accepte `en`
  (tickets et libellés). Un ancien serveur d'agence qui envoie encore les langues locales : seules
  fr et en s'affichent.
- Voix : la borne choisit une voix du poste dans la langue (en-GB, puis en-US, puis tout anglais) ;
  sans voix installée dans cette langue, elle se tait. Toutes les consignes existent en anglais.
- Étapes Langue, Service, Ticket en haut ; tuiles avec la lettre du ticket et l'attente du service
  (personnes en attente, minutes estimées, renvoyées par `GET /api/agencies/:id/kiosk`,
  rafraîchies chaque minute).
- Ticket anglais : nom du service en anglais (français si le client ne l'a pas traduit), date au
  format anglais, à l'écran, au navigateur et sur l'imprimante thermique (`PrintableTicket.language`).
- Noms anglais des services des modèles (banque, hôpital, clinique) ; colonne « Nom en anglais »
  dans l'administration des services (vide : la borne garde le nom français).
- « J'ai un rendez-vous » et « Je viens voir quelqu'un » traduits, avec une bascule Français /
  English en haut de l'écran ; motifs fréquents et erreurs de saisie en anglais.
- Limite : les messages d'erreur du serveur sont en français ; en anglais, la borne affiche une
  consigne générale (« adressez-vous à l'accueil »).
- Vérifié : shared 67, borne 39, API 286, web 332 ; build ; rendu vérifié en portrait et paysage
  (accueil, services, situations, ticket et visiteur en anglais).

### Refonte, lot 3 : écrans d'appel et de guichet dans la langue du ticket (29/12/2026)
- Grand écran redessiné : numéro en tuiles (`ui/flaps.ts`), lettre du service à sa couleur, nom du
  service, « Rendez-vous au » avec une flèche vers le guichet ; appels précédents avec leur lettre ;
  bandeau avec l'agence, les personnes en attente par service et l'heure.
- L'appel s'affiche et s'annonce dans la langue choisie à la borne : « Please go to », nom anglais du
  service, annonce « Number C 45, please go to counter 3 ». Sans voix anglaise sur le poste,
  l'annonce se fait en français plutôt que pas du tout. Le reste de l'écran est en français et en
  anglais.
- API : chaque appel porte `language`, `serviceColor` et le nom du service dans la langue du ticket
  (`GET /api/agencies/:id/display`, événement `ticket.called`, écran de guichet) ; l'écran reçoit
  aussi `agencyName` et `waiting` (attente par service), rechargés quand la file change.
- Écran de guichet : « Number called » pour un ticket anglais, numéro en tuiles, états et consignes
  en français et en anglais.
- Vérifié : shared 67, borne 39, API 288, web 339 ; build ; rendu vérifié en paysage et en portrait
  (appel en anglais, guichet ouvert et fermé).

### Refonte, lot 4 : poste agent et visiteurs en français et en anglais (29/12/2026)
- Poste agent redessiné d'après la maquette : numéro en tuiles, lettre et nom du service, heure et
  langue du ticket, priorité, chrono « Au guichet depuis », faits (a attendu, appelé, prochain pour
  vous), parcours du ticket (pris, appelé, au guichet, terminé). Actions en grandes tuiles avec
  raccourcis clavier : Entrée pour l'action principale, R rappeler, A absent, T transférer
  (suspendus pendant un formulaire ou une saisie).
- À droite : « Ma file » (personnes en attente par service du guichet, plus longue attente, en
  orange au-delà de 10 min), les trois prochains dans l'ordre de passage avec leur priorité, servis
  aujourd'hui et durée moyenne. Route `GET /api/agent/desk` (agents seulement), relue après chaque
  action et quand la file change (`queue.changed`).
- Poste agent, « Mes visiteurs », accueil des visiteurs et page `/visite/…` traduits ; noms des
  services dans la langue de l'interface. La page `/visite/…` s'ouvre dans la langue choisie par
  l'hôte sur son compte (`language` dans `GET /api/visits/by-token/:token`) et garde une bascule.
- Messages des règles de saisie partagées (nom, e-mail, téléphone) et écart d'arrivée traduits par
  `core/rule-text.ts`, réutilisable par les écrans d'administration.
- Vérifié : shared 67, borne 39, API 290, web 346 ; build ; rendu vérifié (poste proposé, appelé,
  au guichet en français et en anglais, tablette ; « My visitors »).

### Refonte, lot 5 : supervision et administration en français et en anglais (29/12/2026)
- Supervision, administration de l'agence (agences, utilisateurs, services, guichets, motifs de
  rejet, équipements), tableau de bord de l'éditeur, clients, nouveau client, paramètres et
  secteurs d'activité traduits ; notifications, messages d'erreur et libellés d'accessibilité
  compris.
- Noms des services dans la langue de l'interface (`nameEn` ajouté aux statistiques du tableau de
  bord de supervision). Les secteurs fournis (banque, hôpital, clinique) s'affichent en anglais tant
  que l'éditeur ne les a pas renommés ; les noms saisis (agences, guichets, pièces, secteurs créés)
  restent tels quels.
- Rôles, types d'équipement, pictogrammes, priorités, états et problèmes lus dans les dictionnaires :
  les listes françaises de `core/labels.ts` sont retirées. Tailles de fichier en « Mo » ou « MB »
  selon la langue.
- Tableau de bord de l'éditeur : le libellé « Clients » de la tuile sombre est de nouveau lisible.
- Vérifié : shared 67, borne 39, API 290, web 355 ; build ; rendu vérifié en anglais (utilisateurs,
  services, guichets, équipements, supervision, tableau de bord, clients, nouveau client,
  paramètres, secteurs).

## Prochaines étapes
- Brevo branché et vérifié (code reçu). Pour la production : authentifier un domaine d'envoi dans
  Brevo plutôt qu'une adresse Gmail (sinon risque de courrier indésirable), voir [otp-brevo.md](otp-brevo.md).
- Publier le dépôt sur GitHub (en attente de la connexion `gh auth login`).
- Déployer avec Dokploy ([hebergement-web.md](hebergement-web.md#déployer-avec-dokploy)) une fois le domaine prêt.
- Faire parler la borne (français d'abord, puis voix natives en soussou, maninka et poular).
- Fusionner `lot2/frontend` après relecture ; essais sur le matériel dès sa réception.
