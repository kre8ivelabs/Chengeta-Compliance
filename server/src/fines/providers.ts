import { HttpError } from '../errors.ts';
import { OFFICIAL_FINE_PORTAL } from '../../../src/domain/fines.ts';

/**
 * Fine provider adapters. The interface is what an authorised integration
 * would implement. No provider offers documented third-party access today
 * (docs/PAYMYFINES_ASSESSMENT.md), so every networked method refuses with
 * provider_not_connected. Nothing here scrapes, automates a CAPTCHA or signs
 * in as a user.
 */
export interface ProviderNotice {
  noticeReference: string;
  registration: string;
  offenceDescription: string;
  offenceDate: string;
  amountMinor: number;
  currency: string;
}

export interface FineProviderAdapter {
  code: string;
  /** The official page where the organisation pays. CHENGETA never takes the payment. */
  officialPaymentUrl(noticeReference: string): string;
  lookupNotices(registration: string): Promise<ProviderNotice[]>;
  getNotice(noticeReference: string): Promise<ProviderNotice | null>;
  initiatePayment(noticeReference: string, idempotencyKey: string): Promise<{ providerReference: string; redirectUrl: string }>;
  verifyPayment(providerReference: string): Promise<{ status: 'paid' | 'pending' | 'failed'; receiptNumber?: string }>;
  getReceipt(providerReference: string): Promise<{ receiptNumber: string; amountMinor: number; currency: string; paidAt: string } | null>;
  health(): Promise<{ ok: boolean; detail: string }>;
}

const notConnected = (): never => {
  throw new HttpError(409, 'provider_not_connected', 'PayMyFines is not connected. No authorised API access exists; use the official portal and record the official receipt.');
};

export const payMyFinesAdapter: FineProviderAdapter = {
  code: 'paymyfines',
  // The portal does not document deep links, so the user is sent to the official home page with the reference to enter there.
  officialPaymentUrl: () => OFFICIAL_FINE_PORTAL,
  lookupNotices: async () => notConnected(),
  getNotice: async () => notConnected(),
  initiatePayment: async () => notConnected(),
  verifyPayment: async () => notConnected(),
  getReceipt: async () => notConnected(),
  health: async () => ({ ok: false, detail: 'Not connected: no authorised API access. Nothing was contacted.' }),
};

export const FINE_ADAPTERS: Record<string, FineProviderAdapter> = { paymyfines: payMyFinesAdapter };
