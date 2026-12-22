// Moves the working data (database, photos, source files) between computers as one encrypted file.
//   DATA_PASSWORD=... node scripts/data-bundle.mjs save [extra files...]
//   DATA_PASSWORD=... node scripts/data-bundle.mjs restore
// The repository is public and the data is about real people, so the file is AES-256-GCM encrypted.
// Never commit the password. Sign-in sessions and password-reset links are left out.
import 'dotenv/config';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import pg from 'pg';

// Parents before children. auctions.current_lot_id points back at lots, so it is set last.
const TABLES = ['users', 'auctions', 'owners', 'players', 'lots', 'bids', 'purse_transactions', 'pairs', 'pair_members', 'registration_payments', 'prizes', 'audit_logs', 'whatsapp_messages'];
const LEFT_OUT = ['_prisma_migrations', 'refresh_tokens', 'password_reset_tokens'];
const MAGIC = Buffer.from('SHXDATA1');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const bundle = join(root, 'data', 'league-data.enc');
const uploads = resolve(process.env.UPLOAD_DIR ?? 'uploads');
const [action, ...extra] = process.argv.slice(2);
const password = process.env.DATA_PASSWORD ?? '';
if (password.length < 16) throw new Error('Set DATA_PASSWORD (at least 16 characters).');
const key = (salt) => scryptSync(password, salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 2 ** 27 });

const db = new pg.Client({ connectionString: process.env.DIRECT_DATABASE_URL });
await db.connect();
try {
  if (action === 'save') await save();
  else if (action === 'restore') await restore();
  else throw new Error('Use "save" or "restore".');
} finally {
  await db.end();
}

async function save() {
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const { rows: found } = await db.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
  const unknown = found.map((t) => t.tablename).filter((t) => !TABLES.includes(t) && !LEFT_OUT.includes(t));
  if (unknown.length) throw new Error(`Add these tables to data-bundle.mjs first: ${unknown.join(', ')}`);
  const tables = {};
  for (const t of TABLES) tables[t] = (await db.query(`SELECT row_to_json(x)::text AS j FROM "${t}" x`)).rows.map((r) => r.j);
  await db.query('COMMIT');

  const files = {};
  for (const folder of ['owners', 'players']) {
    const dir = join(uploads, folder);
    if (existsSync(dir)) for (const f of readdirSync(dir)) files[`uploads/${folder}/${f}`] = readFileSync(join(dir, f)).toString('base64');
  }
  for (const f of extra) files[`source/${basename(f)}`] = readFileSync(f).toString('base64');

  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(salt), iv);
  const body = Buffer.concat([cipher.update(gzipSync(JSON.stringify({ savedAt: new Date().toISOString(), tables, files }))), cipher.final()]);
  mkdirSync(dirname(bundle), { recursive: true });
  writeFileSync(bundle, Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]));
  report('Saved', tables, files);
}

async function restore() {
  const raw = readFileSync(bundle);
  if (!raw.subarray(0, 8).equals(MAGIC)) throw new Error('data/league-data.enc is not a data file from this app.');
  const decipher = createDecipheriv('aes-256-gcm', key(raw.subarray(8, 24)), raw.subarray(24, 36));
  decipher.setAuthTag(raw.subarray(36, 52));
  let plain;
  try {
    plain = Buffer.concat([decipher.update(raw.subarray(52)), decipher.final()]);
  } catch {
    throw new Error('Wrong DATA_PASSWORD, or the file is damaged.');
  }
  const { tables, files } = JSON.parse(gunzipSync(plain).toString());

  await db.query('BEGIN');
  const { rows } = await db.query('SELECT (SELECT count(*) FROM users)::int + (SELECT count(*) FROM auctions)::int AS n');
  if (rows[0].n > 0) throw new Error('This database already has data. Restore only into an empty database, so nothing is overwritten.');
  for (const t of TABLES) {
    if (!tables[t]?.length) continue;
    const list = `[${tables[t].join(',')}]`;
    // Only the columns in the file: newer columns get their default, so older files still restore.
    const cols = Object.keys(JSON.parse(tables[t][0]));
    const names = cols.map((c) => `"${c}"`).join(', ');
    if (t === 'auctions') {
      await db.query(`INSERT INTO auctions (${names}) SELECT ${cols.map((c) => (c === 'current_lot_id' ? 'NULL' : `"${c}"`)).join(', ')} FROM json_populate_recordset(NULL::auctions, $1::json) x`, [list]);
    } else {
      await db.query(`INSERT INTO "${t}" (${names}) SELECT ${names} FROM json_populate_recordset(NULL::"${t}", $1::json)`, [list]);
    }
  }
  await db.query('UPDATE auctions a SET current_lot_id = x.current_lot_id FROM json_populate_recordset(NULL::auctions, $1::json) x WHERE x.id = a.id AND x.current_lot_id IS NOT NULL', [`[${tables.auctions.join(',')}]`]);
  for (const [name, content] of Object.entries(files)) {
    const [kind, ...rest] = name.split('/');
    const to = kind === 'uploads' ? join(uploads, ...rest) : join(root, 'data', 'source', ...rest);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, Buffer.from(content, 'base64'));
  }
  await db.query('COMMIT');
  report('Restored', tables, files);
}

function report(verb, tables, files) {
  console.log(`${verb} ${tables.auctions.length} auctions, ${tables.owners.length} teams, ${tables.players.length} players, ${tables.lots.length} lots and ${Object.keys(files).length} files.`);
}
