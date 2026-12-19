import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import manual from '../../../../docs/user-manual.md?raw';
import { HelpPage } from '@/pages/HelpPage';
import { headings, Markdown, parse } from './markdown';

afterEach(cleanup);

describe('markdown for the user manual', () => {
  it('reads headings, nested lists with continued lines, tables and inline marks', () => {
    const md = '# Title\n\n## Signing in\n- Type your **User ID**\n  and password.\n  - Nested *one*\n- Second `code`\n\nA paragraph\non two lines.\n\n| A | B |\n|---|---|\n| 1 | 2 |\n';
    const blocks = parse(md);
    expect(blocks.map((b) => b.t)).toEqual(['h', 'h', 'list', 'p', 'table']);
    render(<Markdown source={md} />);
    expect(screen.getByRole('heading', { name: 'Signing in' }).id).toBe('signing-in');
    expect(screen.getByText('User ID').tagName).toBe('STRONG');
    expect(screen.getByText('one').tagName).toBe('EM');
    expect(screen.getByText('code').tagName).toBe('CODE');
    expect(screen.getByText('A paragraph on two lines.')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByRole('cell', { name: '2' })).toBeTruthy();
  });

  it('never makes a script link or raw HTML', () => {
    const { container } = render(<Markdown source={'[bad](javascript:alert(1)) <img src=x onerror=alert(1)> [ok](https://example.com)'} />);
    expect(container.querySelector('img')).toBeNull();
    const links = container.querySelectorAll('a');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('https://example.com');
  });

  it('the Help page shows the real manual with its contents', () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><HelpPage /></MemoryRouter></QueryClientProvider>);
    const toc = headings(manual).filter((h) => h.level === 2);
    expect(toc.length).toBeGreaterThan(2);
    expect(screen.getByRole('navigation', { name: 'Contents' }).textContent).toContain(toc[0].text);
    expect(screen.getByRole('heading', { name: 'Signing in' })).toBeTruthy();
  });

  it('Find lists the parts of the manual that mention a word', () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><HelpPage /></MemoryRouter></QueryClientProvider>);
    const box = screen.getByRole('searchbox', { name: 'Find in the manual' });
    fireEvent.change(box, { target: { value: 'timekeeper' } });
    const nav = screen.getByRole('navigation', { name: 'Contents' });
    expect(nav.textContent).toMatch(/Found in \d+ part/);
    expect(nav.textContent).toContain('Setting up the company');
    expect(nav.textContent).not.toContain('Finding things');
    fireEvent.change(box, { target: { value: 'zzqqxx' } });
    expect(nav.textContent).toContain('Nothing found');
    fireEvent.keyDown(box, { key: 'Escape' });
    expect((box as HTMLInputElement).value).toBe('');
  });
});
