import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { dashKey, initialsCode, listCode, loginIdFor, nextCode, projectCode } from '@/lib/codes';
import { CodeInput } from './CodeInput';

afterEach(cleanup);
function Box({ start = '', suggestion = 'S03' }: { start?: string; suggestion?: string }) {
  const [v, setV] = useState(start);
  return <CodeInput aria-label="Code" value={v} onChange={setV} suggestion={suggestion} />;
}
const box = () => screen.getByLabelText('Code') as HTMLInputElement;

describe('code box', () => {
  it('shows the suggestion and fills it with Tab', () => {
    render(<Box />);
    expect(box().placeholder).toBe('S03');
    expect(fireEvent.keyDown(box(), { key: 'Tab' })).toBe(true); // not stopped: the cursor goes on to the next box
    expect(box().value).toBe('S03');
  });
  it('Shift+Tab leaves it empty; a tap on the button fills it', () => {
    render(<Box />);
    fireEvent.keyDown(box(), { key: 'Tab', shiftKey: true });
    expect(box().value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Use S03' }));
    expect(box().value).toBe('S03');
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('never changes what was typed', () => {
    render(<Box start="S" />);
    fireEvent.keyDown(box(), { key: 'Tab' });
    expect(box().value).toBe('S');
  });
});

describe('suggested codes', () => {
  it('project: the first word, then two words, then a number', () => {
    expect(projectCode('Canal Road Housing', [])).toBe('CANAL');
    expect(projectCode('Canal Road Housing', ['canal'])).toBe('CANAL-ROAD');
    expect(projectCode('Canal', ['CANAL', 'CANAL2'])).toBe('CANAL3');
    expect(projectCode('تعمیر', [])).toBe('');
  });
  it('site: the next number in the pattern in use', () => {
    expect(nextCode(['HO'], 'S01')).toBe('S01');
    expect(nextCode(['HO', 'S01', 'S02', 'B7'], 'S01')).toBe('S03');
    expect(nextCode(['S09'], 'S01')).toBe('S10');
    expect(nextCode(['SITE-1', 'SITE-4'], 'S01')).toBe('SITE-5');
  });
  it('company, list entry, User ID and theme', () => {
    expect(initialsCode('Tameer Construction (Pvt.) Ltd', [])).toBe('TCPL');
    expect(initialsCode('Demo', ['DEM'])).toBe('DEM2');
    expect(listCode('Steel Fixer', ['STEEL_FIXER'])).toBe('STEEL_FIXER2');
    expect(loginIdFor('Ahmed Khan', [])).toBe('ahmed.khan');
    expect(loginIdFor('Al', [])).toBe('');
    expect(dashKey('Ocean Blue', ['ocean-blue'])).toBe('ocean-blue-2');
  });
});
