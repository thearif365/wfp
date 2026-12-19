import type { SheetCell } from '@wfp/shared';

/**
 * A small Excel (.xlsx) reader: the cells of the first visible sheet, as text and numbers. No library: an .xlsx file is a zip of XML
 * files, which the browser can unpack (DecompressionStream) and read (DOMParser) itself. Formulas are never run; their last result is read.
 */
export interface ReadSheet { name: string; cells: SheetCell[][]; from1904: boolean }
export const XLSX_MAX_MB = 5;
const UNPACKED_MAX = 60 * 1024 * 1024; // a tiny file can unpack to something huge
const ROWS_MAX = 5000, COLS_MAX = 200;
const NOT_EXCEL = 'This is not an Excel file (.xlsx). Open it in Excel and save it as "Excel Workbook (.xlsx)".';
const TOO_BIG = 'The file is too big. Keep only the sheet with the people in it.';

async function inflate(data: Uint8Array, room: number): Promise<Uint8Array> {
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  void writer.write(data as Uint8Array<ArrayBuffer>).catch(() => undefined);
  void writer.close().catch(() => undefined);
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = stream.readable.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > room) { void reader.cancel().catch(() => undefined); throw new Error(TOO_BIG); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** The files inside the zip, unpacked when asked for. */
function unzip(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = b.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error(NOT_EXCEL);
  const entries = new Map<string, { method: number; size: number; at: number }>();
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0 && v.getUint32(at, true) === 0x02014b50; n--) {
    const nameSize = v.getUint16(at + 28, true);
    const name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + nameSize));
    entries.set(name.toLowerCase(), { method: v.getUint16(at + 10, true), size: v.getUint32(at + 20, true), at: v.getUint32(at + 42, true) });
    at += 46 + nameSize + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  let room = UNPACKED_MAX;
  return async (path: string): Promise<Document | null> => {
    const e = entries.get(path.toLowerCase());
    if (!e) return null;
    const start = e.at + 30 + v.getUint16(e.at + 26, true) + v.getUint16(e.at + 28, true);
    const raw = b.subarray(start, start + e.size);
    if (e.method !== 0 && e.method !== 8) throw new Error(NOT_EXCEL);
    const data = e.method === 0 ? raw : await inflate(raw, room);
    room -= data.length;
    if (room < 0) throw new Error(TOO_BIG);
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(data), 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error(NOT_EXCEL);
    return doc;
  };
}

const all = (n: Document | Element, tag: string) => Array.from(n.getElementsByTagNameNS('*', tag));
/** Text of a cell or shared string: all its pieces, without the reading aids of Asian languages. */
const textOf = (n: Element) => all(n, 't').filter((t) => t.parentElement?.localName !== 'rPh').map((t) => t.textContent ?? '').join('');
/** "AB12" → [11, 27]. */
function place(ref: string): [number, number] | null {
  const m = /^([A-Z]{1,3})(\d+)$/.exec(ref);
  return m && [Number(m[2]) - 1, [...m[1]!].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1];
}

async function read(b: Uint8Array): Promise<ReadSheet> {
  const open = unzip(b);
  const book = await open('xl/workbook.xml'), rels = await open('xl/_rels/workbook.xml.rels');
  if (!book || !rels) throw new Error(NOT_EXCEL);
  const sheet = all(book, 'sheet').find((s) => !/hidden/i.test(s.getAttribute('state') ?? ''));
  const id = sheet && Array.from(sheet.attributes).find((a) => a.localName === 'id' && a.prefix)?.value;
  const target = all(rels, 'Relationship').find((r) => r.getAttribute('Id') === id)?.getAttribute('Target');
  const page = target && await open(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  if (!sheet || !page) throw new Error(NOT_EXCEL);
  const strings = await open('xl/sharedStrings.xml');
  const shared = strings ? all(strings, 'si').map(textOf) : [];

  const cells: SheetCell[][] = [];
  let next = 0;
  for (const row of all(page, 'row')) {
    const r = Number(row.getAttribute('r') ?? next + 1) - 1;
    next = r + 1;
    if (r >= ROWS_MAX) { if (row.getElementsByTagNameNS('*', 'v').length) throw new Error(TOO_BIG); continue; }
    let c = -1;
    for (const cell of all(row, 'c')) {
      c = place(cell.getAttribute('r') ?? '')?.[1] ?? c + 1;
      if (c >= COLS_MAX) continue;
      const type = cell.getAttribute('t') ?? 'n', value = all(cell, 'v')[0]?.textContent ?? '';
      const v: SheetCell = type === 's' ? shared[Number(value)] : type === 'inlineStr' ? textOf(cell) : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE')
        : type === 'n' && value !== '' && Number.isFinite(Number(value)) ? Number(value) : type === 'd' ? value.slice(0, 10) : value;
      if (v !== undefined && v !== '') (cells[r] ??= [])[c] = v;
    }
  }
  const flag = all(book, 'workbookPr')[0]?.getAttribute('date1904');
  return { name: sheet.getAttribute('name') ?? '', cells: Array.from(cells, (x) => x ?? []), from1904: flag === '1' || flag === 'true' };
}

export async function readXlsx(file: Pick<Blob, 'size' | 'arrayBuffer'>): Promise<ReadSheet> {
  if (file.size > XLSX_MAX_MB * 1024 * 1024) throw new Error(TOO_BIG);
  const bytes = new Uint8Array(await file.arrayBuffer());
  try { return await read(bytes); } catch (e) {
    if (e instanceof Error && (e.message === TOO_BIG || e.message === NOT_EXCEL)) throw e;
    throw new Error(NOT_EXCEL); // cut short or damaged
  }
}
