import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { Icon } from './Icon';
import { useFormat } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { currentBrand } from '@/lib/brand';
import { saveBlob, sendFile } from '@/lib/share';
import { toast } from '@/lib/toast';
import { makeXlsx, type XlsxCell } from '@/lib/xlsx';

/**
 * Print · PDF · Excel · Email, the same four buttons on every report and printable working page (attendance register, daily
 * expenses, expense register, salary sheet, every report). They work on what the page would print: the PrintHead
 * heading and every table on paper (the part inside .report-page that is not .no-print).
 * - Print: the browser's print window (Ctrl+P does the same).
 * - PDF: downloads a PDF file (makePagePdf), no print window.
 * - Excel: downloads an .xlsx file; `rows` gives the rows (a report's own columns), else the tables on the page.
 * - Email: makes the PDF and opens the share window (Mail, Outlook, WhatsApp …) with it attached; where the browser
 *   cannot, the PDF is saved and a new email opens for it to be attached.
 */
export function ExportButtons({ disabled, rows, name }: { disabled?: boolean; rows?: () => XlsxCell[][]; name?: string }) {
  const [busy, setBusy] = useState<'' | 'pdf' | 'excel' | 'email'>('');
  const run = (what: 'pdf' | 'excel' | 'email') => async (e: MouseEvent<HTMLButtonElement>) => {
    const root = e.currentTarget.closest<HTMLElement>('.report-page');
    if (!root) return;
    setBusy(what);
    try {
      const title = name || document.title || 'Report';
      if (what === 'excel') {
        saveBlob(makeXlsx(excelSheet(root, title, rows)), `${fileName(title)}.xlsx`);
      } else {
        const { blob, file } = await buildPagePdf(root, title);
        if (what === 'pdf') saveBlob(blob, file);
        else {
          const how = await sendFile(blob, file, title);
          if (how === 'mail') toast(`${file} is in your Downloads folder. Attach it to the new email.`);
        }
      }
    } catch {
      toast(what === 'excel' ? 'The Excel file could not be made.' : 'The PDF could not be made. Try Print and pick “Save as PDF”.', { tone: 'danger' });
    } finally { setBusy(''); }
  };
  return (
    <div className="btn-group no-print" role="group" aria-label="Print and export">
      <button type="button" className="btn" disabled={disabled} onClick={() => window.print()} title="Print (Ctrl+P)">
        <Icon name="Printer" size={16} />Print
      </button>
      <button type="button" className="btn" disabled={disabled || !!busy} onClick={run('pdf')} title="Download as a PDF file">
        <Icon name="FileDown" size={16} />{busy === 'pdf' ? 'Making…' : 'PDF'}
      </button>
      <button type="button" className="btn" disabled={disabled || !!busy} onClick={run('excel')} title="Download as an Excel file">
        <Icon name="Sheet" size={16} />{busy === 'excel' ? 'Making…' : 'Excel'}
      </button>
      <button type="button" className="btn" disabled={disabled || !!busy} onClick={run('email')} title="Send the PDF by email">
        <Icon name="Mail" size={16} />{busy === 'email' ? 'Making…' : 'Email'}
      </button>
    </div>
  );
}

/** The working pages' name for the same buttons. */
export const PrintButtons = ExportButtons;

