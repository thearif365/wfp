import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { can, hasRight, type Me } from '@wfp/shared';
import manual from '../../../../docs/user-manual.md?raw';
import keeperEn from '../../../../docs/guide-timekeeper.md?raw';
import keeperUr from '../../../../docs/guide-timekeeper-ur.md?raw';
import hrGuide from '../../../../docs/guide-hr.md?raw';
import goLive from '../../../../docs/go-live-checklist.md?raw';
import { PageHeader, Segmented } from '@/components/ui';
import { SupportLine } from '@/components/BrandMark';
import { productName } from '@/lib/brand';
import { useAuth } from '@/lib/auth';
import { useLanguage, useUrduAllowed, type Language } from '@/lib/language';
import { headings, Markdown, slug } from '@/lib/markdown';

/** The manual without its own top title (the page header shows it). */
export const manualBody = (md: string) => md.replace(/^\s*#\s+[^\n]*\n/, '');

/** Split into sections at each "## " heading, so "Find" can show only the parts that mention a word. */
export function sections(md: string) {
  const parts = md.split(/\n(?=## )/);
  return parts.map((text) => ({ text, title: (/^## (.*)$/m.exec(text)?.[1] ?? '').replace(/[`*]/g, '') }));
}

export type Guide = 'manual' | 'timekeeper' | 'hr' | 'golive';
const TITLES: Record<Guide, string> = { manual: 'User manual', timekeeper: 'Timekeeper guide', hr: 'HR guide', golive: 'Go-live checklist' };
const SUBTITLES: Record<Guide, string> = {
  manual: `How to use ${productName()}, page by page.`,
  timekeeper: 'One page for the site: attendance every day, without signal, corrections and medical leave. In English and Urdu.',
  hr: 'What HR does every morning, for each pay period and at month end.',
  golive: 'From an installed program to the first real payroll. Tick each line; print it to keep the ticks.',
};
/** The header of the timekeeper guide when it is read in Urdu. */
const UR = { title: 'ٹائم کیپر کے لیے ہدایات', subtitle: 'سائٹ کے لیے ایک صفحہ: ہر روز کی حاضری، سگنل کے بغیر، درستگی اور بیماری کی چھٹی۔', print: 'پرنٹ کریں یا PDF بنائیں' };

/**
 * Which guides someone sees, and which opens first. Everyone has the manual and the timekeeper guide; the HR guide is for
 * the office (anyone beyond a plain user, or who approves attendance or sees payroll); the go-live checklist for whoever sets up the company.
 * A timekeeper (enters attendance, does not approve it) starts on their own guide.
 */
export function guidesFor(me: Me | null | undefined): { list: Guide[]; first: Guide } {
  if (!me) return { list: ['manual', 'timekeeper'], first: 'manual' };
  const office = me.role !== 'user' || hasRight(me, 'attendance.approve') || can(me, 'payroll');
  const owner = me.role === 'company_owner' || me.role === 'platform_owner';
  const list: Guide[] = ['manual', 'timekeeper', ...(office ? ['hr' as const] : []), ...(owner ? ['golive' as const] : [])];
  const keeper = me.role === 'user' && !hasRight(me, 'attendance.approve') && can(me, 'attendance', 'edit');
  return { list, first: keeper ? 'timekeeper' : 'manual' };
}

const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });

/**
 * Help, for everyone: the user manual (docs/user-manual.md) and the short guides next to it (docs/guide-*.md,
 * docs/go-live-checklist.md), built into the app. Pick one at the top (?guide=timekeeper opens it). Each has a contents
 * list (a "Go to a section" box on phones), a find box that lists the matching sections, and Print (choose "Save as PDF"
 * in the print window for a PDF). The timekeeper guide follows the language of this device, Urdu right to left.
 */
export function HelpPage() {
  const { me } = useAuth();
  const { list, first } = guidesFor(me);
  const [params, setParams] = useSearchParams();
  const asked = params.get('guide') as Guide | null;
  const guide: Guide = asked && list.includes(asked) ? asked : first;
  const pick = (g: Guide) => { setFind(''); setParams(g === first ? {} : { guide: g }, { replace: true }); };
  const [deviceLang] = useLanguage();
  const urdu = useUrduAllowed();
  const [keeperLang, setKeeperLang] = useState<Language>(deviceLang);
  const lang: Language = guide === 'timekeeper' && urdu ? keeperLang : 'en';
  const source = guide === 'manual' ? manual : guide === 'timekeeper' ? (lang === 'ur' ? keeperUr : keeperEn) : guide === 'hr' ? hrGuide : goLive;
  const ur = lang === 'ur';

  const body = useMemo(() => manualBody(source), [source]);
  const [find, setFind] = useState('');
  const word = find.trim().toLowerCase();
  const found = useMemo(() => (word ? sections(body).filter((s) => s.title && s.text.toLowerCase().includes(word)) : []), [body, word]);
  const shown = word ? found.map((s) => s.text).join('\n\n') : body;
  const toc = useMemo(() => headings(body).filter((h) => h.level === 2), [body]);
  const links = word ? found.map((s) => ({ id: slug(s.title), text: s.title })) : toc;
  const where = guide === 'manual' ? 'the manual' : 'this guide';

  return (
    <div className="help-page">
      <div lang={lang} dir={ur ? 'rtl' : undefined}>
        <PageHeader title={ur ? UR.title : TITLES[guide]} subtitle={ur ? UR.subtitle : SUBTITLES[guide]}
          actions={<button type="button" className="btn no-print" onClick={() => window.print()}>{ur ? UR.print : 'Print or save as PDF'}</button>} />
      </div>
      <SupportLine className="muted no-print" />
      {list.length > 1 && (
        <div className="tab-row no-print">
          <div className="person-tabs"><Segmented<Guide> label="Guide" value={guide} onChange={pick} options={list.map((g) => ({ value: g, label: TITLES[g] }))} /></div>
          {guide === 'timekeeper' && urdu && <div className="tools"><Segmented<Language> label="Language" value={keeperLang} onChange={(l) => { setFind(''); setKeeperLang(l); }}
            options={[{ value: 'en', label: 'English' }, { value: 'ur', label: 'اردو' }]} /></div>}
        </div>
      )}
      <div className="help-layout">
        <nav className="help-toc no-print" aria-label="Contents">
          <input type="search" placeholder={`Find in ${where}`} aria-label={`Find in ${where}`} value={find} dir="auto"
            onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setFind(''); }} />
          {word && <span className="muted help-found">{found.length ? `Found in ${found.length} ${found.length === 1 ? 'part' : 'parts'}:` : 'Nothing found. Try another word.'}</span>}
          <select className="help-jump" aria-label="Go to a section" value="" onChange={(e) => e.target.value && jump(e.target.value)}>
            <option value="">Go to a section…</option>
            {links.map((h) => <option key={h.id} value={h.id}>{h.text}</option>)}
          </select>
          {links.map((h) => <a key={h.id} href={`#${h.id}`} lang={lang} dir={ur ? 'rtl' : undefined} onClick={(e) => { e.preventDefault(); jump(h.id); }}>{h.text}</a>)}
        </nav>
        <article className={`help-doc${guide === 'golive' ? ' checklist' : ''}`} lang={lang} dir={ur ? 'rtl' : undefined}>
          <Markdown source={shown} />
        </article>
      </div>
    </div>
  );
}
