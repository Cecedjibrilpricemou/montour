# API — Guide d'utilisation

La documentation de référence est **Swagger**, générée à partir du code :

| URL | Contenu |
|-----|---------|
| `http://<serveur>:3004/api/docs` | Interface Swagger (essayer les routes depuis le navigateur) |
| `http://<serveur>:3004/api/docs-json` | Contrat OpenAPI (JSON) pour générer des clients (Angular, mobile, intégrateurs) |

## Authentification du personnel : session en base, cookie HttpOnly

- `POST /api/auth/login` `{ email, password }` → `201 { user }` et le cookie `qms_session`
  (HttpOnly, SameSite=Strict, 12 h). **Aucun jeton dans la réponse** : le navigateur renvoie le
  cookie seul, la page ne peut pas le lire.
- Avec le code par e-mail (`OTP_MODE=email`) : `202 { otpRequired, challenge, email, … }`, puis
  `POST /api/auth/otp/verify` `{ challenge, code, trustDevice }` → `201 { user }` + cookie.
  Détails : [otp-brevo.md](otp-brevo.md).
- `GET /api/auth/me` → l'utilisateur de la session (`401` sans session valide).
- `POST /api/auth/logout` → `204` ; la session est supprimée en base et le cookie effacé.
- Tentatives de connexion limitées par adresse (`AUTH_RATE_LIMIT` par minute) : au-delà, `429`.
- Une session tombe aussitôt si le compte est désactivé ou si l'administrateur change son mot de
  passe ; les rôles sont relus à chaque requête.
- Toute requête POST / PATCH / PUT / DELETE venue d'une autre origine que le serveur est refusée
  (`403`). Les clients hors navigateur (borne, synchronisation, curl) n'envoient pas d'`Origin`.

Dans Swagger (même origine) : se connecter avec `POST /api/auth/login` ; le cookie est posé et
envoyé avec les essais suivants. Avec curl : `curl -c cookies.txt …/api/auth/login` puis
`curl -b cookies.txt …`.

## Mon profil (`/api/me`, toute personne connectée)

Chacun gère son propre compte ; l'e-mail et les rôles restent l'affaire de l'administrateur.

- `GET /api/me` → nom, e-mail, rôles, client et agence (noms), photo présente ou non, date de
  création, `brand` (`{ color, accent }` : couleurs du client, `null` pour l'éditeur ou un client
  sans couleur). Jamais l'empreinte du mot de passe.
- `PATCH /api/me` `{ fullName }` → nom modifié (espaces retirés, 2 à 120 caractères). Tout autre
  champ (`email`, `roles`…) est refusé (`400`). Journal : `profile.update`.
