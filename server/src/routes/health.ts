import { Router } from 'express';
import type { Db } from '../db.ts';

/**
 * Liveness (/health) and readiness (/health/ready). They reveal no version,
 * configuration or data, so load balancers can call them without a session.
 */
export function healthRoutes(db: Db): Router {
  const r = Router();
  r.get('/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ status: 'ok' });
  });
  r.get('/health/ready', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await db.$queryRaw`SELECT 1`;
      res.json({ status: 'ready', checks: { database: 'ok' } });
    } catch {
      res.status(503).json({ status: 'unavailable', checks: { database: 'failed' } });
    }
  });
  return r;
}
