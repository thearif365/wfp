import { readPeopleSheet } from '@wfp/shared';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { xlsxBytes, zipStore } from './xlsx';
import { readXlsx } from './xlsx-read';

const file = (b: Uint8Array) => ({ size: b.length, arrayBuffer: async () => Uint8Array.from(b).buffer });
const enc = new TextEncoder();

/** A zip the way Excel writes it: compressed. */
function zipPacked(entries: [string, string][]) {
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let at = 0;
  for (const [path, text] of entries) {
    const name = enc.encode(path), raw = enc.encode(text), data = new Uint8Array(deflateRawSync(raw));
    const l = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    l.setUint32(0, 0x04034b50, true); l.setUint16(8, 8, true); l.setUint32(18, data.length, true); l.setUint32(22, raw.length, true); l.setUint16(26, name.length, true);
    c.setUint32(0, 0x02014b50, true); c.setUint16(10, 8, true); c.setUint32(20, data.length, true); c.setUint32(24, raw.length, true); c.setUint16(28, name.length, true); c.setUint32(42, at, true);
    parts.push(new Uint8Array(l.buffer), name, data); central.push(new Uint8Array(c.buffer), name);
    at += 30 + name.length + data.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(10, entries.length, true); end.setUint32(16, at, true);
  return Uint8Array.from([...parts, ...central, new Uint8Array(end.buffer)].flatMap((p) => [...p]));
}
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const excelLike = (sheet: string, strings: string, book = '') => zipPacked([
  ['xl/workbook.xml', `<workbook xmlns="${M}" xmlns:r="${R}">${book}<sheets><sheet name="Old" sheetId="1" state="hidden" r:id="rId1"/><sheet name="People" sheetId="2" r:id="rId2"/></sheets></workbook>`],
  ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>`],
  ['xl/sharedStrings.xml', `<sst xmlns="${M}">${strings}</sst>`],
  ['xl/worksheets/sheet1.xml', `<worksheet xmlns="${M}"><sheetData/></worksheet>`],
  ['xl/worksheets/sheet2.xml', `<worksheet xmlns="${M}"><sheetData>${sheet}</sheetData></worksheet>`],
]);

describe('reading an Excel file', () => {
  it('reads back what our own writer makes, only the first sheet, keeping empty rows in place', async () => {
    const x = await readXlsx(file(xlsxBytes({ name: 'Labor', rows: [['Full name', 'CNIC'], [], ['=Aslam <b>', '35202-1234567-1'], [null, { money: 1500.5 }]], textColumns: [0, 1] }, { name: 'Choices', rows: [['x']] })));
    expect(x).toEqual({ name: 'Labor', from1904: false, cells: [['Full name', 'CNIC'], [], ['=Aslam <b>', '35202-1234567-1'], [undefined, 1500.5]] });
  });

  it('reads a compressed file from Excel: shared text in pieces, gaps, formulas, dates, the first sheet that is not hidden', async () => {
    const x = await readXlsx(file(excelLike(
      '<row r="2"><c r="B2" t="s"><v>0</v></c><c r="C2" t="s"><v>1</v></c><c r="D2" t="s"><v>2</v></c></row><row r="4"><c r="B4" t="s"><v>3</v></c><c r="C4" s="3"><v>46204</v></c><c r="D4"><f>750*2</f><v>1500</v></c></row><row r="5"><c r="D5" t="e"><v>#REF!</v></c></row>',
      '<si><t>Name</t></si><si><t>Joined</t></si><si><t>Daily wage</t></si><si><r><t>Made-up </t></r><r><t>Aslam</t></r><rPh><t>zzz</t></rPh></si>')));
    expect(x.name).toBe('People');
    expect(readPeopleSheet(x.cells, 'labor', x.from1904).rows).toEqual([{ row: 4, name: 'Made-up Aslam', joiningDate: '2026-07-01', pay: '1500' }, { row: 5, pay: '#REF!' }]);
  });

  it('knows the old Mac calendar', async () => {
    expect((await readXlsx(file(excelLike('', '', '<workbookPr date1904="1"/>')))).from1904).toBe(true);
  });

  it('says so in plain words when it is something else, cut short, or too big', async () => {
    await expect(readXlsx(file(enc.encode('Name,CNIC\nAslam,1')))).rejects.toThrow('not an Excel file');
    await expect(readXlsx(file(zipStore([['a.txt', 'hello']])))).rejects.toThrow('not an Excel file');
    const whole = excelLike('<row r="1"><c r="A1"><v>1</v></c></row>', '');
    whole.fill(7, 40, 200);
    await expect(readXlsx(file(whole))).rejects.toThrow('not an Excel file');
    await expect(readXlsx(file(new Uint8Array(5 * 1024 * 1024 + 1)))).rejects.toThrow('too big');
    await expect(readXlsx(file(zipPacked([['xl/workbook.xml', ' '.repeat(61 * 1024 * 1024)], ['xl/_rels/workbook.xml.rels', '<a/>']])))).rejects.toThrow('too big');
  }, 20_000); // unpacks 61 MB: slow on a busy computer
});
