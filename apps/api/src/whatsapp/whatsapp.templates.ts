/**
 * WhatsApp Cloud API message templates and pure helpers. Business-initiated messages must use
 * templates approved in Meta's WhatsApp Manager: create them there with these exact names and
 * body texts (see docs/whatsapp.md). Parameters are filled in order as {{1}}, {{2}}, ...
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const inr = (n: number) => `₹${new Intl.NumberFormat('en-IN').format(n)}`;

export const TEMPLATES = {
  player_sold: {
    name: 'shuttlex_player_sold',
    body: '{{1}} has joined {{2}} for {{3}}. Purse left: {{4}}.',
    build: (p: { player: string; team: string; price: number; balance: number }) => [p.player, p.team, inr(p.price), inr(p.balance)],
  },
  payment_received: {
    name: 'shuttlex_payment_received',
    body: 'Registration payment of {{1}} received for {{2}}. Paid so far: {{3}}. Still due: {{4}}.',
    build: (p: { amount: number; team: string; paid: number; due: number }) => [inr(p.amount), p.team, inr(p.paid), inr(p.due)],
  },
  auction_reminder: {
    name: 'shuttlex_auction_reminder',
    body: 'Reminder for {{1}}: {{2}} starts {{3}} at {{4}}.',
    build: (p: { team: string; auction: string; when: string; venue: string }) => [p.team, p.auction, p.when, p.venue],
  },
} as const;

export type TemplateKey = keyof typeof TEMPLATES;
export type TemplateParams<K extends TemplateKey> = Parameters<(typeof TEMPLATES)[K]['build']>[0];

/** The text the owner will see, for the admin log. */
export function preview(key: TemplateKey, values: string[]): string {
  return TEMPLATES[key].body.replace(/\{\{(\d+)\}\}/g, (_, i: string) => values[Number(i) - 1] ?? '').slice(0, 500);
}

/**
 * Cloud API numbers are digits only, with the country code. Indian numbers may be written
 * as 98765 43210, 098765 43210, +91 98765 43210 or 919876543210. Anything else needs "+".
 */
export function toWhatsAppNumber(mobile: string | null | undefined): string | null {
  if (!mobile) return null;
  const digits = mobile.replace(/[\s\-().]/g, '');
  if (!/^\+?\d+$/.test(digits)) return null;
  if (digits.startsWith('+')) return /^\+[1-9]\d{7,14}$/.test(digits) ? digits.slice(1) : null;
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^0[6-9]\d{9}$/.test(digits)) return `91${digits.slice(1)}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return digits;
  return null;
}

/** Request body for POST /{phone-number-id}/messages. */
export function templatePayload(to: string, template: string, language: string, values: string[]) {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'template',
    template: {
      name: template,
      language: { code: language },
      components: values.length ? [{ type: 'body', parameters: values.map((text) => ({ type: 'text', text })) }] : [],
    },
  };
}

/** Meta signs webhook bodies with the app secret: header "sha256=<hex HMAC of the raw body>". */
export function validSignature(rawBody: Buffer | undefined, header: string | undefined, appSecret: string): boolean {
  if (!rawBody || !header?.startsWith('sha256=')) return false;
  const expected = Buffer.from(createHmac('sha256', appSecret).update(rawBody).digest('hex'));
  const given = Buffer.from(header.slice('sha256='.length));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Retry later for rate limits, server errors and network failures; give up on other errors. */
export function retryable(status: number | null): boolean {
  return status === null || status === 429 || status >= 500;
}

/** 30 s, 1 min, 2 min, 4 min, then give up. */
export const MAX_ATTEMPTS = 5;
export const backoffMs = (attempts: number) => 30_000 * 2 ** Math.max(0, attempts - 1);

const RANK = { QUEUED: 0, SENT: 1, DELIVERED: 2, READ: 3, FAILED: 4 } as const;
/** Webhook statuses can arrive out of order; never move a message backwards. */
export function nextStatus(current: string, incoming: 'sent' | 'delivered' | 'read' | 'failed'): 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | null {
  const target = incoming.toUpperCase() as 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
  if (!(current in RANK)) return null;
  if (current === 'FAILED') return null;
  return RANK[target] > RANK[current as keyof typeof RANK] ? target : null;
}
