import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Field, FormDialog } from '@/components/ui';
import { api } from './api';
import { askConfirm, ConfirmHost, confirmDelete } from './confirm';
import { clearToasts, Toaster } from './toast';

afterEach(() => { cleanup(); clearToasts(); vi.restoreAllMocks(); });

const Frame = ({ children }: { children?: React.ReactNode }) => <MemoryRouter>{children}<Toaster /><ConfirmHost /></MemoryRouter>;

describe('confirm box', () => {
  it('Esc cancels and does not reach the screen behind it', async () => {
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    render(<Frame />);
    let answer: Promise<boolean>;
    act(() => { answer = askConfirm({ text: 'Delete this site?', ok: 'Delete', danger: true }); });
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Delete this site?');
    expect(document.activeElement).toHaveTextContent('Cancel'); // a stray Enter never deletes
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await expect(answer!).resolves.toBe(false);
    expect(behind).not.toHaveBeenCalled();
    window.removeEventListener('keydown', behind);
  });

  it('confirmDelete runs the delete only when agreed, then says Deleted.', async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    render(<Frame />);
    let p: Promise<boolean>;
    act(() => { p = confirmDelete('Delete this advance?', run); });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await act(async () => { await p!; });
    expect(run).toHaveBeenCalledOnce();
    expect(screen.getByRole('status')).toHaveTextContent('Deleted.');
  });
});

function Dialog({ onClose, onSubmit, busy }: { onClose: () => void; onSubmit: () => void; busy?: boolean }) {
  const [v, setV] = useState('');
  return (
    <FormDialog title="Customer" open onClose={onClose} onSubmit={onSubmit} busy={busy}>
      <Field label="Name"><input aria-label="Name" value={v} onChange={(e) => setV(e.target.value)} /></Field>
    </FormDialog>
  );
}

describe('form dialogs', () => {
  it('closes straight away when nothing was typed', () => {
    const onClose = vi.fn();
    render(<Frame><Dialog onClose={onClose} onSubmit={() => undefined} /></Frame>);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('asks before closing with unsaved typing; "Keep editing" keeps it open', async () => {
    const onClose = vi.fn();
    render(<Frame><Dialog onClose={onClose} onSubmit={() => undefined} /></Frame>);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ali' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('not saved');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Keep editing' })); });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Close without saving' })); });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('ignores Ctrl+S while a save is running', () => {
    const onSubmit = vi.fn();
    render(<Frame><Dialog onClose={() => undefined} onSubmit={onSubmit} busy /></Frame>);
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('says "Saved." when a save closes the dialog', () => {
    function Host() {
      const [open, setOpen] = useState(true);
      return <FormDialog title="Customer" open={open} onClose={() => setOpen(false)} onSubmit={() => setOpen(false)}><input aria-label="Name" /></FormDialog>;
    }
    render(<Frame><Host /></Frame>);
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(screen.getByRole('status')).toHaveTextContent('Saved.');
  });
});

describe('double save', () => {
  it('sends the same change only once while it is on its way', async () => {
    let release!: () => void;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((res) => {
      release = () => res(new Response(JSON.stringify({ data: { id: 1 } }), { status: 201 }));
    }));
    const a = api('/api/v1/sales', { method: 'POST', json: { total: 5 } });
    const b = api('/api/v1/sales', { method: 'POST', json: { total: 5 } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    release();
    await expect(Promise.all([a, b])).resolves.toEqual([{ data: { id: 1 } }, { data: { id: 1 } }]);
    // Afterwards (a new entry on purpose) it is sent again.
    const c = api('/api/v1/sales', { method: 'POST', json: { total: 5 } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    release();
    await c;
  });
});
