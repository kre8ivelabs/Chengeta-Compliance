/**
 * DEMONSTRATION DATA — fictitious traffic notices for the demonstration
 * fleets. Every notice starts as recorded by hand, and the statuses show the
 * lifecycle: unverified, verified and outstanding, under dispute, and paid
 * against a verified official receipt. None of it came from ZRP or PayMyFines.
 */
import type { Vehicle } from '@/types/fleet';
import type { FineNoticeDetail } from '@/types/fines';

const OFFENCES = [
  { code: 'SPD-01', text: 'Exceeding the speed limit', usd: 20 },
  { code: 'LIC-02', text: 'Vehicle licence disc not displayed', usd: 10 },
  { code: 'TYR-03', text: 'Defective tyre', usd: 15 },
  { code: 'LGT-04', text: 'Defective lights', usd: 10 },
  { code: 'REF-05', text: 'No reflective triangles', usd: 5 },
  { code: 'OVL-06', text: 'Overloading', usd: 30 },
];
const PLACES = ['Harare CBD', 'Seke Road', 'Mutare Road tollgate', 'Bulawayo Road', 'Chitungwiza', 'Masvingo Road'];
const DEMO = 'Demonstration data';

const iso = (d: Date) => d.toISOString().slice(0, 10);

export function demoFineNotices(orgId: string, vehicles: Vehicle[], today: Date, newId: (p: string) => string): FineNoticeDetail[] {
  const out: FineNoticeDetail[] = [];
  const pick = vehicles.slice(0, Math.min(vehicles.length, 14));
  pick.forEach((v, i) => {
    const o = OFFENCES[i % OFFENCES.length]!;
    const offence = new Date(today.getTime() - (8 + i * 19) * 86_400_000);
    const notice = new Date(offence.getTime() + 2 * 86_400_000);
    const at = notice.toISOString();
    // Cycle through the lifecycle so the demonstration shows every state.
    const kind = i % 5;
    const verified = kind !== 0;
    const id = newId('fine');
    const n: FineNoticeDetail = {
      id,
      organisationId: orgId,
      vehicleId: v.id,
      vehicleLabel: `${v.fleetNumber} · ${v.registration}`,
      department: v.department || null,
      branch: v.branch || null,
      noticeReference: `DEMO-${String(1000 + i * 37)}`,
      registration: v.registration,
      driverId: null,
      driverName: null,
      driverVerifiedBy: null,
      // Worked out from the demonstration assignment history when the store loads.
      attributionStatus: 'unassigned',
      attribution: { status: 'unassigned', method: 'none', confidence: 'none', reason: '', suggestedDriverId: null, suggestedDriverName: null, assignmentId: null, candidates: [], attributedAt: null, attributedBy: null },
      // Most notices show the time; every fifth one has only the date.
      offenceTime: i % 5 === 4 ? null : `${String(7 + (i % 10)).padStart(2, '0')}:${String((i * 13) % 60).padStart(2, '0')}`,
      offenceDescription: o.text,
      offenceCode: o.code,
      offenceDate: iso(offence),
      noticeDate: iso(notice),
      location: PLACES[i % PLACES.length]!,
      amount: { amount: o.usd, currency: 'USD' },
      amountVerified: verified,
      verification: verified ? 'verified' : 'unverified',
      paymentStatus: 'outstanding',
      disputeStatus: 'none',
      source: 'manual',
      providerCode: 'paymyfines',
      officialReceiptRef: null,
      lastVerifiedAt: verified ? at : null,
      lastVerifiedBy: verified ? DEMO : null,
      notes: 'Fictitious notice for demonstration.',
      recordedBy: DEMO,
      createdAt: at,
      updatedAt: at,
      paymentBlocker: null,
      history: [{ at, actor: DEMO, action: 'recorded', note: 'Recorded as unverified until checked on the official portal.' }],
      attempts: [],
      payments: [],
      disputes: [],
      attributionEvents: [],
      attributionRequests: [],
    };
    if (verified) n.history.push({ at, actor: DEMO, action: 'verified', note: 'Checked against the official portal.' });
    if (kind === 2) {
      n.disputeStatus = 'open';
      n.disputes.push({ id: newId('fdisp'), status: 'open', reason: 'The vehicle was in the workshop on the offence date.', officialReference: null, outcome: null, openedBy: DEMO, createdAt: at, history: [{ at, actor: DEMO, action: 'open', note: 'The vehicle was in the workshop on the offence date.' }] });
      n.history.push({ at, actor: DEMO, action: 'disputed' });
    }
    if (kind === 3) {
      const receipt = `DEMO-RCPT-${200 + i}`;
      n.paymentStatus = 'paid';
      n.officialReceiptRef = receipt;
      n.attempts.push({ id: newId('fatt'), status: 'confirmed', officialUrl: 'https://www.paymyfines.gov.zw/', initiatedBy: DEMO, resolution: `Official receipt ${receipt} verified.`, createdAt: at, resolvedAt: at });
      n.payments.push({ id: newId('frec'), evidence: 'verified_official_receipt', receiptNumber: receipt, amount: { amount: o.usd, currency: 'USD' }, paidAt: iso(notice), documentId: null, status: 'verified', recordedBy: DEMO, verifiedBy: 'Demonstration reviewer', verifiedAt: at, rejectionReason: null });
      n.history.push({ at, actor: 'Demonstration reviewer', action: 'paid', note: `Official receipt ${receipt} verified.` });
    }
    out.push(n);
  });
  return out;
}
