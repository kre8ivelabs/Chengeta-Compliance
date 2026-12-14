import { Router } from 'express';
import { HttpError } from '../errors.ts';

/**
 * Modules whose screens exist in the web app but whose server endpoints are
 * not built yet. They answer 501 with a plain message, so a deployment never
 * shows invented data for them and the web app can say what is missing.
 * See docs/BACKEND.md ("API coverage") for the list and the plan.
 */
export const NOT_PORTED = [
  '/dashboard',
  '/alerts',
  '/notifications',
  '/insurance',
  '/tolls',
  '/inspections',
  '/integrations',
  '/intelligence',
  '/finance',
  '/workflows',
  '/reports',
  '/search',
  // Payments engine: these parts run in demonstration mode only so far (see docs/BACKEND.md).
  '/payments/overview',
  '/payments/obligations/import',
  '/payments/fee-schedule',
  '/payments/quotations',
  '/payments/reconciliation',
  '/billing',
] as const;

export function notPortedRoutes(): Router {
  const r = Router();
  for (const prefix of NOT_PORTED) {
    r.use(prefix, () => {
      throw new HttpError(501, 'not_available', 'This module is not available on this server yet. It runs in demonstration mode only.');
    });
  }
  return r;
}
