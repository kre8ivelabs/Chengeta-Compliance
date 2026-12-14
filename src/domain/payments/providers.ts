import type { Currency } from '../../types/compliance';
import type { Beneficiary, PaymentChannel, PaymentProvider, ProviderCapabilities, ProviderMode } from '../../types/payments';

export const CHANNEL_LABEL: Record<PaymentChannel, string> = {
  ecocash: 'EcoCash',
  onemoney: 'OneMoney',
  innbucks: 'InnBucks',
  visa: 'Visa',
  mastercard: 'Mastercard',
  zimswitch: 'ZimSwitch',
  bank_transfer: 'Bank transfer',
  other_local: 'Other approved local method',
};

export const PROVIDER_MODE_LABEL: Record<ProviderMode, string> = {
  not_configured: 'Not configured',
  demonstration: 'Demonstration',
  sandbox: 'Sandbox (test money only)',
  live: 'Live',
};

const UNCONFIRMED: ProviderCapabilities = {
  hostedCheckout: 'unconfirmed',
  apiCheckout: 'unconfirmed',
  statusLookup: 'unconfirmed',
  webhooks: 'unconfirmed',
  refunds: 'unconfirmed',
  payouts: 'unconfirmed',
  splitSettlement: 'unconfirmed',
};

export const DEMO_PROVIDER_ID = 'demo-simulator';

/**
 * Providers under evaluation (see docs/PAYMENT_PROVIDERS.md). All start as
 * not configured. A capability is marked supported only where the provider's
 * public developer documentation shows it; everything else is unconfirmed
 * until checked against the merchant agreement.
 */
export function defaultProviders(now: string): PaymentProvider[] {
  const base = { credentialsConfigured: false, agreementSignedAt: null, certificationCompletedAt: null, liveTestPassedAt: null, feePercent: null, feeFixedMinor: null, updatedAt: now, updatedBy: 'System' };
  return [
    {
      ...base,
      id: DEMO_PROVIDER_ID,
      name: 'CHENGETA demonstration simulator',
      summary: 'Built-in simulator for demonstrations and testing. No money moves and no provider is contacted. Results are chosen by the person testing.',
      mode: 'demonstration',
      channels: ['ecocash', 'onemoney', 'innbucks', 'visa', 'mastercard', 'zimswitch'],
      capabilities: { hostedCheckout: 'supported', apiCheckout: 'supported', statusLookup: 'supported', webhooks: 'supported', refunds: 'supported', payouts: 'not_supported', splitSettlement: 'not_supported' },
      currencies: ['USD', 'ZWG'],
      credentialsConfigured: true,
    },
    {
      ...base,
      id: 'paynow',
      name: 'Paynow',
      summary: 'Zimbabwean gateway with official SDKs. Public documentation describes hash-verified result notifications and poll URLs for status checks. Channels, refunds and settlement terms to be confirmed in the merchant agreement.',
      mode: 'not_configured',
      channels: ['ecocash', 'onemoney', 'visa', 'mastercard'],
      capabilities: { ...UNCONFIRMED, hostedCheckout: 'supported', statusLookup: 'supported', webhooks: 'supported' },
      currencies: ['USD', 'ZWG'],
    },
    {
      ...base,
      id: 'payonify',
      name: 'Payonify',
      summary: 'Advertises hosted and embedded checkout, a direct charge API, refunds, payouts and webhooks for EcoCash, OneMoney, ZimSwitch, Visa and Mastercard. No public API reference found; all capabilities to be confirmed.',
      mode: 'not_configured',
      channels: ['ecocash', 'onemoney', 'zimswitch', 'visa', 'mastercard'],
      capabilities: UNCONFIRMED,
      currencies: ['USD', 'ZWG'],
    },
    {
      ...base,
      id: 'pesepay',
      name: 'Pesepay',
      summary: 'Zimbabwean payment gateway. No public developer documentation was found during evaluation; channels and capabilities to be confirmed directly with the provider.',
      mode: 'not_configured',
      channels: [],
      capabilities: UNCONFIRMED,
      currencies: ['USD', 'ZWG'],
    },
    {
      ...base,
      id: 'ecocash-direct',
      name: 'EcoCash (direct merchant API)',
      summary: 'Direct EcoCash merchant integration. Requires an approved EcoCash merchant account; secondary sources describe a developer portal with a sandbox and certification before going live. EcoCash only.',
      mode: 'not_configured',
      channels: ['ecocash'],
      capabilities: UNCONFIRMED,
      currencies: ['USD', 'ZWG'],
    },
  ];
}

/** Why a provider cannot be switched to this mode, or null when it can. */
export function modeBlocker(p: PaymentProvider, mode: ProviderMode): string | null {
  if (p.id === DEMO_PROVIDER_ID) return mode === 'demonstration' || mode === 'not_configured' ? null : 'The simulator can only run in demonstration mode.';
  if (mode === 'demonstration') return 'Only the built-in simulator runs in demonstration mode.';
  if (mode === 'sandbox' && !p.credentialsConfigured) return 'Store the provider’s sandbox credentials on the server first.';
  if (mode === 'live') {
    const missing = [
      !p.agreementSignedAt && 'a signed merchant agreement',
      !p.credentialsConfigured && 'live credentials stored on the server',
      !p.certificationCompletedAt && 'completed provider certification',
      !p.liveTestPassedAt && 'a successful live test transaction',
    ].filter(Boolean);
    if (missing.length) return `Live payments need ${missing.join(', ')}.`;
  }
  return null;
}

export function isUsable(p: PaymentProvider): boolean {
  return p.mode === 'demonstration' || p.mode === 'sandbox' || p.mode === 'live';
}

/**
 * Providers a payment to this beneficiary may use. CHENGETA's own invoices
 * use CHENGETA's merchant account; third parties need a recorded settlement
 * arrangement with the provider. Otherwise the customer pays the beneficiary
 * directly and CHENGETA only records the payment.
 */
export function providersFor(beneficiary: Beneficiary, providers: PaymentProvider[], currency: Currency, demonstrationAllowed: boolean): PaymentProvider[] {
  const usable = providers.filter((p) => isUsable(p) && p.currencies.includes(currency) && (demonstrationAllowed || p.mode !== 'demonstration'));
  if (beneficiary.settlement === 'chengeta_collection') return usable;
  if (beneficiary.settlement === 'provider_split') {
    if (!beneficiary.arrangementReference) return [];
    return usable.filter((p) => p.id === beneficiary.providerId && (p.capabilities.splitSettlement === 'supported' || p.mode === 'demonstration' || p.capabilities.payouts === 'supported'));
  }
  return [];
}

/** Unique payment reference, e.g. CHG-PR-7K2Q9F-4821. */
export function paymentReference(prefix: 'PR' | 'INV', seed: number, now: Date = new Date()): string {
  const t = now.getTime().toString(36).toUpperCase().slice(-6);
  return `CHG-${prefix}-${t}-${String(seed % 10000).padStart(4, '0')}`;
}

/** Provider fee for an amount, when the agreement's fee terms are recorded. */
export function providerFee(p: Pick<PaymentProvider, 'feePercent' | 'feeFixedMinor'>, amountMinor: number): number | null {
  if (p.feePercent == null && p.feeFixedMinor == null) return null;
  return Math.round((amountMinor * (p.feePercent ?? 0)) / 100) + (p.feeFixedMinor ?? 0);
}
