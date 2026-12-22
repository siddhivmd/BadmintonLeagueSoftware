import { createHash, randomBytes } from 'node:crypto';

/** URL-safe random token for refresh tokens, invitations and password resets. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Tokens are stored only as SHA-256 hashes. */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