- `GET /api/me/photo` → la photo (`Cache-Control: private`), `404` sans photo. Envoi et retrait :
  `PUT` / `DELETE /api/users/me/photo` (mêmes règles que pour l'administrateur).
- `POST /api/me/password` `{ currentPassword, newPassword }` → `204` et **un nouveau cookie** :
  toutes les sessions sont fermées (y compris l'ancienne, et leurs connexions temps réel), puis une
  session neuve est ouverte sur cet appareil. `400` si le mot de passe actuel est faux, si le nouveau
  fait moins de 8 caractères ou s'il est identique. Journal : `profile.password`.
- `GET /api/me/sessions` → mes appareils connectés : identifiant public (jamais l'empreinte
  stockée ni le jeton), date de connexion, dernière activité, adresse IP, navigateur, `current`.
- `DELETE /api/me/sessions/{id}` → `204`, ferme un autre appareil et coupe sa connexion temps réel ;
  `400` pour la session courante (utiliser la déconnexion), `404` pour celle d'un autre compte.
- `DELETE /api/me/sessions` → `{ closed }` : ferme tous mes autres appareils.

## Groupes de routes

| Groupe | Qui l'utilise | Authentification |
|--------|---------------|------------------|
| Santé | Supervision, script de redémarrage | Aucune |
| Authentification | Personnel | — |
| Borne et affichages | Borne, grand écran, écrans de guichet | Aucune si l'agence n'est pas verrouillée ; sinon en-tête `X-Device-Token` |
| Équipements | Administrateur (appairage), équipements (signes de vie) | Session / `X-Device-Token` |
| Poste agent | Agents (et accueil / chef pour transfert, attente, annulation) | Session, rôle `AGENT` |
| Supervision | Chef d'agence, accueil, administrateur, audit | Session + accès à l'agence |
| Clients | Éditeur du logiciel (super-administrateur) : création du client, de son administrateur, dossier du client | Session, rôle `SUPER_ADMIN` |
| Agences d'un client | Administrateur du client (sans agence), ou super-administrateur | Session, rôle `ADMIN` |
| Mon profil | Toute personne connectée, pour son propre compte | Session |

## Services ajoutés par le client

L'administrateur du client complète les services venus du modèle de son secteur (par exemple
« Western Union » ou « Change » dans une banque). Rubrique Administration → Services, bouton
« Ajouter un service ».

| Route | Rôle |
|-------|------|
| `POST /api/agencies/{agencyId}/services` `{name: {fr}, prefix?, icon, color, avgServiceMinutes, dailyQuota?, counterIds?}` | Ajoute un service à l'agence, proposé tout de suite à la borne. `prefix` : lettre des tickets (A à Z), omise → première lettre libre du nom (« Change » donne H si C est pris). Lettre déjà prise → `409` qui nomme le service qui l'a. `counterIds` : guichets de l'agence qui le traitent (autre agence → `400`). Journal : `service.create` |
| `DELETE /api/services/{serviceId}` | Retire un service **jamais utilisé** (`204`). S'il a déjà eu des tickets → `409` : le désactiver (`PATCH … {active: false}`) pour garder son historique dans les rapports. Journal : `service.remove` |

Réservées à l'administrateur du client (`ADMIN`) ; un autre client → `403`. Sans guichet, le service
est créé mais l'écran prévient que ses tickets attendront tant qu'aucun guichet ne le traite.

## Parcours type (slide 3)

```
Borne        POST /api/agencies/{agencyId}/tickets          → { number: "C-001", peopleAhead, estimatedWaitMinutes }
Agent        POST /api/counters/{counterId}/open            → le serveur propose le ticket
             ← Socket.IO « ticket.offered »                  (moins de 2 s)
             POST /api/tickets/{id}/accept                   → appel
Grand écran  ← Socket.IO « ticket.called »                   { number, counterLabel, serviceName, callCount }
Agent        POST /api/tickets/{id}/start                    → client au guichet
             POST /api/tickets/{id}/close                    → durée enregistrée, ticket suivant proposé
```

Rejet : `POST /api/tickets/{id}/reject` avec `comment` obligatoire et `outcome` = `REQUEUE`,
`TRANSFER` (+ `targetServiceId`) ou `CANCEL`. Sans réponse en 30 s, le ticket est proposé à un
autre agent ; si aucun autre agent ne peut le prendre, il revient à celui qui l'a laissé passer
(mais jamais à l'agent qui l'a rejeté ou transféré). Au-delà de 3 appels : `no-show` ou `hold`.

## Plateforme hébergée sur Internet

Voir [hebergement-web.md](hebergement-web.md). Variables :

- `KIOSK_LOCK_FORCED=true` : les routes « Borne et affichages » et la connexion temps réel des
  écrans exigent l'en-tête `X-Device-Token` pour toutes les agences (`401` sinon).
  `GET /api/agencies` et `PATCH /api/agencies/{id}` renvoient `kioskLocked: true` et
  `kioskLockForced: true` ; demander `kioskLocked: false` est refusé (`400`).
- `TICKET_RATE_LIMIT` (30 par défaut) : `POST /api/agencies/{agencyId}/tickets` est limité par
  minute et par borne (jeton), sinon par adresse IP ; au-delà, `429` « Trop de tickets… ».
- `TRUST_PROXY=1` : l'adresse IP retenue (sessions, limites) est celle transmise par le proxy
  HTTPS. Sans cette variable, l'en-tête `X-Forwarded-For` est ignoré.

## Agent sur l'écran de guichet

- Réglage de l'agence : `PATCH /api/agencies/{id}` `{ counterAgentDisplay: "NONE" | "NAME" | "NAME_PHOTO" }`.
- Photo : `PUT /api/users/{id}/photo` (administrateur) ou `PUT /api/users/me/photo` (soi-même),
  corps `{ image: "data:image/jpeg;base64,…" }`, JPEG, PNG ou WebP, 300 Ko au plus ; `DELETE` pour retirer.
- `GET /api/agencies/{id}/counters/{counterId}/display` renvoie `agent: { name, photoUrl } | null`.

## Temps réel (Socket.IO, même port)

```js
// Personnel (poste agent, supervision) : le cookie de session part avec la connexion
// (page servie par le même serveur) ; coupée aussitôt si la session est révoquée.
io('http://serveur:3004', { auth: {} });
// Grand écran ou écran de guichet : jeton d'appairage de l'équipement
io('http://serveur:3004', { auth: { deviceToken } });
// (ou identifiant de l'agence seul, si l'agence n'est pas verrouillée)
io('http://serveur:3004', { auth: { agencyId } });
```

| Événement | Destinataires | Contenu |
|-----------|---------------|---------|
| `ticket.offered` | L'agent concerné | Ticket proposé |
| `ticket.called` | Écrans de l'agence, personnel | `ticketId, number, counterLabel, serviceName, callCount, calledAt` |
| `ticket.updated` | Personnel de l'agence | Ticket (sans téléphone) |
| `queue.changed` | Personnel et écrans | `{ agencyId }` : recharger la file |
| `device.alert` | Personnel de l'agence | `{ device: { id, name, type }, problems: ["PAPER_OUT", …] }` |

**Suivre une autre agence** (administrateur du client, sans agence de rattachement) : envoyer
`socket.emitWithAck('agency.watch', { agencyId })` ; réponse `{ ok: true }` ou
`{ ok: false, error }` si l'agence n'est pas accessible. L'agence suivie auparavant est quittée.
Le message est à renvoyer après chaque reconnexion.

À la reconnexion, un client recharge l'état complet par HTTP (`/display`, `/agent/current`, `/queue`).

## Équipements (slide 12)

1. L'administrateur enregistre l'équipement : `POST /api/agencies/{agencyId}/devices`
   `{ type: "KIOSK", name: "Borne entrée" }`. La réponse contient le **jeton d'appairage**,
   affiché une seule fois, à saisir dans l'équipement. Seule son empreinte SHA-256 est stockée.
2. L'équipement envoie un signe de vie toutes les 15 s : `POST /api/devices/heartbeat`, en-tête
   `X-Device-Token`, corps `{ state: { printer: { paper: "OK" | "LOW" | "OUT", jam, coverOpen, online }, appVersion } }`.
3. Sans signe de vie depuis 60 s, l'équipement apparaît **hors ligne** dans `GET /api/agencies/{agencyId}/devices`.
4. Un nouveau problème (papier bas ou absent, bourrage, capot ouvert, imprimante hors ligne)
   envoie aussitôt l'événement Socket.IO `device.alert` au personnel de l'agence, une seule fois
   tant que le problème dure.
5. **Borne verrouillée** : `PATCH /api/agencies/{agencyId}` `{ kioskLocked: true }`. La borne et
   les affichages exigent alors le jeton d'un équipement de cette agence (HTTP et Socket.IO
   `auth: { deviceToken }`). À activer en production une fois les équipements appairés.
