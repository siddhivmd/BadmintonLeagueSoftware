import { execSync } from 'node:child_process';
import { config as loadDotenv } from 'dotenv';

/**
 * Applies pending migrations to the dedicated test database (non-destructive).
 * Tests never rely on an empty database: every test creates uniquely named users and orgs.
 */
export default function setup() {
  const parsed = loadDotenv({ path: '.env.test', quiet: true }).parsed;
  if (!parsed) throw new Error('apps/api/.env.test is missing. Copy .env.test.example to .env.test.');
  if (!parsed.DIRECT_DATABASE_URL?.includes('_test')) {
    throw new Error('Refusing to run e2e tests against a database whose name does not contain "_test"');
  }
  execSync('npx prisma migrate deploy', { stdio: 'inherit', env: { ...process.env, ...parsed } });
}
