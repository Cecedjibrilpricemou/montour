import { defineConfig } from 'vitest/config';

/**
 * Tests d'intégration : vraie base PostgreSQL (qms_test, docker compose).
 * Les fichiers s'exécutent l'un après l'autre car ils partagent la même base.
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      // Jamais d'e-mail réel pendant les tests, quel que soit le .env du poste (Brevo…).
      OTP_MODE: 'off',
      MAIL_TRANSPORT: 'none',
      BREVO_API_KEY: '',
      MAIL_FROM: '',
      // Les suites se connectent et prennent des tickets des centaines de fois depuis la même
      // adresse : ces limites sont testées à part (otp, hebergement).
      AUTH_RATE_LIMIT: '100000',
      TICKET_RATE_LIMIT: '100000',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://djibril:djibril_dev@localhost:3005/qms_test',
    },
  },
});
