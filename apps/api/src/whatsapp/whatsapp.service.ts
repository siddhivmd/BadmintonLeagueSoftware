import { ConflictException, Injectable, Logger, NotFoundException, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import type { Auction } from '../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../common/auth/types.js';
import { env, type WhatsAppConfig } from '../config/env.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { formatDateTime } from '../reports/render.js';
import { backoffMs, MAX_ATTEMPTS, nextStatus, preview, retryable, TEMPLATES, templatePayload, toWhatsAppNumber, type TemplateKey, type TemplateParams } from './whatsapp.templates.js';

type Live = Extract<WhatsAppConfig, { mode: 'live' }>;
const POLL_MS = 3000;
const BATCH = 10;
const CLAIM_MS = 60_000;

/**
 * WhatsApp notifications through Meta's official Cloud API only.
 * Events write a row to the outbox in their own transaction (so a rolled-back sale sends
 * nothing); a poller sends queued rows afterwards. Claiming uses SKIP LOCKED, so several API
 * instances never send the same message. In test mode rows are recorded and never sent.
 */
@Injectable()
export class WhatsAppService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger('WhatsApp');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  get mode() {
    return env().whatsapp.mode;
  }

  onModuleInit() {
    if (this.mode === 'live' && !env().isTest) {
      this.timer = setInterval(() => void this.processQueue(), POLL_MS);
      this.timer.unref();
    }
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  /** Records a message for an owner inside the caller's transaction. Never throws for delivery reasons. */
  async enqueue<K extends TemplateKey>(tx: Tx, input: { auctionId: string; ownerId: string; template: K; params: TemplateParams<K>; actorId?: string }) {
    const owner = await tx.owner.findUnique({ where: { id: input.ownerId }, select: { mobile: true, whatsappOptIn: true } });
    const values = (TEMPLATES[input.template].build as (p: TemplateParams<K>) => string[])(input.params);
    const to = toWhatsAppNumber(owner?.mobile);
    let status: 'TEST' | 'SKIPPED' | 'QUEUED' = 'QUEUED';
    let error: string | null = null;
    if (!owner?.whatsappOptIn) [status, error] = ['SKIPPED', 'Owner has not opted in to WhatsApp'];
    else if (!to) [status, error] = ['SKIPPED', 'No valid mobile number'];
    else if (this.mode === 'test') status = 'TEST';
    return tx.whatsAppMessage.create({
      data: {
        auctionId: input.auctionId,
        ownerId: input.ownerId,
        toNumber: to,
        template: TEMPLATES[input.template].name,
        params: values,
        preview: preview(input.template, values),
        status,
        error,
        nextAttemptAt: status === 'QUEUED' ? new Date() : null,
        createdById: input.actorId ?? null,
      },
    });
  }

  /** Admin: remind every owner of the auction's date and venue. */
  async sendReminder(actor: AuthUser, auction: Auction) {
    return this.prisma.$transaction(async (tx) => {
      const owners = await tx.owner.findMany({ where: { auctionId: auction.id }, orderBy: { createdAt: 'asc' }, select: { id: true, teamName: true } });
      const when = auction.scheduledAt ? `on ${formatDateTime(auction.scheduledAt)}` : 'soon';
      const rows: { status: string }[] = [];
      for (const o of owners) {
        rows.push(
          await this.enqueue(tx, {
            auctionId: auction.id,
            ownerId: o.id,
            template: 'auction_reminder',
            params: { team: o.teamName, auction: auction.name, when, venue: auction.venue ?? 'the venue' },
            actorId: actor.id,
          }),
        );
      }
      const count = (s: string) => rows.filter((r) => r.status === s).length;
      const summary = { queued: count('QUEUED'), test: count('TEST'), skipped: count('SKIPPED') };
      await this.audit.log(tx, { auctionId: auction.id, actorId: actor.id, action: 'whatsapp.reminder', entityType: 'auction', entityId: auction.id, metadata: summary });
      return summary;
    });
  }

  /** Admin: put a failed message back in the queue. */
  async retry(actor: AuthUser, auctionId: string, messageId: string) {
    if (this.mode !== 'live') throw new ConflictException({ code: 'TEST_MODE', message: 'WhatsApp is in test mode; nothing is sent' });
    return this.prisma.$transaction(async (tx) => {
      const msg = await tx.whatsAppMessage.findFirst({ where: { id: messageId, auctionId } });
      if (!msg) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Message not found' });
      if (msg.status !== 'FAILED') throw new ConflictException({ code: 'NOT_FAILED', message: 'Only failed messages can be retried' });
      const updated = await tx.whatsAppMessage.update({ where: { id: msg.id }, data: { status: 'QUEUED', attempts: 0, nextAttemptAt: new Date(), error: null } });
      await this.audit.log(tx, { auctionId, actorId: actor.id, action: 'whatsapp.retry', entityType: 'whatsapp_message', entityId: msg.id });
      return updated;
    });
  }

  /** Sends due messages. Safe to call concurrently and from several instances. */
  async processQueue(fetchFn: typeof fetch = fetch): Promise<number> {
    const config = env().whatsapp;
    if (config.mode !== 'live' || this.running) return 0;
    this.running = true;
    try {
      // Claim: push next_attempt_at forward so a crash mid-send only delays a retry.
      const claimed = await this.prisma.$queryRaw<{ id: string; to_number: string; template: string; language: string; params: string[]; attempts: number }[]>`
        UPDATE whatsapp_messages SET next_attempt_at = now() + ${CLAIM_MS} * interval '1 millisecond', attempts = attempts + 1, updated_at = now()
        WHERE id IN (
          SELECT id FROM whatsapp_messages
          WHERE status = 'QUEUED' AND next_attempt_at <= now()
          ORDER BY created_at LIMIT ${BATCH}
          FOR UPDATE SKIP LOCKED)
        RETURNING id, to_number, template, language, params, attempts`;
      for (const m of claimed) await this.sendOne(config, m, fetchFn);
      return claimed.length;
    } catch (e) {
      this.logger.error(`Queue run failed: ${(e as Error).message}`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  private async sendOne(config: Live, m: { id: string; to_number: string; template: string; language: string; params: string[]; attempts: number }, fetchFn: typeof fetch) {
    let status: number | null = null;
    let error = '';
    try {
      const res = await fetchFn(`https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { authorization: `Bearer ${config.token}`, 'content-type': 'application/json' },
        body: JSON.stringify(templatePayload(m.to_number, m.template, m.language, m.params)),
        signal: AbortSignal.timeout(10_000),
      });
      status = res.status;
      const body = (await res.json().catch(() => null)) as { messages?: { id: string }[]; error?: { message?: string; code?: number } } | null;
      if (res.ok && body?.messages?.[0]?.id) {
        await this.prisma.whatsAppMessage.update({ where: { id: m.id }, data: { status: 'SENT', providerMessageId: body.messages[0].id, sentAt: new Date(), nextAttemptAt: null, error: null } });
        return;
      }
      error = `HTTP ${res.status}${body?.error?.code ? ` (code ${body.error.code})` : ''}: ${body?.error?.message ?? 'unexpected response'}`;
    } catch (e) {
      error = `Network: ${(e as Error).message}`;
    }
    const again = retryable(status) && m.attempts < MAX_ATTEMPTS;
    await this.prisma.whatsAppMessage.update({
      where: { id: m.id },
      data: { status: again ? 'QUEUED' : 'FAILED', nextAttemptAt: again ? new Date(Date.now() + backoffMs(m.attempts)) : null, error: error.slice(0, 500) },
    });
    if (!again) this.logger.warn(`Message ${m.id} failed: ${error}`);
  }

  /** Delivery receipts from the webhook. Unknown message ids are ignored. */
  async applyStatuses(statuses: { id?: unknown; status?: unknown; errors?: { title?: string; message?: string }[] }[]) {
    let updated = 0;
    for (const s of statuses) {
      if (typeof s.id !== 'string' || !['sent', 'delivered', 'read', 'failed'].includes(String(s.status))) continue;
      const msg = await this.prisma.whatsAppMessage.findUnique({ where: { providerMessageId: s.id }, select: { id: true, status: true } });
      const target = msg && nextStatus(msg.status, s.status as 'sent');
      if (!msg || !target) continue;
      const err = target === 'FAILED' ? (s.errors?.[0]?.message ?? s.errors?.[0]?.title ?? 'Failed').slice(0, 500) : undefined;
      await this.prisma.whatsAppMessage.update({ where: { id: msg.id }, data: { status: target, ...(err ? { error: err } : {}) } });
      updated++;
    }
    return updated;
  }
}
