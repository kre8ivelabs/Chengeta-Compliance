import { platformEnquiryRoutes, publicEnquiryRoutes } from './routes/enquiries.ts';
import { operationsRoutes } from './routes/operations.ts';
import { fleetCheckRoutes } from './routes/fleetCheck.ts';
import { fineRoutes } from './routes/fines.ts';
import { alertRoutes } from './routes/alerts.ts';
import { channelProviders } from './email.ts';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { Db } from './db.ts';
import type { Env } from './env.ts';
import { HttpError } from './errors.ts';
import { loadSession, requireAuth, requireTenant } from './middleware/auth.ts';
import { cors, csrf, rateLimit, requestId } from './middleware/security.ts';
import { localStorage, type DocumentStorage } from './storage.ts';
import { authRoutes } from './routes/auth.ts';
import { fleetRoutes } from './routes/fleet.ts';
import { complianceRoutes } from './routes/compliance.ts';
import { documentDownloadRoute, documentRoutes } from './routes/documents.ts';
import { myOrganisationsRoute, organisationRoutes } from './routes/organisation.ts';
import { accountRoutes, verificationRoutes } from './routes/accounts.ts';
import { memberRoutes } from './routes/members.ts';
import { onboardingRoutes } from './routes/onboarding.ts';
import { billingRoutes } from './routes/billing.ts';
import { supportRoutes } from './routes/support.ts';
import { platformAdminRoutes } from './routes/platformAdmin.ts';
import { healthRoutes } from './routes/health.ts';
import { notPortedRoutes } from './routes/notPorted.ts';
import { paymentRoutes } from './routes/payments.ts';
import { platformPaymentRoutes } from './routes/platformPayments.ts';
import { providerAdapters } from './payments/providers.ts';
import { webhookRoutes } from './payments/webhooks.ts';
import { assertWritable } from './commercial.ts';
import { routePolicy } from './access/middleware.ts';
import { recordDenial } from './access/audit.ts';
import { accessRoutes } from './routes/access.ts';
import { roleRoutes } from './routes/roles.ts';
import { platformEntitlementRoutes } from './routes/platformEntitlements.ts';
import { platformSecurityRoutes } from './routes/platformSecurity.ts';
import { platformTrialRoutes } from './routes/platformTrials.ts';
import { securityEvent } from './auth/events.ts';

export interface AppDeps {
  db: Db;
  env: Env;
  storage?: DocumentStorage;
  log?: (msg: string, meta?: Record<string, unknown>) => void;
}

