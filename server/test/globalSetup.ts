import { execSync } from 'node:child_process';
import pg from 'pg';

/**
 * Rebuilds the test database from the migrations before each run, so tests
 * exercise exactly the schema (and audit trigger) that production gets.
 * Refuses to touch a database whose name does not end in _test.
 */
export default async function setup() {
  const url = process.env.DATABASE_URL!;
  if (!/_test(\?|$)/.test(new URL(url).pathname + new URL(url).search)) throw new Error(`Refusing to reset ${url}: the test database name must end in _test.`);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await client.end();
  execSync('npx prisma migrate deploy', { stdio: 'pipe', env: { ...process.env, DATABASE_URL: url } });
  // Every test request comes from one address, so the per-network registration
  // signal is off by default; the trial-abuse tests turn it on explicitly.
  const c2 = new pg.Client({ connectionString: url });
  await c2.connect();
  await c2.query(`INSERT INTO "CommercialSettings" ("id", "trialPolicy", "updatedAt") VALUES ('default', '{"maxRegistrationsPerIpPerDay":0}', now())`);
  await c2.end();
}
