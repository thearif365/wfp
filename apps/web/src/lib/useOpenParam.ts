import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Opens a record when the page is reached from the universal search (`?open=<id>`).
 * Once the list has loaded and the record is found, `open` is called and the parameter removed.
 */
export function useOpenParam<T extends { id: string }>(rows: T[] | undefined, open: (row: T) => void) {
  const [params, setParams] = useSearchParams();
  const id = params.get('open');
  useEffect(() => {
    if (!id || !rows) return;
    const row = rows.find((r) => r.id === id);
    if (row) open(row);
    params.delete('open');
    setParams(params, { replace: true });
  }, [id, rows]); // eslint-disable-line react-hooks/exhaustive-deps
}
