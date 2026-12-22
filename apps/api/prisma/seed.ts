/**
 * Demo data only. Every name, email, number and logo here is fictional.
 * Runs as the owner role (DIRECT_DATABASE_URL). Idempotent: safe to run repeatedly.
 *
 * The demo auction deliberately uses the counts from the brief (66 players, 6 Elite,
 * Batch A 24 / Batch B 30 expected). Because 24 + 30 ≠ 66, the players are seeded as
 * A = 36 / B = 30 and the readiness check flags the mismatch instead of hiding it.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import * as argon2 from 'argon2';
import { PrismaClient } from '../src/generated/prisma/client.js';
import type { PlayerBatch, SkillLevel, TshirtSize, UserRole } from '../src/generated/prisma/enums.js';

const DEMO_PASSWORD = 'Demo@1234';
const AUCTION_NAME = 'Demo Shuttle Premier Auction 2027';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_DATABASE_URL! }) });

const OWNERS: [string, string, string, TshirtSize | null][] = [
  ['owner1@demo.test', 'Demo Owner Asha', 'Demo Smashers', 'M'],
  ['owner2@demo.test', 'Demo Owner Bharat', 'Demo Rally Kings', 'L'],
  ['owner3@demo.test', 'Demo Owner Chitra', 'Demo Drop Shots', 'S'],
  ['owner4@demo.test', 'Demo Owner Dev', 'Demo Net Ninjas', 'XL'],
  ['owner5@demo.test', 'Demo Owner Esha', 'Demo Feather Force', 'M'],
  ['owner6@demo.test', 'Demo Owner Farhan', 'Demo Court Titans', null],
];

const FIRST = ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Saanvi', 'Vihaan', 'Anaya', 'Arjun', 'Ira', 'Kian', 'Myra'];
const LAST = ['Demo-Rao', 'Demo-Shah', 'Demo-Iyer', 'Demo-Nair', 'Demo-Kale', 'Demo-Pillai'];
const SKILLS: SkillLevel[] = ['INTERMEDIATE', 'ADVANCED', 'BEGINNER', 'ADVANCED', 'INTERMEDIATE'];
const CITIES = ['Pune', 'Mumbai', 'Nashik', 'Nagpur'];

// Accounts from the earlier multi-organization demo; removed if they own nothing.
const LEGACY_EMAILS = [
  'superadmin@demo.test', 'owner@demo.test', 'leagueadmin@demo.test', 'manager@demo.test',
  'scorer@demo.test', 'player@demo.test', 'rally.owner@demo.test',
];

async function upsertUser(email: string, name: string, role: UserRole, passwordHash: string) {
  // Existing accounts keep their role, password and active state: re-seeding never re-enables a user.
  return prisma.user.upsert({ where: { email }, update: { name }, create: { email, name, role, passwordHash } });
}

async function main() {
  // Demo accounts share a published password: never create them in production by accident.
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Refusing to seed demo data with NODE_ENV=production. Set ALLOW_DEMO_SEED=true for a demo deployment.');
  }
  const passwordHash = await argon2.hash(DEMO_PASSWORD);
  await prisma.user.deleteMany({ where: { email: { in: LEGACY_EMAILS }, owners: { none: {} } } });

  const admin = await upsertUser('admin@demo.test', 'Demo Admin', 'ADMIN', passwordHash);
  await upsertUser('auctioneer@demo.test', 'Demo Auctioneer', 'AUCTIONEER', passwordHash);

  const auction =
    (await prisma.auction.findFirst({ where: { name: AUCTION_NAME } })) ??
    (await prisma.auction.create({
      data: {
        name: AUCTION_NAME,
        venue: 'Demo Sports Arena, Pune',
        scheduledAt: new Date('2027-01-24T04:30:00Z'),
        bidIncrements: [{ upTo: 10000, step: 500 }, { upTo: null, step: 1000 }],
        createdById: admin.id,
      },
    }));

  // Re-running the seed puts the demo auction back to setup, so the live auction can be rehearsed again.
  // Only this demo auction is touched. The owner role bypasses the ledger's append-only rule.
  await prisma.$transaction([
    prisma.auction.update({
      where: { id: auction.id },
      data: { stage: 'SETUP', currentLotId: null, timerEndsAt: null, pausedRemainingMs: null, startedAt: null, completedAt: null },
    }),
    prisma.pairEntry.deleteMany({ where: { auctionId: auction.id } }),
    prisma.purseTransaction.deleteMany({ where: { auctionId: auction.id } }),
    prisma.registrationPayment.deleteMany({ where: { auctionId: auction.id } }),
    prisma.prize.deleteMany({ where: { auctionId: auction.id } }),
    prisma.lot.deleteMany({ where: { auctionId: auction.id } }),
    prisma.player.updateMany({ where: { auctionId: auction.id }, data: { status: 'AVAILABLE', soldToOwnerId: null, soldPrice: null, soldAt: null } }),
    prisma.owner.updateMany({ where: { auctionId: auction.id }, data: { balance: 0 } }),
  ]);

  for (const [i, [email, name, teamName, tshirtSize]] of OWNERS.entries()) {
    const user = await upsertUser(email, name, 'OWNER', passwordHash);
    await prisma.owner.upsert({
      where: { auctionId_userId: { auctionId: auction.id, userId: user.id } },
      update: {},
      create: {
        auctionId: auction.id,
        userId: user.id,
        teamName,
        mobile: `+91 90000 1000${i + 1}`,
        logoUrl: `/demo/teams/team-${i + 1}.svg`,
        purse: auction.defaultPurse,
        tshirtSize,
      },
    });
  }

  if ((await prisma.player.count({ where: { auctionId: auction.id } })) === 0) {
    const players = Array.from({ length: 66 }, (_, i) => {
      const n = i + 1;
      const elite = n <= 6;
      // Elite: 3 in A, 3 in B. Normal: next 33 in A, last 27 in B → A 36, B 30.
      const batch: PlayerBatch = elite ? (n <= 3 ? 'A' : 'B') : n <= 39 ? 'A' : 'B';
      return {
        auctionId: auction.id,
        number: n,
        name: `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / FIRST.length) % LAST.length]}`,
        category: elite ? ('ELITE' as const) : ('NORMAL' as const),
        batch,
        gender: i % 3 === 1 ? ('FEMALE' as const) : ('MALE' as const),
        skillLevel: elite ? ('PROFESSIONAL' as const) : SKILLS[i % SKILLS.length],
        city: CITIES[i % CITIES.length],
        mobile: `+91 90000 2${String(n).padStart(4, '0')}`,
        // A few without photos so the readiness warning is visible.
        photoUrl: n % 17 === 0 ? null : `/demo/players/avatar-${(i % 6) + 1}.svg`,
      };
    });
    await prisma.player.createMany({ data: players });
  }

  // Demo registration payments: 3 teams paid in full, 1 part paid, 2 not paid (fee ₹5,000).
  const owners = await prisma.owner.findMany({ where: { auctionId: auction.id }, orderBy: { createdAt: 'asc' } });
  const PAYMENTS: [number, number, 'UPI' | 'CASH' | 'BANK_TRANSFER', string][] = [
    [0, 5000, 'UPI', 'DEMO-UPI-0001'],
    [1, 5000, 'CASH', 'DEMO-RCPT-0002'],
    [2, 2500, 'UPI', 'DEMO-UPI-0003'],
    [3, 5000, 'BANK_TRANSFER', 'DEMO-NEFT-0004'],
  ];
  await prisma.registrationPayment.createMany({
    data: PAYMENTS.filter(([i]) => owners[i]).map(([i, amount, method, reference], k) => ({
      auctionId: auction.id,
      ownerId: owners[i].id,
      amount,
      method,
      reference,
      paidAt: new Date(Date.UTC(2027, 0, 5 + k, 6)),
      recordedById: admin.id,
    })),
  });
  await prisma.prize.createMany({
    data: [
      { auctionId: auction.id, position: 1, title: 'Champions', amount: 25000, description: 'Demo trophy and medals' },
      { auctionId: auction.id, position: 2, title: 'Runners-up', amount: 15000, description: 'Demo trophy' },
      { auctionId: auction.id, position: 3, title: 'Best doubles pair', amount: 5000, description: 'Demo award' },
    ],
  });

  console.log(`Seeded "${AUCTION_NAME}". Demo accounts use the password ${DEMO_PASSWORD}:`);
  console.log('  admin@demo.test, auctioneer@demo.test, owner1@demo.test … owner6@demo.test');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