6. Retirer un équipement (`DELETE /api/devices/{deviceId}`) invalide son jeton.

## Écrans et interfaces web (lot 2)

Routes ajoutées pour les interfaces :

- `GET /api/agencies/{agencyId}/counters/{counterId}/display` (borne et affichages) : état
  d'un **écran de guichet** : libellé, `OPEN` / `PAUSED` / `CLOSED`, numéro appelé ou servi.
- `GET /api/agencies` (personnel connecté) : agences accessibles : la sienne pour le personnel
  d'agence, celles du client pour son administrateur, toutes pour le super-administrateur.
- `GET /api/agencies/{agencyId}/services` (personnel connecté) : services de l'agence, actifs
  ou non, avec durée moyenne et quota. Le poste agent l'utilise pour les noms de service et le
  transfert : elle reste accessible quand la borne est verrouillée, contrairement à `/kiosk`.

Adresses de l'application web (port **4204** en développement, `npm run dev:web`). Les postes du
personnel partagent un même cadre : menu à gauche selon le rôle, en-tête avec l'agence et le menu
du compte, déconnexion confirmée.


| Adresse | Écran | Accès |
|---------|-------|-------|
| `/borne/{agencyId}` | Borne tactile | Public ; jeton d'équipement si l'agence est verrouillée |
| `/ecran/{agencyId}` | Grand écran d'appel | Idem |
| `/ecran/{agencyId}/guichet/{counterId}` | Écran de guichet | Idem |
| `/connexion` | Connexion du personnel | — |
| `/agent` | Poste agent | Rôle `AGENT` |
| `/supervision` | Supervision en direct, rapports | Chef d'agence, administrateur, audit ; l'accueil voit la file seulement |
| `/visiteurs` | Mes visiteurs : nouveau rendez-vous (carte envoyée au visiteur par e-mail), visiteurs à l'accueil avec l'écart à l'heure prévue et les réponses Recevoir / Patienter 10, 20, 30 min / Refuser (motif), rendez-vous par jour (annulation confirmée), messages (copie des e-mails, « Marquer comme lu ») ; pastille des messages non lus dans le menu, notification d'arrivée sur toutes les pages | Tout le personnel d'un client |
| `/accueil-visiteurs` | Accueil des visiteurs : arrivée par le code de la carte (lecteur QR USB qui tape le code puis Entrée, ou saisie ; raison du refus sous le champ), visiteur sans rendez-vous (personne demandée, prénom et nom, téléphone +224, motif), présents avec la consigne selon la réponse de l'hôte (accompagner, transmettre le motif du refus, faire patienter jusqu'à…), attendus du jour, terminés ; « Reparti » ; mise à jour en direct (`visit.updated`) | `RECEPTION`, `SUPERVISOR`, `ADMIN`, `MANAGER` |
| `/visite/{jeton}?choix=recevoir\|patienter-10\|patienter-20\|patienter-30\|refuser` | Réponse de l'hôte depuis les boutons de son e-mail, sans connexion, aux couleurs du client : visiteur, motif, arrivée et écart ; choix présélectionné d'après le bouton, **envoyé seulement après « Confirmer »** ; refus avec motif obligatoire ; après « patienter », les choix restent ouverts ; déjà répondu, annulé, reparti, lien inconnu : la situation est dite | Public (le jeton du lien suffit) |
| `/admin?section=…` | Utilisateurs (`users`, par défaut), services, guichets (`counters`), motifs de rejet (`reasons`), équipements (`devices`) | Administrateur |
| `/profil` | Mon profil : photo, nom, mot de passe, appareils connectés (`#securite`) | Toute personne connectée |
| `/editeur` | Tableau de bord de l'éditeur : clients par secteur (agences, guichets), totaux, dossiers à compléter, derniers clients | Super-administrateur (page d'accueil après connexion) |
| `/clients?secteur={code}&client={id}` | Liste des clients : filtre par secteur, recherche, fiche et dossier ; `client` ouvre directement le dossier d'un client ; dans le cloud, relier une agence (jeton) | Super-administrateur |
| `/clients/nouveau` | Créer un client : client et secteur, couleurs de sa charte (facultatif), administrateur, dossier (création bloquée tant qu'une pièce obligatoire manque) | Super-administrateur |
| `/parametres` | Paramètres de la plateforme (lecture seule) : serveur, e-mails, connexion et sécurité, règles du dossier ; e-mail de test | Super-administrateur |
| `/parametres/secteurs` | Secteurs d'activité : ajouter, modifier, désactiver, supprimer (voir plus bas) | Super-administrateur |

Menu du super-administrateur : Tableau de bord, **Clients** (dépliant : tous, puis un secteur par
ligne avec son nombre de clients, nouveau client), Paramètres. Le menu se **réduit en barre d'icônes**
(choix gardé dans le navigateur, nom de chaque entrée en infobulle).

En production, **l'API sert aussi l'application web** (build Angular `apps/web/dist/web/browser`,
ou le dossier indiqué par `WEB_DIST`) : borne, écrans et postes s'ouvrent sur
`http://<serveur>:3004/…`, sans Internet. Les adresses `/api/…` et `/socket.io/…` restent
réservées à l'API.

**Appairer un écran ou une borne** : ouvrir une fois l'adresse avec `?jeton=<jeton d'appairage>`.
Le jeton est rangé dans le navigateur de l'équipement puis retiré de la barre d'adresse.

## Tableau de bord et rapports (slides 6 et 18)

| Route | Contenu |
|-------|---------|
| `GET /api/agencies/{agencyId}/dashboard` | Journée en cours : en attente, en cours, servis, absents, annulés, attente et durée moyennes, guichets ouverts / en pause / fermés, détail par service (avec sa couleur de ligne) et **par agent** (servis, rejets, tickets ignorés 30 s, absents) |
| `GET /api/agencies/{agencyId}/reports?from=AAAA-MM-JJ&to=AAAA-MM-JJ&format=json\|xlsx\|pdf` | Rapport d'activité par jour et service, et par agent. 366 jours maximum ; par défaut la journée en cours |

Accès : `SUPERVISOR`, `ADMIN`, `AUDITOR` de l'agence ou de l'organisation. Les durées sont
calculées par étape : un patient qui passe par trois services compte trois passages.

## Clients (super-administrateur, slide 2)

L'éditeur crée **le compte du client** (la banque, l'hôpital, la clinique) et **son
administrateur**, rien de plus. C'est ensuite le client qui crée ses agences et son personnel.

| Route | Rôle |
|-------|------|
| `GET /api/organizations` | Clients, du plus récent au plus ancien : secteur (code), couleurs (`brandColor`, `accentColor`, `null` sans couleur), agences (code, nom, nombre de guichets), nombre d'administrateurs actifs, pièces du dossier déposées (`code`, `filename`, `mime`, `size`, `uploadedAt`, jamais le contenu) |
| `POST /api/organizations` — formulaire **multipart** : `organizationName`, `sector` (code d'un secteur actif), `brandColor` et `accentColor` facultatifs (`#RRGGBB`), `admin[email]`, `admin[fullName]`, et un fichier par pièce, nommé par son code (`RCCM`, `CONTRAT`…) | Crée le client (règles du modèle de son secteur, motifs de rejet), son dossier et son administrateur, rattaché au client et non à une agence. Le mot de passe est **généré par le serveur** et envoyé par e-mail avec le lien de connexion ; la réponse ne contient que `accessSentTo`. Champ `password` ou champs d'agence → `400`. **Pièce obligatoire manquante → `400`** qui les nomme (« Dossier incomplet : 2 pièces obligatoires manquent : … Le client n'est pas créé. »). Fichier de plus de 5 Mo → `413` qui nomme la pièce ; fichier vide, d'un autre format, pièce inconnue pour le secteur ou jointe deux fois → `400`. E-mail déjà pris → `409`. E-mail non envoyé → `502` et **rien n'est créé**, fichiers compris |
| `POST /api/organizations/{id}/agencies` `{agencyCode, agencyName, counterCount}` | Crée une agence du client, avec les services du modèle de son secteur et ses guichets. Réservé à l'**administrateur de ce client** (`ADMIN` sans agence) et au super-administrateur ; un autre client ou un administrateur d'agence → `403`. Code déjà utilisé chez ce client → `409` |
| `PUT /api/organizations/{id}/documents/{code}` — multipart, champ `file` | Dépose ou remplace le fichier d'une pièce (mêmes règles : 5 Mo, PDF, JPEG ou PNG). Renvoie ses informations. Sans fichier, fichier refusé ou code inconnu → `400`/`413` ; client introuvable → `404` |
| `GET /api/organizations/{id}/documents/{code}` | Télécharge le fichier (ouvert dans le navigateur, nom d'origine). En-têtes `X-Content-Type-Options: nosniff` et `Content-Security-Policy: sandbox` : le fichier ne peut rien exécuter. Pièce pas encore déposée → `404` |
| `PATCH /api/organizations/{id}/brand` `{brandColor, accentColor}` | Change les couleurs du client (`null` pour revenir aux couleurs de la plateforme ; la secondaire est ignorée sans principale). Code mal formé → `400` « La couleur principale doit être au format #RRGGBB (exemple : #C8102E) ». Journal : `organization.brand` |
| `DELETE /api/organizations/{id}/documents/{code}` | Retire une pièce **conseillée** (`204`). Une pièce obligatoire se remplace, elle ne se retire pas → `400` |

Les routes du dossier sont réservées au super-administrateur : l'administrateur du client → `403`.

### Paramètres de la plateforme

| Route | Rôle |
|-------|------|
| `GET /api/platform/settings` | Réglages en vigueur, **sans aucun secret** : `mode` (`agency`/`cloud`), `publicUrl`, `mail` (`service`, `ready`, `senderName`, `senderEmail`), `loginCode`, `sessionHours`, `kioskLockForced`, `centralServer`, `documents` (`maxBytes`, `types`) |
| `POST /api/platform/test-email` | Envoie un e-mail de test **à l'adresse du super-administrateur connecté** (aucune autre adresse possible) ; renvoie `sentTo`. Envoi impossible → `502` avec un message pour l'utilisateur ; tracé au journal d'audit (`platform.test-email`) |

Réservées au super-administrateur (autre rôle → `403`). Les réglages se changent au déploiement
(variables d'environnement), pas depuis l'écran.

### Secteurs d'activité

| Route | Rôle |
|-------|------|
| `GET /api/sectors` | Secteurs, dans l'ordre d'affichage : `code`, `label`, `plural`, `icon`, `color`, `services` (lettre, nom, pictogramme, couleur, durée moyenne), `documents` (code, nom, aide, obligatoire), `priorities`, `multiStepJourney`, `active`, `builtIn`, `clients` (nombre) |
| `POST /api/sectors` | Ajoute un secteur. Le code se déduit du nom (`École` → `ECOLE`), comme celui de chaque pièce. Nom déjà pris → `409` ; deux services avec la même lettre ou une pièce en double → `400` |
| `PATCH /api/sectors/{code}` | Modifie un secteur ; `active: false` le retire des choix sans toucher à ses clients. Les codes des pièces existantes sont gardés |
| `DELETE /api/sectors/{code}` | Supprime un secteur **ajouté** sans client (`204`). Secteur fourni avec la plateforme → `400` (le désactiver) ; secteur qui a des clients → `409` |

Réservées au super-administrateur ; journal `sector.create`, `sector.update`, `sector.remove`.
Banque, hôpital et clinique sont créés au démarrage s'ils manquent. Les services d'un secteur
servent à la création **des prochaines agences** : les agences existantes gardent les leurs. La liste
des pièces vaut pour tous les clients du secteur (dossiers à compléter recalculés).

### Couleurs du client

Les couleurs choisies sont appliquées automatiquement à **l'espace du personnel** du client (menu,
boutons principaux), à **sa borne** et à **ses écrans d'appel**. Le texte posé sur la couleur
principale est blanc ou bleu nuit selon celui qui se lit le mieux ; la secondaire sert d'accent
(numéro appelé, entrée active) seulement si elle se distingue assez de la principale (contraste ≥ 3),
sinon un jaune de repli est pris. Sans couleur, la plateforme garde les siennes.

- `GET /api/agencies/{agencyId}/brand` (public, comme la borne) → `{ color, accent }`, `null` sans couleur.

### Dossier du client : pièces à fournir

L'éditeur **dépose le fichier** de chaque pièce. Le client n'est créé que lorsque **toutes les pièces
obligatoires de son secteur** sont jointes ; les pièces conseillées peuvent suivre, depuis la fiche du
client. Règles, identiques dans le navigateur (refus immédiat, sans envoi) et sur le serveur :

- **5 Mo au plus** par fichier (`MAX_DOCUMENT_BYTES`) : le serveur coupe la réception d'un fichier
  plus lourd et répond `413` ;
- **PDF, JPEG ou PNG**, reconnus à leurs premiers octets et non à leur nom (`documentType`) : un
  `.docx` renommé en `.pdf` est refusé ;
- 12 fichiers au plus par demande, fichier vide refusé.

Liste proposée à l'origine (`packages/shared/src/client-documents.ts`), modifiable par secteur
depuis Paramètres → Secteurs :

| Pièce (code) | Banque | Clinique | Hôpital |
|--------------|--------|----------|---------|
| Extrait du RCCM, moins de 3 mois (`RCCM`) | obligatoire | obligatoire | conseillé (privé) |
| Attestation d'immatriculation fiscale (`NIF`) | obligatoire | obligatoire | conseillé |
| Statuts de la société (`STATUTS`) | obligatoire | obligatoire | — |
| Agrément de la Banque centrale, BCRG (`AGREMENT_BCRG`) | obligatoire | — | — |
| Autorisation d'ouverture et d'exploitation, ministère de la Santé (`AUTORISATION_SANTE`) | — | obligatoire | — |
| Acte de création de l'établissement (`ACTE_CREATION`) | — | — | obligatoire |
| Acte de nomination du directeur (`NOMINATION_DIRECTEUR`) | — | — | conseillé (public) |
| Pièce d'identité du représentant légal (`ID_REPRESENTANT`) | obligatoire | obligatoire | obligatoire |
| Lettre de désignation de l'administrateur de la plateforme (`DESIGNATION_ADMIN`) | obligatoire | obligatoire | obligatoire |
| Contrat de service ou bon de commande signé (`CONTRAT`) | obligatoire | obligatoire | obligatoire |
| Liste des agences ou sites à équiper (`LISTE_SITES`) | conseillé | conseillé | conseillé |

Les fichiers sont gardés en base (table `client_documents` : client, code, nom, format, taille,
contenu, date et auteur du dépôt), sur le serveur où le client a été créé. Ils ne sont **jamais
synchronisés** vers le cloud. Derrière un proxy, laisser passer des requêtes d'au moins 60 Mo
(8 pièces de 5 Mo) : Caddy et Traefik (Dokploy) n'ont pas de limite par défaut.

Chaque création est inscrite au journal d'audit (`organization.create`, `agency.create`,
`organization.document` pour un dépôt ou un remplacement, `organization.document.remove`), sans mot de passe ni contenu de fichier. Les clients se créent **sur le serveur de l'agence** ; le cloud les reçoit par la
synchronisation et refuse leur création (`409`).

Écran `/clients` : client et secteur (avec l'aperçu des services), pièces du dossier (un bouton
« Choisir le fichier » par pièce, nom et taille du fichier choisi, raison d'un refus sous la pièce),
puis administrateur du client. Tant qu'une pièce obligatoire manque, le bouton « Créer le client »
reste grisé et un encadré dit lesquelles joindre. Sur la fiche d'un client, « Pièces du dossier »
liste les fichiers (ouvrir, remplacer, retirer une pièce conseillée) et permet de déposer les
pièces manquantes.
Après création, l'écran indique seulement l'adresse à laquelle l'accès a été envoyé. Dans le cloud,
le même écran sert à relier une agence et à suivre le dernier contact de chacune.

## Comptes du personnel : accès envoyé par e-mail

Aucun mot de passe n'est saisi par un administrateur ni affiché à l'écran.

| Route | Effet |
|-------|-------|
| `POST /api/users` `{email, fullName, roles, agencyId?}` | Crée le compte ; le serveur génère le mot de passe (16 caractères, sans caractères ambigus) et l'envoie avec le lien de connexion. Réponse : le compte et `accessSentTo`. E-mail non envoyé → `502`, compte non créé |
| `POST /api/users/{id}/email` `{ email }` | Corrige l'adresse d'un compte (adresse mal saisie) : un nouveau mot de passe est envoyé **à la nouvelle adresse seulement**, puis l'adresse et le mot de passe sont enregistrés ; l'ancienne adresse ne connecte plus, les sessions sont fermées. Réponse : le compte + `accessSentTo`. Même adresse → `400` ; adresse prise → `409` ; son propre compte → `403` ; e-mail non envoyé → `502`, rien ne change. Journal : `user.email` `{ from, to }` |
| `POST /api/users/{id}/reset-password` (corps vide) | Génère un nouveau mot de passe, l'envoie, puis le remplace et ferme les sessions de la personne. Réponse `{ ok, accessSentTo }`. E-mail non envoyé → `502`, l'ancien mot de passe reste valable |

- Le lien de l'e-mail vient de `PUBLIC_URL` (par exemple `https://file.mondomaine.com`) ; à défaut,
  de l'adresse du navigateur de l'administrateur. Il mène à `/connexion`.
- Le mot de passe est dans le corps de l'e-mail, jamais dans l'objet, jamais dans le journal
  d'audit ni dans les réponses de l'API. La personne le change ensuite dans « Mon profil ».
- L'administrateur du client voit l'option « Toutes les agences du client » ; un administrateur
  d'agence ne crée que des comptes de son agence.
- Le premier super-administrateur est défini au déploiement (`SUPER_ADMIN_EMAIL`,
  `SUPER_ADMIN_NAME`, `SUPER_ADMIN_PASSWORD`, par exemple dans Dokploy) et créé au démarrage s'il
  n'existe pas. Rien n'est affiché ; un compte existant n'est jamais modifié.

## Visites et rendez-vous (slides 7 et 8)

Pour éviter les visites imprévues : la personne visitée (**l'hôte**, tout membre du personnel)
annonce son visiteur ; celui-ci reçoit une **carte avec QR code** (code de 8 caractères, par
exemple `K7MP-2QXA`) ; à son arrivée, l'hôte est prévenu **sur la plateforme et par e-mail** et
choisit : **recevoir**, **patienter** (10, 20 ou 30 min) ou **refuser** (avec un motif).

| Route | Accès | Effet |
|-------|-------|-------|
| `POST /api/visits` `{agencyId, visitorName, visitorPhone, visitorEmail, purpose, scheduledAt}` | tout le personnel du client | Crée le rendez-vous (`EXPECTED`). **E-mail du visiteur obligatoire** : sa carte (code + QR code joint en PNG) lui est envoyée et n'est montrée nulle part ailleurs ; réponse : la visite + `cardSentTo`. E-mail non envoyé → `502`, rendez-vous non créé. Date d'un jour passé → `400` |
| `GET /api/visits/mine` | personnel | Mes visiteurs du jour et à venir |
| `POST /api/visits/{id}/cancel` | l'hôte | Annule ; le visiteur est prévenu par e-mail |
| `POST /api/visits/{id}/answer` `{answer: ACCEPT\|WAIT\|REFUSE, waitMinutes?, comment?}` | l'hôte seulement (`403` sinon) | Réponse depuis la plateforme ; `WAIT` : 10, 20 ou 30 ; `REFUSE` : motif d'au moins 3 caractères ; déjà reçu ou refusé → `409` |
| `GET /api/agencies/{id}/visits` | `RECEPTION`, `SUPERVISOR`, `ADMIN`, `MANAGER` | Visites du jour de l'agence |
| `GET /api/agencies/{id}/visits/hosts` | accueil (mêmes rôles), agence du compte | Personnes que l'on peut demander pour un visiteur sans rendez-vous : `{id, fullName}` seulement |
| `POST /api/agencies/{id}/visits/check-in` `{code}` | accueil (mêmes rôles) | Arrivée : code lu au lecteur QR ou saisi. Inconnu `404` ; déjà utilisé ou annulé `409` ; autre agence `400` ; jour passé `400` « n'est plus valable, demandez un nouveau rendez-vous » ; jour à venir `400` « présentez-vous ce jour-là ». Le bon jour, **l'heure ne bloque pas** : l'hôte reçoit l'écart (« Prévu à 12:00, arrivé(e) à 10:02 : en avance de 1 h 58 min », à 10 min près « à l'heure ») et décide |
| `POST /api/agencies/{id}/visits/walk-in` `{hostUserId, visitorName, visitorPhone, purpose}` | accueil | Visiteur sans rendez-vous : l'hôte est prévenu et répond de la même façon |
| `POST /api/visits/{id}/leave` | accueil | Le visiteur est reparti (`LEFT`) |
| `GET /api/me/notifications` · `POST /api/me/notifications/{id}/read` | chacun pour soi | Messagerie de la plateforme : copie de chaque alerte envoyée par e-mail (50 dernières) |
| `GET /api/agencies/{id}/kiosk/hosts` | borne (public, jeton d'appairage si l'agence est verrouillée) | Personnes que l'on peut demander : `{id, fullName}` seulement |
| `POST /api/agencies/{id}/kiosk/visits/check-in` · `…/kiosk/visits/walk-in` | borne | Comme à l'accueil ; réponse réduite à `{visitorName, hostName, status}` |
| `GET /api/visits/by-token/{token}` · `POST /api/visits/by-token/{token}/answer` | lien de l'e-mail (public) | Voir la visite (sans le téléphone du visiteur : nom, motif, agence, heure prévue et d'arrivée, état) et répondre sans se connecter |

- Statuts : `EXPECTED` (attendu) → `ARRIVED` (à l'accueil) → `WAITING` (patiente) →
  `ACCEPTED` / `REFUSED` ; `LEFT` (reparti), `CANCELLED` (annulé).
- **Pas de seconde carte** : carte perdue ou jour manqué, il faut un nouveau rendez-vous.
- Le code et le lien de réponse ne sont **jamais stockés en clair** (empreintes seulement) ; le
  code n'existe que dans l'e-mail du visiteur, l'hôte ne le voit pas. Pas de SMS pour l'instant. La saisie tolère les
  confusions courantes (`O`/`0`, `I`/`L`/`1`, espaces, tirets).
- L'e-mail de l'hôte porte des boutons « Recevoir », un « Patienter N min » par délai défini
  dans l'application (`VISIT_WAIT_MINUTES` de `@qms/shared`, aujourd'hui 10, 20 et 30 min : les
  mêmes que sur la plateforme et la page de réponse), « Refuser » : ils ouvrent la page `/visite/{jeton}` qui fait **confirmer d'un clic** (un simple
  passage du lien, par exemple par un antivirus de messagerie, ne répond jamais à la place de l'hôte).
- Temps réel : `visit.alert` `{visitId, title, reminder}` sur toutes les sessions de l'hôte ;
  `visit.updated` `{visitId, status}` à l'agence (écran de l'accueil).
- **Relance** (`VISIT_FOLLOW_UP`, passe toutes les 30 s) : visiteur arrivé sans réponse → rappel à
  l'hôte après 5 min (e-mail « Rappel : … » avec son propre lien, le premier restant valable ;
  message `VISIT_REMINDER` ; `visit.alert` avec `reminder: true`), puis accueil prévenu après
  10 min (`escalatedAt` renseigné, `visit.updated`). Après « patienter », rappel à la fin du délai
  et accueil 5 min plus tard. Chaque relance n'a lieu qu'une fois.
- Un e-mail qui ne part pas n'empêche rien : l'alerte reste dans la messagerie de la plateforme.
- **Borne, « Je viens voir quelqu'un »** (`/borne/{agencyId}`, à côté de « J'ai un rendez-vous ») :
  le visiteur sans rendez-vous choisit la personne (`…/kiosk/hosts`, recherche par début du prénom
  ou du nom, accents ignorés), tape son nom, son téléphone (+224 ajouté) et le motif au clavier de
  l'écran, vérifie le récapitulatif puis envoie `…/kiosk/visits/walk-in`. Les règles de saisie
  sont celles de `@qms/shared` (mêmes messages que l'API) ; l'accueil transmet la réponse de l'hôte.
- Journal d'audit : `visit.create`, `visit.cancel`, `visit.checkin`, `visit.walkin`,
  `visit.answer`, `visit.leave`, `visit.remind` et `visit.escalate` (relances, sans auteur).

## Synchronisation avec le serveur central

Le même programme tourne en agence (`APP_MODE=agency`) et dans le cloud (`APP_MODE=cloud`).

| Route | Serveur | Accès | Rôle |
|-------|---------|-------|------|
| `POST /api/sync/credentials` `{organizationId, agencyId}` | cloud | `SUPER_ADMIN` | Délivre le jeton de l'agence (montré une fois ; remplace l'ancien) |
| `GET /api/sync/agencies` | cloud | `ADMIN`, `SUPERVISOR`, `AUDITOR` | Agences reliées et date de leur dernier contact (envoi ou vérification) |
| `GET /api/sync/whoami` | cloud | en-tête `X-Sync-Token` | Agence correspondant au jeton |
| `POST /api/sync/batch` | cloud | en-tête `X-Sync-Token` | Reçoit un lot (2 Mo maximum) |
| `GET /api/sync/status` | agence | `ADMIN`, `SUPERVISOR` | `{enabled, pending, lastAttemptAt, lastSuccessAt, lastError}` |

