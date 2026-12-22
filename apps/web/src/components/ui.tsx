import { useIsFetching } from '@tanstack/react-query';
import { useEffect, useRef, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/lib/api';
import { askConfirm } from '@/lib/confirm';
import { toast } from '@/lib/toast';
import { useWords } from '@/lib/language';
import { UI_WORDS } from '@/lib/words';
import { Icon } from './Icon';

/*
 * Building blocks for every screen. LAYOUT RULES (keep future screens aligned):
 *  - Forms: <FormGrid cols={2|3}> with <Field> children. Fields line up in fixed columns; every control
 *    is the same height; labels sit on top, hints below (they never push a neighbour's control down).
 *  - Wide things (textareas, tables, choice lists) use <Field span="full"> or <FormSection>.
 *  - On/off values are <Toggle> inside a <Field>, so they line up with inputs.
 *  - Pages start with <PageHeader> (or <ListHeader> for lists, with `filters`: search and filters in one line above the table).
 *  - A box the server insists on gets `needed` (only a mark, never a check). Long forms: <FormDialog size="lg" parts> with <FormSection>s.
 *  - A record's own page: cards with className="panel". Under a list in pages: <Pager>. The look is in design.css.
 */

/** `badge` stands beside the title. `wideTitle`: the text gives way (wraps) before the buttons move to a line of their own. */
export function PageHeader({ title, subtitle, actions, badge, wideTitle }: { title: string; subtitle?: ReactNode; actions?: ReactNode; badge?: ReactNode; wideTitle?: boolean }) {
  return (
    <div className={`page-header${wideTitle ? ' wide-title' : ''}`}>
      <div>
        {badge ? <div className="title-row"><h1>{title}</h1>{badge}</div> : <h1>{title}</h1>}
        {subtitle && <p className="subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

/** A titled block inside a form or page. */
export function FormSection({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="form-section">
      <div className="form-section-head">
        <h3>{title}</h3>
        {description && <p className="muted small">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** Fixed columns so controls line up across rows. Collapses to one column on phones. */
export function FormGrid({ cols = 2, children }: { cols?: 1 | 2 | 3 | 4; children: ReactNode }) {
  return <div className="form-grid" style={{ ['--cols' as string]: cols }}>{children}</div>;
}

/** A labelled control. span: how many grid columns it takes ("full" = whole row). */
export function Field({ label, hint, error, span, needed, children }: { label: string; hint?: string; error?: string; span?: 2 | 3 | 'full'; needed?: boolean; children: ReactNode }) {
  const style = span ? { gridColumn: span === 'full' ? '1 / -1' : `span ${span}` } : undefined;
  return (
    <label className="field" style={style}>
      <span className={`field-label${needed ? ' needed' : ''}`}>{label}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

/** On/off switch. `text` sits next to the switch (same height as an input). `label`: its name for screen readers, when no field label names it. */
export function Toggle({ checked, onChange, text, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; text?: string; disabled?: boolean; label?: string }) {
  return (
    <span className={`toggle${disabled ? ' disabled' : ''}`}>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className={`switch${checked ? ' on' : ''}`}
        onClick={() => onChange(!checked)}><span /></button>
      {text && <span className="toggle-text" onClick={() => !disabled && onChange(!checked)}>{text}</span>}
    </span>
  );
}

/** A grid of on/off choices (e.g. modules), aligned in columns. */
export function ChoiceGrid({ options, selected, onChange, cols = 3 }: {
  options: { value: string; label: string; icon?: string }[]; selected: string[]; onChange: (v: string[]) => void; cols?: 2 | 3 | 4;
}) {
  const flip = (v: string) => onChange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);
  return (
    <div className="choice-grid" style={{ ['--cols' as string]: cols }}>
      {options.map((o) => {
        const on = selected.includes(o.value);
        return (
          <button key={o.value} type="button" className={`choice${on ? ' on' : ''}`} onClick={() => flip(o.value)} aria-pressed={on}>
            {o.icon && <Icon name={o.icon} size={16} />}
            <span>{o.label}</span>
            <span className="choice-check">{on && <Icon name="Check" size={14} />}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A small row of mutually exclusive options, e.g. – / View / Edit. */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label?: string }) {
  return (
    <span className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </span>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: 'ok' | 'warn' | 'danger' | 'neutral'; children: ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

/** Shows an API error in plain words (with field details when there are any). */
export function ErrorText({ error }: { error: unknown }) {
  const w = useWords(UI_WORDS);
  if (!error) return null;
  const msg = error instanceof Error ? error.message : w.wrong;
  const details = error instanceof ApiError && error.details ? Object.entries(error.details).map(([k, v]) => `${k}: ${v.join(', ')}`) : [];
  return <div className="alert danger" role="alert">{msg}{details.length > 0 && <ul>{details.map((d) => <li key={d}>{d}</li>)}</ul>}</div>;
}

export function OkText({ children }: { children: ReactNode }) {
  return <div className="alert ok" role="status"><Icon name="Check" size={16} />{children}</div>;
}

/**
 * A dialog with a form: header with close button, scrolling body, footer with actions.
 * Keyboard: Esc closes, Enter or Ctrl+S saves. The first input gets the focus.
 * Closing with Esc, the X, Cancel or a click outside asks first when something was typed and not saved.
 * Saving twice while the first save is running does nothing. After a save closes the dialog, a short
 * message says so (`doneText`; default "Saved." for a Save button, nothing for other buttons; false = none).
 */
export function FormDialog({ title, subtitle, open, onClose, onSubmit, busy, error, children, size = 'md', extraButtons, submitLabel = 'Save', cancelLabel = 'Cancel', doneText, readOnly, parts }: {
  title: string; subtitle?: ReactNode; open: boolean; onClose: () => void; onSubmit: () => void; busy?: boolean; error?: unknown;
  children: ReactNode; size?: 'md' | 'lg' | 'xl'; extraButtons?: ReactNode; submitLabel?: string; cancelLabel?: string; doneText?: string | false;
  /** Only to look at: Close instead of Cancel and Save. */
  readOnly?: boolean;
  /** A long form: each FormSection shows its heading at the left and its boxes at the right. */
  parts?: boolean;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const dirty = useRef(false);
  const submitted = useRef(false);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const message = doneText ?? (submitLabel === 'Save' ? 'Saved.' : false);
  const messageRef = useRef(message);
  messageRef.current = message;
  const submitOnce = () => { if (busyRef.current) return; submitted.current = true; onSubmit(); };
  const requestClose = () => {
    if (!dirty.current) { submitted.current = false; onClose(); return; }
    void askConfirm({ text: 'You have changes that are not saved. Close without saving?', ok: 'Close without saving', cancel: 'Keep editing' })
      .then((ok) => { if (ok) { submitted.current = false; onClose(); } });
  };
  // Latest handlers, so the keyboard listener never has to be re-attached while typing.
  const handlers = useRef({ requestClose, submitOnce });
  handlers.current = { requestClose, submitOnce };
  // Focus the first box only when the dialog opens, never on later re-renders (typing re-renders the parent).
  // When the dialog closes after a save (the screen closed it, not the person), say it was saved.
  useEffect(() => {
    if (open) {
      dirty.current = false; submitted.current = false;
      ref.current?.querySelector<HTMLElement>('input:not([type=checkbox]):not([type=color]), select, textarea')?.focus();
      return;
    }
    if (submitted.current && messageRef.current) toast(messageRef.current);
    submitted.current = false;
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handlers.current.requestClose();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); handlers.current.submitOnce(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!open) return null;
  const submit = (e: FormEvent) => { e.preventDefault(); submitOnce(); };
  const typed = () => { dirty.current = true; };
  /** Switches and choices are buttons: pressing one is a change too. */
  const pressed = (e: MouseEvent) => { if ((e.target as Element).closest('.toggle, .segmented button, .choice')) typed(); };
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && requestClose()}>
      <form ref={ref} className={`dialog ${size}${parts ? ' parts' : ''}`} onSubmit={submit} onInput={typed} onChange={typed} onClick={readOnly ? undefined : pressed} role="dialog" aria-label={title}>
        <header className="dialog-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p className="subtitle">{subtitle}</p>}
          </div>
          <button type="button" className="icon-btn" onClick={requestClose} aria-label="Close"><Icon name="X" /></button>
        </header>
        <div className="dialog-body">
          {children}
          <ErrorText error={error} />
        </div>
        <footer className="dialog-foot">
          {/* Delete and other extra buttons close the dialog themselves: no "Saved." after them. */}
          {extraButtons && <span style={{ display: 'contents' }} onClickCapture={() => { submitted.current = false; }}>{extraButtons}</span>}
          {!readOnly && <span className="kbd-hint">Enter or Ctrl+S to save · Esc to close</span>}
          <button type="button" className="btn" onClick={requestClose}>{readOnly ? 'Close' : cancelLabel}</button>
          {!readOnly && <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>}
        </footer>
      </form>
    </div>
  );
}

/**
 * Top of every list screen: title, a quick filter for this list and the Add button.
 * Keyboard: Alt+N adds. (The universal search at the top of the page searches everything.)
 * Reached with ?add=1 (the Create menu), it opens the Add form once the page's data has loaded.
 */
export function ListHeader({ title, subtitle, search, onSearch, onAdd, addLabel = 'Add', tools, filters }: {
  title: string; subtitle?: ReactNode; search: string; onSearch: (s: string) => void; onAdd?: () => void; addLabel?: string;
  /** Print and export buttons (<ExportButtons>), between the filter and Add. */
  tools?: ReactNode;
  /** The page's own filter boxes: they and the search then share one line above the table, under the title and its buttons. */
  filters?: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.altKey && e.key.toLowerCase() === 'n' && onAdd) { e.preventDefault(); onAdd(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onAdd]);
  useAddParam(onAdd);
  const w = useWords(UI_WORDS);
  const box = (
    <span className="filter">
      <Icon name="Search" size={16} />
      <input placeholder={w.filter} value={search} onChange={(e) => onSearch(e.target.value)} />
    </span>
  );
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} wideTitle={!!filters} actions={
        <>
          {!filters && box}
          {tools}
          {onAdd && <button type="button" className="btn primary" onClick={onAdd} title="Alt+N"><Icon name="Plus" size={16} />{addLabel}</button>}
        </>
      } />
      {filters && <div className="list-bar no-print">{box}{filters}</div>}
    </>
  );
}

/** Empty / loading / error line under a table. */
/**
 * Loading, error or empty note under a table. When empty, `emptyAdd` shows a button that opens the page's own Add form
 * (the same as the Add button at the top), and `emptyLink` a button to another page: say what to do next.
 */
export function TableState({ loading, error, empty, emptyText, emptyAdd, emptyLink }: {
  loading?: boolean; error?: unknown; empty?: boolean; emptyText?: string; emptyAdd?: string; emptyLink?: { label: string; to: string };
}) {
  const w = useWords(UI_WORDS);
  if (loading) return <p className="table-note loading">{w.loading}</p>;
  if (error) return <ErrorText error={error} />;
  if (!empty) return null;
  return (
    <div className="table-note empty-state">
      <span>{emptyText ?? w.nothing}</span>
      {emptyAdd && <EmptyAdd label={emptyAdd} />}
      {emptyLink && <Link className="btn" to={emptyLink.to}><Icon name="Plus" size={16} />{emptyLink.label}</Link>}
    </div>
  );
}

function EmptyAdd({ label }: { label: string }) {
  const [params, setParams] = useSearchParams();
  return <button type="button" className="btn primary" onClick={() => { params.set('add', '1'); setParams(params, { replace: true }); }}><Icon name="Plus" size={16} />{label}</button>;
}

/** Under a list: how many there are, and the buttons to the other pages. `pages` = 1 when everything is on the screen. */
export function Pager({ total, one, many, page, pages, onPage }: { total: number; one: string; many: string; page: number; pages: number; onPage: (p: number) => void }) {
  const w = useWords(UI_WORDS);
  return (
    <div className="pager no-print">
      <span>{total.toLocaleString('en')} {total === 1 ? one : many}{pages > 1 && ` · ${w.pageOf(page, pages)}`}</span>
      {pages > 1 && (
        <span className="pager-buttons">
          <button type="button" className="btn small" disabled={page <= 1} onClick={() => onPage(page - 1)}>{w.previous}</button>
          <button type="button" className="btn small" disabled={page >= pages} onClick={() => onPage(page + 1)}>{w.next}</button>
        </span>
      )}
    </div>
  );
}

const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

/** Initials in a circle (sidebar user menu). */
export function Avatar({ name }: { name: string }) {
  return <span className="avatar">{initialsOf(name)}</span>;
}

/** Initials beside a name, on the screen only: first in a <td className="who">, or `big` on a person's page without a photo. */
export const Initials = ({ name, big }: { name: string; big?: boolean }) => <span className={`initials no-print${big ? ' big' : ''}`} aria-hidden="true">{initialsOf(name)}</span>;

/**
 * Opens a page's Add form when the URL has ?add=1 (the Create menu). Waits until nothing is loading, so the form's
 * defaults (first site, first grade, cash account …) are filled in, then removes the parameter.
 */
export function useAddParam(onAdd?: () => void, value = '1') {
  const [params, setParams] = useSearchParams();
  const loading = useIsFetching();
  const wanted = params.get('add') === value;
  useEffect(() => {
    if (!wanted || loading > 0 || !onAdd) return;
    onAdd();
    params.delete('add');
    setParams(params, { replace: true });
  }, [wanted, loading, onAdd]); // eslint-disable-line react-hooks/exhaustive-deps
}
