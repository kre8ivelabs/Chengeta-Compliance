import { describe, expect, it } from 'vitest';
import { totalsByCurrency } from '../money';

describe('totalsByCurrency', () => {
  it('keeps USD and ZWG totals separate', () => {
    const t = totalsByCurrency([
      { amount: 100, currency: 'USD' },
      { amount: 2600, currency: 'ZWG' },
      { amount: 50.5, currency: 'USD' },
    ]);
    expect(t).toEqual({ USD: 150.5, ZWG: 2600 });
  });
});
