import { useQuery } from '@tanstack/react-query';
import { get } from './api';

/** An entry of a company list (designations, departments, ...), as GET /lists/:kind returns it. */
export interface ListEntry { id: string; kind: string; code: string; name: string; extra: Record<string, unknown>; isActive: boolean; sort: number }

/** One company list, switched-off entries included. Forms offer only the active ones, plus the one already chosen. */
export const useList = (kind: string) => useQuery({ queryKey: ['list', kind], queryFn: () => get<ListEntry[]>(`/api/v1/lists/${kind}`), staleTime: 30_000 });
