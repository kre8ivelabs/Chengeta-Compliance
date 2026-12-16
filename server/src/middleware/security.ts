import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { HttpError } from '../errors.ts';

export function requestId(req: Request, res: Response, next: NextFunction) {
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
}

/** Credentialed CORS for the web app's origin only. */
export function cors(webOrigin: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin === webOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-Requested-With,X-Organisation-Id,Idempotency-Key');
        res.setHeader('Access-Control-Max-Age', '600');
        res.status(204).end();
        return;
      }
    }
    next();
  };
}

/**
 * CSRF defence for cookie sessions. State-changing requests must carry the
 * custom header the web client sends (which forces a CORS preflight), and any
 * Origin header must be the web app's origin. Cookies are SameSite=Lax.
 */
export function csrf(webOrigin: string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    if (req.headers['x-requested-with'] !== 'chengeta-web') return next(new HttpError(403, 'csrf_rejected', 'Request rejected.'));
    const origin = req.headers.origin;
    if (origin && origin !== webOrigin) return next(new HttpError(403, 'csrf_rejected', 'Request rejected.'));
    next();
  };
}

/**
 * Fixed-window rate limiter kept in memory. Suitable for one API instance;
 * with several instances, put the limit in the load balancer or a shared store
 * (see docs/BACKEND.md).
 */
export function rateLimit(opts: { windowMs: number; max: number; key: (req: Request) => string; code?: string }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const k = opts.key(req);
    let h = hits.get(k);
    if (!h || h.resetAt <= now) {
      h = { count: 0, resetAt: now + opts.windowMs };
      hits.set(k, h);
      if (hits.size > 50_000) for (const [key, v] of hits) if (v.resetAt <= now) hits.delete(key);
    }
    h.count++;
    res.setHeader('RateLimit-Limit', String(opts.max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, opts.max - h.count)));
    if (h.count > opts.max) {
      res.setHeader('Retry-After', String(Math.ceil((h.resetAt - now) / 1000)));
      return next(new HttpError(429, opts.code ?? 'rate_limited', 'Too many requests. Try again shortly.'));
    }
    next();
  };
}
