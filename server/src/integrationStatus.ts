import type { Db } from './db.ts';
import type { ComplianceCategory } from '../../src/types/compliance.ts';

/**
 * Compliance categories whose data currently comes from an integration in
 * state Live for this organisation. A result is shown as "Live / verified"
 * only for these. No integration is Live today, so this is always empty; the
 * integration gateway (WS16) reads it from the integration registry, and an
 * integration becomes Live only after a working, authorised connection.
 */
export async function liveCategories(_db: Db, _orgId: string): Promise<Set<ComplianceCategory>> {
  return new Set();
}
