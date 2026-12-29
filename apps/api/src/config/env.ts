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
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default('12h'),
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
