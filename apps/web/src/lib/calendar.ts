import { useQuery } from '@tanstack/react-query';
import { WEEKDAYS, type AttendanceStatus, type Holiday } from '@wfp/shared';
import { get } from './api';

export interface HolidayRow extends Holiday { scope: 'company' | 'project' | 'site'; place: string; mayChange: boolean }
interface Place { id: string; name: string; mayChange: boolean }
export interface HolidayBook { today: string; mayChangeCompany: boolean; projects: Place[]; sites: (Place & { projectId: string | null })[]; rows: HolidayRow[] }

export const HOLIDAYS = '/api/v1/holidays';
export const STATUSES = '/api/v1/attendance-statuses';
export const useHolidays = () => useQuery({ queryKey: ['holidays'], queryFn: () => get<HolidayBook>(HOLIDAYS) });
export const useStatuses = () => useQuery({ queryKey: ['attendance-statuses'], queryFn: () => get<{ mayChange: boolean; rows: AttendanceStatus[] }>(STATUSES) });

export const weekday = (iso: string) => WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]!;
/** How many days a holiday lasts. */
export const daysLong = (h: { from: string; to: string }) => Math.round((Date.parse(h.to) - Date.parse(h.from)) / 86_400_000) + 1;
