# MonTour — Gestion de file d'attente (banque, hôpital, clinique)

Système de gestion de file d'attente : borne à tickets, poste agent, grand écran d'appel,
écrans de guichet, tableau de bord. Fonctionne **sans Internet** grâce à un serveur local
dans chaque agence, synchronisé avec le cloud dès que la connexion revient.

## Documentation

| Document | Contenu |
|----------|---------|
| [docs/architecture.md](docs/architecture.md) | Décisions techniques, architecture, cycle de vie d'un ticket, matériel |
| [docs/lots.md](docs/lots.md) | Découpage en deux lots, livrables et recette |
| [docs/hebergement-web.md](docs/hebergement-web.md) | Héberger la plateforme sur Internet (VPS) : HTTPS automatique, bornes appairées, limites, sauvegardes |
| [docs/https.md](docs/https.md) | Connexions chiffrées sur le réseau de l'agence : certificats, installation sur les postes |
| [docs/journal.md](docs/journal.md) | Journal de développement : ce qui a été fait et comment le vérifier |
| `http://localhost:3004/api/docs` | Documentation Swagger de l'API (serveur lancé) |

## Structure

```
apps/api         API NestJS (mode agence et mode cloud) — Lot 1
apps/web         Application Angular : borne, affichages, agent, admin — Lot 2
packages/shared  Types et règles métier partagés (machine à états, priorités, modèles de secteur)
docs/            Documentation
```

## Démarrage en développement

Prérequis : Node.js 24+, Docker.

```bash
npm install                 # installe tous les espaces de travail
npm run db:up               # PostgreSQL sur le port 3005, utilisateur djibril (docker compose)
npm run db:migrate          # crée les tables
npm run db:seed             # données de démonstration (banque, hôpital, clinique)
npm run build:shared        # compile le paquet partagé
npm run dev:api             # API sur http://localhost:3004 (Swagger : /api/docs)
npm run dev:web             # app web sur http://localhost:4204 (/connexion, /borne/<agence>, /ecran/<agence>)
npm run dev:kiosk           # borne Electron (voir apps/kiosk/README.md)
```

En production, `npm run build` puis `npm run start:prod -w @qms/api` : l'API sert aussi
l'application web sur le port 3004 (borne, écrans, postes), sans Internet.

## Tests

Les tests sont écrits avant le code.

```bash
npm test                    # paquet partagé, API, web et borne (API : PostgreSQL de test, voir TEST_DATABASE_URL)
```

## Intégration et déploiement continus

`.github/workflows/ci-cd.yml` s'exécute sur chaque pull request et chaque envoi vers `main` :
installation propre, recherche de secrets dans l'historique (Gitleaks), toutes les suites de
tests sur un PostgreSQL jetable, build complet, puis construction de l'image Docker du serveur.

Le déploiement sur Dokploy ne part qu'après un envoi vers `main` où tout est vert, et
seulement si la variable `DEPLOY_ACTIVE` vaut `true` dans GitHub (Settings > Secrets and
variables > Actions). Secrets à créer : `DOKPLOY_URL`, `DOKPLOY_API_KEY`, `DOKPLOY_COMPOSE_ID`.

Une alerte Gitleaks sur une valeur de test se règle en ajoutant son empreinte dans
`.gitleaksignore`, jamais en désactivant la recherche.
