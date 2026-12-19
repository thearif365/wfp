import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useWholeList } from './wholeList';

const people = Array.from({ length: 60 }, (_, i) => ({ id: String(i) }));
const page = { rows: people.slice(50), total: 60, pageSize: 50 };

function slowList() {
  let answer = () => undefined as void;
  const load = () => new Promise<typeof page>((ok) => { answer = () => ok({ ...page, rows: people }); });
  const list = renderHook(({ key, at }) => useWholeList(key, { data: page, dataUpdatedAt: at }, load), { initialProps: { key: 'a', at: 1 } });
  return { ...list, answer: () => answer() };
}

describe('every row of a list in pages', () => {
  it('keeps every row when the page loads again while they are fetched', async () => {
    const { result, rerender, answer } = slowList();
    expect(result.current.rows).toHaveLength(10);
    const done = result.current.loadAll();
    rerender({ key: 'a', at: 2 });
    await act(async () => { answer(); await done; });
    expect(result.current.rows).toHaveLength(60);
    rerender({ key: 'a', at: 3 }); // newer data afterwards: back to the page
    expect(result.current.rows).toHaveLength(10);
  });

  it('makes no file when the filter changes meanwhile', async () => {
    const { result, rerender, answer } = slowList();
    const done = result.current.loadAll();
    rerender({ key: 'b', at: 2 });
    await act(async () => { answer(); await expect(done).rejects.toThrow('Try again'); });
    expect(result.current.all).toBeNull();
  });
});
