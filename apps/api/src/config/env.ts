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
  /** Tentatives de connexion (mot de passe, code) par adresse IP et par minute. */
  AUTH_RATE_LIMIT: z.coerce.number().int().min(1).default(10),
  /**
   * Plateforme hébergée sur Internet : `true` réserve bornes et écrans de toutes les agences aux
   * équipements appairés (jeton), quel que soit le réglage de l'agence.
   */
  KIOSK_LOCK_FORCED: z.enum(['true', 'false']).default('false'),
  /** Tickets par minute et par borne (jeton d'équipement), ou par adresse IP sans jeton. */
  TICKET_RATE_LIMIT: z.coerce.number().int().min(1).default(30),
  /**
   * Proxy HTTPS devant l'API (Caddy, Nginx) : l'adresse réelle du visiteur est lue dans
   * X-Forwarded-For. `1` = un proxy ; aussi `loopback`, `uniquelocal` ou des adresses / plages.
   * `false` (par défaut) : en-tête ignoré, pour qu'on ne puisse pas se faire passer pour une autre adresse.
   */
  TRUST_PROXY: z
    .string()
    .regex(/^(false|[1-9]|loopback|uniquelocal|linklocal|[0-9a-fA-F.:/]+(\s*,\s*[0-9a-fA-F.:/]+)*)$/, 'false, un nombre de proxys (1 à 9), loopback, uniquelocal, linklocal ou des adresses')
    .default('false'),
  /**
   * Second facteur à la connexion du personnel : `email` = code à usage unique envoyé par e-mail.
   * `off` (par défaut) : mot de passe seul.
   */
  OTP_MODE: z.enum(['off', 'email']).default('off'),
  /** Validité d'un code, en minutes. */
  OTP_TTL_MINUTES: z.coerce.number().int().min(2).max(60).default(10),
  /** Un poste de confiance n'a plus besoin de code pendant ce nombre de jours (0 : jamais retenu). */
  OTP_TRUST_DAYS: z.coerce.number().int().min(0).max(365).default(30),
  /**
   * Envoi des e-mails : `brevo` (API transactionnelle Brevo), `log` (écrit le message dans le
   * journal du serveur : développement seulement), `none`.
   */
  MAIL_TRANSPORT: z.enum(['none', 'brevo', 'log']).default('none'),
  BREVO_API_KEY: z.string().min(8).optional(),
  BREVO_API_URL: z.string().url().default('https://api.brevo.com/v3'),
  /** Expéditeur (adresse vérifiée dans Brevo) et nom affiché. */
  MAIL_FROM: z.string().email().optional(),
  MAIL_FROM_NAME: z.string().min(1).default("MonTour — File d'attente"),
  /**
   * Adresse publique de la plateforme (https://qms.mondomaine.com), pour les liens envoyés par
   * e-mail. Sans elle : l'adresse par laquelle l'administrateur utilise la plateforme.
   */
  PUBLIC_URL: z.string().url().optional(),
  /**
   * Premier compte d'un serveur neuf (l'éditeur), défini au déploiement (Dokploy) : créé au
   * démarrage s'il n'existe pas, jamais modifié ensuite. Le mot de passe n'est affiché nulle part.
   */
  SUPER_ADMIN_EMAIL: z.string().email('adresse e-mail invalide').optional(),
  SUPER_ADMIN_NAME: z.string().min(1).default('Super-administrateur'),
  SUPER_ADMIN_PASSWORD: z.string().min(12, 'au moins 12 caractères').optional(),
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
  if (env.OTP_MODE === 'email' && env.MAIL_TRANSPORT === 'none') {
    ctx.addIssue({ code: 'custom', path: ['MAIL_TRANSPORT'], message: 'OTP_MODE=email exige MAIL_TRANSPORT=brevo (ou log en développement)' });
  }
  if (env.MAIL_TRANSPORT === 'brevo') {
    for (const key of ['BREVO_API_KEY', 'MAIL_FROM'] as const) {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: `${key} est requis avec MAIL_TRANSPORT=brevo` });
    }
  }
  if (!!env.SUPER_ADMIN_EMAIL !== !!env.SUPER_ADMIN_PASSWORD) {
    const missing = env.SUPER_ADMIN_EMAIL ? 'SUPER_ADMIN_PASSWORD' : 'SUPER_ADMIN_EMAIL';
    ctx.addIssue({ code: 'custom', path: [missing], message: `${missing} est requis avec ${missing === 'SUPER_ADMIN_EMAIL' ? 'SUPER_ADMIN_PASSWORD' : 'SUPER_ADMIN_EMAIL'}` });
  }
  if (env.MAIL_TRANSPORT === 'log' && env.NODE_ENV === 'production') {
    ctx.addIssue({ code: 'custom', path: ['MAIL_TRANSPORT'], message: 'MAIL_TRANSPORT=log écrit les codes dans le journal : interdit en production' });
  }
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  // Une ligne « CLE= » laissée vide dans .env vaut « non renseignée ».
  const cleaned = Object.fromEntries(Object.entries(config).filter(([, v]) => v !== ''));
  const parsed = envSchema.safeParse(cleaned);
  if (!parsed.success) {
    throw new Error(
      `Configuration invalide : ${z.prettifyError(parsed.error)}`,
    );
  }
  return parsed.data;
}
