import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Icon } from './Icon';
import { useFormat } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { currentBrand } from '@/lib/brand';
import { saveBlob, sendFile } from '@/lib/share';
import { toast } from '@/lib/toast';
import { useWords } from '@/lib/language';
import { UI_WORDS } from '@/lib/words';
import { makeXlsx, type XlsxCell } from '@/lib/xlsx';
import { demoShown } from '@/lib/demo';

/**
 * Print · PDF · Excel · Email, the same four buttons on every list, report and printable working page (attendance register,
 * salary sheet). On a list: root <div className="report-page">, <ListHeader tools={<ExportButtons rows={…} />}>, then <PrintHead>. They work on what the page would print: the PrintHead
 * heading and every table on paper (the part inside .report-page that is not .no-print).
 * - Print: the browser's print window (Ctrl+P does the same).
 * - PDF: downloads a PDF file (makePagePdf), no print window.
 * - Excel: downloads an .xlsx file; `rows` gives the rows (a report's own columns), else the tables on the page.
 * - Email: makes the PDF and opens the share window (Mail, Outlook, WhatsApp …) with it attached; where the browser
 *   cannot, the PDF is saved and a new email opens for it to be attached.
 * `prepare` runs first, for a list shown page by page: it loads and shows every row, so nothing is missing on paper.
 */
export function ExportButtons({ disabled, rows, name, prepare }: { disabled?: boolean; rows?: () => XlsxCell[][]; name?: string; prepare?: () => Promise<void> }) {
  const [busy, setBusy] = useState<'' | 'print' | 'pdf' | 'excel' | 'email'>('');
  const w = useWords(UI_WORDS);
  const latestRows = useRef(rows); // after `prepare` the page has drawn again, with more rows
  latestRows.current = rows;
  const run = (what: 'print' | 'pdf' | 'excel' | 'email') => async (e: MouseEvent<HTMLButtonElement>) => {
    const root = e.currentTarget.closest<HTMLElement>('.report-page');
    if (!root) return;
    setBusy(what);
    try {
      // The PDF maker first: no waiting between `prepare` and reading the page, or the list could go back to one page.
      if (what === 'pdf' || what === 'email') await Promise.all([import('jspdf'), import('jspdf-autotable')]);
      if (prepare) try { await prepare(); } catch (err) { toast((err as Error).message, { tone: 'danger' }); return; }
      const title = name || document.title || 'Report';
      if (what === 'print') window.print();
      else if (what === 'excel') {
        saveBlob(makeXlsx(excelSheet(root, title, latestRows.current)), `${fileName(title)}.xlsx`);
      } else {
        const { blob, file } = await buildPagePdf(root, title);
        if (what === 'pdf') saveBlob(blob, file);
        else {
          const how = await sendFile(blob, file, title);
          if (how === 'mail') toast(`${file} is in your Downloads folder. Attach it to the new email.`);
        }
      }
    } catch (err) {
      if (err instanceof NeedsPrintWindow) {
        toast('This page has Urdu or other special letters. In the print window, pick “Save as PDF”.');
        window.print();
      } else toast(what === 'excel' ? 'The Excel file could not be made.' : 'The PDF could not be made. Try Print and pick “Save as PDF”.', { tone: 'danger' });
    } finally { setBusy(''); }
  };
  return (
    <div className="btn-group no-print" role="group" aria-label={w.exportGroup}>
      <button type="button" className="btn" disabled={disabled || !!busy} onClick={run('print')} title={w.printTip}>
        <Icon name="Printer" size={16} />{w.print}
      </button>
      <button type="button" className="btn" disabled={disabled || !!busy} onClick={run('pdf')} title={w.pdfTip}>
        <Icon name="FileDown" size={16} />{busy === 'pdf' ? w.making : 'PDF'}
      </button>
      <button type="button" className="btn" disabled={disabled || !!busy} onClick={run('excel')} title={w.excelTip}>
        <Icon name="Sheet" size={16} />{busy === 'excel' ? w.making : 'Excel'}
      </button>
      <button type="button" className="btn" disabled={disabled || !!busy} onClick={run('email')} title={w.emailTip}>
        <Icon name="Mail" size={16} />{busy === 'email' ? w.making : w.email}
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
          for (const td of cellsOf(tr)) { cells.push(asCell(cellText(td))); for (let k = 1; k < td.colSpan; k++) cells.push(''); }
          out.push(cells);
        }
      };
      add(t.tHead?.rows ?? [], true);
      add(t.tBodies[0]!.rows, false);
      add(t.tFoot?.rows ?? [], true);
    });
  }
  // The long heading lines must not decide how wide the first column is.
  const first = out.slice(head ? head.children.length + 1 : 0).map((r) => (typeof r[0] === 'string' ? Math.max(...r[0].split('\n').map((l) => l.length)) : 12));
  return { name: title, rows: out, bold, widths: [Math.min(60, Math.max(12, ...first) + 2)] };
}

