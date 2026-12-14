import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

// Web app tests only. The API has its own suite in server/ (npm --prefix server test).
export default mergeConfig(viteConfig, defineConfig({ test: { include: ['src/**/*.test.{ts,tsx}'] } }));
