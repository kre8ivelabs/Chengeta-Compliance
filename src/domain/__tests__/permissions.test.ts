import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, PERMISSIONS, ROLE_PERMISSIONS, effectivePermissions, escalationsIn, roleHas } from '../permissions';

describe('role permissions', () => {
  it('keeps auditors read-only: reads and exports only', () => {
    // Auditors read every organisation module and may export; they never create, change, pay, verify or manage access.
    for (const p of ROLE_PERMISSIONS.auditor) {
      expect(PERMISSIONS[p].kind === 'read' || p.endsWith('.export')).toBe(true);
    }
    for (const p of ['vehicles.create', 'vehicles.delete', 'fines.payment.initiate', 'fines.payment.verify', 'compliance.verify', 'users.invite', 'roles.manage', 'subscription.manage'] as const) {
      expect(roleHas('auditor', p)).toBe(false);
    }
    expect(ROLE_PERMISSIONS.auditor.some((p) => p.startsWith('api.'))).toBe(false);
  });
  it('separates verification from upload', () => {
    expect(roleHas('operations_manager', 'documents.upload')).toBe(true);
    expect(roleHas('operations_manager', 'compliance.verify')).toBe(false);
    expect(roleHas('compliance_manager', 'compliance.verify')).toBe(true);
  });
  it('lets only administrators change the plan; finance pays invoices', () => {
    for (const role of Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]) {
      expect(roleHas(role, 'subscription.manage')).toBe(role === 'organisation_admin');
    }
    expect(roleHas('finance_officer', 'subscription.invoices.pay')).toBe(true);
    expect(roleHas('fleet_manager', 'subscription.invoices.pay')).toBe(false);
  });
  it('keeps the finance officer away from fleet, users and compliance verification', () => {
    for (const p of ['vehicles.delete', 'users.invite', 'users.update', 'roles.manage', 'compliance.verify', 'compliance.update'] as const) {
      expect(roleHas('finance_officer', p)).toBe(false);
    }
    for (const p of ['fines.read', 'fines.payment.initiate', 'payments.read', 'finance.reports.export'] as const) {
      expect(roleHas('finance_officer', p)).toBe(true);
    }
  });
  it('gives administrators everything and no other role everything', () => {
    expect(ROLE_PERMISSIONS.organisation_admin.length).toBe(ALL_PERMISSIONS.length);
    for (const role of ['compliance_manager', 'fleet_manager', 'operations_manager', 'finance_officer', 'auditor'] as const) {
      expect(ROLE_PERMISSIONS[role].length).toBeLessThan(ALL_PERMISSIONS.length);
      expect(ROLE_PERMISSIONS[role]).not.toContain('roles.manage');
    }
  });
  it('uses a custom role instead of the default role, and a retired one grants nothing', () => {
    expect(effectivePermissions('auditor', { permissions: ['vehicles.read', 'not.a.permission'], status: 'active' })).toEqual(['vehicles.read']);
    expect(effectivePermissions('organisation_admin', { permissions: ['vehicles.read'], status: 'retired' })).toEqual([]);
    expect(effectivePermissions('auditor')).toEqual([...ROLE_PERMISSIONS.auditor]);
  });
  it('refuses delegating permissions the delegator does not hold', () => {
    expect(escalationsIn(['vehicles.read'], ['vehicles.read'])).toEqual([]);
    expect(escalationsIn(['vehicles.read', 'roles.manage', 'platform.admin'], ['vehicles.read'])).toEqual(['roles.manage', 'platform.admin']);
  });
});
