import { afterEach, describe, expect, it } from 'vitest';
import { applyRememberedSize, applyRememberedView, applySize, applyView, rememberedSize, rememberedView } from './view';

describe('view (Classic or Modern)', () => {
  afterEach(() => window.localStorage.clear());

  it('puts the view on <html> and remembers it on the device', () => {
    applyView('classic');
    expect(document.documentElement.dataset.view).toBe('classic');
    expect(rememberedView()).toBe('classic');
    document.documentElement.dataset.view = '';
    applyRememberedView();
    expect(document.documentElement.dataset.view).toBe('classic');
  });

  it('anything unknown is Modern', () => {
    applyView('fancy');
    expect(document.documentElement.dataset.view).toBe('modern');
    window.localStorage.clear();
    expect(rememberedView()).toBe('modern');
  });
});

describe('screen size (Normal, Compact or Large)', () => {
  afterEach(() => window.localStorage.clear());

  it('puts the size on <html> and remembers it; anything unknown is Normal', () => {
    applySize('large');
    expect(document.documentElement.dataset.size).toBe('large');
    document.documentElement.dataset.size = '';
    applyRememberedSize();
    expect(document.documentElement.dataset.size).toBe('large');
    applySize('huge');
    expect(document.documentElement.dataset.size).toBe('normal');
    window.localStorage.clear();
    expect(rememberedSize()).toBe('normal');
  });
});
