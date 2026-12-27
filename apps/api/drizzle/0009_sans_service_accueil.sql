-- La borne est l'accueil : le service « Accueil » n'est plus proposé aux nouvelles agences des
-- hôpitaux et cliniques (retour du client, 27/12/2026). Seul l'élément d'origine est retiré
-- (nom « Accueil » et pictogramme d'accueil) ; les autres services gardent leur ordre. Les
-- agences déjà créées gardent leurs services : leur administrateur peut retirer celui-ci.
UPDATE "sectors"
SET "services" = COALESCE(
  (
    SELECT jsonb_agg(e.svc ORDER BY e.ord)
    FROM jsonb_array_elements("sectors"."services") WITH ORDINALITY AS e(svc, ord)
    WHERE NOT (e.svc->'name'->>'fr' = 'Accueil' AND e.svc->>'icon' = 'reception')
  ),
  '[]'::jsonb
)
WHERE "code" IN ('HOSPITAL', 'CLINIC');
