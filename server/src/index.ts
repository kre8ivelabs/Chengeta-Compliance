import { createApp } from './app.ts';
import { createDb } from './db.ts';
import { loadEnv } from './env.ts';
import { ensurePlans } from './plans.ts';
import { ensureProviders } from './routes/payments.ts';
import { serial } from './payments/engine.ts';
import { syncSubscription } from './commercial.ts';
import { runTrialReminders } from './trial.ts';

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const app = createApp({ db, env });

// Inserts the initial plan catalogue and provider list once; later edits are made by CHENGETA staff.
await ensurePlans(db);
await ensureProviders(db);

/** Moves subscriptions along with time (expiry, renewal invoices, overdue, suspension). Idempotent. */
async function subscriptionCycle() {
  const subs = await db.subscription.findMany({ select: { organisationId: true } });
  for (const s of subs) {
    try {
      await serial(db, (tx) => syncSubscription(tx, s.organisationId));
    } catch (e) {
      console.error(JSON.stringify({ level: 'error', msg: 'subscription_cycle_failed', organisationId: s.organisationId, error: e instanceof Error ? e.message : String(e) }));
    }
  }
  // Trial reminders (7, 3 and 1 days before the end, and on expiry), each recorded once.
  try {
    await runTrialReminders(db, env);
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', msg: 'trial_reminders_failed', error: e instanceof Error ? e.message : String(e) }));
  }
}
const cycle = env.SUBSCRIPTION_CYCLE_MINUTES > 0 ? setInterval(() => void subscriptionCycle(), env.SUBSCRIPTION_CYCLE_MINUTES * 60_000) : null;
cycle?.unref();

const server = app.listen(env.PORT, () => {
  console.log(JSON.stringify({ level: 'info', msg: 'api_started', port: env.PORT, env: env.NODE_ENV }));
});

// Graceful shutdown: stop accepting connections, finish in-flight requests, close the pool.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    server.close(async () => {
      await db.$disconnect();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
