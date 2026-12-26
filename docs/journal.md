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
