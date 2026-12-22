import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Auction } from '../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { isStaff, type AuthUser } from '../common/auth/types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { WhatsAppService } from '../whatsapp/whatsapp.service.js';
import type { RecordPaymentDto, VoidPaymentDto } from './payments.dto.js';

/** 13–19 digits once spaces and dashes are removed: looks like a payment card number. */
export function looksLikeCardNumber(reference: string) {
  return /^\d{13,19}$/.test(reference.replace(/[\s-]/g, ''));
}

export type FeeStatus = 'PAID' | 'PARTIAL' | 'UNPAID' | 'OVERPAID';

export function feeStatus(fee: number, paid: number): FeeStatus {
  if (paid === 0) return fee === 0 ? 'PAID' : 'UNPAID';
  if (paid < fee) return 'PARTIAL';
  return paid === fee ? 'PAID' : 'OVERPAID';
}

/**
 * Registration fees, recorded by hand (no online payments). Rows are private per owner and
 * protected by Row-Level Security; mistakes are voided with a reason, never deleted.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly whatsapp: WhatsAppService,
  ) {}

  async summary(viewer: AuthUser, auction: Auction) {
    return this.prisma.withUser(viewer, async (tx) => {
      const owners = await tx.owner.findMany({
        where: { auctionId: auction.id, ...(isStaff(viewer) ? {} : { userId: viewer.id }) },
        orderBy: { createdAt: 'asc' },
        select: { id: true, teamName: true, logoUrl: true, user: { select: { name: true } } },
      });
      const payments = await tx.registrationPayment.findMany({
        where: { auctionId: auction.id, ownerId: { in: owners.map((o) => o.id) } },
        orderBy: { paidAt: 'asc' },
      });
      const fee = auction.registrationFee;
      const teams = owners.map((o) => {
        const mine = payments.filter((p) => p.ownerId === o.id);
        const paid = mine.filter((p) => !p.voidedAt).reduce((n, p) => n + p.amount, 0);
        return { ownerId: o.id, teamName: o.teamName, ownerName: o.user.name, logoUrl: o.logoUrl, fee, paid, due: Math.max(0, fee - paid), status: feeStatus(fee, paid), payments: mine };
      });
      return {
        fee,
        teams,
        totals: {
          expected: fee * teams.length,
          collected: teams.reduce((n, t) => n + t.paid, 0),
          due: teams.reduce((n, t) => n + t.due, 0),
          paidTeams: teams.filter((t) => t.status === 'PAID' || t.status === 'OVERPAID').length,
        },
      };
    });
  }

  async record(actor: AuthUser, auction: Auction, dto: RecordPaymentDto) {
    if (dto.reference && looksLikeCardNumber(dto.reference)) {
      throw new BadRequestException({ code: 'CARD_NUMBER', message: 'Do not enter card numbers. Use the receipt or UPI transaction id.' });
    }
    return this.prisma.withUser(actor, async (tx) => {
      const owner = await tx.owner.findFirst({ where: { id: dto.ownerId, auctionId: auction.id } });
      if (!owner) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Team not found in this auction' });
      const payment = await tx.registrationPayment.create({
        data: {
          auctionId: auction.id,
          ownerId: owner.id,
          amount: dto.amount,
          method: dto.method,
          reference: dto.reference ?? null,
          note: dto.note ?? null,
          paidAt: dto.paidAt ? new Date(dto.paidAt) : new Date(),
          recordedById: actor.id,
        },
      });
      await this.audit.log(tx, {
        auctionId: auction.id,
        actorId: actor.id,
        action: 'payment.record',
        entityType: 'registration_payment',
        entityId: payment.id,
        metadata: { teamName: owner.teamName, amount: dto.amount, method: dto.method },
      });
      const paid = (await tx.registrationPayment.aggregate({ where: { auctionId: auction.id, ownerId: owner.id, voidedAt: null }, _sum: { amount: true } }))._sum.amount ?? 0;
      await this.whatsapp.enqueue(tx, {
        auctionId: auction.id,
        ownerId: owner.id,
        template: 'payment_received',
        params: { amount: dto.amount, team: owner.teamName, paid, due: Math.max(0, auction.registrationFee - paid) },
        actorId: actor.id,
      });
      return payment;
    });
  }

  async void(actor: AuthUser, auction: Auction, paymentId: string, dto: VoidPaymentDto) {
    return this.prisma.withUser(actor, async (tx) => {
      const payment = await tx.registrationPayment.findFirst({ where: { id: paymentId, auctionId: auction.id }, include: { owner: true } });
      if (!payment) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Payment not found' });
      if (payment.voidedAt) throw new ConflictException({ code: 'ALREADY_VOID', message: 'This payment is already void' });
      const updated = await tx.registrationPayment.update({
        where: { id: paymentId },
        data: { voidedAt: new Date(), voidReason: dto.reason, voidedById: actor.id },
      });
      await this.audit.log(tx, {
        auctionId: auction.id,
        actorId: actor.id,
        action: 'payment.void',
        entityType: 'registration_payment',
        entityId: paymentId,
        metadata: { teamName: payment.owner.teamName, amount: payment.amount, reason: dto.reason },
      });
      return updated;
    });
  }
}
