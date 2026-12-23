import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { ErrorText, FormSection, Toggle } from '@/components/ui';
import { put } from '@/lib/api';
import { NOTIFICATIONS, useHasBell, useMayOptOut, usePreferences, type NotificationPref } from '@/lib/notifications';

/** Profile: the kinds of notifications this person could get, each on or off. The company decides who gets what; this only turns things down. */
export function NotificationChoices() {
  const bell = useHasBell(), mayOptOut = useMayOptOut();
  const has = bell && mayOptOut;
  const prefs = usePreferences();
  const qc = useQueryClient();
  const here = useRef<HTMLDivElement>(null);
  const { hash } = useLocation();
  const save = useMutation({
    mutationFn: (off: string[]) => put<NotificationPref[]>(`${NOTIFICATIONS}/preferences`, { off }),
    onSuccess: (data) => qc.setQueryData(['notifications', 'preferences'], data),
  });
  // Reached from the Notifications page: show this part.
  useEffect(() => { if (hash === '#notifications' && prefs.data) here.current?.scrollIntoView({ block: 'start' }); }, [hash, prefs.data]);
  if (!has) return null;
  const list = save.isPending && save.variables && prefs.data ? prefs.data.map((k) => ({ ...k, on: !save.variables.includes(k.key) })) : prefs.data;
  const flip = (key: string, on: boolean) => save.mutate((list ?? []).filter((k) => (k.key === key ? !on : !k.on)).map((k) => k.key));
  return (
    <div id="notifications" ref={here}>
      <FormSection title="Notifications" description="What the bell at the top tells you. Switch off what you do not need; new ones of that kind are then not made for you.">
        {prefs.isLoading && <p className="table-note loading">Loading…</p>}
        {list && !list.length && <p className="muted">Your rights bring no notifications yet.</p>}
        <div className="notice-prefs">
          {list?.map((k) => (
            <div key={k.key} className="notice-pref">
              <Toggle checked={k.on} onChange={(on) => flip(k.key, on)} text={k.name} label={k.name} />
              <span className="muted small">{k.about}</span>
            </div>
          ))}
        </div>
        <ErrorText error={prefs.error ?? save.error} />
      </FormSection>
    </div>
  );
}
