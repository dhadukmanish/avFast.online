import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { sql } from './db';
import { env } from './lib/env';

/** Applies migrations/*.sql once each, in name order, then makes sure an admin exists. */
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');
await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
const done = new Set((await sql`select name from schema_migrations`).map((r) => r.name as string));
for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
  if (done.has(f)) continue;
  console.log(`[migrate] ${f}`);
  await sql.begin(async (tx) => {
    await tx.unsafe(readFileSync(path.join(dir, f), 'utf8'));
    await tx`insert into schema_migrations (name) values (${f})`;
  });
}
const [{ n }] = await sql`select count(*)::int as n from users where role = 'admin'`;
if (!n) {
  await sql`insert into users (username, name, password_hash, role, all_sites) values (${env.SEED_ADMIN_USERNAME}, 'Admin', ${await bcrypt.hash(env.SEED_ADMIN_PASSWORD, 10)}, 'admin', true)`;
  console.log(`[migrate] created admin user "${env.SEED_ADMIN_USERNAME}"`);
}
console.log('[migrate] done');
await sql.end();
process.exit(0);
