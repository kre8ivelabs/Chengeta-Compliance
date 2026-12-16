import { ApiError } from '@/services/api/errors';
import { ENQUIRY_TYPES, type EnquiryInput, type EnquiryReceipt, type EnquiryStatus, type EnquiryView } from '@/types/commercial';
import { mockDelay } from './delay';
import { actorName, logPlatform, requirePlatformPermission, savePlatform } from './platformStore';

/**
 * DEMONSTRATION website enquiries, kept in this browser. In production they are
 * stored by the API and listed in the Control Centre. Nothing is emailed: the
 * receipt says no notification is configured, as the server does without one.
 */
const KEY = 'chengeta.demo.enquiries';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Store {
  counter: number;
  rows: EnquiryView[];
  keys: Record<string, string>;
}

function load(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Store;
  } catch {
    /* fall through to an empty store */
  }
  return { counter: 0, rows: [], keys: {} };
}
function save(s: Store) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

function validate(input: EnquiryInput): void {
  const issues: string[] = [];
  if (!ENQUIRY_TYPES.includes(input.type)) issues.push('Choose an enquiry type.');
  if (input.fullName.trim().length < 2) issues.push('Enter your name.');
  if (input.organisation.trim().length < 2) issues.push('Enter your organisation.');
  if (!EMAIL.test(input.email.trim())) issues.push('Enter a valid business email address.');
  if (input.phone.trim().length < 6) issues.push('Enter a phone number.');
  if (input.message.trim().length < 10) issues.push('Tell us a little more (at least 10 characters).');
  if (issues.length) throw new ApiError(422, { code: 'validation_error', message: issues.join(' ') });
  if (input.website) throw new ApiError(400, { code: 'rejected', message: 'The enquiry could not be accepted.' });
}

export const mockPublicEnquiryService = {
  async submit(input: EnquiryInput, idempotencyKey?: string): Promise<EnquiryReceipt> {
    await mockDelay(null);
    validate(input);
    const s = load();
    const prior = idempotencyKey ? s.rows.find((r) => r.id === s.keys[idempotencyKey]) : undefined;
    if (prior) return { reference: prior.reference, notification: 'not_configured' };
    s.counter += 1;
    const now = new Date();
    const row: EnquiryView = {
      id: `enq-${now.getTime()}-${s.counter}`,
      reference: `ENQ-${now.getUTCFullYear()}-${String(s.counter).padStart(5, '0')}`,
      type: input.type,
      fullName: input.fullName.trim(),
      organisation: input.organisation.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      message: input.message.trim(),
      planCode: input.planCode ?? null,
      fleetSize: input.fleetSize ?? null,
      status: 'new',
      notification: 'not_configured',
      handledBy: null,
      handledAt: null,
      notes: [],
      createdAt: now.toISOString(),
    };
    s.rows.unshift(row);
    if (idempotencyKey) s.keys[idempotencyKey] = row.id;
    save(s);
    return { reference: row.reference, notification: 'not_configured' };
  },
};

export const mockPlatformEnquiryService = {
  async list(status?: EnquiryStatus): Promise<EnquiryView[]> {
    await mockDelay(null);
    requirePlatformPermission('platform:support:read');
    return load().rows.filter((r) => !status || r.status === status);
  },
  async update(id: string, status: EnquiryStatus, note: string): Promise<EnquiryView> {
    await mockDelay(null);
    requirePlatformPermission('platform:support:manage');
    if (note.trim().length < 3) throw new ApiError(422, { code: 'validation_error', message: 'Add a note of at least 3 characters.' });
    const s = load();
    const row = s.rows.find((r) => r.id === id);
    if (!row) throw new ApiError(404, { code: 'not_found', message: 'Enquiry not found.' });
    const by = actorName();
    logPlatform('enquiry_updated', null, `Enquiry ${row.reference}: ${row.status} to ${status}. ${note.trim()}`);
    savePlatform();
    row.notes = [...row.notes, { at: new Date().toISOString(), by, text: note.trim(), status }];
    row.status = status;
    row.handledBy = by;
    row.handledAt = new Date().toISOString();
    save(s);
    return row;
  },
};
