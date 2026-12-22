import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Tx } from '../../prisma/prisma.service.js';
import { isStaff, type AuthUser } from './types.js';

/**
 * Which team an action is for: owners always act for their own team; staff must name one.
 * Returns the owner row, checked to belong to the auction.
 */
export async function resolveOwner(db: Pick<Tx, 'owner'>, actor: AuthUser, auctionId: string, ownerId?: string) {
  if (!isStaff(actor)) {
    const own = await db.owner.findUnique({ where: { auctionId_userId: { auctionId, userId: actor.id } } });
    if (!own) throw new ForbiddenException({ code: 'NOT_PARTICIPANT', message: 'You are not part of this auction' });
    if (ownerId && ownerId !== own.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can only manage your own team' });
    return own;
  }
  if (!ownerId) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'Choose a team' });
  const owner = await db.owner.findFirst({ where: { id: ownerId, auctionId } });
  if (!owner) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Team not found in this auction' });
  return owner;
}
