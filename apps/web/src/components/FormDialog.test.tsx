import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Field, FormDialog } from './ui';

afterEach(cleanup);

/** Like every form in the app: the parent passes new inline handlers on each render. */
function Form({ onSave }: { onSave: (v: { code: string; name: string }) => void }) {
  const [v, setV] = useState({ code: '', name: '' });
  return (
    <FormDialog title="Account" open onClose={() => undefined} onSubmit={() => onSave(v)}>
      <Field label="Code"><input aria-label="Code" value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} /></Field>
      <Field label="Name"><input aria-label="Name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
    </FormDialog>
  );
}

describe('FormDialog', () => {
  it('focuses the first box once; typing in another box keeps the cursor there', () => {
    const onSave = vi.fn();
    render(<Form onSave={onSave} />);
    const code = screen.getByLabelText('Code');
    const name = screen.getByLabelText('Name');
    expect(document.activeElement).toBe(code);
    name.focus();
    fireEvent.change(name, { target: { value: 'C' } });
    fireEvent.change(name, { target: { value: 'Ca' } });
    expect(document.activeElement).toBe(name);
    // Ctrl+S saves with the latest values.
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(onSave).toHaveBeenCalledWith({ code: '', name: 'Ca' });
  });
});
