import { describe, expect, it } from 'vitest';
import { filterSite, pickSite } from './workSite';

const sites = [{ id: 'a' }, { id: 'b' }];

describe('working site', () => {
  it('a new entry starts on the working site when the user may use it, else the first', () => {
    expect(pickSite(sites, 'b')).toBe('b');
    expect(pickSite(sites, 'x')).toBe('a');
    expect(pickSite(sites, '')).toBe('a');
    expect(pickSite([], 'b')).toBe('');
  });

  it('a list filter starts on the working site, else all sites', () => {
    expect(filterSite(sites, 'b')).toBe('b');
    expect(filterSite(sites, 'x')).toBe('');
    expect(filterSite(sites, '')).toBe('');
  });
});
