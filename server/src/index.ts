import { createApp } from './app.ts';
import { createDb } from './db.ts';
import { loadEnv } from './env.ts';

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const app = createApp({ db, env });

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