**Relier une agence au cloud**
1. Dans le cloud, le super-administrateur appelle `POST /api/sync/credentials` avec l'identifiant
   du client et celui de l'agence (Administration → Équipements → Adresses).
2. Sur le serveur de l'agence, dans `.env` : `CLOUD_URL=https://…` et `SYNC_TOKEN=<jeton>`, puis
   redémarrer l'API. Le journal affiche « Synchronisation vers … toutes les 30 s ».
3. La supervision de l'agence indique « Envoi au cloud à jour » ou le nombre d'événements en attente.

Dans le cloud, les écritures ne sont permises que sur `/api/auth`, `/api/sync` et `/api/users`
(comptes du cloud) ; ailleurs, y compris pour créer un client, `409` « Serveur central : la file et le
paramétrage se gèrent depuis le serveur de l'agence ». Les tableaux de bord et rapports Excel / PDF
du cloud portent sur la copie reçue, pour toutes les agences du client.

## Erreurs

Format Nest standard : `{ statusCode, message, error }`. `400` données invalides · `401` connexion
requise · `403` droits insuffisants ou autre agence · `404` introuvable · `409` transition
interdite, ticket modifié entre-temps, quota atteint · `413` fichier trop lourd · `502` e-mail non
envoyé.

**`message` est écrit pour l'utilisateur** : en français, il dit ce qui s'est passé et quoi faire,
sans jargon. Les détails techniques (raison donnée par le service d'envoi, configuration, réponse
du serveur central) vont dans le **journal du serveur**, jamais dans la réponse.

