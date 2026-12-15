import { describe, expect, it } from 'vitest';
import { documentLifecycle } from '../documentStatus';

const today = '2026-12-15';
describe('documentLifecycle', () => {
  it('separates uploaded from under review by whether a record asks for review', () => {
    expect(documentLifecycle({ reviewStatus: 'pending', recordId: null, expiryDate: null }, today)).toBe('uploaded');
    expect(documentLifecycle({ reviewStatus: 'pending', recordId: 'r1', expiryDate: '2027-01-01' }, today)).toBe('under_review');
  });
  it('reports expiry over a verification decision, but keeps rejections', () => {
    expect(documentLifecycle({ reviewStatus: 'verified', recordId: 'r1', expiryDate: '2026-12-14' }, today)).toBe('expired');
    expect(documentLifecycle({ reviewStatus: 'verified', recordId: 'r1', expiryDate: '2026-12-15' }, today)).toBe('verified');
    expect(documentLifecycle({ reviewStatus: 'rejected', recordId: 'r1', expiryDate: '2020-01-01' }, today)).toBe('rejected');
  });
});
