import type { Invoice } from '@/types/commercial';
import { formatMinor } from '@/constants/commercialLabels';
import { formatDate, formatDateTime } from '@/utils/format';

/**
 * Builds a payment receipt for a CHENGETA subscription invoice in the browser.
 * Only invoices CHENGETA has confirmed as paid have a receipt.
 */
export async function downloadReceiptPdf(inv: Invoice, organisationName: string): Promise<void> {
  if (inv.status !== 'paid' || !inv.receiptNumber || !inv.paidAt) throw new Error('Only a paid invoice has a receipt.');
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  const m = 48;
  doc.setProperties({ title: `Receipt ${inv.receiptNumber}`, subject: organisationName, creator: 'CHENGETA Compliance' });
  doc.setFillColor(7, 86, 165);
  doc.rect(0, 0, w, 6, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(7, 59, 112);
  doc.text('CHENGETA TECHNOLOGIES', m, 60);
  doc.setFontSize(11);
  doc.setTextColor(100, 116, 139);
  doc.text('Subscription payment receipt', m, 78);

  const rows: [string, string][] = [
    ['Receipt number', inv.receiptNumber],
    ['Invoice number', inv.number],
    ['Customer', organisationName],
    ['Plan', inv.planName],
    ['Service period', `${formatDate(inv.periodStart)} – ${formatDate(inv.periodEnd)}`],
    ['Amount received', formatMinor(inv.amountMinor, inv.currency)],
    ['Payment reference', inv.paymentReference ?? '—'],
    ['Payment confirmed', `${formatDateTime(inv.paidAt)}${inv.confirmedBy ? ` by ${inv.confirmedBy}` : ''}`],
  ];
  let y = 120;
  doc.setFontSize(10);
  for (const [k, v] of rows) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(k, m, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(23, 43, 69);
    doc.text(v, m + 150, y);
    y += 22;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  const note = doc.splitTextToSize(
    'This receipt confirms that CHENGETA TECHNOLOGIES received payment for the CHENGETA Compliance subscription shown. Payment was made outside the platform; CHENGETA Compliance does not hold customer funds or store balances.',
    w - m * 2,
  );
  doc.text(note, m, y + 20);
  doc.save(`chengeta-receipt-${inv.receiptNumber}.pdf`);
}
