import { z } from 'zod';

/** Variables d'environnement, validées au démarrage : l'API refuse de démarrer si l'une est invalide. */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3004),
  DATABASE_URL: z.string().url(),
  /** `agency` : serveur local d'une agence. `cloud` : serveur central multi-agences. */
  APP_MODE: z.enum(['agency', 'cloud']).default('agency'),
  /** Durée d'une session du personnel (une journée de travail), en heures. */
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(12),
  /**
   * Cookie de session marqué Secure (envoyé seulement en HTTPS). Par défaut : oui si l'API sert
   * HTTPS elle-même (TLS_CERT_FILE) ; forcer à true derrière un proxy qui chiffre.
   */
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  /** Serveur d'agence : adresse du serveur central. Sans elle, l'agence fonctionne seule. */
  CLOUD_URL: z.string().url().optional(),
  /** Serveur d'agence : jeton délivré par le super-administrateur du cloud (`POST /api/sync/credentials`). */
  SYNC_TOKEN: z.string().min(32).optional(),
  /** Délai entre deux envois au cloud, en millisecondes (allongé après un échec). */
  SYNC_INTERVAL_MS: z.coerce.number().int().min(1_000).default(30_000),
  /**
   * HTTPS sur le réseau de l'agence : certificat et clé du serveur (scripts/tls/creer-certificats.sh).
   * Sans eux, HTTP simple (développement, ou cloud derrière un proxy qui chiffre).
   */
  TLS_CERT_FILE: z.string().min(1).optional(),
  TLS_KEY_FILE: z.string().min(1).optional(),
}).superRefine((env, ctx) => {
  if (!!env.TLS_CERT_FILE !== !!env.TLS_KEY_FILE) {
    const missing = env.TLS_CERT_FILE ? 'TLS_KEY_FILE' : 'TLS_CERT_FILE';
    ctx.addIssue({ code: 'custom', path: [missing], message: `${missing} est requis avec ${missing === 'TLS_KEY_FILE' ? 'TLS_CERT_FILE' : 'TLS_KEY_FILE'}` });
  }
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    throw new Error(
      `Configuration invalide : ${z.prettifyError(parsed.error)}`,
    );
  }
  return parsed.data;
}
