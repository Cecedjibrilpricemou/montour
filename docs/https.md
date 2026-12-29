# Connexions chiffrées (HTTPS) sur le réseau de l'agence

Sans Internet, une agence ne peut pas obtenir de certificat d'une autorité publique pour une
adresse comme `192.168.1.10`. Chaque agence a donc **sa propre autorité de certification**, créée
sur le serveur local. Les postes lui font confiance une fois pour toutes ; ensuite, les
identifiants des agents, les jetons des équipements et les données des clients circulent chiffrés.

## 1. Créer les certificats (sur le serveur de l'agence)

```bash
scripts/tls/creer-certificats.sh /etc/qms/tls 192.168.1.10 qms-kaloum.local
```

- Donner toutes les adresses par lesquelles les postes joignent le serveur (IP fixe, nom local).
- Crée `ca.crt` / `ca.key` (autorité, 10 ans) au premier lancement, puis `server.crt` /
  `server.key` (serveur, 2 ans).
- **Renouveler** : relancer la même commande avant l'échéance. L'autorité ne change pas, les postes
  n'ont rien à refaire. Changer d'adresse IP : relancer avec la nouvelle adresse.
- `ca.key` ne quitte jamais le serveur (à sauvegarder avec la base). Les fichiers `*.key` sont
  exclus du dépôt git.
- Prérequis : `openssl` (présent sur Ubuntu Server ; inclus dans Git pour Windows).

## 2. Activer HTTPS dans l'API

Dans `apps/api/.env` :

```
TLS_CERT_FILE=/etc/qms/tls/server.crt
TLS_KEY_FILE=/etc/qms/tls/server.key
```

Au redémarrage, le journal affiche « HTTPS activé ». Le même port (3004) sert alors l'application
web, l'API et le temps réel (WSS) en chiffré ; il ne répond plus en clair. Un fichier manquant
arrête le démarrage avec un message qui le nomme.

## 3. Installer l'autorité sur les postes

Copier `ca.crt` (pas la clé) sur chaque appareil :

| Appareil | Installation |
|----------|--------------|
| PC Windows (poste agent, supervision, écrans) | `certutil -addstore -f Root ca.crt` en administrateur, ou double-clic → Installer → « Autorités de certification racines de confiance ». Chrome et Edge l'utilisent. |
| Firefox | Paramètres → Vie privée et sécurité → Certificats → Importer, cocher « sites web » |
| Borne (Electron) | `"caFile": "C:\\qms\\ca.crt"` dans `config.json`, avec `"serverUrl": "https://192.168.1.10:3004"`. La borne n'accepte que le certificat du serveur signé par cette autorité. |
| Ubuntu | `sudo cp ca.crt /usr/local/share/ca-certificates/qms-agence.crt && sudo update-ca-certificates` |
| Android (tablette, TV) | Paramètres → Sécurité → Chiffrement → Installer un certificat → Certificat CA |

Puis ouvrir `https://192.168.1.10:3004/…` : aucun avertissement ne doit apparaître. Sur un poste
sans l'autorité, le navigateur et la borne refusent la connexion (c'est voulu).

Vérifier depuis un poste : `curl --cacert ca.crt https://192.168.1.10:3004/api/health`
(sous Windows, ajouter `--ssl-no-revoke` : l'autorité locale ne publie pas de liste de révocation).

## 4. Serveur central (cloud)

Le VPS a une adresse publique : le chiffrement se fait par le proxy (Caddy ou Nginx avec Let's
Encrypt) devant l'API, qui reste en HTTP sur la machine. Les agences utilisent
`CLOUD_URL=https://…` sans réglage particulier.

## Essai fait (26/12/2026)

API en HTTPS sur le port 3007 avec les certificats de test (`apps/api/test/tls`) :
`curl` avec l'autorité → 200 ; sans → refus ; en clair → refus. Borne Electron avec `caFile` :
page chargée, jeton rangé, signe de vie accepté, ticket pris en 1,7 s et imprimé. La même borne
sans `caFile` : `ERR_CERT_AUTHORITY_INVALID` pour la page et le signe de vie, nouvel essai toutes
les 5 s.
