# API — Guide d'utilisation

La documentation de référence est **Swagger**, générée à partir du code :

| URL | Contenu |
|-----|---------|
| `http://<serveur>:3004/api/docs` | Interface Swagger (essayer les routes depuis le navigateur) |
| `http://<serveur>:3004/api/docs-json` | Contrat OpenAPI (JSON) pour générer des clients (Angular, mobile, intégrateurs) |

Pour tester une route protégée dans Swagger : `POST /api/auth/login`, copier `accessToken`,
cliquer sur **Authorize** et coller le jeton.

## Groupes de routes

| Groupe | Qui l'utilise | Authentification |
|--------|---------------|------------------|
| Santé | Supervision, script de redémarrage | Aucune |
| Authentification | Personnel | — |
| Borne et affichages | Borne, grand écran, écrans de guichet | Aucune (réseau local). Appairage des équipements prévu au livrable 1.8 |
| Poste agent | Agents (et accueil / chef pour transfert, attente, annulation) | Jeton, rôle `AGENT` |
| Supervision | Chef d'agence, accueil, administrateur, audit | Jeton + accès à l'agence |
| Administration | Éditeur du logiciel | Jeton, rôle `SUPER_ADMIN` |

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
autre agent. Au-delà de 3 appels : `no-show` ou `hold`.

## Temps réel (Socket.IO, même port)

```js
// Poste agent : jeton de connexion
io('http://serveur:3004', { auth: { token } });
// Grand écran ou écran de guichet : identifiant de l'agence, sans compte
io('http://serveur:3004', { auth: { agencyId } });
```

| Événement | Destinataires | Contenu |
|-----------|---------------|---------|
| `ticket.offered` | L'agent concerné | Ticket proposé |
| `ticket.called` | Écrans de l'agence, personnel | `ticketId, number, counterLabel, serviceName, callCount, calledAt` |
| `ticket.updated` | Personnel de l'agence | Ticket (sans téléphone) |
| `queue.changed` | Personnel et écrans | `{ agencyId }` : recharger la file |

À la reconnexion, un client recharge l'état complet par HTTP (`/display`, `/agent/current`, `/queue`).

## Erreurs

Format Nest standard : `{ statusCode, message, error }`, messages en français.
`400` données invalides · `401` connexion requise · `403` droits insuffisants ou autre agence ·
`404` introuvable · `409` transition interdite, ticket modifié entre-temps, quota atteint.

## Données de démonstration

```bash
npm run db:migrate && npm run db:seed
```
Crée une banque, un hôpital et une clinique. Comptes : `superadmin@qms.demo`, puis
`admin@`, `chef@`, `accueil@`, `agent1@`, `agent2@` sur `banque.demo`, `hopital.demo`,
`clinique.demo`. Mot de passe : `Demo#2026!` (modifiable avec `SEED_PASSWORD`).