/** The cells that go on paper (a column of buttons does not). */
const cellsOf = (tr: HTMLTableRowElement) => [...tr.cells].filter((td) => !td.classList.contains('no-print'));
/** Text without screen-only parts, such as a button in a cell. */
const textOf = (el: Element) => {
  if (!el.querySelector('.no-print')) return el.textContent?.trim() ?? '';
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll('.no-print').forEach((x) => x.remove());
  return copy.textContent?.trim() ?? '';
};
/** Cell text; a cell with stacked lines (cell-main / cell-sub) keeps them on separate lines. */
const cellText = (el: Element) => {
  const blocks = [...el.children].filter((c) => c.tagName === 'DIV');
  return (blocks.length ? blocks.map(textOf) : [textOf(el)]).filter(Boolean).join('\n');
};
const rowsOf = (rows: Iterable<HTMLTableRowElement>) => [...rows].map((tr) => cellsOf(tr).map((td) => ({
  content: cellText(td), colSpan: td.colSpan,
  styles: { ...(tr.classList.contains('group-row') ? { fontStyle: 'bold' as const, fillColor: 245 } : {}), halign: (td.classList.contains('num') || td.classList.contains('right') ? 'right' : 'left') as 'right' | 'left' },
})));
/** Inside the page, not hidden from paper (print-only parts count: they are made for paper). */
const onPaper = (root: HTMLElement) => (el: Element) => !el.closest('.no-print') && root.contains(el);

/** The PDF's built-in letters cover English and western European text only; Urdu needs the browser's own print window. */
class NeedsPrintWindow extends Error {}
const PDF_CAN_WRITE = /^[\u0000-\u00ff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/;

/**
 * Builds a PDF from what the page would print: the PrintHead lines, every table on paper, notes and signature lines.
 * The file name is the page title PrintHead sets (e.g. "Wage register - Site 1 - … .pdf").
 */
export async function buildPagePdf(root: HTMLElement, title = document.title || 'Report') {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const keep = onPaper(root);
  const tables = [...root.querySelectorAll('table')].filter(keep).filter((t) => t.tBodies[0]?.rows.length);
  const head = root.querySelector('.print-head');
  if (![head, ...tables].every((el) => PDF_CAN_WRITE.test(el?.textContent ?? ''))) throw new NeedsPrintWindow();
  const widest = Math.max(0, ...tables.map((t) => t.tHead?.rows[0]?.cells.length ?? 0)), dense = widest > 20; // a month, one column per day
  const doc = new jsPDF({ orientation: widest > 7 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const left = dense ? 18 : 36;
  let y = 40;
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
      styles: { fontSize: dense ? 6 : 8.5, cellPadding: dense ? 1.5 : 3, textColor: 20, lineColor: 180, lineWidth: 0.5 },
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
      <div className="cell-main">{me?.company?.name ?? currentBrand().name}{demoShown(me) ? ' (demo company: made-up people)' : ''}</div>
      <div><strong>{title}</strong>{details.filter(Boolean).map((d) => ` · ${d}`).join('')}</div>
      <div className="print-stamp">Printed {fmt.date(fmt.today())} by {me?.user.name}</div>
    </div>
  );
}

/** Content that appears only on paper (e.g. a clean table instead of an entry grid). */
export const PrintOnly = ({ children }: { children: ReactNode }) => <div className="print-only">{children}</div>;
