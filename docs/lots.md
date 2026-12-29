# Découpage en deux lots

Le développement de la **version de base** (phase 1 du cahier des charges, slides 6 et 16)
est divisé en deux lots livrables séparément. Chaque lot a sa branche, ses tests et sa recette.

## Lot 1 — Backend (serveur local + cloud)

Branche : `lot1/backend`

| # | Livrable | Slides | Statut |
|---|----------|--------|--------|
| 1.1 | Paquet partagé `@qms/shared` : vocabulaire métier, machine à états du ticket, ordre de passage, estimation d'attente, modèles banque / hôpital / clinique | 3, 4 | ✅ 32 tests |
| 1.2 | Schéma PostgreSQL (Drizzle) : organisations, agences, services, guichets, utilisateurs, tickets, étapes, événements, équipements, audit, outbox | 3, 11, 14 | ✅ 14 tables |
| 1.3 | API NestJS documentée avec **Swagger** (`/api/docs`) | — | ✅ 26 routes |
| 1.4 | Module `org` : paramétrage d'une agence à partir d'un modèle de secteur (< 1 jour) | 2, 4 | ✅ 4 tests |
| 1.5 | Module `queue` : prise de ticket, numérotation sans doublon, dispatch à l'agent, accepter / rejeter avec motif, relance 30 s, rappel ×3, transfert, clôture | 3, 6 | ✅ 23 tests |
| 1.6 | Passerelle temps réel Socket.IO (alerte agent < 2 s, appels grand écran) | 3, 6 | ✅ 4 tests |
| 1.7 | Authentification (sessions en base, cookie HttpOnly) + rôles, gestion des utilisateurs, paramétrage (services, guichets, motifs), journal d'audit | 6, 11, 14 | ✅ 13 + 16 tests |
| 1.8 | Équipements : enregistrement, jeton d'appairage, signes de vie, alertes (papier, bourrage), borne verrouillée | 12 | ✅ 5 + 10 tests |
| 1.9 | Tableau de bord en direct, rapport par agent (rejets, tickets ignorés), rapports Excel / PDF | 6, 18 | ✅ 9 tests |
| 1.10 | Synchronisation agence → cloud : outbox par lots, jeton par agence, contrôles et copie idempotente, cloud en lecture seule, état en supervision | 2, 6 | ✅ 17 tests |
| 1.11 | Connexions chiffrées en agence : HTTPS/WSS, autorité propre à l'agence (script), confiance de la borne | 14 | ✅ 9 + 6 tests |
| 1.13 | Sessions du personnel en base (cookie HttpOnly, SameSite=Strict) à la place du JWT : révocation immédiate, temps réel coupé, rôles relus à chaque requête, anti-CSRF par l'origine | 14 | ✅ 12 + 7 tests |
| 1.14 | Code de connexion par e-mail (Brevo) : 5 essais, renvoi limité, postes de confiance (connexion sans Internet), limite par adresse IP | 14 | ✅ 17 + 10 tests |
| 1.15 | Installation du serveur d'agence : conteneurs à démarrage automatique, migrations au démarrage, sauvegardes quotidiennes vérifiées, scripts de restauration et de mise à jour | 13, 14 | ✅ essai mesuré |
| 1.16 | Test de charge d'une journée (3000 tickets, 50 guichets) et optimisation de la répartition | 16 | ✅ 2 scénarios |
| 1.18 | Clients et accès : l'éditeur crée le client et son administrateur, le client crée ses agences ; mots de passe générés et envoyés par e-mail (création, réinitialisation), jamais affichés ; premier super-administrateur défini au déploiement (Dokploy) | 2 | ✅ 15 + 5 tests |
| 1.19 | Dossier du client : pièces à fournir selon le secteur (banque, clinique, hôpital), **fichiers déposés** (5 Mo, PDF/JPEG/PNG), création bloquée sans les pièces obligatoires, dépôt, remplacement, téléchargement, journalisés | 2 | ✅ 8 + 15 tests |
| 1.17 | Hébergement sur Internet (VPS) : HTTPS automatique (Caddy), bornes et écrans appairés d'office, prise de ticket limitée par borne, adresse réelle derrière le proxy, sauvegardes | 14 | ✅ 11 + 1 tests, essai mesuré |
| 1.12 | Écran super-administrateur : créer un client prêt à l'emploi (avec son administrateur), ajouter ses agences, relier une agence au cloud | 2 | ✅ 9 + 9 tests |

**Recette du lot 1** (slide 16) : tests unitaires et e2e verts ; 500 tickets créés en parallèle
sans perte ni doublon ; redémarrage du serveur sans ticket perdu ; Swagger complet.

