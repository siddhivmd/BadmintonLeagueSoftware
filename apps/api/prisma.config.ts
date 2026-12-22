import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

// Migrations and seeding run as the owner role (DIRECT_DATABASE_URL).
// The running API connects as the restricted app role (DATABASE_URL) so Row-Level Security applies.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: env('DIRECT_DATABASE_URL'),
  },
});
