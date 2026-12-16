import type { Quotation } from '@/types/payments';
import { formatMinorAmount } from '@/domain/entitlements';
import { formatDate, formatDateTime } from '@/utils/format';
import { AMOUNT_SOURCE_LABEL, FEE_CATEGORY_LABEL, QUOTATION_STATUS_LABEL, VERIFICATION_LABEL } from './paymentLabels';

/**
 * Prints a quotation. Official amounts and CHENGETA estimates are in separate
 * columns and totals, and every line shows its source and verification.
 */
export async function downloadQuotationPdf(q: Quotation, organisationName: string, demonstration: boolean): Promise<void> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' });
  const w = doc.internal.pageSize.getWidth();
  const m = 40;
  doc.setProperties({ title: `Quotation ${q.number}`, subject: organisationName, creator: 'CHENGETA Compliance' });
  doc.setFillColor(7, 86, 165);
  doc.rect(0, 0, w, 6, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(7, 59, 112);
  doc.text(`Compliance quotation ${q.number}`, m, 44);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`${organisationName} · ${q.title} · Revision ${q.revision} · ${QUOTATION_STATUS_LABEL[q.status]}`, m, 62);
  doc.text(`Prepared ${formatDateTime(q.createdAt)} by ${q.createdBy} · Valid until ${formatDate(q.expiresAt)}`, m, 76);
  if (demonstration) {
    doc.setTextColor(180, 83, 9);
    doc.setFont('helvetica', 'bold');
    doc.text('DEMONSTRATION DATA — NOT REAL FEES OR ARREARS', m, 92);
  }

  autoTable(doc, {
    startY: 104,
    margin: { left: m, right: m },
    styles: { fontSize: 7.5, cellPadding: 3 },
    headStyles: { fillColor: [7, 59, 112] },
    head: [['Vehicle', 'Category', 'Description', 'Beneficiary', 'Reference', 'Source', 'Verification', 'Basis', 'Amount', 'Penalties', 'To pay']],
    body: q.lines.map((l) => [
      l.vehicleLabel ?? 'Organisation',
      FEE_CATEGORY_LABEL[l.category],
      l.description,
      l.beneficiaryName,
      l.reference,
      AMOUNT_SOURCE_LABEL[l.source],
      VERIFICATION_LABEL[l.verification],
      l.basis === 'official' ? 'Official' : 'Estimate',
      formatMinorAmount(l.amountMinor, l.currency),
      l.penaltiesMinor ? formatMinorAmount(l.penaltiesMinor, l.currency) : '—',
      l.payMinor ? formatMinorAmount(l.payMinor, l.currency) : '—',
    ]),
  });

  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
  doc.setFontSize(9.5);
  doc.setTextColor(23, 43, 69);
  for (const [cur, t] of Object.entries(q.totals)) {
    if (!t) continue;
    doc.setFont('helvetica', 'bold');
    doc.text(`${cur}: official ${formatMinorAmount(t.officialMinor, cur)} · estimates ${formatMinorAmount(t.estimateMinor, cur)} · payable now ${formatMinorAmount(t.payMinor, cur)}`, m, y);
    y += 16;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  const notes = doc.splitTextToSize(
    [
      'Official amounts come from a beneficiary statement, notice or connection and have been verified. Estimates come from the organisation’s own fee schedule and are not amounts owed; obtain the official figure before paying.',
      'Currencies are totalled separately and never converted. CHENGETA does not issue licences, permits, certificates or insurance, and is not a government authority.',
      q.notes ? `Notes: ${q.notes}` : '',
    ]
      .filter(Boolean)
      .join(' '),
    w - m * 2,
  );
  doc.text(notes, m, y + 6);
  doc.save(`chengeta-quotation-${q.number}.pdf`);
}
