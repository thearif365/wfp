import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '@wfp/shared';

const me = { role: 'company_owner', settings: {}, user: { name: 'Clerk One' }, company: { id: 'c', code: 'C', name: 'Green Valley' } } as unknown as Me;
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ me }) }));

// A stand-in PDF: records the text, tables and file name.
const made = vi.hoisted(() => ({ texts: [] as unknown[], tables: [] as { body: { content: string }[][]; foot: { content: string; styles: { halign: string } }[][] }[], saved: '' }));
vi.mock('jspdf', () => ({
  jsPDF: class {
    internal = { pageSize: { getWidth: () => 595, getHeight: () => 842 } };
    lastAutoTable = { finalY: 100 };
    setFont() {} setFontSize() {} setLineWidth() {} line() {} addPage() {} setPage() {}
    getNumberOfPages() { return 1; }
    splitTextToSize(t: string) { return [t]; }
    text(t: unknown) { made.texts.push(t); }
    output() { return new Blob(['pdf'], { type: 'application/pdf' }); }
  },
}));
// Files saved or sent: name and kind.
const files = vi.hoisted(() => ({ saved: [] as string[], sent: [] as string[] }));
vi.mock('@/lib/share', () => ({ saveBlob: (_b: Blob, name: string) => { files.saved.push(name); made.saved = name; }, sendFile: async (_b: Blob, name: string) => { files.sent.push(name); return 'shared'; } }));
vi.mock('jspdf-autotable', () => ({ default: (_doc: unknown, o: (typeof made.tables)[number]) => { made.tables.push(o); } }));

const { PrintButtons, PrintHead, PrintOnly, excelSheet } = await import('./PrintPage');

afterEach(cleanup);

describe('print a working page', () => {
  it('heading shows company, title, the details given and who printed; it names the PDF', () => {
    const before = document.title;
    const { container, unmount } = render(<PrintHead title="Ledger" details={['1001 Cash', null, false, 'All sites']} />);
    const text = container.textContent ?? '';
    expect(text).toContain('Green Valley');
    expect(text).toContain('Ledger · 1001 Cash · All sites');
    expect(text).toContain('by Clerk One');
    expect(document.title).toBe('Ledger - 1001 Cash - All sites');
    unmount();
    expect(document.title).toBe(before);
  });

  it('Print opens the browser print window', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    render(<div className="report-page"><PrintButtons /></div>);
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    await waitFor(() => expect(print).toHaveBeenCalledOnce());
  });

  it('a list shown page by page loads every row first; when that fails nothing is printed', async () => {
    const print = vi.spyOn(window, 'print').mockReset().mockImplementation(() => undefined);
    const prepare = vi.fn(async () => undefined);
    const { rerender } = render(<div className="report-page"><PrintButtons prepare={prepare} /></div>);
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    await waitFor(() => expect(print).toHaveBeenCalledOnce());
    expect(prepare).toHaveBeenCalledOnce();
    const tooMany = vi.fn(async () => { throw new Error('Pick shorter dates'); });
    rerender(<div className="report-page"><PrintButtons prepare={tooMany} /></div>);
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    await waitFor(() => expect(tooMany).toHaveBeenCalledOnce());
    expect(print).toHaveBeenCalledOnce();
  });

  it('a page with Urdu names opens the print window instead of making a wrong PDF', async () => {
    const print = vi.spyOn(window, 'print').mockReset().mockImplementation(() => undefined);
    made.saved = '';
    render(<div className="report-page"><PrintButtons /><PrintHead title="Labor" details={[]} /><table><tbody><tr><td>محمد علی</td></tr></tbody></table></div>);
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    await waitFor(() => expect(print).toHaveBeenCalledOnce());
    expect(made.saved).toBe('');
  });

  it('buttons inside a list stay off paper, as a whole column or inside a cell', () => {
    const { container } = render(
      <div className="report-page"><PrintHead title="Companies" details={[]} /><table>
        <thead><tr><th>Company</th><th className="no-print" /></tr></thead>
        <tbody><tr><td>No sites yet. <button className="no-print">Add</button></td><td className="no-print"><button>Reset</button></td></tr></tbody>
      </table></div>,
    );
    expect(excelSheet(container.querySelector('.report-page')!, 'x').rows.slice(-2)).toEqual([['Company'], ['No sites yet.']]);
  });

  it('PDF downloads a file with the heading and the tables on paper, not the screen-only grid', async () => {
    render(
      <div className="report-page">
        <div className="no-print"><PrintButtons /><table><tbody><tr><td>entry grid</td></tr></tbody></table></div>
        <PrintHead title="Daily attendance" details={['Site 1']} />
        <PrintOnly>
          <table>
            <thead><tr><th>Expense</th><th className="num">Amount</th></tr></thead>
            <tbody><tr><td><div>Feed</div><div>for shed 2</div></td><td className="num">1,500.00</td></tr></tbody>
            <tfoot><tr><td>Total</td><td className="num">1,500.00</td></tr></tfoot>
          </table>
          <div className="print-signs"><div>Prepared by</div><div>Checked by</div></div>
        </PrintOnly>
      </div>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    await waitFor(() => expect(made.saved).toBe('Daily attendance - Site 1.pdf'));
    expect(made.tables).toHaveLength(1);
    expect(made.tables[0]!.body[0]![0]!.content).toBe('Feed\nfor shed 2');
    expect(made.tables[0]!.foot[0]![1]).toMatchObject({ content: '1,500.00', styles: { halign: 'right' } });
    expect(made.texts.flat()).toEqual(expect.arrayContaining(['Green Valley', 'Prepared by', 'Checked by']));
  });
  it('Excel saves an .xlsx file of the heading and tables (numbers as numbers, header and total bold); Email sends the PDF', async () => {
    const { container } = render(
      <div className="report-page">
        <PrintButtons />
        <PrintHead title="Ledger" details={['1001 Cash']} />
        <table>
          <thead><tr><th>Date</th><th className="num">Amount</th></tr></thead>
          <tbody><tr><td>01/12/2026</td><td className="num">1,500.00</td></tr><tr><td>Phone</td><td>0300-1234567</td></tr></tbody>
          <tfoot><tr><td>Total</td><td className="num">1,500.00</td></tr></tfoot>
        </table>
      </div>,
    );
    const sheet = excelSheet(container.querySelector('.report-page')!, 'Ledger');
    expect(sheet.rows).toEqual([['Green Valley'], ['Ledger · 1001 Cash'], [expect.stringContaining('by Clerk One')], [], ['Date', 'Amount'], ['01/12/2026', { money: 1500 }], ['Phone', '0300-1234567'], ['Total', { money: 1500 }]]);
    expect(sheet.bold).toEqual([0, 1, 2, 4, 7]);
    fireEvent.click(screen.getByRole('button', { name: 'Excel' }));
    await waitFor(() => expect(files.saved).toContain('Ledger - 1001 Cash.xlsx'));
    fireEvent.click(screen.getByRole('button', { name: 'Email' }));
    await waitFor(() => expect(files.sent).toContain('Ledger - 1001 Cash.pdf'));
  });
});
