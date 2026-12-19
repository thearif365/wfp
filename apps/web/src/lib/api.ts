/** Small fetch wrapper: adds the sign-in token; errors carry the API's plain-English message. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: Record<string, string[]>) { super(message); }
}

const TOKEN_KEY = 'wfp.token';
const store = (): Storage | undefined => { try { return window.localStorage ?? undefined; } catch { return undefined; } };
export const getToken = () => store()?.getItem(TOKEN_KEY) ?? null;
export const setToken = (t: string | null) => (t ? store()?.setItem(TOKEN_KEY, t) : store()?.removeItem(TOKEN_KEY));

/** Fired when the API says the session is over (signed out elsewhere, switched off, expired). */
export const SIGNED_OUT_EVENT = 'wfp:signed-out';
/** Fired when the company has started to ask for a phone code and this person has none yet. */
export const PHONE_CODE_EVENT = 'wfp:phone-code';

/**
 * The same change sent again while the first is still on its way (a double click, Enter and Ctrl+S together)
 * gets the first one's answer instead of being sent twice, so it can never save the same entry twice.
 */
const inFlight = new Map<string, Promise<unknown>>();

export function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  if (method === 'GET' || (init.body !== undefined && typeof init.body !== 'string')) return send<T>(path, init);
  const key = `${method} ${path} ${init.json === undefined ? init.body ?? '' : JSON.stringify(init.json)}`;
  const running = inFlight.get(key);
  if (running) return running as Promise<T>;
  const p = send<T>(path, init).finally(() => inFlight.delete(key));
  inFlight.set(key, p);
  return p;
}

async function send<T>(path: string, init: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init;
  const token = getToken();
  const res = await fetch(path, {
    ...rest,
    body: json === undefined ? rest.body : JSON.stringify(json),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(rest.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) { setToken(null); window.dispatchEvent(new Event(SIGNED_OUT_EVENT)); }
    if (body?.error?.code === 'phone_code_setup') window.dispatchEvent(new Event(PHONE_CODE_EVENT));
    throw new ApiError(res.status, body?.error?.code ?? 'error', body?.error?.message ?? 'Something went wrong. Please try again.', body?.error?.details);
  }
  return body as T;
}

/** Shortcuts returning `data`. */
export const get = <T>(path: string) => api<{ data: T }>(path).then((r) => r.data);
export const post = <T>(path: string, json: unknown) => api<{ data: T }>(path, { method: 'POST', json }).then((r) => r.data);
export const put = <T>(path: string, json: unknown) => api<{ data: T }>(path, { method: 'PUT', json }).then((r) => r.data);
export const del = (path: string) => api<{ data: unknown }>(path, { method: 'DELETE' });

/** A file the API sends, read with the sign-in token. */
export async function getBlob(path: string): Promise<Blob> {
  const token = getToken();
  const res = await fetch(path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body?.error?.code ?? 'error', body?.error?.message ?? 'The file could not be downloaded.');
  }
  return res.blob();
}

/** Downloads a file the API sends and saves it under `name`. */
export async function downloadFile(path: string, name: string) {
  const url = URL.createObjectURL(await getBlob(path));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Sends a file as the raw request body (restore from a backup, photos, documents). */
export const uploadFile = <T>(path: string, file: Blob, method: 'POST' | 'PUT' = 'POST') =>
  api<{ data: T }>(path, { method, body: file, headers: { 'Content-Type': 'application/octet-stream' } }).then((r) => r.data);
