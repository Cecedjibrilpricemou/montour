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
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://djibril:djibril_dev@localhost:3005/qms_test',
      JWT_SECRET: 'test-secret-test-secret-test-secret-0123',
    },
  },
});