- Saisie refusée par la validation : les messages écrits en français dans les DTO sont rendus tels
  quels ; sinon `message` vaut « Certaines informations ne sont pas valides. Vérifiez la saisie
  puis réessayez. » Les messages techniques du validateur sont dans `details` (intégrateurs).
- **Règles de saisie** (communes au serveur et à l'application, `packages/shared/src/contact.ts`) :
  - prénom et nom (`fullName`, `visitorName`) : deux mots de 2 lettres au moins, lettres, espaces,
    `-`, `'`, `.` ; 80 caractères au plus ; les espaces en trop sont retirés ;
  - e-mail : adresse valide, enregistrée en minuscules ;
  - téléphone (`visitorPhone`, `phone` du ticket) : numéro guinéen de 9 chiffres (6… mobile, 3… fixe),
    accepté avec ou sans `+224` / `00224`, espaces ou tirets ; **enregistré et renvoyé
    `+224 625-45-33-44`**.
  Exemple de refus : `400` « Indiquez un numéro guinéen à 9 chiffres, par exemple 625-45-33-44
  (+224 est ajouté automatiquement). »
- L'application web filtre aussi : un message technique (anglais, nom de variable, code système,
  adresse, trace) ou une erreur réseau est remplacé par une phrase claire selon le statut
  (`apps/web/src/app/core/api-message.ts`).

## Données de démonstration

```bash
npm run db:migrate && npm run db:seed
```
Crée une banque, un hôpital et une clinique. Comptes : `superadmin@qms.demo`, puis
`admin@`, `chef@`, `accueil@`, `agent1@`, `agent2@` sur `banque.demo`, `hopital.demo`,
`clinique.demo`. Mot de passe : `Demo#2026!` (modifiable avec `SEED_PASSWORD`).
