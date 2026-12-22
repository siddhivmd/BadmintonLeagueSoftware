import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { isStaff, type AuthUser } from '../common/auth/types.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Who may see an auction: staff see all; an owner only auctions they take part in. */
@Injectable()
export class AuctionAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns the auction and, for owners, their own owner record. */
  async assertCanView(user: AuthUser, auctionId: string) {
    const auction = await this.prisma.auction.findUnique({ where: { id: auctionId } });
    if (!auction) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Auction not found' });
    if (isStaff(user)) return { auction, owner: null };
    const owner = await this.prisma.owner.findUnique({ where: { auctionId_userId: { auctionId, userId: user.id } } });
    if (!owner) throw new ForbiddenException({ code: 'NOT_PARTICIPANT', message: 'You are not part of this auction' });
    return { auction, owner };
  }
}