export function createApp({ db, env, storage = localStorage(env.STORAGE_DIR), log = defaultLog }: AppDeps) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(requestId);
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(healthRoutes(db));

  // Provider notifications: raw body, no session or CSRF (server-to-server), verified by signature.
  const adapters = providerAdapters(env);
  app.use('/api/v1', webhookRoutes(db, adapters, env.RATE_LIMIT_PER_MINUTE));

  const api = express.Router();
  api.use(cors(env.WEB_ORIGIN));
  api.use(rateLimit({ windowMs: 60_000, max: env.RATE_LIMIT_PER_MINUTE, key: (req) => `api:${req.ip}` }));
  api.use(express.json({ limit: '1mb' }));
  api.use(cookieParser());
  api.use(csrf(env.WEB_ORIGIN));
  api.use(loadSession(db, env));

  api.use('/auth', authRoutes(db, env));
  // Public: registration, email verification, invitation acceptance, password reset.
  api.use(accountRoutes(db, env));
  api.use(publicEnquiryRoutes(db, env));

  // Signed-in routes that are not tied to one organisation.
  api.use(requireAuth);
  api.use(myOrganisationsRoute(db));
  api.use(verificationRoutes(db, env));
  api.use(documentDownloadRoute(db, env, storage));
  // Every request a Platform Developer makes while elevated is recorded.
  api.use('/platform', async (req, _res, next) => {
    try {
      const a = req.auth;
      if (a?.elevated.length) await securityEvent(db, req, { type: 'elevated_access_used', severity: 'warning', summary: `${a.email} (elevated: ${a.elevated.join(', ')}) ${req.method} /platform${req.path}`, userId: a.userId, email: a.email, actorId: a.userId, sessionId: a.sessionId });
      next();
    } catch (e) {
      next(e);
    }
  });
  api.use('/platform', platformSecurityRoutes(db, env));
  api.use('/platform', platformTrialRoutes(db, env));
  api.use('/platform', platformPaymentRoutes(db, adapters));
  api.use('/platform', platformEntitlementRoutes(db));
  api.use('/platform', platformEnquiryRoutes(db));
  // Last: it ends with a 404 for unknown /platform paths.
  api.use('/platform', platformAdminRoutes(db, env));

  // Everything below is tenant data: membership (or a customer-granted support grant) is checked on every request.
  api.use(requireTenant(db));
  // The central authorisation policy (server/src/access/middleware.ts): every route below has its
  // module's entitlement, subscription state and read permission enforced from its path.
  api.use(routePolicy(db));
  api.use(accessRoutes(db));
  api.use(roleRoutes(db));
  api.use(fleetRoutes(db, env));
  api.use(complianceRoutes(db));
  api.use(documentRoutes(db, env, storage));
  api.use(organisationRoutes(db));
  api.use(memberRoutes(db, env));
  api.use(onboardingRoutes(db));
  api.use(billingRoutes(db));
  api.use(supportRoutes(db));
  // Payment changes follow the same read-only rule as records (ended trial, suspension).
  api.use('/payments', async (req, _res, next) => {
    try {
      if (req.method !== 'GET' && !req.path.startsWith('/simulator')) await assertWritable(db, req.tenant!.orgId);
      next();
    } catch (e) {
      next(e);
    }
  });
  api.use(paymentRoutes(db, env, adapters));
  api.use(operationsRoutes(db));
  api.use(fleetCheckRoutes(db));
  api.use(fineRoutes(db, env));
  api.use(alertRoutes(db, () => channelProviders(env)));
  api.use(notPortedRoutes());
  api.use((_req, _res, next) => next(new HttpError(404, 'not_found', 'This endpoint does not exist.')));

  app.use('/api/v1', api);
  app.use((_req, res) => res.status(404).json({ code: 'not_found', message: 'Not found.' }));

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use(async (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const e = toHttpError(err);
    // Every refused request by a signed-in caller is recorded (append-only) before the answer goes out.
    if (e.status === 402 || e.status === 403) await recordDenial(db, req, e.status, e.code, log);
    // A customer account reaching for the control centre is a suspicious access attempt.
    if (e.status === 403 && req.auth && !req.auth.platformAdmin && req.originalUrl.startsWith('/api/v1/platform')) {
      await securityEvent(db, req, { type: 'platform_access_denied', severity: 'high', summary: `Customer account ${req.auth.email} was refused ${req.method} ${req.originalUrl.split('?')[0]!.slice(0, 200)}.`, userId: req.auth.userId, email: req.auth.email, sessionId: req.auth.sessionId }).catch((err: unknown) => log('security_event_failed', { error: String(err) }));
    }
    if (e.status >= 500) log('request_failed', { requestId: req.requestId, method: req.method, path: req.path, error: err instanceof Error ? err.stack : String(err) });
    res.status(e.status).json({ code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}), ...(e.status >= 500 ? { requestId: req.requestId } : {}) });
  });

  return app;
}

function toHttpError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;
  const e = err as { code?: string; type?: string; status?: number; meta?: { driverAdapterError?: { cause?: { constraint?: { index?: string } } } } };
  if (e?.type === 'entity.parse.failed') return new HttpError(400, 'invalid_json', 'The request body is not valid JSON.');
  if (e?.type === 'entity.too.large') return new HttpError(413, 'too_large', 'The request is too large.');
  if (e?.code === 'P2002') {
    // The constraint name is <Model>_<field>_<field>_key; report the fields other than organisationId.
    const index = e.meta?.driverAdapterError?.cause?.constraint?.index ?? '';
    const fields = index.replace(/_key$/, '').split('_').slice(1).filter((f) => f !== 'organisationId');
    const details = Object.fromEntries(fields.map((f) => [f, ['This value is already in use.']]));
    return new HttpError(409, 'conflict', 'Some values are already in use.', fields.length ? details : undefined);
  }
  if (e?.code === 'P2025') return new HttpError(404, 'not_found', 'Record was not found.');
  return new HttpError(500, 'internal_error', 'Something went wrong. The error has been logged.');
}

function defaultLog(msg: string, meta?: Record<string, unknown>) {
  // Structured logs to stdout. Never log request bodies, cookies or passwords.
  console.error(JSON.stringify({ level: 'error', msg, at: new Date().toISOString(), ...meta }));
}
