// Vercel build step: bundles the compiled API (dist/main.js from `nest build`) into one ESM
// file, so CommonJS packages never require() ESM packages at runtime (Vercel's Node runtime
// does not allow that). Run after `npm run build`; replaces dist/ with the bundle.
import { build } from 'esbuild';
import { rmSync, renameSync, writeFileSync } from 'node:fs';

// Native or optional packages: left in node_modules. Nest loads the optional ones lazily
// and only when used (microservices, fastify, cache stores, …).
const external = [
  'argon2',
  'pdfkit',
  'pg-native',
  '@nestjs/microservices',
  '@nestjs/microservices/*',
  '@nestjs/platform-fastify',
  '@fastify/*',
  'class-transformer/storage',
  '@mikro-orm/core',
  '@nestjs/typeorm',
  '@nestjs/mongoose',
  '@nestjs/sequelize',
  'ioredis',
  'kafkajs',
  'mqtt',
  'nats',
  'amqplib',
  'amqp-connection-manager',
  '@grpc/*',
  'cache-manager',
  'bufferutil',
  'utf-8-validate',
  '@aws-sdk/*',
  '@smithy/*',
  'redis',
  '@socket.io/redis-adapter',
];

await build({
  entryPoints: ['dist/main.js'],
  outfile: 'dist-bundle/main.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external,
  keepNames: true,
  logLevel: 'warning',
  // CommonJS code inside the bundle still calls require() for Node built-ins.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
rmSync('dist', { recursive: true, force: true });
renameSync('dist-bundle', 'dist');
writeFileSync('dist/package.json', '{"type":"module"}\n');
console.log('Bundled dist/main.js');
