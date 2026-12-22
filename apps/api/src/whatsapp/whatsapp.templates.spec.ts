import { createHmac } from 'node:crypto';
import { backoffMs, nextStatus, preview, retryable, TEMPLATES, templatePayload, toWhatsAppNumber, validSignature } from './whatsapp.templates.js';

describe('toWhatsAppNumber', () => {
  it('accepts Indian numbers in the usual spellings', () => {
    for (const m of ['98765 43210', '098765-43210', '+91 98765 43210', '919876543210', '(98765) 43210']) expect(toWhatsAppNumber(m)).toBe('919876543210');
  });
  it('accepts other countries only with a + prefix', () => {
    expect(toWhatsAppNumber('+44 7700 900123')).toBe('447700900123');
    expect(toWhatsAppNumber('447700900123')).toBeNull();
  });
  it('rejects junk', () => {
    for (const m of [null, '', '12345', '+0123456789', 'call me', '5876543210', '+91 98765 4321a']) expect(toWhatsAppNumber(m)).toBeNull();
  });
});

describe('templates', () => {
  it('fill the body text in order', () => {
    const values = TEMPLATES.player_sold.build({ player: 'Demo Ace', team: 'Demo Smashers', price: 14000, balance: 86000 });
    expect(values).toEqual(['Demo Ace', 'Demo Smashers', '₹14,000', '₹86,000']);
    expect(preview('player_sold', values)).toBe('Demo Ace has joined Demo Smashers for ₹14,000. Purse left: ₹86,000.');
  });
  it('build the Cloud API request body', () => {
    expect(templatePayload('919876543210', 'shuttlex_player_sold', 'en', ['a', 'b'])).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '919876543210',
      type: 'template',
      template: { name: 'shuttlex_player_sold', language: { code: 'en' }, components: [{ type: 'body', parameters: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }] },
    });
  });
});

describe('webhook signature', () => {
  const body = Buffer.from('{"entry":[]}');
  const sign = (b: Buffer, secret = 'demo-app-secret') => `sha256=${createHmac('sha256', secret).update(b).digest('hex')}`;
  it('accepts the right signature only', () => {
    expect(validSignature(body, sign(body), 'demo-app-secret')).toBe(true);
    expect(validSignature(body, sign(body, 'other'), 'demo-app-secret')).toBe(false);
    expect(validSignature(Buffer.from('{"entry":[1]}'), sign(body), 'demo-app-secret')).toBe(false);
    expect(validSignature(body, undefined, 'demo-app-secret')).toBe(false);
    expect(validSignature(undefined, sign(body), 'demo-app-secret')).toBe(false);
    expect(validSignature(body, 'sha256=short', 'demo-app-secret')).toBe(false);
  });
});

describe('delivery state', () => {
  it('only moves forward', () => {
    expect(nextStatus('SENT', 'delivered')).toBe('DELIVERED');
    expect(nextStatus('READ', 'delivered')).toBeNull();
    expect(nextStatus('DELIVERED', 'failed')).toBe('FAILED');
    expect(nextStatus('FAILED', 'read')).toBeNull();
    expect(nextStatus('TEST', 'sent')).toBeNull();
  });
  it('retries rate limits, server and network errors with growing waits', () => {
    expect([null, 429, 500, 503].map(retryable)).toEqual([true, true, true, true]);
    expect([400, 401, 404].map(retryable)).toEqual([false, false, false]);
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([30_000, 60_000, 120_000, 240_000]);
  });
});
