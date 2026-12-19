import { settingDef } from '@wfp/shared';
import { Field, FormGrid, Toggle } from './ui';

type Value = string | number | boolean;

/**
 * Inputs for settings from the registry (packages/shared/src/settings.ts), so a new setting appears on
 * screen without any screen change. Laid out in an aligned FormGrid. `readOnly` keys cannot be changed.
 */
export function SettingsFields({ keys, values, onChange, readOnly = [], themes = [], cols = 2 }: {
  keys: string[];
  values: Record<string, Value>;
  onChange: (key: string, value: Value) => void;
  readOnly?: string[];
  themes?: { key: string; name: string }[];
  cols?: 1 | 2 | 3;
}) {
  return (
    <FormGrid cols={cols}>
      {keys.map((key) => {
        const def = settingDef(key);
        if (!def) return null;
        const v = values[key] ?? def.default;
        const locked = readOnly.includes(key);
        const hint = locked ? 'Set by the platform owner' : def.help;
        let input;
        if (def.type === 'boolean') {
          input = <Toggle checked={!!v} disabled={locked} onChange={(c) => onChange(key, c)} text={v ? 'Yes' : 'No'} />;
        } else if (key === 'defaultTheme' && themes.length) {
          input = <select value={String(v)} disabled={locked} onChange={(e) => onChange(key, e.target.value)}>{themes.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select>;
        } else if (def.type === 'select') {
          input = <select value={String(v)} disabled={locked} onChange={(e) => onChange(key, e.target.value)}>{def.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
        } else {
          input = <input type={def.type === 'number' ? 'number' : 'text'} value={String(v)} disabled={locked}
            onChange={(e) => onChange(key, def.type === 'number' ? Number(e.target.value) : e.target.value)} />;
        }
        return <Field key={key} label={def.label} hint={hint}>{input}</Field>;
      })}
    </FormGrid>
  );
}
