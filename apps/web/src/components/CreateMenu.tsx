import { useQueryClient } from '@tanstack/react-query';
import type { Me } from '@wfp/shared';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { allowedActions, createColumns } from '@/lib/create';
import { Icon } from './Icon';

/**
 * The Create button (top of the menu): one click to any kind of new entry, in columns by menu group.
 * "Choose items" lets each person pick what it shows; the choice is saved on their account.
 * Keyboard: Alt+C opens it, Esc closes it.
 */
export function CreateMenu() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { setOpen(false); setEditing(null); }, [location.pathname, location.search]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'c') { e.preventDefault(); setOpen((o) => !o); }
      if (e.key === 'Escape') { setOpen(false); setEditing(null); }
    };
    const onClick = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) { setOpen(false); setEditing(null); } };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onClick); };
  }, []);

  if (!me) return null;
  const allowed = allowedActions(me);
  if (!allowed.length) return null;
  const chosen = me.user.createMenu ?? [];

  const save = (keys: string[]) => {
    // Everything ticked is the same as "show all": keep it empty so new actions appear by themselves.
    const next = keys.length === allowed.length ? [] : keys;
    qc.setQueriesData<Me>({ queryKey: ['me'] }, (old) => (old ? { ...old, user: { ...old.user, createMenu: next } } : old));
    put('/api/v1/auth/me/create-menu', { keys: next }).catch(() => qc.invalidateQueries({ queryKey: ['me'] }));
  };
  const startEditing = () => setEditing(chosen.length ? allowed.filter((a) => chosen.includes(a.key)).map((a) => a.key) : allowed.map((a) => a.key));
  const done = () => { if (editing && editing.length) save(editing); setEditing(null); };

  // In "choose" mode every action this person may use is listed with a tick; otherwise only the chosen ones.
  const columns = createColumns(me, editing ? [] : chosen);

  return (
    <div className="create-menu" ref={ref}>
      <button type="button" className={`create-button${open ? ' active' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Alt+C">
        <Icon name={open ? 'X' : 'Plus'} size={18} /><span>Create</span>
      </button>
      {open && (
        <div className="create-panel" role="menu" aria-label="Create">
          {editing && <p className="create-hint">Tick what the Create menu shows. Your choice follows you to any computer.</p>}
          <div className="create-columns">
            {columns.map((c) => (
              <div key={c.key} className="create-column">
                <div className="create-column-head">{c.label}</div>
                {c.actions.map((a) => {
                  if (!editing) {
                    return (
                      <button key={a.key} type="button" role="menuitem" className="create-item" onClick={() => navigate(a.to)}>
                        <Icon name={a.icon} size={16} /><span>{a.label}</span>
                      </button>
                    );
                  }
                  const on = editing.includes(a.key);
                  return (
                    <button key={a.key} type="button" role="menuitemcheckbox" aria-checked={on} className={`create-item choose${on ? ' on' : ''}`}
                      onClick={() => setEditing(on ? editing.filter((k) => k !== a.key) : [...editing, a.key])}>
                      <span className="create-check">{on && <Icon name="Check" size={13} />}</span><span>{a.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="create-foot">
            {editing ? (
              <>
                <button type="button" className="btn small ghost" onClick={() => setEditing(allowed.map((a) => a.key))}>Tick all</button>
                <button type="button" className="btn small ghost" onClick={() => setEditing([])}>Untick all</button>
                <span className="create-foot-note">{editing.length ? `${editing.length} of ${allowed.length} shown` : 'Tick at least one'}</span>
                <button type="button" className="btn small" onClick={() => setEditing(null)}>Cancel</button>
                <button type="button" className="btn small primary" disabled={!editing.length} onClick={done}>Done</button>
              </>
            ) : (
              <button type="button" className="btn small ghost" onClick={startEditing}><Icon name="SlidersHorizontal" size={14} />Choose items</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
