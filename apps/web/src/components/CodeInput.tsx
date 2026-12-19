import type { InputHTMLAttributes } from 'react';

/**
 * A box for a code, with a suggestion (lib/codes.ts) shown in grey while it is empty. Tab fills it in and goes on to the
 * next box; on a phone, tap the suggestion's button. What the person typed is never changed.
 * Use it for every code in a form; give no `suggestion` when an existing record is edited.
 */
export function CodeInput({ value, onChange, suggestion, ...rest }: {
  value: string; onChange: (v: string) => void; suggestion?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onKeyDown' | 'placeholder'>) {
  const offer = !value && !rest.disabled && !rest.readOnly ? suggestion : undefined;
  return (
    <span className="code-input">
      <input autoComplete="off" {...rest} value={value} placeholder={offer} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (offer && e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) onChange(offer); }} />
      {offer && <button type="button" tabIndex={-1} aria-label={`Use ${offer}`} title={`Press Tab to use ${offer}`} onClick={() => onChange(offer)}><kbd>Tab</kbd><span>Use</span></button>}
    </span>
  );
}
