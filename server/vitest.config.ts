import { defineConfig } from 'vitest/config';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@localhost:5433/chengeta_test';
// Tests always use the test database, never whatever DATABASE_URL the shell has.
process.env.DATABASE_URL = TEST_DB;

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/globalSetup.ts'],
    // One database, so files run one after another.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    env: { DATABASE_URL: TEST_DB, NODE_ENV: 'test' },
  },
});
