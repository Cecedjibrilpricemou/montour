# Borne tactile (Electron)

Application installée sur le mini-PC de la borne. Elle affiche en plein écran la page de la
borne servie par le **serveur local de l'agence**, imprime les tickets directement sur
l'imprimante thermique (ESC/POS, avec coupe) et envoie toutes les 15 s un signe de vie avec
l'état de l'imprimante (papier bas ou épuisé, capot ouvert, bourrage, hors ligne).

## Installation sur la borne (Windows)

### Construire l'installateur

```bash
npm run build -w @qms/shared
npm run dist -w @qms/kiosk        # → apps/kiosk/out/QMS-Borne-Setup-0.1.0.exe
```

`npm run bundle` regroupe le code (esbuild) dans `app/`, puis electron-builder produit un
installateur NSIS (français, installation pour toute la machine, droits administrateur).
L'installateur n'est pas signé : Windows SmartScreen demande une confirmation (« Informations
complémentaires > Exécuter quand même ») tant qu'aucun certificat de signature n'est acheté.

### Installer

1. Dans **Administration > Équipements**, enregistrer une « Borne tactile ». Copier le **lien
   d'appairage** affiché une seule fois (`https://<serveur>/borne/<agence>?jeton=…`).
2. Sur le mini-PC, lancer `QMS-Borne-Setup-0.1.0.exe` (compte administrateur). L'installateur :
   - installe l'application dans `C:\Program Files\QMS Borne` ;
   - crée le dossier de configuration commun `C:\ProgramData\QMS\borne`, modifiable par les
     utilisateurs de la machine ;
   - lance la borne **à l'ouverture de toute session Windows** (clé `HKLM\…\Run`) ;
   - ajoute le raccourci **Démarrer > QMS > Configurer la borne**.
3. Au premier démarrage, la fenêtre **Configurer la borne** s'ouvre : coller le lien, choisir
   l'imprimante (réseau, partagée Windows ou aucune), indiquer au besoin le `ca.crt` de
   l'agence, puis **Enregistrer**. La borne redémarre en plein écran.
4. Pour changer de serveur, d'imprimante ou de jeton : raccourci « Configurer la borne »
   (ou `"QMS Borne.exe" --configurer`).

Conseillé sur le mini-PC : un compte Windows local dédié à ouverture de session automatique,
mises à jour Windows hors des heures d'ouverture, mise en veille désactivée.

### Fichier de configuration

La fenêtre de configuration écrit `C:\ProgramData\QMS\borne\config.json`. On peut aussi le
rédiger à la main à partir de `config.example.json` (ou indiquer un autre chemin dans la
variable `QMS_KIOSK_CONFIG`). L'ancien emplacement `%APPDATA%\@qms\kiosk\config.json` est
encore lu s'il existe. Les clés :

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
