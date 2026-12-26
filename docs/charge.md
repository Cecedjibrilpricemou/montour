# Test de charge : une journée d'agence

Exigence du cahier des charges : **3000 tickets par jour et 50 guichets** par agence, alerte de
l'agent en **moins de 2 secondes**.

## Lancer

```bash
npm run test:charge -w @qms/api
```

Le test construit l'API, puis démarre `dist/main.js` dans son propre processus, comme en
production. Il utilise sa propre base, `qms_charge`, recréée à chaque fois : la suite e2e peut
tourner en même temps sans fausser les mesures. Les résultats sont écrits dans
`apps/api/test/charge/resultats/journee.json`, un fichier non versionné.

Réglages par variables d'environnement :

| Variable | Rôle | Défaut |
|---|---|---|
| `CHARGE_TICKETS` | Nombre de tickets de la rafale | 3000 |
| `CHARGE_AGENTS` | Nombre de guichets | 50 |
| `CHARGE_KIOSKS` | Nombre de bornes en parallèle | 12 |
| `CHARGE_PEAK_PER_MIN` | Tickets par minute à l'heure de pointe | 120 |
| `CHARGE_PEAK_SECONDS` | Durée de l'heure de pointe, en secondes | 90 |
| `CHARGE_DATABASE_URL` | Base utilisée | `qms_charge` |

## Ce qui est simulé

Les acteurs passent par le vrai serveur HTTP et Socket.IO :

- **50 agents** : chacun a son compte et sa session (cookie), ouvre son guichet et est connecté
  en temps réel. À chaque alerte, il accepte, sert et clôture le ticket, puis demande le
  suivant.
- **Les bornes** prennent les tickets, dans des services tirés au hasard.
- **Le chef d'agence** recharge son tableau de bord toutes les 500 ms.

Deux scénarios s'enchaînent :

1. **Rafale** (saturation volontaire) : les 3000 tickets de la journée sont pris d'affilée par 12
   bornes, sans pause. Ce scénario vérifie qu'aucun ticket n'est perdu, qu'aucun numéro n'est en
   double et qu'aucun ticket n'est servi deux fois. Il mesure aussi le débit maximal. Les temps
   de réponse y mesurent surtout l'attente sous saturation.
2. **Heure de pointe** : 120 arrivées par minute à rythme fixe, sans attendre la réponse
   précédente. Une journée de 3000 tickets sur 10 heures fait 5 tickets par minute en moyenne :
   ce rythme vaut donc 24 fois la moyenne. Ce scénario vérifie les temps de réponse ressentis.

## Résultats (26/12/2026, poste de développement Windows, PostgreSQL 17 local)

Le poste faisait aussi tourner le serveur de développement web, l'API de développement, la borne
Electron et le navigateur.

| Mesure | Rafale (3000 tickets) | Heure de pointe (120/min) | Exigence |
|---|---|---|---|
| Tickets perdus, doublons, servis deux fois | 0 / 0 / 0 | 0 / 0 / 0 | 0 |
| Débit | **1096 tickets/min** (journée absorbée en 2 min 44 s) | — | 3000 par jour |
| Prise de ticket p50 / p95 / p99 | 594 / 1122 / 1444 ms | 70 / **130** / 166 ms | < 300 ms à la pointe |
| Alerte de l'agent p50 / p95 / max | 189 / **384** / 748 ms | 13 / **24** / 53 ms | < 2 s |
| Accepter + servir + clôturer p95 | 1319 ms | 93 ms | — |
| Tableau de bord p50 / p95 | 170 / 355 ms | 59 / 100 ms | < 1 s |

L'alerte est mesurée de la décision du serveur (échéance de la proposition moins 30 s) à la
réception de l'événement par l'agent.

## Optimisations faites pour tenir la charge

Avant optimisation, la rafale prenait 886 s (203 tickets/min), avec une prise de ticket à
p95 5,4 s.

1. **Répartition (`dispatch`) en une lecture** : la file est lue et triée une fois par passage,
   pas une fois par guichet. Les guichets, leurs services et les agents occupés sont lus en trois
   requêtes.
2. **Sortie rapide sans verrou** : si aucun agent n'est libre, ce qui est le cas courant à
   l'affluence, une seule requête SQL suffit, sans prendre le verrou de l'agence.
3. **Demandes regroupées par agence** : une répartition en cours, au plus une en attente.
   N tickets pris en même temps coûtent deux passages au lieu de N passages en file derrière le
   verrou. La répartition en attente démarre après la fin de la première, donc elle voit tous
   les tickets déjà enregistrés : aucun n'est oublié (test « affluence » de
   `queue.e2e-spec.ts`).

Avec ces trois changements, la rafale passe de 886 s à 164 s, et la prise de ticket de p95 5,4 s
à 1,1 s sous saturation.

## Lecture

- L'agence la plus chargée du cahier des charges reste loin de la saturation : 120 tickets par
  minute (24 fois la moyenne) sont servis en 130 ms au p95.
- Sous saturation extrême (12 bornes sans pause), aucune donnée n'est perdue, et les agents sont
  toujours alertés en moins d'une demi-seconde.
- Ces chiffres ont été mesurés sur un poste de développement chargé. Le mini-PC de l'agence (voir
  [installation-agence.md](installation-agence.md)) n'exécute que PostgreSQL et l'API : à refaire
  sur le matériel retenu, lors de la recette.
