export interface ApiRequestResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
  code: string | null;
}

export class ApiError extends Error {
  status: number;
  code: string | null;
  data: unknown;

  constructor(message: string, status = 0, code: string | null = null, data: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export function getApiBaseUrl(envBase?: string): string {
  let raw = envBase;
  if (raw === undefined) {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    raw = metaEnv?.VITE_API_BASE_URL || '';
  }
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  return trimmed;
}

export function resolveApiUrl(path: string, envBase?: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl(envBase);
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export async function parseSafeResponse<T = Record<string, unknown>>(
  res: Response
): Promise<ApiRequestResult<T>> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text().catch(() => '');
  const trimmed = rawText.trim();

  const looksLikeJson =
    contentType.includes('application/json') ||
    contentType.includes('+json') ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[');

  if (trimmed.length === 0) {
    if (res.ok) {
      return { ok: true, status: res.status, data: null, error: null, code: null };
    }
    return {
      ok: false,
      status: res.status,
      data: null,
      error: res.status === 404 || res.status >= 500
        ? 'Server not reachable. Please try again shortly.'
        : `Request failed (${res.status}).`,
      code: 'EMPTY_ERROR_RESPONSE',
    };
  }

  if (!looksLikeJson) {
    return {
      ok: false,
      status: res.status,
      data: null,
      error:
        res.status === 404 || res.status >= 500
          ? 'Server not reachable (API endpoint unavailable). Please try again shortly.'
          : 'Unexpected non-JSON response from server. Please try again.',
      code: res.status === 404 ? 'API_ROUTE_NOT_FOUND' : 'NON_JSON_RESPONSE',
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T & { error?: unknown; message?: unknown; code?: unknown };
    if (!res.ok) {
      const serverErr =
        typeof parsed?.error === 'string' && parsed.error.trim()
          ? parsed.error
          : typeof parsed?.message === 'string' && parsed.message.trim()
          ? parsed.message
          : `Request failed (${res.status}).`;
      const serverCode = typeof parsed?.code === 'string' ? parsed.code : null;
      return {
        ok: false,
        status: res.status,
        data: parsed,
        error: serverErr,
        code: serverCode,
      };
    }
    return {
      ok: true,
      status: res.status,
      data: parsed,
      error: null,
      code: typeof parsed?.code === 'string' ? parsed.code : null,
    };
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      error: 'Server not reachable (malformed response). Please try again.',
      code: 'INVALID_JSON_RESPONSE',
    };
  }
}

export async function apiRequest<T = Record<string, unknown>>(
  path: string,
  init: RequestInit = {}
): Promise<ApiRequestResult<T>> {
  const url = resolveApiUrl(path);
  const hasExternalBase = Boolean(getApiBaseUrl());
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type') && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      credentials: init.credentials || (hasExternalBase ? 'include' : 'same-origin'),
      headers,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      ok: false,
      status: 0,
      data: null,
      error: 'Server not reachable. Please check your internet connection and try again.',
      code: 'NETWORK_ERROR',
    };
  }

  return parseSafeResponse<T>(res);
}

export async function safeFetchJson<T = Record<string, unknown>>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const result = await apiRequest<T>(path, init);
  if (!result.ok) {
    throw new ApiError(
      result.error || `Request failed (${result.status}).`,
      result.status,
      result.code,
      result.data
    );
  }
  return (result.data ?? ({} as T)) as T;
}
