# Code de connexion par e-mail (Brevo)

Le personnel se connecte en deux étapes : **mot de passe**, puis **code à 6 chiffres** reçu par
e-mail. Les e-mails partent par l'API transactionnelle de **Brevo**.

## Fonctionnement

1. `POST /api/auth/login` avec le bon mot de passe répond `202` : un défi (secret aléatoire) et
   l'adresse masquée (`a***1@banque.gn`). Le code part par e-mail ; aucune session n'est ouverte.
2. `POST /api/auth/otp/verify` `{ challenge, code, trustDevice }` ouvre la session (cookie
   `qms_session`).
3. `POST /api/auth/otp/resend` `{ challenge }` envoie un nouveau code (après 60 s, 5 envois au plus).

| Règle | Valeur |
|-------|--------|
| Validité du code | 10 min (`OTP_TTL_MINUTES`) |
| Essais par code | 5, puis il faut recommencer la connexion |
| Renvoi | après 60 s ; 5 envois au plus par connexion |
| Tentatives par adresse IP | 10 par minute (`AUTH_RATE_LIMIT`) sur `/api/auth/*`, puis `429` |
| Stockage | empreinte du défi et empreinte de (défi + code) : la base seule ne donne pas le code |

**Saisie** : le code se tape dans six cases, un chiffre par case ; un code collé est réparti.
Le code est demandé **à chaque connexion** : l'écran ne propose plus « Ne plus demander de code sur
ce poste » (décision D24). L'API garde la fonction « poste de confiance » (`trustDevice`, cookie
`qms_trusted`, `OTP_TRUST_DAYS`) mais l'écran ne l'envoie plus.

**Internet** : la plateforme est hébergée sur le web et les clients ont Internet chaque jour
(décision du 27/12/2026) ; le code par e-mail est le mode normal. Si l'e-mail ne peut pas partir,
la connexion est refusée avec un message clair (`503`). Un serveur d'agence installé sans Internet
devrait tourner en `OTP_MODE=off` (mot de passe seul) : ce cas est mis de côté pour l'instant.

Changer le mot de passe d'un agent ou désactiver son compte ferme ses sessions **et** retire la
confiance de tous ses postes.

## Autres e-mails envoyés par Brevo

Le même transport envoie les **accès** : à la création d'un compte (client ou personnel) et à
chaque « Nouveau mot de passe », la personne reçoit le lien de connexion, son identifiant et un
mot de passe généré par le serveur. Si l'envoi échoue, l'API répond `502` et ne crée rien (voir
[api.md](api.md#comptes-du-personnel--accès-envoyé-par-e-mail)). Lien : `PUBLIC_URL` dans `.env`.

## Configurer Brevo (à faire une fois)

1. Dans Brevo : **Expéditeurs, domaines et IP dédiées** → ajouter et vérifier l'adresse
   d'expédition (idéalement authentifier le domaine : enregistrements DKIM et DMARC chez
   l'hébergeur du domaine, pour ne pas finir en courrier indésirable).
2. **SMTP et API** → **Clés API** → générer une clé (elle commence par `xkeysib-`).
3. Dans le `.env` du serveur (jamais dans le dépôt) :

   ```ini
   OTP_MODE=email
   MAIL_TRANSPORT=brevo
   BREVO_API_KEY=xkeysib-…
   MAIL_FROM=no-reply@votre-domaine.gn
   MAIL_FROM_NAME=MonTour — Banque de Kaloum
   ```

4. Redémarrer l'API. Si la configuration est incomplète, l'API refuse de démarrer et nomme la
   variable manquante.
5. Vérifier : se connecter avec un compte dont l'adresse est réelle. En cas d'échec, le journal
   du serveur donne la réponse de Brevo (clé invalide, expéditeur non vérifié…), jamais l'écran.

Les adresses e-mail des comptes doivent être de vraies boîtes : les comptes de démonstration
(`@banque.demo`) ne reçoivent rien.

## Développement

`MAIL_TRANSPORT=log` écrit l'e-mail (code compris) dans le journal de l'API. Interdit en
production : l'API refuse de démarrer avec `NODE_ENV=production`.
