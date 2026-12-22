/**
 * A second demo auction that is already half finished, for showing the live cockpit.
 * Run: npx tsx prisma/demo-live.ts   (running it again rebuilds this one auction from scratch)
 * All people, clubs and results are fictional. Balances, squads, lots and the ledger agree with each other.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import * as argon2 from 'argon2';
import { PrismaClient } from '../src/generated/prisma/client.js';

const NAME = 'Demo League 2027 · Player auction';
const PURSE = 600_000;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_DATABASE_URL! }) });

/** Team, owner, players bought so far, purse left. */
const TEAMS: [string, string, number, number][] = [
  ['Net Ninjas', 'Priya S.', 5, 292_000],
  ['Smash Titans', 'Rahul M.', 4, 340_000],
  ['Drop Shot Kings', 'Sneha K.', 4, 305_000],
  ['Rally Rangers', 'Kiran P.', 4, 266_000],
  ['Feather Falcons', 'Vikram D.', 5, 210_000],
  ['Court Commanders', 'Anil J.', 7, 184_000],
  ['Shuttle Strikers', 'Meena R.', 4, 128_000],
  ['Baseline Blasters', 'Ravi T.', 4, 92_000],
];
const MEN = ['Aditya', 'Rohan', 'Siddharth', 'Kunal', 'Varun', 'Harsh', 'Nikhil', 'Rohit', 'Manav', 'Dev', 'Kabir', 'Arnav'];
const WOMEN = ['Neha', 'Ritika', 'Ananya', 'Pooja', 'Riya', 'Tara', 'Divya', 'Isha', 'Megha', 'Kriti', 'Ira', 'Sana'];
const LAST = ['Rane', 'Deshmukh', 'Pawar', 'Joshi', 'Nair', 'Vora', 'Shetty', 'Kale'];
const CLUBS = ['Deccan Shuttlers Club', 'Smash Academy', 'Pune Racquets', 'Kothrud BC', 'Independent'];
/** Shown as the latest sales: name, team index, price. */
const LATEST: [string, number, number][] = [['Ritika Bhat', 5, 12_000], ['Pranav Iyer', 3, 24_000], ['Neha Shinde', 2, 38_000], ['Ishaan Rao', 1, 52_000]];
const UNSOLD = ['Tanvi Gokhale', 'Om Kale', 'Sana Mirza', 'Yash Patil', 'Gauri Sathe', 'Neel Bapat'];
const NEXT = ['Rohan Deshmukh', 'Siddharth Pawar', 'Kunal Joshi', 'Varun Nair'];

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') throw new Error('Refusing to create demo data in production.');
  const passwordHash = await argon2.hash('Demo@1234');
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@demo.test' } });
  const users: { id: string }[] = [];
  for (const [i, [, owner]] of TEAMS.entries()) {
    const email = `owner${i + 1}@demo.test`;
    users.push(await prisma.user.upsert({ where: { email }, update: {}, create: { email, name: `Demo Owner ${owner}`, role: 'OWNER', passwordHash } }));
  }

  await prisma.$transaction(
    async (tx) => {
      const old = await tx.auction.findFirst({ where: { name: NAME }, select: { id: true, displayToken: true } });
      if (old) {
        await tx.auction.update({ where: { id: old.id }, data: { currentLotId: null } });
        await tx.pairEntry.deleteMany({ where: { auctionId: old.id } });
        await tx.purseTransaction.deleteMany({ where: { auctionId: old.id } });
        await tx.lot.deleteMany({ where: { auctionId: old.id } });
        await tx.player.deleteMany({ where: { auctionId: old.id } });
        await tx.auction.delete({ where: { id: old.id } });
      }
      const now = Date.now();
      const ago = (min: number) => new Date(now - min * 60_000);
      const auction = await tx.auction.create({
        data: {
          ...(old && { id: old.id, displayToken: old.displayToken }),
          name: NAME, venue: 'Main hall, Pune', scheduledAt: ago(120), stage: 'NORMAL', startedAt: ago(115), createdById: admin.id,
          expectedOwners: 8, expectedPlayers: 96, expectedElite: 8, expectedNormal: 88, expectedBatchA: 48, expectedBatchB: 48,
          defaultPurse: PURSE, eliteBasePrice: 40_000, normalBasePrice: 10_000, maxPlayersPerOwner: 12, batchAPerOwner: 6, countdownSeconds: 20,
          bidIncrements: [{ upTo: 40_000, step: 1000 }, { upTo: 100_000, step: 2000 }, { upTo: null, step: 5000 }],
        },
      });
      const owners: { id: string }[] = [];
      for (const [i, [teamName, , , balance]] of TEAMS.entries()) {
        owners.push(await tx.owner.create({ data: { auctionId: auction.id, userId: users[i].id, teamName, purse: PURSE, balance, mobile: `+91 90000 3000${i + 1}`, tshirtSize: 'L', createdAt: new Date(ago(200).getTime() + i * 1000) } }));
      }

      // 37 sold (each team's first buy is its Elite player), 6 unsold, 1 on the block, 52 waiting.
      const buys: { team: number; price: number; name?: string; elite: boolean }[] = [];
      for (const [t, [, , count, balance]] of TEAMS.entries()) {
        const fixed = LATEST.filter((l) => l[1] === t);
        const free = count - fixed.length;
        const spend = PURSE - balance - fixed.reduce((n, l) => n + l[2], 0);
        const share = Math.floor(spend / (free + 1) / 2000) * 2000;
        for (let k = 0; k < free; k++) buys.push({ team: t, elite: k === 0, price: k === 0 ? spend - share * (free - 1) : share });
      }
      buys.sort((a, b) => Number(b.elite) - Number(a.elite));
      for (const [name, team, price] of LATEST) buys.push({ name, team, price, elite: false });
      const names = Array.from({ length: 96 }, (_, i) => `${i % 5 < 3 ? MEN[i % 12] : WOMEN[i % 12]} ${LAST[(i * 5 + Math.floor(i / 12)) % LAST.length]}`);
      for (const [i, b] of buys.entries()) if (b.name) names[i] = b.name;
      UNSOLD.forEach((n, i) => (names[37 + i] = n));
      names[43] = 'Aarav Kulkarni';
      NEXT.forEach((n, i) => (names[44 + i] = n));
      const used = new Set<string>();
      const spare = MEN.concat(WOMEN).flatMap((f) => LAST.map((l) => `${f} ${l}`)).filter((n) => !names.includes(n));
      const women = new Set([...WOMEN, 'Tanvi', 'Gauri']);
      const players = [];
      for (let i = 0; i < 96; i++) {
        const name = used.has(names[i]) ? spare.shift()! : names[i];
        used.add(name);
        const female = women.has(name.split(' ')[0]);
        const sold = i < 37 ? buys[i] : null;
        const wins = 12 + ((i * 7) % 25);
        const hero = i === 43;
        players.push(await tx.player.create({
          data: {
            auctionId: auction.id, number: i + 1, name, gender: female ? 'FEMALE' : 'MALE', mobile: `+91 90000 4${String(i + 1).padStart(4, '0')}`,
            category: i < 8 ? 'ELITE' : 'NORMAL', batch: i === 43 || i % 2 === 0 && i !== 44 ? 'A' : 'B',
            skillLevel: i < 8 ? 'PROFESSIONAL' : i % 3 ? 'ADVANCED' : 'INTERMEDIATE', city: 'Pune', photoUrl: `/demo/players/avatar-${(i % 6) + 1}.svg`,
            status: sold ? 'SOLD' : i < 43 ? 'UNSOLD' : 'AVAILABLE',
            profile: hero
              ? { club: 'Deccan Shuttlers Club', age: 24, hand: 'Right', plays: ["Men's Singles", 'Mixed Doubles'], rank: 7, record: '34–14', lastPrice: 32_000, season: 'Net Ninjas · 9 ties, 7 singles wins · Semi-finalist, State Open' }
              : { club: CLUBS[i % 5], age: 19 + ((i * 3) % 15), hand: i % 6 === 5 ? 'Left' : 'Right', plays: [female ? "Women's Singles" : "Men's Singles", i % 2 ? 'Mixed Doubles' : female ? "Women's Doubles" : "Men's Doubles"], rank: i + 3, record: `${wins}–${40 - wins}`, lastPrice: 10_000 + ((i * 3) % 12) * 2000, season: `${TEAMS[i % 8][0]} · ${6 + (i % 4)} ties, ${2 + (i % 5)} wins` },
            ...(sold && { soldToOwnerId: owners[sold.team].id, soldPrice: sold.price, soldAt: ago(100 - i * 2.6) }),
          },
        }));
      }

      const balances = owners.map(() => PURSE);
      for (const [i, o] of owners.entries()) await tx.purseTransaction.create({ data: { auctionId: auction.id, ownerId: o.id, type: 'OPENING', amount: PURSE, balanceAfter: balances[i], reason: 'Opening purse', createdById: admin.id, createdAt: ago(115) } });
      for (const [i, b] of buys.entries()) {
        const p = players[i];
        const at = ago(100 - i * 2.6);
        const base = b.elite ? 40_000 : 10_000;
        const rival = owners[(b.team + 1) % 8].id;
        const lot = await tx.lot.create({
          data: {
            auctionId: auction.id, playerId: p.id, stage: b.elite ? 'ELITE' : 'NORMAL', basePrice: base, currentBid: b.price, leaderOwnerId: owners[b.team].id, winnerOwnerId: owners[b.team].id,
            finalPrice: b.price, result: 'SOLD', openedById: admin.id, openedAt: new Date(at.getTime() - 60_000), closedAt: at,
            bids: { create: [{ ownerId: rival, amount: base, placedById: admin.id, createdAt: new Date(at.getTime() - 40_000) }, { ownerId: owners[b.team].id, amount: b.price, placedById: admin.id, createdAt: new Date(at.getTime() - 15_000) }] },
          },
        });
        balances[b.team] -= b.price;
        await tx.purseTransaction.create({ data: { auctionId: auction.id, ownerId: owners[b.team].id, type: 'PURCHASE', amount: -b.price, balanceAfter: balances[b.team], playerId: p.id, lotId: lot.id, createdById: admin.id, createdAt: at } });
        await tx.auditLog.create({ data: { auctionId: auction.id, actorId: admin.id, action: 'lot.sell', entityType: 'player', entityId: p.id, metadata: { lotId: lot.id, name: p.name, ownerId: owners[b.team].id, teamName: TEAMS[b.team][0], price: b.price, balanceAfter: balances[b.team] }, createdAt: at } });
      }
      for (const [i, bal] of balances.entries()) if (bal !== TEAMS[i][3]) throw new Error(`Ledger mismatch for ${TEAMS[i][0]}: ${bal}`);
      for (let i = 37; i < 43; i++) await tx.lot.create({ data: { auctionId: auction.id, playerId: players[i].id, stage: 'NORMAL', basePrice: 10_000, result: 'UNSOLD', openedById: admin.id, openedAt: ago(90 - i), closedAt: ago(89 - i) } });

      // On the block, paused at 8 seconds so it waits for the presenter to press Resume.
      const bids: [number, number, number][] = [[3, 10_000, 42], [4, 20_000, 34], [1, 30_000, 26], [2, 40_000, 20], [0, 42_000, 13], [1, 44_000, 5], [0, 46_000, 0]];
      const lot = await tx.lot.create({
        data: { auctionId: auction.id, playerId: players[43].id, stage: 'NORMAL', basePrice: 10_000, currentBid: 46_000, leaderOwnerId: owners[0].id, openedById: admin.id, openedAt: ago(1), bids: { create: bids.map(([t, amount, sec]) => ({ ownerId: owners[t].id, amount, placedById: admin.id, createdAt: new Date(now - sec * 1000) })) } },
      });
      await tx.auction.update({ where: { id: auction.id }, data: { currentLotId: lot.id, pausedRemainingMs: 8000, liveVersion: Math.floor(now / 1000) } });
      console.log(`Ready: ${NAME}\n/auctions/${auction.id}/live`);
    },
    { timeout: 60_000 },
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
