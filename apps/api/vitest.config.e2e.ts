import { config as loadDotenv } from 'dotenv';
import { defineConfig } from 'vitest/config';

// e2e tests run against a separate database (shuttlex_test), reset before every run.
const testEnv = loadDotenv({ path: '.env.test', quiet: true }).parsed ?? {};

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    env: testEnv,
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
