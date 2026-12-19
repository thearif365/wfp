import { describe, expect, it } from 'vitest';
import { xlsxBytes, zipStore } from './xlsx';

const text = (b: Uint8Array) => new TextDecoder().decode(b);

describe('Excel file', () => {
  it('is a zip with the workbook parts', () => {
    const b = xlsxBytes({ name: 'Ledger', rows: [['Date', 'Amount']] });
    expect(text(b.slice(0, 2))).toBe('PK');
    for (const part of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/styles.xml']) expect(text(b)).toContain(part);
  });

  it('numbers are numbers, text is escaped text (a formula never runs), bold rows use the bold style', () => {
    const s = text(xlsxBytes({ name: 'R', rows: [['Name', 'Amount', null], ['=SUM(A1)', 1500.5, { money: 20 }], ['<b>&', 3]], bold: [0] }));
    expect(s).toContain('<c r="C2" s="2"><v>20</v></c>');
    expect(s).toContain('<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">Name</t></is></c>');
    expect(s).toContain('<c r="B2" s="2"><v>1500.5</v></c>');
    expect(s).toContain('<t xml:space="preserve">=SUM(A1)</t>');
    expect(s).toContain('&lt;b&gt;&amp;');
    expect(s).toContain('<c r="B3"><v>3</v></c>');
  });

  it('the zip ends with its directory', () => {
    const z = zipStore([['a.txt', 'hello']]);
    const end = new DataView(z.buffer, z.length - 22);
    expect(end.getUint32(0, true)).toBe(0x06054b50);
    expect(end.getUint16(10, true)).toBe(1);
  });
});
