# Borne tactile (Electron)

Application installée sur le mini-PC de la borne. Elle affiche en plein écran la page de la
borne servie par le **serveur local de l'agence**, imprime les tickets directement sur
l'imprimante thermique (ESC/POS, avec coupe) et envoie toutes les 15 s un signe de vie avec
l'état de l'imprimante (papier bas ou épuisé, capot ouvert, bourrage, hors ligne).

## Installation sur la borne

1. Dans **Administration > Équipements**, enregistrer une « Borne tactile ». Noter le jeton,
   affiché une seule fois.
2. Copier `config.example.json` vers le dossier de données de l'application, sous le nom
   `config.json` :
   - Windows : `%APPDATA%\@qms\kiosk\config.json`
   - ou n'importe où, en indiquant le chemin dans la variable `QMS_KIOSK_CONFIG`.
3. Renseigner :

| Clé | Valeur |
|-----|--------|
| `serverUrl` | Adresse du serveur local, par exemple `http://192.168.1.10:3004` |
| `agencyId` | Identifiant de l'agence (visible dans l'adresse de la supervision ou par `GET /api/agencies`) |
| `deviceToken` | Jeton de l'étape 1 |
| `printer` | Voir ci-dessous |
| `kiosk` | `true` (plein écran verrouillé) ; `false` seulement pour la maintenance |
| `caFile` | Serveur en `https://` : chemin du fichier `ca.crt` de l'agence (facultatif si l'autorité est installée dans Windows). La borne n'accepte alors que le certificat du serveur signé par cette autorité |

Imprimante :

- **Réseau** (recommandé : l'état se lit en direct) : `{ "type": "tcp", "host": "192.168.1.50", "port": 9100 }`
- **Partagée sous Windows** ou port série : `{ "type": "file", "path": "\\\\localhost\\TM-T20" }`
  (impression seulement : l'état du papier n'est pas lisible par ce raccordement).
- Aucune : `{ "type": "none" }` (la borne affiche le numéro, sans ticket papier).

Les accents sont imprimés en page de code CP858 (`ESC t 19`), celle des imprimantes Epson et
compatibles.

## Lancer

```bash
npm run build -w @qms/shared
npm run start -w @qms/kiosk      # plein écran verrouillé
npm run dev -w @qms/kiosk        # fenêtre normale, outils de développement
```

Electron télécharge son exécutable par un script d'installation. Si npm bloque les scripts
d'installation (`allow-scripts`), l'autoriser une fois : `npm approve-scripts electron`, puis
`npm install`.

## Comportement

- La fenêtre ne quitte jamais le serveur de l'agence (liens externes et nouvelles fenêtres bloqués,
  pas de zoom ni de menu contextuel).
- Serveur injoignable : nouvel essai toutes les 5 s ; page plantée : rechargement automatique.
- L'écran ne se met pas en veille. Une seule instance de l'application à la fois.
- La page de la borne appelle `window.qmsKiosk.printTicket(ticket)` (contrat `KioskBridge` de
  `@qms/shared`) ; hors Electron, elle utilise l'impression du navigateur.

## Essayer sans matériel

Une **imprimante simulée** remplace l'imprimante thermique : elle écoute sur le port 9100,
répond aux requêtes d'état et enregistre chaque ticket en texte lisible.

```bash
node apps/kiosk/src/tools/fake-printer.ts 9100 tickets   # tickets dans ./tickets
# changer son état : taper ok | low | out | cover | jam | offline dans son terminal,
# ou : curl -X POST localhost:9101/state/low
```

Avec `"printer": { "type": "tcp", "host": "127.0.0.1", "port": 9100 }` et `"kiosk": false`
dans la configuration, lancer la borne avec le port de débogage, puis l'essai automatique
(langue, service, priorité, ticket, avec captures d'écran) :

```bash
QMS_KIOSK_CONFIG=chemin/config.json npx electron apps/kiosk --dev --remote-debugging-port=9333
node apps/kiosk/src/tools/smoke.ts 9333 captures
```

## Tests

`npm test -w @qms/kiosk` : codage ESC/POS, lecture de l'état (`DLE EOT 1-4`), imprimante
réseau simulée, configuration, signe de vie.
