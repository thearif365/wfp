import { useQueryClient } from '@tanstack/react-query';
import type { Me } from '@wfp/shared';
import { useCallback } from 'react';
import { put } from './api';
import { useAuth } from './auth';
import type { NavItem } from './nav';

/** Starred pages in the user's order, keeping only pages the user can still open. */
export const favoriteItems = (paths: string[], available: NavItem[]): NavItem[] => {
  const byPath = new Map(available.map((i) => [i.to, i]));
  return paths.map((p) => byPath.get(p)).filter((i): i is NavItem => !!i);
};

export const toggled = (paths: string[], to: string) => (paths.includes(to) ? paths.filter((p) => p !== to) : [...paths, to]);

/** Moves `from` to where `to` is (drag and drop in the Favourites list). */
export const moved = (paths: string[], from: string, to: string) => {
  if (from === to || !paths.includes(from) || !paths.includes(to)) return paths;
  const rest = paths.filter((p) => p !== from);
  rest.splice(rest.indexOf(to) + (paths.indexOf(from) < paths.indexOf(to) ? 1 : 0), 0, from);
  return rest;
};

/**
 * The user's favourite menu pages. Saved on their account (they follow the user to every computer);
 * the menu changes at once and the server is told in the background.
 */
export function useFavorites() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const paths = me?.user.favorites ?? [];
  const save = useCallback((next: string[]) => {
    qc.setQueriesData<Me>({ queryKey: ['me'] }, (old) => (old ? { ...old, user: { ...old.user, favorites: next } } : old));
    put<string[]>('/api/v1/auth/me/favorites', { paths: next }).catch(() => qc.invalidateQueries({ queryKey: ['me'] }));
  }, [qc]);
  return {
    paths,
    isFavorite: (to: string) => paths.includes(to),
    toggle: (to: string) => save(toggled(paths, to)),
    move: (from: string, to: string) => save(moved(paths, from, to)),
  };
}
