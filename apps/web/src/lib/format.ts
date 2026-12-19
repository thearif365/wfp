import { formatDate, formatMoney, todayIn } from '@wfp/shared';
import { useAuth } from './auth';

/** Company formats: dates, money and "today" in the company's time zone. */
export function useFormat() {
  const { me } = useAuth();
  const s = me?.settings ?? {};
  const decimals = Number(s.decimals ?? 2);
  return {
    date: (iso: string | null | undefined) => formatDate(iso, String(s.dateFormat ?? 'DD/MM/YYYY')),
    /** A moment (ISO, UTC) as date and time in the company's time zone. */
    dateTime: (iso: string) => {
      const zone = String(s.timezone ?? 'Asia/Karachi');
      const at = new Date(iso);
      const time = (timeZone?: string) => new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' }).format(at);
      let clock;
      try { clock = time(zone); } catch { clock = time(); } // a mistyped time zone: this computer's, like todayIn
      return `${formatDate(todayIn(zone, at), String(s.dateFormat ?? 'DD/MM/YYYY'))} ${clock}`;
    },
    /** The day of a moment (ISO, UTC) in the company's time zone. */
    dayOf: (iso: string) => formatDate(todayIn(String(s.timezone ?? 'Asia/Karachi'), new Date(iso)), String(s.dateFormat ?? 'DD/MM/YYYY')),
    money: (n: number) => formatMoney(n, decimals),
    today: () => todayIn(String(s.timezone ?? 'Asia/Karachi')),
    symbol: String(s.currencySymbol ?? ''),
  };
}

/** Amount typed in a grid cell → number (blank = 0). Accepts "1,250.50". */
export const parseAmount = (s: string) => {
  const n = Number(String(s).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
};
/** Sum in cents so 0.1 + 0.2 shows 0.30. */
export const addUp = (values: number[]) => values.reduce((a, v) => a + Math.round(v * 100), 0) / 100;
