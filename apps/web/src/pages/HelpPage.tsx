import { useMemo, useState } from 'react';
import manual from '../../../../docs/user-manual.md?raw';
import { PageHeader } from '@/components/ui';
import { SupportLine } from '@/components/BrandMark';
import { productName } from '@/lib/brand';
import { headings, Markdown, slug } from '@/lib/markdown';

/** The manual without its own top title (the page header shows it). */
export const manualBody = (md: string) => md.replace(/^\s*#\s+[^\n]*\n/, '');

/** Split into sections at each "## " heading, so "Find" can show only the parts that mention a word. */
export function sections(md: string) {
  const parts = md.split(/\n(?=## )/);
  return parts.map((text) => ({ text, title: (/^## (.*)$/m.exec(text)?.[1] ?? '').replace(/[`*]/g, '') }));
}

const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });

/**
 * Help → User manual, for everyone: the manual (docs/user-manual.md) built into the app, with a contents list
 * (a "Go to a section" box on phones), a find box that lists the matching sections, and Print
 * (choose "Save as PDF" in the print window for a PDF).
 */
export function HelpPage() {
  const body = useMemo(() => manualBody(manual), []);
  const [find, setFind] = useState('');
  const word = find.trim().toLowerCase();
  const found = useMemo(() => (word ? sections(body).filter((s) => s.title && s.text.toLowerCase().includes(word)) : []), [body, word]);
  const shown = word ? found.map((s) => s.text).join('\n\n') : body;
  const toc = useMemo(() => headings(body).filter((h) => h.level === 2), [body]);
  const links = word ? found.map((s) => ({ id: slug(s.title), text: s.title })) : toc;

  return (
    <div className="help-page">
      <PageHeader title="User manual" subtitle={`How to use ${productName()}. Print it, or pick "Save as PDF" in the print window.`}
        actions={<button type="button" className="btn no-print" onClick={() => window.print()}>Print or save as PDF</button>} />
      <SupportLine className="muted no-print" />
      <div className="help-layout">
        <nav className="help-toc no-print" aria-label="Contents">
          <input type="search" placeholder="Find in the manual" aria-label="Find in the manual" value={find}
            onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setFind(''); }} />
          {word && <span className="muted help-found">{found.length ? `Found in ${found.length} ${found.length === 1 ? 'part' : 'parts'}:` : 'Nothing found. Try another word.'}</span>}
          <select className="help-jump" aria-label="Go to a section" value="" onChange={(e) => e.target.value && jump(e.target.value)}>
            <option value="">Go to a section…</option>
            {links.map((h) => <option key={h.id} value={h.id}>{h.text}</option>)}
          </select>
          {links.map((h) => <a key={h.id} href={`#${h.id}`} onClick={(e) => { e.preventDefault(); jump(h.id); }}>{h.text}</a>)}
        </nav>
        <article className="help-doc">
          <Markdown source={shown} />
        </article>
      </div>
    </div>
  );
}
