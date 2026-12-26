# Héberger la plateforme sur Internet (VPS)

Une seule plateforme en ligne sert tous les clients et toutes leurs agences : la borne, les
écrans et les postes du personnel s'ouvrent à l'adresse du site, par exemple
`https://qms.mondomaine.com`. Ce mode suppose Internet et le courant disponibles dans les
agences ; le serveur d'agence ([installation-agence.md](installation-agence.md)) reste la
solution pour fonctionner sans Internet.

Fichiers : [`deploy/web/`](../deploy/web).

## Quel hébergement choisir

La plateforme a besoin de **PostgreSQL**, de connexions **temps réel permanentes** (WebSocket :
alerte de l'agent, grand écran) et de Docker. Il faut donc un **serveur privé virtuel (VPS)**,
par exemple un VPS KVM Hostinger sous **Ubuntu 24.04**.

L'hébergement web mutualisé (« Web », « Cloud ») ne convient pas : à vérifier sur l'offre, mais
il propose en général MySQL et non PostgreSQL, et n'est pas prévu pour des connexions
permanentes.

Taille conseillée pour commencer : 2 processeurs, 4 à 8 Go de mémoire, 50 Go de disque. Le test
de charge ([charge.md](charge.md)) tient une agence de 50 guichets sur bien moins.

## Ce qui protège la plateforme

Le fichier `docker-compose.yml` impose ces réglages ; ils ne se changent pas dans `.env`.

| Protection | Réglage | Effet |
|------------|---------|-------|
| HTTPS automatique | Caddy + Let's Encrypt | Certificat obtenu et renouvelé seul ; HTTP redirigé vers HTTPS ; HSTS |
| Une seule porte d'entrée | Seul Caddy publie des ports (80, 443) | La base et l'API ne sont pas joignables depuis Internet |
| Bornes et écrans appairés | `KIOSK_LOCK_FORCED=true` | Sans jeton d'équipement, borne, tickets et écrans répondent 401 pour toutes les agences. L'administrateur ne peut pas lever ce verrouillage |
| Prise de ticket limitée | `TICKET_RATE_LIMIT` (30 par minute) | Par borne (jeton), sinon par adresse. Au-delà : 429. Personne ne peut remplir une file à distance |
| Connexion limitée | `AUTH_RATE_LIMIT` (10 par minute) | Par adresse : mots de passe et codes ne se devinent pas |
| Adresse réelle | `TRUST_PROXY=1` | Les sessions et les limites voient l'adresse du visiteur transmise par Caddy. Un en-tête `X-Forwarded-For` envoyé par un visiteur est ignoré |
| Cookie de session | `COOKIE_SECURE=true` | Envoyé en HTTPS seulement, HttpOnly, SameSite=Strict |
| Code par e-mail | `OTP_MODE=email` (conseillé) | Un mot de passe volé ne suffit pas pour se connecter |

## Installation (environ 30 minutes)

1. **Nom de domaine** : créer un enregistrement DNS **A** (par exemple `qms.mondomaine.com`) vers
   l'adresse IP du VPS. Attendre qu'il réponde (`ping qms.mondomaine.com`).
2. **Pare-feu** du VPS (panneau Hostinger ou `ufw`) : ouvrir 22 (SSH), 80 et 443, rien d'autre.
3. **Copier le projet** sur le VPS, par exemple dans `/opt/qms` (`git clone`).
4. **Lancer l'installation** :

   ```bash
   cd /opt/qms/deploy/web
   sudo ./installer.sh qms.mondomaine.com contact@mondomaine.com
   ```

   Le script installe Docker (démarrage avec la machine), crée `.env` avec un mot de passe de base
   aléatoire, vérifie que le domaine pointe vers le serveur, construit et démarre. Caddy obtient
   le certificat HTTPS au premier accès.
5. **Premier compte** (super-administrateur de l'éditeur) :

   ```bash
   sudo ./creer-super-admin.sh vous@mondomaine.com "Votre nom"
   ```

   Le mot de passe est affiché une seule fois ; le changer dans « Mon profil ».
   Ensuite, plus aucun mot de passe n'est affiché : chaque compte créé reçoit le sien par e-mail,
   avec le lien `https://QMS_DOMAIN/connexion` (`PUBLIC_URL`, fixé par `docker-compose.yml`).
   Brevo doit donc être configuré **avant** de créer le premier client.
6. **Code par e-mail** : renseigner Brevo dans `.env` (`OTP_MODE=email`, `MAIL_TRANSPORT=brevo`,
   `BREVO_API_KEY`, `MAIL_FROM`), puis `sudo docker compose up -d`. L'adresse d'envoi doit
   appartenir à un **domaine authentifié dans Brevo** (sinon les codes partent en courrier
   indésirable) : voir [otp-brevo.md](otp-brevo.md).
7. Ouvrir `https://qms.mondomaine.com/connexion`, créer les clients et leurs agences (écran
   **Clients**), puis le personnel (**Administration → Utilisateurs**).

## Installer les bornes et les écrans d'une agence

Chaque équipement doit être enregistré avant de fonctionner.

1. **Administration → Équipements** : « Enregistrer » la borne, le grand écran, chaque écran de
   guichet. Le jeton n'est montré qu'une fois, avec l'**adresse d'appairage**.
2. Sur l'équipement, ouvrir une fois cette adresse (`https://qms.mondomaine.com/…?jeton=…`). Le
   jeton est rangé dans l'équipement puis retiré de la barre d'adresse.
3. Borne Windows : coller l'adresse d'appairage au premier démarrage de l'application
   ([apps/kiosk/README.md](../apps/kiosk/README.md)). Aucun certificat à installer : celui de
   Let's Encrypt est reconnu partout.

Un équipement perdu ou volé se retire dans la même page : son jeton cesse aussitôt de fonctionner.

## Sauvegardes

Une sauvegarde est faite au démarrage puis chaque jour à `BACKUP_HOUR` (2 h par défaut), gardée
`BACKUP_KEEP_DAYS` jours dans `deploy/web/sauvegardes/`.

**Garder une copie hors du VPS** : si le VPS disparaît, ses sauvegardes aussi. Monter un stockage
externe et l'indiquer dans `BACKUP_COPY_DIR`, ou copier chaque nuit le dossier ailleurs (`rsync`).
Activer aussi les instantanés du VPS proposés par l'hébergeur.

```bash
sudo ./sauvegarder.sh                                   # sauvegarde immédiate
sudo ./restaurer.sh sauvegardes/qms-AAAAMMJJ-HHMMSS.dump # restauration (demande confirmation)
```

## Mise à jour

```bash
cd /opt/qms/deploy/web
sudo ./mettre-a-jour.sh
```

Sauvegarde, récupération du code, reconstruction, redémarrage ; les migrations de la base
s'appliquent au démarrage de l'API.

## Dépannage

| Symptôme | Vérifier |
|----------|----------|
| Le site ne répond pas en HTTPS | `sudo docker compose logs caddy` : le domaine pointe-t-il vers le VPS ? Ports 80 et 443 ouverts ? |
| « Plateforme hébergée sur Internet… jeton requis » sur une borne | L'équipement n'est pas appairé : enregistrer l'équipement et ouvrir son adresse d'appairage |
| « Trop de tickets demandés » | Plus de `TICKET_RATE_LIMIT` tickets par minute sur une même borne : relever la valeur dans `.env` si l'affluence le justifie |
| Pas de code reçu | `sudo docker compose logs api` ; réglages Brevo dans `.env` ; dossier courrier indésirable |
| État des services | `sudo docker compose ps` |

## Essai mesuré (26/12/2026, Docker Desktop sous Windows, domaine `localhost`)

- HTTP redirigé vers HTTPS (308) ; HSTS présent ; application web et API servies par Caddy.
- Ports publiés : 80 et 443 seulement ; l'API (3004) et la base (5432) restent internes.
- Borne sans jeton : 401 avec le message de verrouillage imposé.
- Connexion avec un faux `X-Forwarded-For: 1.2.3.4` : l'adresse enregistrée est celle vue par
  Caddy, pas la fausse.
- Cookie de session marqué `Secure`.
- Sauvegarde de démarrage écrite et copiée.
- Essai démonté ensuite (conteneurs, volumes, sauvegardes et `.env` supprimés).
