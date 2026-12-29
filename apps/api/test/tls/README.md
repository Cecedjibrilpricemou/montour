# Certificats des tests uniquement

Autorité et certificat factices (et, dans `autre/`, ceux d’une autre autorité, pour les refus) pour `127.0.0.1` et `localhost`, créés par
`scripts/tls/creer-certificats.sh apps/api/test/tls 127.0.0.1 localhost`. Ils ne protègent rien :
ne jamais les utiliser sur un serveur d'agence. Valables jusqu'à fin 2028 ; relancer la commande
pour les renouveler.
