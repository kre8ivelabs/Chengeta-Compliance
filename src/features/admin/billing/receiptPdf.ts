import type { Receipt } from '@/types/commercial';
import { formatMinorAmount } from '@/domain/entitlements';
import { formatDateTime } from '@/utils/format';

const CONFIRMATION_LABEL: Record<Receipt['confirmation'], string> = {
  provider_webhook: 'Signed notification from the payment provider',
  provider_status_lookup: 'Status lookup with the payment provider',
  manual_confirmation: 'Confirmed by finance against a statement or receipt',
};

/**
 * Builds a payment receipt in the browser. A receipt exists only for a
 * payment that was confirmed (by the provider or by finance), never for a
 * payment that was merely started.
 */
export async function downloadReceiptPdf(r: Receipt, organisationName: string, demonstration: boolean): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  const m = 48;
  const chengeta = r.subject === 'invoice';
  doc.setProperties({ title: `Receipt ${r.number}`, subject: organisationName, creator: 'CHENGETA Compliance' });
  doc.setFillColor(7, 86, 165);
  doc.rect(0, 0, w, 6, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(7, 59, 112);
  doc.text(chengeta ? 'CHENGETA TECHNOLOGIES' : 'CHENGETA Compliance', m, 60);
  doc.setFontSize(11);
  doc.setTextColor(100, 116, 139);
  doc.text(chengeta ? 'Payment receipt — CHENGETA services' : 'Payment record — compliance obligation', m, 78);
  if (demonstration) {
    doc.setTextColor(180, 83, 9);
    doc.setFont('helvetica', 'bold');
    doc.text('DEMONSTRATION — NOT A REAL PAYMENT', m, 96);
  }

  const rows: [string, string][] = [
    ['Receipt number', r.number],
    [chengeta ? 'Invoice number' : 'Payment request', r.subjectNumber],
    ['Customer', organisationName],
    ['Paid to', r.beneficiaryName],
    ['Amount', formatMinorAmount(r.amountMinor, r.currency)],
    ['Channel', r.channel],
    ['Payment reference', r.paymentReference],
    ['Provider / statement reference', r.providerReference ?? '—'],
    ['Confirmed', `${formatDateTime(r.issuedAt)} by ${r.confirmedBy}`],
    ['How it was confirmed', CONFIRMATION_LABEL[r.confirmation]],
  ];
  let y = 124;
  doc.setFontSize(10);
  for (const [k, v] of rows) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(k, m, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(23, 43, 69);
    doc.text(doc.splitTextToSize(v, w - m * 2 - 180), m + 180, y);
    y += 22;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  const note = doc.splitTextToSize(
    chengeta
      ? 'This receipt confirms that CHENGETA TECHNOLOGIES received payment for the CHENGETA services on the invoice shown.'
      : `This is CHENGETA Compliance's record of a payment to ${r.beneficiaryName}. It is not an official receipt, licence, certificate or clearance from ${r.beneficiaryName}; keep the beneficiary's own receipt for that.`,
    w - m * 2,
  );
  doc.text(note, m, y + 20);
  doc.save(`chengeta-receipt-${r.number}.pdf`);
}
