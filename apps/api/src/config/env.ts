import { resolve } from 'node:path';

export interface AppEnv {
  nodeEnv: string;
  isProd: boolean;
  isTest: boolean;
  port: number;
  databaseUrl: string;
  jwtAccessSecret: string;
  jwtAccessTtlSeconds: number;
  refreshTokenTtlDays: number;
  webOrigin: string;
  /** Proxies in front of the API (load balancer, nginx). Decides which X-Forwarded-For entry is the client. */
  trustProxy: number;
  uploadDir: string;
  storage: StorageConfig;
  /** Socket.IO uses Redis to reach clients on other API instances when set. */
  redisUrl: string | null;
  whatsapp: WhatsAppConfig;
}

export type StorageConfig =
  | { driver: 'local' }
  | { driver: 's3'; bucket: string; region?: string; endpoint?: string; forcePathStyle: boolean; prefix?: string };

/** Test mode records messages without sending. Live mode needs Meta Cloud API credentials. */
export type WhatsAppConfig =
  | { mode: 'test' }
  | { mode: 'live'; token: string; phoneNumberId: string; apiVersion: string; appSecret: string; verifyToken: string };

let cached: AppEnv | undefined;

function required(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`Missing required environment variable: ${key}`);
  return value;
}

const optional = (key: string) => process.env[key] || undefined;

function storageConfig(): StorageConfig {
  const driver = process.env.STORAGE_DRIVER ?? 'local';
  if (driver === 'local') return { driver };
  if (driver !== 's3') throw new Error('STORAGE_DRIVER must be local or s3');
  return {
    driver,
    bucket: required('S3_BUCKET'),
    region: optional('S3_REGION'),
    endpoint: optional('S3_ENDPOINT'),
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
    // Keys become "<prefix>/players/<uuid>.png"; a trailing slash is added if missing.
    prefix: optional('S3_PREFIX')?.replace(/\/*$/, '/'),
  };
}

function whatsAppConfig(): WhatsAppConfig {
  const mode = process.env.WHATSAPP_MODE ?? 'test';
  if (mode === 'test') return { mode };
  if (mode !== 'live') throw new Error('WHATSAPP_MODE must be test or live');
  const verifyToken = required('WHATSAPP_VERIFY_TOKEN');
  if (verifyToken.length < 16) throw new Error('WHATSAPP_VERIFY_TOKEN must be at least 16 characters');
  return {
    mode,
    token: required('WHATSAPP_ACCESS_TOKEN'),
    phoneNumberId: required('WHATSAPP_PHONE_NUMBER_ID'),
    apiVersion: process.env.WHATSAPP_API_VERSION ?? 'v23.0',
    appSecret: required('WHATSAPP_APP_SECRET'),
    verifyToken,
  };
}

/** Validated, typed environment. Fails fast on missing or weak configuration. */
export function env(): AppEnv {
  if (cached) return cached;
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const jwtAccessSecret = required('JWT_ACCESS_SECRET');
  if (jwtAccessSecret.length < 32) {
    throw new Error('JWT_ACCESS_SECRET must be at least 32 characters');
  }
  cached = {
    nodeEnv,
    isProd: nodeEnv === 'production',
    isTest: nodeEnv === 'test',
    port: Number(process.env.PORT ?? 3000),
    databaseUrl: required('DATABASE_URL'),
    jwtAccessSecret,
    jwtAccessTtlSeconds: Number(process.env.JWT_ACCESS_TTL_SECONDS ?? 900),
    refreshTokenTtlDays: Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 30),
    webOrigin: nodeEnv === 'production' ? required('WEB_ORIGIN') : (process.env.WEB_ORIGIN ?? 'http://localhost:5173'),
    trustProxy: Number(process.env.TRUST_PROXY ?? (nodeEnv === 'production' ? 1 : 0)),
    uploadDir: resolve(process.env.UPLOAD_DIR ?? 'uploads'),
    storage: storageConfig(),
    redisUrl: optional('REDIS_URL') ?? null,
    whatsapp: whatsAppConfig(),
  };
  return cached;
}