const fileName = (title: string) => title.replace(/[\\/:*?"<>|]/g, '-').trim() || 'Report';

/** "1,234.50" becomes money and "-12" a number; dates, codes and "1,200.00 Dr" stay text. */
const asCell = (text: string): XlsxCell => {
  if (!/^-?\d{1,3}(,\d{3})*(\.\d+)?$|^-?\d+(\.\d+)?$/.test(text) || /^-?0\d/.test(text)) return text;
  const n = Number(text.replace(/,/g, ''));
  return /[.,]/.test(text) ? { money: n } : n; // "1,500.00" is money; "1101" a plain number
};

/** The sheet: the heading lines (bold), then the report's rows, or every table on paper (header and total rows bold). */
export function excelSheet(root: HTMLElement, title: string, rows?: () => XlsxCell[][]) {
  const keep = onPaper(root);
  const out: XlsxCell[][] = [];
  const bold: number[] = [];
  const head = root.querySelector('.print-head');
  for (const line of [...(head?.children ?? [])]) { bold.push(out.length); out.push([line.textContent?.trim() ?? '']); }
  if (out.length) out.push([]);
  if (rows) {
    // Report rows carry money as text ("1500.00"): make every number-looking cell a number.
    const r = rows().map((row) => row.map((c) => (typeof c === 'string' ? asCell(c.trim()) : c)));
    if (r.length) bold.push(out.length);
    out.push(...r);
  } else {
    const tables = [...root.querySelectorAll('table')].filter(keep).filter((t) => t.tBodies[0]?.rows.length);
    tables.forEach((t, i) => {
      if (i) out.push([]);
      const add = (list: Iterable<HTMLTableRowElement>, isBold: boolean) => {
        for (const tr of list) {
          if (isBold) bold.push(out.length);
          const cells: XlsxCell[] = [];
          for (const td of tr.cells) { cells.push(asCell(cellText(td))); for (let k = 1; k < td.colSpan; k++) cells.push(''); }
          out.push(cells);
        }
      };
      add(t.tHead?.rows ?? [], true);
      add(t.tBodies[0]!.rows, false);
      add(t.tFoot?.rows ?? [], true);
    });
  }
  return { name: title, rows: out, bold };
}

/** Cell text; a cell with stacked lines (cell-main / cell-sub) keeps them on separate lines. */
const cellText = (el: Element) => {
  const blocks = [...el.children].filter((c) => c.tagName === 'DIV');
  return (blocks.length ? blocks.map((b) => b.textContent?.trim() ?? '') : [el.textContent?.trim() ?? '']).filter(Boolean).join('\n');
};
const rowsOf = (rows: Iterable<HTMLTableRowElement>) => [...rows].map((tr) => [...tr.cells].map((td) => ({
  content: cellText(td), colSpan: td.colSpan,
  styles: { halign: (td.classList.contains('num') || td.classList.contains('right') ? 'right' : 'left') as 'right' | 'left' },
})));
/** Inside the page, not hidden from paper (print-only parts count: they are made for paper). */
const onPaper = (root: HTMLElement) => (el: Element) => !el.closest('.no-print') && root.contains(el);

/**
 * Builds a PDF from what the page would print: the PrintHead lines, every table on paper, notes and signature lines.
 * The file name is the page title PrintHead sets (e.g. "Wage register - Site 1 - … .pdf").
 */
export async function buildPagePdf(root: HTMLElement, title = document.title || 'Report') {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const keep = onPaper(root);
  const tables = [...root.querySelectorAll('table')].filter(keep).filter((t) => t.tBodies[0]?.rows.length);
  const widest = Math.max(0, ...tables.map((t) => t.tHead?.rows[0]?.cells.length ?? 0));
  const doc = new jsPDF({ orientation: widest > 7 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const left = 36;
  let y = 40;
  const head = root.querySelector('.print-head');
  [...(head?.children ?? [])].forEach((line, i) => {
    doc.setFont('helvetica', i === 1 ? 'bold' : 'normal');
    doc.setFontSize(i === 0 ? 14 : i === 1 ? 11 : 8.5);
    const text = doc.splitTextToSize(line.textContent?.trim() ?? '', doc.internal.pageSize.getWidth() - left * 2) as string[];
    doc.text(text, left, y);
    y += text.length * (i === 0 ? 16 : 13);
  });
  doc.setLineWidth(1); doc.line(left, y - 6, doc.internal.pageSize.getWidth() - left, y - 6);
  y += 6;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  for (const p of [...root.querySelectorAll('.print-only > p')].filter(keep)) { doc.text(p.textContent?.trim() ?? '', left, y + 4); y += 16; }
  for (const t of tables) {
    autoTable(doc, {
      startY: y, margin: { left, right: left }, theme: 'grid',
      head: rowsOf(t.tHead?.rows ?? []), body: rowsOf(t.tBodies[0]!.rows), foot: rowsOf(t.tFoot?.rows ?? []),
      styles: { fontSize: 8.5, cellPadding: 3, textColor: 20, lineColor: 180, lineWidth: 0.5 },
      headStyles: { fillColor: 235, textColor: 20, fontStyle: 'bold' },
      footStyles: { fillColor: 245, textColor: 20, fontStyle: 'bold' },
      showFoot: 'lastPage',
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  }
  const signs = [...root.querySelectorAll('.print-signs > div')].filter(keep);
  if (signs.length) {
    const width = doc.internal.pageSize.getWidth() - left * 2;
    if (y + 60 > doc.internal.pageSize.getHeight() - 30) { doc.addPage(); y = 40; }
    y += 40;
    const gap = 30, w = (width - gap * (signs.length - 1)) / signs.length;
    signs.forEach((s, i) => {
      const x = left + i * (w + gap);
      doc.line(x, y, x + w, y);
      doc.text(s.textContent?.trim() ?? '', x + w / 2, y + 12, { align: 'center' });
    });
  }
  const pages = doc.getNumberOfPages();
  const footer = currentBrand().printFooter;
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i); doc.setFontSize(8);
    if (footer) doc.text(footer, doc.internal.pageSize.getWidth() / 2, doc.internal.pageSize.getHeight() - 16, { align: 'center' });
    doc.text(`Page ${i} of ${pages}`, doc.internal.pageSize.getWidth() - left, doc.internal.pageSize.getHeight() - 16, { align: 'right' });
  }
  const file = `${fileName(title)}.pdf`;
  return { blob: doc.output('blob') as Blob, file };
}

/** Downloads the page as a PDF file. */
export async function makePagePdf(root: HTMLElement) {
  const { blob, file } = await buildPagePdf(root);
  saveBlob(blob, file);
}

/** Shown only on paper: company, what this is and its details (dates, site, account …), and when it was printed. */
export function PrintHead({ title, details }: { title: string; details: (string | null | undefined | false)[] }) {
  const { me } = useAuth();
  const fmt = useFormat();
  // The page title becomes the suggested PDF file name.
  useEffect(() => {
    const before = document.title;
    document.title = [title, ...details.filter(Boolean)].join(' - ').replace(/[\\/:*?"<>|]/g, '-');
    return () => { document.title = before; };
  }, [title, details.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="report-print-head print-head">
      <div className="cell-main">{me?.company?.name}</div>
      <div><strong>{title}</strong>{details.filter(Boolean).map((d) => ` · ${d}`).join('')}</div>
      <div className="print-stamp">Printed {fmt.date(fmt.today())} by {me?.user.name}</div>
    </div>
  );
}

/** Content that appears only on paper (e.g. a clean table instead of an entry grid). */
export const PrintOnly = ({ children }: { children: ReactNode }) => <div className="print-only">{children}</div>;