| Critère de recette | Résultat |
|--------------------|----------|
| Tests verts | ✅ 37 (paquet partagé) + 80 (API, sur PostgreSQL) |
| 500 tickets simultanés sans perte ni doublon | ✅ ~10 s |
| Redémarrage sans ticket perdu, numérotation continue | ✅ `test/restart.e2e-spec.ts` |
| Alerte agent < 2 s | ✅ `test/realtime.e2e-spec.ts` |
| Swagger complet | ✅ toutes les routes, `/api/docs` |
| Fonctionnement sans Internet | ✅ aucune dépendance externe ; l'activité part au cloud au retour de la connexion (`test/sync.e2e-spec.ts`) |
| 3000 tickets par jour, 50 guichets | ✅ 0 perte, 0 doublon ; 1096 tickets/min en rafale ; ticket p95 130 ms et alerte p95 24 ms à 120/min ([charge.md](charge.md)) |
| Redémarrage du serveur d'agence < 3 min | ✅ 11 s (redémarrage), 19 s (plantage) ; sauvegarde et restauration vérifiées ([installation-agence.md](installation-agence.md)) |

## Lot 2 — Interfaces (Angular + borne Electron)

Branche : `lot2/frontend`

| # | Livrable | Slides | État |
|---|----------|--------|------|
| 2.1 | Borne tactile : langue, services en pictogrammes, priorités, ticket imprimé, retour à l'accueil après 30 s | 6, 12 | ✅ |
| 2.2 | Poste agent : alerte, accepter / rejeter avec motif, appeler, rappeler, transférer, pause | 3, 6 | ✅ |
| 2.3 | Grand écran d'appel : numéro, guichet, 5 derniers appels, annonce sonore | 6, 12 | ✅ |
| 2.4 | Écran de guichet : numéro en cours, ouvert / fermé | 6, 12 | ✅ |
| 2.5 | Administration : services, guichets, utilisateurs, rôles, motifs de rejet | 6, 11 | ✅ |
| 2.6 | Tableau de bord superviseur en direct | 6, 12 | ✅ |
| 2.8 | Écran de guichet : prénom et photo de l'agent présent (réglage par agence, désactivé par défaut) | 6 | ✅ 9 + 4 tests |
| 2.7 | Application Electron de la borne : impression ESC/POS, état de l'imprimante, mode kiosque | 12, 13 | ✅ (à valider sur l'imprimante réelle) |
| 2.9 | Installateur Windows de la borne (NSIS) : démarrage automatique, configuration au premier démarrage par lien d'appairage | 12, 13 | ✅ 4 tests |
| 2.10 | Refonte visuelle des postes du personnel : bandeau commun selon le rôle, barre de contexte, couleurs de service, états vides et chargement | — | ✅ 4 tests |
| 2.12 | Écran « Agences » de l'administrateur du client ; écrans Clients et Utilisateurs sans mot de passe (accès envoyé par e-mail, confirmation avant nouvel envoi) | 2, 11 | ✅ 4 + 6 tests |
| 2.13 | Notifications passagères (toasts) sur toutes les actions du personnel : administration, poste agent, supervision, clients, profil, connexion ; session terminée, connexion rétablie | — | ✅ 8 + 30 tests |
| 2.14 | Espace du super-administrateur réduit à Clients et Mon profil ; dossier du client dans l'écran Clients (un fichier par pièce, refus immédiat, création bloquée avec la liste des pièces manquantes, dépôt depuis la fiche) | 2 | ✅ 4 + 9 tests |
| 2.15 | Tableau de bord de l'éditeur : statistiques par secteur, dossiers à compléter, derniers clients ; menu Clients dépliant par secteur, menu réductible en icônes ; liste des clients filtrée et cherchable ; page « Nouveau client » ; Paramètres de la plateforme et e-mail de test | 2 | ✅ 6 + 30 tests |
| 2.16 | Secteurs d'activité gérés depuis Paramètres → Secteurs (ajout, modification, désactivation, suppression) ; couleurs de la charte de chaque client choisies à la création ou depuis sa fiche, appliquées à l'espace du personnel, à la borne et aux écrans, avec lisibilité garantie | 2 | ✅ 13 + 16 tests |
| 2.17 | Services ajoutés et retirés par l'administrateur du client (lettre proposée, guichets choisis) ; borne : « Non, prendre mon ticket » en premier quand le visiteur n'est dans aucune situation prioritaire | 6, 12 | ✅ 7 + 6 tests |
| 2.18 | Corrections de la démonstration : code de connexion en six cases sans case « poste de confiance » ; adresse e-mail corrigée par l'administrateur (nouvel accès envoyé à la bonne adresse) ; notifications en bas de l'écran (ne cachent plus les boutons) ; « 1 guichet ouvert, 1 en pause » ; textes neutres | 11, 14 | ✅ 4 + 6 tests |
| 2.19 | Borne : grille adaptée au nombre de services (banque, hôpital : jusqu'à 26, pages équilibrées, « Autres services »), écran bas ou en hauteur ; voix en français (services, situations, numéro) et bouton « Réécouter » | 6, 12, 15 | ✅ 9 + 5 + 4 tests |
| 2.20 | Visites et rendez-vous, partie serveur : rendez-vous annoncé par l'hôte, carte QR envoyée au visiteur, arrivée à la borne ou à l'accueil, hôte prévenu (plateforme + e-mail à boutons), réponse recevoir / patienter / refuser, visiteurs sans rendez-vous | 7, 8 | ✅ 22 + 3 tests (écrans à suivre) |
| 2.21 | Borne : « J'ai un rendez-vous » à l'accueil de la borne ; QR code de l'e-mail scanné devant la caméra, passé au lecteur USB ou code tapé au clavier de l'écran ; refus expliqué (jour passé, jour à venir, code déjà utilisé) ; « Nous avons prévenu … de votre arrivée » ; borne Windows : caméra seule autorisée | 8, 12 | ✅ 7 + 4 tests |
| 2.22 | Écran « Mes visiteurs » pour tout le personnel : rendez-vous (e-mail du visiteur obligatoire), visiteur à l'accueil en tête avec l'écart (en avance, en retard), réponses en un clic, refus avec motif, rendez-vous par jour, annulation confirmée, messages lus / non lus ; pastille dans le menu et notification d'arrivée sur toute page ; tout oublié à la déconnexion | 7, 8 | ✅ 14 + 1 tests |
| 2.23 | Règles de saisie dans toute l'application : prénom et nom (2 lettres au moins chacun), e-mail valide (minuscules), numéro guinéen enregistré « +224 625-45-33-44 » (+224 ajouté s'il manque, tirets placés pendant la saisie) ; message sous le champ et même message renvoyé par le serveur | 2, 7, 8 | ✅ 5 + 6 + 5 tests |
| 2.24 | Écran « Accueil des visiteurs » : arrivée par le code de la carte (lecteur QR USB ou saisie), visiteur sans rendez-vous annoncé à la personne demandée, consigne selon la réponse de l'hôte (accompagner, transmettre le refus, faire patienter), attendus et terminés du jour, départ noté, mise à jour en direct | 7, 8 | ✅ 10 + 1 + 2 tests |
| 2.25 | Page `/visite/…` : réponse de l'hôte depuis les boutons de l'e-mail, sans connexion, aux couleurs du client ; choix présélectionné, envoi seulement après confirmation ; refus avec motif ; situation dite quand il n'y a plus à répondre | 7, 8 | ✅ 8 + 1 + 2 tests |
| 2.26 | Relance de l'hôte sans réponse : rappel après 5 min (e-mail avec son lien, messagerie, avertissement à l'écran), accueil prévenu après 10 min (badge, message, visiteur en tête) ; après « patienter », rappel à la fin du délai | 7 | ✅ 4 + 3 tests |
| 2.27 | Borne « Je viens voir quelqu'un » : visiteur sans rendez-vous, personne demandée trouvée au clavier de l'écran, nom, téléphone +224 et motif (motifs fréquents en un toucher), récapitulatif modifiable, personne prévenue ; clavier physique accepté, consigne vocale à chaque étape, retour à l'accueil après 30 s | 7, 8 | ✅ 12 tests |
| 3.1 | Refonte, lot 1 : interface en français ou en anglais (aussitôt, retenue sur le compte), connexion « tableau des départs » (bascule de langue, état du serveur, mot de passe oublié), menu et « Mon profil » traduits, marque MonTour | — | ✅ 1 + 19 tests |
| 3.2 | Refonte, lot 2 : borne en français et en anglais (accueil bilingue, voix, ticket, visiteurs), étapes Langue / Service / Ticket, attente par service sur les tuiles, nom anglais des services | — | ✅ 3 + 23 tests |
| 3.3 | Refonte, lot 3 : grand écran d'appel (tuiles, lettre et couleur du service, bandeau d'attente) et écran de guichet, affichés et annoncés dans la langue du ticket | — | ✅ 2 + 7 tests |
| 3.4 | Refonte, lot 4 : poste agent redessiné (numéro en tuiles, chrono, parcours du ticket, raccourcis clavier, file de ses services, prochains, journée) ; poste agent, « Mes visiteurs », accueil des visiteurs et page `/visite/…` en français et en anglais | — | ✅ 3 + 7 tests |
| 3.5 | Refonte, lot 5 : supervision, administration de l'agence, tableau de bord de l'éditeur, clients, paramètres et secteurs en français et en anglais (noms des services et des secteurs fournis traduits) | — | ✅ 1 + 9 tests |
| 2.11 | Tableau de bord du personnel : menu de gauche selon le rôle, menu du compte, déconnexion confirmée ; « Mon profil » (photo, nom, mot de passe, appareils connectés) | — | ✅ 9 + 27 tests |

**Recette du lot 2** : tests de composants verts ; prise de ticket < 20 s au tactile ;
fonctionnement complet sans Internet sur le réseau local ; 2 semaines de pilote.

## Hors lots (phases suivantes)

Validation bancaire des gros montants, visiteurs, réservation web et mobile, SMS,
réclamations, courrier, voix en langues locales.
