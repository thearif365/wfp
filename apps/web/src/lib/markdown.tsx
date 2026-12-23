import { Fragment, type ReactNode } from 'react';

/**
 * A small Markdown reader for the user manual (Help page). It builds React elements, never HTML strings,
 * so nothing in the text can run as code. Handles: # headings, paragraphs, - and 1. lists (nested by indent),
 * | tables |, **bold**, *italic*, `code`, [links](url) and "- [ ]" checklist items (a box to tick on screen or on paper; nothing is saved).
 */

export interface Heading { id: string; text: string; level: number }

/** A heading's id: lower case, words joined by dashes. Letters of any script stay, so Urdu headings get ids too. */
export const slug = (s: string) => s.toLowerCase().replace(/[`*]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

const INLINE = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;

export function inline(text: string): ReactNode[] {
  return text.split(INLINE).filter((p) => p !== '').map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**') && p.length > 4) return <strong key={i}>{inline(p.slice(2, -2))}</strong>;
    if (p.startsWith('`') && p.endsWith('`') && p.length > 2) return <code key={i}>{p.slice(1, -1)}</code>;
    if (p.startsWith('*') && p.endsWith('*') && p.length > 2) return <em key={i}>{inline(p.slice(1, -1))}</em>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(p);
    if (link) {
      const href = link[2];
      const safe = /^(https?:\/\/|\/|#)/.test(href);
      return safe ? <a key={i} href={href} {...(href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}>{link[1]}</a> : <Fragment key={i}>{link[1]}</Fragment>;
    }
    return <Fragment key={i}>{p}</Fragment>;
  });
}

type Block =
  | { t: 'h'; level: number; text: string; id: string }
  | { t: 'p'; text: string }
  | { t: 'list'; items: Item[]; ordered: boolean }
  | { t: 'table'; head: string[]; rows: string[][] };
interface Item { text: string; children: Item[]; ordered: boolean }

const LIST_RE = /^(\s*)([-*]|\d+\.)\s+(.*)$/;
const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

export function parse(md: string): Block[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: Block[] = [];
  const used = new Map<string, number>();
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      let id = slug(h[2]);
      const n = used.get(id) ?? 0;
      used.set(id, n + 1);
      if (n) id = `${id}-${n}`;
      out.push({ t: 'h', level: h[1].length, text: h[2].trim(), id });
      i += 1; continue;
    }
    if (line.trim().startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(cells(lines[i])); i += 1; }
      const body = rows.slice(1).filter((r) => !r.every((c) => /^:?-{2,}:?$/.test(c)));
      out.push({ t: 'table', head: rows[0], rows: body });
      continue;
    }
    if (LIST_RE.test(line)) {
      // Items with their indent; lines that are indented but not items continue the item above.
      const flat: { indent: number; text: string; ordered: boolean }[] = [];
      while (i < lines.length && lines[i].trim()) {
        const m = LIST_RE.exec(lines[i]);
        if (m) flat.push({ indent: m[1].length, text: m[3], ordered: /\d/.test(m[2]) });
        else if (/^\s+/.test(lines[i]) && flat.length) flat[flat.length - 1].text += ` ${lines[i].trim()}`;
        else break;
        i += 1;
      }
      const root: Item = { text: '', children: [], ordered: flat[0]?.ordered ?? false };
      const stack: { indent: number; item: Item }[] = [{ indent: -1, item: root }];
      for (const f of flat) {
        while (stack.length > 1 && f.indent <= stack[stack.length - 1].indent) stack.pop();
        const item: Item = { text: f.text, children: [], ordered: f.ordered };
        stack[stack.length - 1].item.children.push(item);
        stack.push({ indent: f.indent, item });
      }
      out.push({ t: 'list', items: root.children, ordered: root.ordered });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^#{1,6}\s/.test(lines[i]) && !LIST_RE.test(lines[i]) && !lines[i].trim().startsWith('|')) {
      para.push(lines[i].trim()); i += 1;
    }
    out.push({ t: 'p', text: para.join(' ') });
  }
  return out;
}

export const headings = (md: string): Heading[] =>
  parse(md).filter((b): b is Extract<Block, { t: 'h' }> => b.t === 'h').map((b) => ({ id: b.id, text: b.text.replace(/[`*]/g, ''), level: b.level }));

function List({ items, ordered }: { items: Item[]; ordered: boolean }) {
  const Tag = ordered ? 'ol' : 'ul';
  return <Tag>{items.map((it, k) => {
    const box = /^\[( |x)\]\s+(.*)$/i.exec(it.text);
    const text = box ? <label><input type="checkbox" defaultChecked={box[1] !== ' '} /> <span>{inline(box[2])}</span></label> : inline(it.text);
    return <li key={k} className={box ? 'check-item' : undefined}>{text}{it.children.length > 0 && <List items={it.children} ordered={it.children[0].ordered} />}</li>;
  })}</Tag>;
}

export function Markdown({ source }: { source: string }) {
  return (
    <>
      {parse(source).map((b, k) => {
        if (b.t === 'h') {
          const Tag = `h${Math.min(b.level, 4)}` as 'h1' | 'h2' | 'h3' | 'h4';
          return <Tag key={k} id={b.id}>{inline(b.text)}</Tag>;
        }
        if (b.t === 'p') return <p key={k}>{inline(b.text)}</p>;
        if (b.t === 'list') return <List key={k} items={b.items} ordered={b.ordered} />;
        return (
          <div key={k} className="table-wrap">
            <table className="grid">
              <thead><tr>{b.head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
              <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, x) => <td key={x}>{inline(c)}</td>)}</tr>)}</tbody>
            </table>
          </div>
        );
      })}
    </>
  );
}
