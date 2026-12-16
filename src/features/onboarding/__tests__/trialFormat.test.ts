import { describe, expect, it } from 'vitest';
import { formatLocalDate, formatLocalDateTime } from '../trialFormat';

describe('trial date formatting', () => {
  it('formats an instant with its time zone without throwing', () => {
    const s = formatLocalDateTime('2026-12-15T10:00:00.000Z');
    expect(s).toMatch(/2026/);
    expect(s).toMatch(/\d{2}:\d{2}/);
    expect(formatLocalDate('2026-12-15T10:00:00.000Z')).toMatch(/2026/);
  });
  it('shows a dash for a missing date', () => {
    expect(formatLocalDateTime(null)).toBe('—');
    expect(formatLocalDate(undefined)).toBe('—');
  });
});
