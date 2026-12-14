import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, roleHas } from '../permissions';

describe('role permissions', () => {
  it('keeps auditors read-only', () => {
    const writes = ALL_PERMISSIONS.filter((p) => p !== 'reports:export' && p !== 'audit:read');
    for (const p of writes) expect(roleHas('auditor', p)).toBe(false);
  });
  it('separates verification from upload', () => {
    expect(roleHas('operations_manager', 'documents:upload')).toBe(true);
    expect(roleHas('operations_manager', 'compliance:verify')).toBe(false);
    expect(roleHas('compliance_manager', 'compliance:verify')).toBe(true);
  });
  it('gives billing only to admins and finance', () => {
    expect(roleHas('finance_officer', 'billing:manage')).toBe(true);
    expect(roleHas('fleet_manager', 'billing:manage')).toBe(false);
    expect(roleHas('organisation_admin', 'billing:manage')).toBe(true);
  });
});
