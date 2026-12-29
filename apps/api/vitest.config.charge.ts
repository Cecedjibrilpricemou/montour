import { defineConfig } from 'vitest/config';

/**
 * Test de charge (à la demande : `npm run test:charge`) : une journée d'agence compressée,
 * sur sa propre base qms_charge. Hors de `npm test` car il dure quelques minutes.
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/charge/**/*.charge-spec.ts'],
    globalSetup: ['./test/charge/setup.ts'],
    fileParallelism: false,
    testTimeout: 15 * 60_000,
    hookTimeout: 5 * 60_000,
    env: {
      NODE_ENV: 'test',
      // Jamais d'e-mail réel pendant les tests, quel que soit le .env du poste (Brevo…).
      OTP_MODE: 'off',
      MAIL_TRANSPORT: 'none',
      BREVO_API_KEY: '',
      MAIL_FROM: '',
      AUTH_RATE_LIMIT: '100000',
      TICKET_RATE_LIMIT: '100000',
      DATABASE_URL: process.env.CHARGE_DATABASE_URL ?? 'postgres://djibril:djibril_dev@localhost:3005/qms_charge',
    },
  },
});
