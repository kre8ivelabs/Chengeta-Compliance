import type { ReportResult } from '@/types/reports';
import { downloadCsv } from '@/utils/csv';
import { formatDateTime } from '@/utils/format';

const DISCLAIMER = 'Compiled by CHENGETA Compliance from records held by the organisation. This is not an official document of any government authority, insurer or payment provider.';

export function fileName(r: ReportResult, ext: 'csv' | 'pdf'): string {
  const slug = r.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `chengeta-${slug}-${r.generatedAt.slice(0, 10)}.${ext}`;
}

export function exportReportCsv(r: ReportResult): void {
  const meta: (string | number)[][] = [
    ['Report', r.title],
    ['Organisation', r.organisationName],
    ['Generated', `${formatDateTime(r.generatedAt)} by ${r.generatedBy}`],
    ['Parameters', r.parameters],
    ...r.summary.map((s) => [s.label, s.value]),
    [],
  ];
  const width = r.columns.length;
  const pad = (row: (string | number)[]) => [...row, ...Array(Math.max(0, width - row.length)).fill('')];
  downloadCsv(
    fileName(r, 'csv'),
    r.columns.map((c) => c.label),
    [...r.rows.map((row) => row.map((c) => c ?? '')), [], ...meta.map(pad), pad(['Note', DISCLAIMER]), ...r.notes.map((n) => pad(['Note', n]))],
  );
}

/** Builds the PDF in the browser. jsPDF is loaded only when a PDF is requested. */
export async function exportReportPdf(r: ReportResult): Promise<void> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const landscape = r.columns.length > 6;
  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 36;
  doc.setProperties({ title: r.title, subject: r.organisationName, creator: 'CHENGETA Compliance' });

  doc.setFillColor(7, 86, 165);
  doc.rect(0, 0, pageWidth, 6, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(7, 86, 165);
  doc.text('CHENGETA COMPLIANCE', margin, 28);
  doc.setFontSize(16);
  doc.setTextColor(23, 43, 69);
  doc.text(r.title, margin, 50);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  const metaLines = doc.splitTextToSize(`${r.organisationName} · Generated ${formatDateTime(r.generatedAt)} by ${r.generatedBy}\n${r.parameters}`, pageWidth - margin * 2) as string[];
  doc.text(metaLines, margin, 66);
  let y = 66 + metaLines.length * 11 + 8;

  if (r.summary.length) {
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: 'plain',
      styles: { fontSize: 9, cellPadding: { top: 2, bottom: 2, left: 0, right: 12 }, textColor: [23, 43, 69] },
      body: [r.summary.map((s) => s.label), r.summary.map((s) => s.value)],
      didParseCell: (d) => {
        if (d.row.index === 0) {
          d.cell.styles.textColor = [100, 116, 139];
          d.cell.styles.fontSize = 8;
        } else d.cell.styles.fontStyle = 'bold';
      },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  }

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin, bottom: 48 },
    head: [r.columns.map((c) => c.label)],
    body: r.rows.length ? r.rows.map((row) => row.map((c) => (c == null ? '' : String(c)))) : [[{ content: 'No rows for these parameters.', colSpan: r.columns.length }]],
    styles: { fontSize: 7.5, cellPadding: 3, textColor: [23, 43, 69], lineColor: [232, 238, 245], lineWidth: 0.5, overflow: 'linebreak' },
    headStyles: { fillColor: [234, 243, 251], textColor: [7, 59, 112], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 253] },
    columnStyles: Object.fromEntries(r.columns.map((c, i) => [i, { halign: c.align === 'right' ? 'right' : 'left' }])),
    didDrawPage: () => {
      const h = doc.internal.pageSize.getHeight();
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      const lines = doc.splitTextToSize(DISCLAIMER, pageWidth - margin * 2 - 60) as string[];
      doc.text(lines, margin, h - 28);
      doc.text(`Page ${doc.getCurrentPageInfo().pageNumber}`, pageWidth - margin, h - 28, { align: 'right' });
    },
  });

  if (r.notes.length) {
    let ny = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    for (const n of r.notes) {
      const lines = doc.splitTextToSize(n, pageWidth - margin * 2) as string[];
      if (ny + lines.length * 10 > doc.internal.pageSize.getHeight() - 52) {
        doc.addPage();
        ny = 40;
      }
      doc.text(lines, margin, ny);
      ny += lines.length * 10 + 4;
    }
  }
  doc.save(fileName(r, 'pdf'));
}
