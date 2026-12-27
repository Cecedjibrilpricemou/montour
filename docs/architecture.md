# Architecture technique — Gestion de file d'attente

Référence : `Cahier des charges file attente (6).pptx` (racine du projet).

## 1. Décisions

| # | Sujet | Décision | Raison |
|---|-------|----------|--------|
| D1 | Langage | **TypeScript** partout ; Python uniquement pour la voix (phase 3) | Compétences de l'équipe (JS/TS, Node, Angular) |
| D2 | Backend | **NestJS** (Node 24) | Architecture proche d'Angular (modules, DI, décorateurs) ; même code en mode *agence* et *cloud* |
| D3 | Frontend | **Angular** (standalone, zoneless, signals) | Compétence de l'équipe ; une seule app pour borne, affichages, guichet, agent, admin |
| D4 | Base de données | **PostgreSQL 17** + **Drizzle ORM** | Transactions fiables (aucun ticket perdu), verrous de ligne pour la numérotation, léger sur le mini-PC, même moteur en local et dans le cloud |
| D4b | Documentation API | **Swagger / OpenAPI** (`@nestjs/swagger`) sur `/api/docs` | Contrat lisible par le front, le mobile et les intégrateurs |
| D4c | Tests | Tests écrits **avant** le code : `node:test` (paquet partagé), Vitest (API, web), e2e sur une vraie base PostgreSQL | Fiabilité exigée par la recette (500 tickets sans perte ni doublon) |
| D5 | Temps réel | **Socket.IO** (WebSocket) | Alerte agent < 2 s, reconnexion automatique des équipements |
| D6 | Borne | **Electron** autour de l'app Angular | Pilotage imprimante ESC/POS (état papier/bourrage), mode kiosque verrouillé |
| D7 | Affichages | Navigateur en mode kiosque (Chromium / Fully Kiosk sur Android) | Rien à installer |
| D8 | Mobile (phase 2) | **Ionic + Capacitor** (Angular) | Réutilise les composants et services Angular ; Android + iOS |
| D9 | Déploiement | **Docker Compose** : Ubuntu Server en agence, **VPS KVM Hostinger** pour le cloud | Mêmes images partout ; l'hébergement mutualisé Hostinger ne convient pas (WebSocket, PostgreSQL, Docker) |
| D10 | Dépôt | Monorepo **npm workspaces** : `apps/api`, `apps/web`, `apps/kiosk`, `packages/shared` | Types et règles métier partagés |
| D12 | Sessions du personnel | **Sessions en base, cookie HttpOnly** `qms_session` (SameSite=Strict) ; pas de JWT dans le navigateur | Aucun jeton lisible par la page (XSS) ; révocation immédiate (compte désactivé, mot de passe changé) ; rôles relus en base à chaque requête |
| D13 | Répartition des tickets | **Une lecture de file par passage**, sortie rapide sans verrou si aucun agent n'est libre, **demandes regroupées par agence** (une en cours, une en attente) sous verrou consultatif PostgreSQL | Tenue de charge mesurée : 1096 tickets/min en rafale, ticket p95 130 ms à 120/min ([charge.md](charge.md)) |
| D14 | Installation en agence | Conteneurs `restart: always` + Docker activé au démarrage ; migrations au démarrage de l'API ; sauvegarde `pg_dump` quotidienne vérifiée et copiée | Reprise en 11 à 19 s mesurée (< 3 min exigé) ; restauration en une commande ([installation-agence.md](installation-agence.md)) |
| D15 | Borne Windows | Installateur **NSIS** (electron-builder), installation pour toute la machine, configuration par **lien d'appairage** au premier démarrage | Aucun fichier à éditer sur place ; même configuration pour tout compte Windows |
| D16 | Compte personnel | **`/api/me`** : chacun change son nom, sa photo, son mot de passe et ferme ses appareils ; e-mail et rôles réservés à l'administrateur. Changer de mot de passe ferme toutes les sessions puis en rouvre une | Pas d'élévation de droits possible depuis le profil ; un appareil perdu se ferme à distance, temps réel compris |
| D17 | Hébergement sur Internet | **VPS** avec Docker : Caddy (HTTPS Let's Encrypt) seule porte d'entrée, API en mode agence multi-clients, bornes et écrans **appairés d'office**, tickets limités par borne, adresse réelle lue derrière le seul proxy | La même application sert le réseau d'agence et Internet ; personne ne peut prendre de tickets ni afficher une file à distance sans équipement enregistré ([hebergement-web.md](hebergement-web.md)) |
| D18 | Création des clients et accès | L'éditeur crée **le client et son administrateur** seulement ; l'administrateur du client crée ses agences et son personnel. Mots de passe **générés par le serveur et envoyés par e-mail** avec le lien de connexion, jamais saisis ni affichés ; si l'e-mail ne part pas, rien n'est créé. Le premier super-administrateur est défini au déploiement (variables `SUPER_ADMIN_*` de Dokploy), créé au démarrage, jamais affiché | Chaque client gère son propre réseau ; aucun mot de passe ne passe par l'écran, une capture ou une personne intermédiaire |
| D19 | Retour des actions | **Notifications passagères (toasts)** communes à tout l'espace du personnel : titre (ce qui s'est passé) + détail (pour qui, la suite à donner, ou le message du serveur). Erreur 10 s, succès 5 s ; pause au survol et au focus ; croix ; 4 au plus ; erreurs annoncées tout de suite aux lecteurs d'écran. Restent dans la page : erreurs de chargement, erreurs de saisie près du champ, jetons montrés une fois. Borne et écrans publics : aucun toast | Même lecture partout ; un échec ne passe jamais inaperçu ; ce qui doit rester visible le reste |
| D20 | Espace de l'éditeur | Le super-administrateur ne voit que **Clients** et **Mon profil** ; supervision et administration d'une agence appartiennent au client (menu et pages fermés). Dossier du client : liste de pièces par secteur dans le paquet partagé ; **fichier de chaque pièce déposé** (PDF, JPEG ou PNG reconnus au contenu, 5 Mo au plus), gardé en base et jamais synchronisé ; **client créé seulement avec toutes les pièces obligatoires** | L'éditeur n'est pas mêlé à la gestion quotidienne d'une banque ; la liste des pièces et les règles de fichier se modifient à un seul endroit, appliquées pareil par le navigateur et le serveur |
| D21 | Messages d'échec | Le serveur ne renvoie que des messages écrits pour l'utilisateur ; la raison technique part au journal du serveur. Validation : messages français des DTO, sinon une phrase générale (détail dans `details`). L'application web remplace tout message technique ou erreur réseau par une phrase selon le statut | Une notification dit quoi faire, sans exposer la configuration ni dérouter l'utilisateur ; le diagnostic reste possible côté serveur |
| D22 | Tableau de bord de l'éditeur | Espace du super-administrateur en trois entrées : **Tableau de bord** (clients par secteur, totaux, dossiers à compléter), **Clients** (menu dépliant par secteur, liste filtrable, page de création à part) et **Paramètres** (lecture seule, e-mail de test vers soi seulement). Menu réductible en barre d'icônes. Chaque client a un monogramme (initiales sur la teinte du secteur, pictogramme du secteur) | L'éditeur voit d'un coup d'œil son parc et ce qui reste à faire ; les réglages sensibles restent dans le déploiement, jamais affichés ni modifiables à l'écran |
| D23 | Secteurs et couleurs des clients | **Secteurs d'activité en base** (table `sectors`), modifiables par le super-administrateur dans Paramètres → Secteurs : nom, pictogramme, teinte, services proposés à la création d'une agence, priorités, parcours multi-étapes, pièces du dossier. Banque, hôpital et clinique sont fournis (désactivables, jamais supprimés) ; un secteur ajouté se supprime tant qu'il n'a aucun client. **Couleurs de la charte du client** (principale, secondaire facultative, `#RRGGBB`) choisies à la création ou depuis sa fiche, appliquées à son espace du personnel, sa borne et ses écrans ; texte blanc ou foncé et couleur d'accent choisis **par calcul de contraste WCAG** (`brandPalette`, paquet partagé) | Ajouter une école ou une administration sans changer le code ; chaque client retrouve son identité sans qu'une couleur mal choisie rende un écran illisible |
| D24 | Code de connexion et adresses | **Code saisi dans six cases** (un chiffre par case, code collé réparti) ; **plus de case « poste de confiance » à l'écran** : le code est demandé à chaque connexion quand `OTP_MODE=email` (le serveur garde la fonction, l'écran ne la demande plus). **Priorité à la plateforme web hébergée (27/12/2026)** : les clients ont Internet chaque jour, le code par e-mail (`OTP_MODE=email`) est le mode normal. Un serveur d'agence installé sans Internet devrait tourner en `OTP_MODE=off` (cas mis de côté pour l'instant). **Adresse corrigée par l'administrateur** (`POST /api/users/{id}/email`) : nouvel accès envoyé à la nouvelle adresse seulement, l'ancienne ne connecte plus | Écran plus simple, demandé par le client ; une adresse mal saisie se corrige sans recréer le compte (historique et rapports gardés) |
| D25 | Borne : nombre de services et voix | **Grille calculée selon le nombre de services** (`serviceLayout`) : grandes tuiles jusqu'à 6, moyennes jusqu'à 9, compactes jusqu'à 12, puis **pages équilibrées** (14 → 7 + 7 ; 26 au plus, une lettre par service) avec « Autres services » ; jamais de défilement ; borne en hauteur : colonnes et lignes échangées ; pictogramme à la taille de l'écran. **Voix en français** par la synthèse vocale du poste (Web Speech, voix fr-FR installée de préférence) : services de la page, situations, numéro dit deux fois ; bouton « Réécouter ». **Aucune voix pour les autres langues** tant que les voix natives n'existent pas (phase 3) ; sans voix française installée, la borne reste muette | Une banque a 4 services, un hôpital souvent plus de 12 : le même écran doit rester lisible au doigt. La voix sert ceux qui ne lisent pas (slides 6 et 15) sans installer de logiciel ; une voix étrangère ou des phrases inventées en langue locale seraient pires que le silence |
| D26 | Visites et rendez-vous | **Tout le personnel peut être hôte**. Carte du visiteur = **code de 8 caractères + QR code** (même contenu), envoyée **uniquement par e-mail** (adresse du visiteur obligatoire, pas de SMS pour l'instant ; e-mail non parti → rendez-vous non créé) ; seule son empreinte est gardée ; **pas de seconde carte**. **La date est stricte** (jour passé : nouveau rendez-vous), **l'heure ne bloque pas** : l'hôte voit l'avance ou le retard et décide. Arrivée **à la borne ou à l'accueil** (lecteur QR USB qui « tape » le code, ou saisie). À la borne, « J'ai un rendez-vous » accepte **trois façons en même temps** : QR code devant la caméra (lecteur du navigateur s'il existe, sinon **jsQR**, chargé seulement sur cet écran), lecteur USB qui tape le code, clavier de l'écran (33 caractères sans I, L, O). La borne Windows n'accorde **que la caméra**, et seulement à la page du serveur configuré (`permissions.ts`). L'hôte est prévenu **deux fois** : messagerie de la plateforme (table `notifications`, temps réel `visit.alert`) et e-mail avec **boutons** menant à une page qui fait confirmer la réponse. Visiteurs sans rendez-vous acceptés **sur demande** : l'hôte répond de la même façon | Le client veut éviter les visites imprévues sans ralentir l'accueil. Le QR code évite les fautes de saisie et le code lisible sert quand le lecteur manque. Les boutons répondent depuis la boîte mail ; la confirmation protège des liens ouverts automatiquement par les messageries. La copie sur la plateforme garde une trace même si l'e-mail n'arrive pas |
| D27 | Règles de saisie (nom, e-mail, téléphone) | **Une seule source** dans `@qms/shared` (`contact.ts`), appliquée par le serveur (décorateurs `PersonName`, `EmailAddress`, `GuineaPhone` de `contact-rules.ts`) et par les formulaires web. **Prénom et nom** : deux mots au moins, 2 lettres au moins chacun, lettres (accents compris), espaces, trait d'union, apostrophe, point ; 80 caractères au plus ; espaces en trop retirés. **E-mail** : adresse valide, enregistrée en minuscules. **Téléphone guinéen** : 9 chiffres commençant par 6 (mobile) ou 3 (fixe), saisi avec ou sans +224 / 00224, **toujours enregistré `+224 625-45-33-44`** ; dans le formulaire, « +224 » est affiché devant le champ et les tirets se placent pendant la saisie (`app-phone-field`). Le message d'erreur apparaît sous le champ une fois quitté, et le serveur renvoie le même | Les fiches doivent être exploitables (appel du visiteur, e-mail de carte, recherche) ; un seul format évite les doublons « 625453344 » / « +224 625 45 33 44 ». Le même texte côté serveur et côté écran évite deux règles qui divergent |
| D28 | Relance de l'hôte qui ne répond pas | Règles dans `@qms/shared` (`VISIT_FOLLOW_UP`) : visiteur arrivé sans réponse → **rappel à l'hôte après 5 min** (e-mail « Rappel : … », messagerie, alerte en temps réel marquée `reminder`), **accueil prévenu après 10 min** (`escalatedAt`, `visit.updated` : badge « Pas de réponse : appelez … », message sur l'écran de l'accueil, visiteur placé en tête). « Patienter » remet les compteurs à zéro : rappel dès la fin du délai demandé, accueil 5 min plus tard. Passe **toutes les 30 s** (`VisitFollowUpScheduler`, coupée en test et sur le serveur central) ; chaque relance n'a lieu qu'une fois (mise à jour conditionnelle). Le rappel porte **son propre lien** (`reminder_token_hash`), le lien du premier e-mail reste valable ; adresse des liens : `PUBLIC_URL`, sinon celle vue à l'arrivée (`link_base_url`). L'accueil n'est pas prévenu par e-mail : il est devant son écran | Le client veut éviter qu'un visiteur attende sans réponse. Un rappel unique puis l'accueil évitent de harceler l'hôte ; le délai de patience choisi par l'hôte est respecté. Garder les deux liens évite qu'un clic sur le premier e-mail échoue |
| D11 | Secteurs pilotes | **Banque, hôpital, clinique** | Modèles de secteur fournis en configuration (pas de code spécifique) |

## 2. Vue d'ensemble

```
                 ┌───────────── CLOUD (VPS Hostinger) ─────────────┐
                 │ API (mode cloud) · PostgreSQL multi-clients      │
                 │ Paramétrage · Stats multi-agences · E-mail / SMS │
                 │ Réservation en ligne (phase 2)                   │
                 └───────────────▲─────────────────────────────────┘
                                 │ outbox : activité et paramétrage ↑ (lots, jeton par agence)
┌──────────────────── AGENCE (réseau local dédié) ─────────────────────┐
│ SERVEUR LOCAL (mini-PC Ubuntu + Docker Compose + onduleur)           │
│   API (mode agence) + Socket.IO · PostgreSQL · app web · voix (P3)   │
│      ▲              ▲                ▲                  ▲            │
│   Borne          Grand écran     Écran guichet     Poste agent       │
│  (Electron)      (kiosque)       (kiosque / LED)   (navigateur)      │
└──────────────────────────────────────────────────────────────────────┘
```

**Règle d'or :** le serveur local est l'unique source de vérité pour la file **et le paramétrage**
de son agence. Le cloud en tient une copie, envoyée dans un seul sens (agence → cloud) : pas de
synchronisation bidirectionnelle d'une même donnée, donc pas de conflit. Sur le serveur central,
la file et le paramétrage sont en lecture seule (`409` sinon). Sans Internet, la réservation en
ligne est suspendue (slide 9) et tout le reste continue ; l'activité part au retour de la connexion.

### Synchronisation agence → cloud (module `sync`)
- Chaque changement de ticket écrit une ligne dans `outbox`, dans la même transaction.
- Toutes les 30 s (`SYNC_INTERVAL_MS`), le serveur d'agence envoie les lignes en attente par lots
  de 200 à `POST {CLOUD_URL}/api/sync/batch`, avec l'en-tête `X-Sync-Token`. Chaque lot porte
  l'**état actuel** des tickets concernés, leurs étapes et leur journal, et le paramétrage de
  l'agence (client, agence, services, guichets, motifs, noms des agents cités).
- Le cloud vérifie que tout le lot appartient à l'agence du jeton, puis applique le lot en une
  transaction, de façon idempotente (rejouer un lot ne crée aucun doublon ; un état plus ancien
  n'écrase pas un plus récent). Les lignes ne sont marquées envoyées qu'après sa réponse.
- Échec (coupure, cloud arrêté) : les lignes restent sur le serveur de l'agence, `attempts`
  augmente, le délai double jusqu'à 10 min. La supervision affiche « Envoi au cloud en échec ».
- **Ne quittent jamais l'agence** : le téléphone des clients, l'adresse e-mail et le mot de passe
  des agents, les jetons des équipements. Les agents existent dans le cloud comme fiches inactives
  (nom, rôles) qui ne permettent aucune connexion ; les comptes du cloud (direction, audit) y sont
  créés à part et ne sont jamais modifiés par une agence.

### Sessions du personnel
- À la connexion, l'API tire un secret aléatoire (256 bits), l'envoie dans le cookie `qms_session`
  (HttpOnly, SameSite=Strict, Path=/, 12 h — `SESSION_TTL_HOURS`) et ne garde en base (table
  `sessions`) que son **empreinte SHA-256**, avec la date d'expiration, l'adresse IP et le navigateur.
  Une copie de la base ne permet donc pas d'ouvrir une session.
- À chaque requête, la garde globale relit la session **et** le compte (rôles, agence, compte actif) :
  un changement de rôle s'applique sans reconnexion ; un compte désactivé ou un mot de passe changé
  par l'administrateur ferme toutes ses sessions **et coupe aussitôt ses connexions temps réel**.
- Le cookie est marqué `Secure` quand l'API sert HTTPS (`TLS_CERT_FILE`) ou si `COOKIE_SECURE=true`
  (proxy HTTPS du cloud). Les sessions expirées sont purgées toutes les heures.
- Anti-CSRF : en plus de SameSite=Strict, toute requête qui modifie quelque chose (POST, PATCH, PUT,
  DELETE) doit porter une `Origin` identique à l'hôte du serveur, sinon `403`. Pas de CORS : la page
  est servie par le même serveur. La borne, les écrans (jeton d'équipement) et la synchronisation
  (jeton d'agence) n'utilisent pas de cookie.
- Côté navigateur, rien n'est stocké : au chargement, l'application demande `GET /api/auth/me`.
- Chacun voit ses appareils connectés (`GET /api/me/sessions`) sous un **identifiant public** dérivé
  de l'empreinte (jamais l'empreinte elle-même) et peut les fermer ; chaque connexion temps réel
  rejoint un salon propre à sa session, vidé dès que la session est fermée.

### Connexions chiffrées
Sur le réseau de l'agence, l'API sert HTTPS et WSS sur son port quand `TLS_CERT_FILE` et
`TLS_KEY_FILE` sont renseignés. Le certificat est signé par une autorité propre à chaque agence,
créée sur place (`scripts/tls/creer-certificats.sh`), sans Internet ni autorité publique : seul
`ca.crt` est installé sur les postes, écrans et bornes. Dans le cloud, le chiffrement est assuré
par le proxy du VPS (certificat Let's Encrypt). Détails : [https.md](https.md).

## 3. Garanties de fiabilité

- Chaque changement d'état d'un ticket est écrit en base **dans une transaction, avant** la diffusion temps réel.
- Les numéros sont générés en base (`DailySequence`, verrou de ligne) : ni doublon ni trou au redémarrage.
- Tous les clients (borne, écrans, agents) rechargent l'état complet à la reconnexion.
- Journal append-only `TicketEvent` + `AuditLog` : 100 % des passages tracés.
- Identifiants UUIDv7 générés localement : uniques entre agences, triables dans le temps.
- Horloge du serveur local synchronisée (NTP) : durées de service exactes.
- Répartition sous verrou consultatif par agence, demandes simultanées regroupées : aucun ticket proposé deux fois, aucun oublié (test de charge : 3000 tickets, 0 perte, 0 doublon, 0 double service).
- Sauvegarde quotidienne vérifiée (`pg_restore --list`) et copiée hors du disque principal.

## 4. Cycle de vie d'un ticket (slide 3)

```
 WAITING ──dispatch──▶ OFFERED ──accept──▶ CALLED ──start──▶ SERVING ──close──▶ DONE
    ▲                    │  30 s sans réponse : proposé à un autre agent
    │◀──reject (motif)───┘
    │◀──────────── recall ×3 sans réponse ──▶ ON_HOLD ou NO_SHOW
    │◀──────────── transfer (autre service : nouvelle étape, même ticket)
 CANCELLED (à tout moment, avec motif)
```

Hôpital / clinique : un même ticket traverse plusieurs services (accueil → consultation →
labo → caisse). Chaque passage est une `TicketStep` avec ses propres durées. Aucun nom ni
diagnostic n'est affiché, seulement le numéro.

## 5. Découpage en modules (NestJS)

| Module | Phase | Contenu |
|--------|-------|---------|
| `auth` | 1 | Connexion, sessions en base (cookie), rôles, anti-CSRF |
| `org` | 1 | Organisations, agences, services, guichets, modèles de secteur |
| `queue` | 1 | Tickets, dispatch, appels, transferts, priorités, quotas |
| `devices` | 1 | Enregistrement et santé des équipements (heartbeat) |
| `realtime` | 1 | Passerelle Socket.IO (salles : agence, guichet, agent, affichage) |
| `reports` | 1 | Tableau de bord en direct, exports Excel / PDF |
| `sync` | 1 | Envoi de l'outbox au cloud, réception et contrôle des lots, jetons d'agence |
| `bank` | 1-2 | Validation des opérations ≥ 30 000 000 GNF par le gestionnaire (slide 5) |
| `visitors` | 2 | Visites autorisées, visiteurs attendus, QR (slides 7-8) |
| `booking` | 2 | Réservation et suivi en ligne, SMS (slide 9) |
| `complaints` | 2 | Réclamations (slide 11) |
| `mail` | option | Circuit courrier avec TAT (slide 10) |
| `voice` | 3 | Service Python : reconnaissance vocale fr / soussou / maninka / poular |

## 6. Matériel recommandé (à valider avant achat)

| Équipement | Exigence logicielle impérative |
|------------|-------------------------------|
| Imprimante ticket 80 mm | ESC/POS **avec retour d'état** (papier absent, bourrage, capot) et massicot ; USB ou Ethernet. Ex. Epson TM-T20III / TM-T88, ou équivalent documenté |
| Borne tactile 19-22" | Windows 10/11 IoT ou Ubuntu, 8 Go RAM, micro antibruit, haut-parleur |
| Grand écran 43-55" | Mini-PC (Chromium kiosque) ou boîtier Android 9+ (Fully Kiosk Browser) |
| Écran de guichet 10-22" | Navigateur kiosque ; afficheur LED seulement si protocole **documenté** (TCP ou RS485) |
| Serveur local | Mini-PC x86, **16 Go** RAM conseillés (8 Go suffisent sans la voix), SSD 256 Go, Ethernet |
| Réseau | Switch et routeur dédiés, câblage Ethernet pour borne, écrans et serveur |
| Énergie | Onduleur ≥ 2 h pour serveur, réseau, borne et grand écran |
