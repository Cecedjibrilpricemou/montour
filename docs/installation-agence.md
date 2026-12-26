# Installation du serveur d'agence

Le serveur de l'agence fait tourner, sur un mini-PC du réseau local :

- la base PostgreSQL ;
- l'API, qui sert aussi l'application web (postes agents, supervision, administration, borne,
  écrans) ;
- les sauvegardes quotidiennes.

Les trois tournent en conteneurs Docker (`deploy/agence/docker-compose.yml`). Ils démarrent avec
la machine et redémarrent seuls en cas d'arrêt. L'agence continue de fonctionner sans internet ;
le serveur central est facultatif.

## Matériel conseillé

| Élément | Minimum | Conseillé |
|---|---|---|
| Processeur | 4 cœurs x86-64 | Intel N100 ou mieux |
| Mémoire | 8 Go | 16 Go |
| Disque | SSD 128 Go | SSD 256 Go, plus un disque USB pour la copie des sauvegardes |
| Réseau | Ethernet, **adresse IP fixe** (réservée dans la box ou le routeur) | |
| Électricité | Onduleur (au moins 15 min) | Onduleur avec arrêt propre par USB |
| Système | Ubuntu Server 24.04 LTS | |

## Installation (environ 20 minutes)

1. Installer Ubuntu Server 24.04 et donner au mini-PC une adresse IP fixe, par exemple
   `192.168.1.10`.
2. Copier le projet sur le serveur, par exemple dans `/opt/qms` (avec `git clone` ou une clé USB).
3. Lancer l'installation :

   ```bash
   cd /opt/qms/deploy/agence
   sudo ./installer.sh 192.168.1.10 qms.agence.local
   ```

   Le script :
   - installe Docker et l'active au démarrage de la machine ;
   - crée `.env` avec un mot de passe de base aléatoire (fichier lisible par root seulement) ;
   - crée l'autorité et le certificat HTTPS de l'agence dans `tls/` (voir [https.md](https.md)) ;
   - construit l'image, démarre les conteneurs et attend que le serveur réponde.

4. Premier compte (super-administrateur de l'éditeur) : renseigner `SUPER_ADMIN_EMAIL`,
   `SUPER_ADMIN_NAME` et `SUPER_ADMIN_PASSWORD` (12 caractères au moins) dans `.env`, puis
   `sudo docker compose up -d`. Le compte est créé au démarrage ; rien n'est affiché. Détails :
   [hebergement-web.md](hebergement-web.md#premier-compte--défini-au-déploiement).
5. Installer `tls/ca.crt` sur les postes, les bornes et les écrans (voir [https.md](https.md)),
   puis ouvrir `https://192.168.1.10/connexion`.
6. Créer le client et sa première agence (écran **Clients**), puis les comptes du personnel et
   les équipements (**Administration**). Installer les bornes : voir
   [apps/kiosk/README.md](../apps/kiosk/README.md).

## Réglages (`deploy/agence/.env`)

| Variable | Rôle |
|---|---|
| `QMS_DB_PASSWORD` | Mot de passe de la base, généré à l'installation. Ne pas le changer ensuite. |
| `QMS_PORT` | Port sur le réseau de l'agence (443). |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` | Certificat HTTPS, vu depuis le conteneur. Si vides : HTTP seulement, pour un essai. |
| `BACKUP_HOUR` | Heure de la sauvegarde quotidienne (02). |
| `BACKUP_KEEP_DAYS` | Durée de conservation des sauvegardes, en jours (30). |
| `BACKUP_DIR` | Dossier des sauvegardes (`./sauvegardes`). |
| `BACKUP_COPY_DIR` | Seconde copie, par exemple un disque USB monté (`/media/usb-sauvegardes`). |
| `OTP_MODE`, `MAIL_TRANSPORT`, `BREVO_API_KEY`, `MAIL_FROM`, `MAIL_FROM_NAME` | Code de connexion par e-mail : voir [otp-brevo.md](otp-brevo.md). |
| `CLOUD_URL`, `SYNC_TOKEN` | Envoi au serveur central (facultatif). |

Après une modification : `sudo docker compose up -d` (dans `deploy/agence`).

## Démarrage automatique et reprise

- Docker est activé au démarrage d'Ubuntu, et chaque conteneur a `restart: always`.
- L'API attend que la base soit prête, puis applique les migrations au démarrage.
- Le contrôle de santé (`/api/health`, toutes les 15 s) marque le conteneur `unhealthy` si
  l'API ne répond plus.
- Les postes, bornes et écrans se reconnectent seuls.
- L'état des files est en base, pas en mémoire : après une coupure, chaque ticket reprend où il
  en était (tests `restart.e2e-spec.ts`).

## Sauvegardes

- **Automatique** : une sauvegarde au démarrage du conteneur `sauvegarde`, puis chaque jour à
  `BACKUP_HOUR`. Le fichier `sauvegardes/qms-AAAAMMJJ-HHMMSS.dump` (format `pg_dump -Fc`) est
  vérifié par `pg_restore --list` avant d'être gardé, copié dans `BACKUP_COPY_DIR` si ce
  dossier est défini, puis supprimé après `BACKUP_KEEP_DAYS` jours.
- **Immédiate**, avant une intervention : `sudo ./sauvegarder.sh`.
- **Restauration** : `sudo ./restaurer.sh sauvegardes/qms-…dump`. Le script demande de taper
  `RESTAURER` (ou `--oui` en deuxième argument), fait d'abord une sauvegarde de l'état actuel,
  arrête l'API, remplace la base, puis redémarre l'API.

Conseil : garder au moins une copie hors du mini-PC (disque USB rangé à part, ou serveur
central).

## Mise à jour

```bash
cd /opt/qms/deploy/agence
sudo ./mettre-a-jour.sh
```

Le script fait une sauvegarde, récupère le code (`git pull`), reconstruit l'image et redémarre.
Les migrations s'appliquent au démarrage.

## Dépannage

| Constat | Commande |
|---|---|
| État des conteneurs | `sudo docker compose ps` |
| Journal de l'API | `sudo docker compose logs -f api` |
| Journal des sauvegardes | `sudo docker compose logs sauvegarde` |
| Redémarrer l'API | `sudo docker compose restart api` |
| Tout redémarrer | `sudo docker compose down && sudo docker compose up -d` (les données restent dans le volume `qms-db`) |

## Essai mesuré (26/12/2026, Docker Desktop sous Windows)

Essai fait avec la même pile `docker-compose.yml`, sous un autre nom de projet et sur un autre
port, en HTTP :

| Essai | Résultat | Exigence |
|---|---|---|
| Construction de l'image | 497 Mo, en 3 minutes environ (avec le cache npm) | — |
| Démarrage à froid, base neuve (migrations comprises) | API prête et `healthy` en **13 s** | — |
| Arrêt puis relance de tous les services (comme au redémarrage de la machine) | API prête en **11 s**, données intactes | < 3 min |
| Plantage de l'API (processus tué de l'extérieur) | relancée par Docker, en service en **19 s** | < 3 min |
| Sauvegarde automatique au démarrage, plus sa copie | fichier vérifié et copié | — |
| `sauvegarder.sh`, modification, puis `restaurer.sh --oui` | état de la sauvegarde retrouvé, API de nouveau prête en 13 s | — |

Sous Git Bash (Windows), il faut lancer les scripts avec `MSYS_NO_PATHCONV=1`, sinon les chemins
`/scripts/…` passés aux conteneurs sont réécrits. Sur le serveur Ubuntu, ce réglage n'est pas
nécessaire.
