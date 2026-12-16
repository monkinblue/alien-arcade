import type { ProviderFetchContext } from './types';

export function num(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number.parseFloat(v) : Number.NaN;
  return Number.isFinite(n) ? n : fallback;
}

export function formatDateUtc(timestampSec: number): string {
  const d = new Date(timestampSec * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayDateUtc(): string {
  return formatDateUtc(Math.floor(Date.now() / 1000));
}

/**
 * Fetches JSON with linked AbortSignal + timeout.
 * Avoids sending custom headers on GET requests so browser requests remain CORS simple requests.
 */
export async function fetchJsonTimeout<T>(
  url: string,
  parentSignal: AbortSignal,
  timeoutMs = 10_000,
  init?: RequestInit
): Promise<T> {
  const ctrl = new AbortController();
  const onParentAbort = () => ctrl.abort();
  if (parentSignal.aborted) {
    ctrl.abort();
  } else {
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);

  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType.includes('text/html')) {
      throw new Error('UNEXPECTED_HTML');
    }
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
    parentSignal.removeEventListener('abort', onParentAbort);
  }
}

/**
 * Attempts live proxy route (`/api/btc-oracle/<slug>` or `VITE_ORACLE_PROXY_BASE`) first,
 * then seamlessly falls back to static GitHub Pages snapshot (`/data/<staticFile>`).
 */
export async function fetchProxyWithStaticFallback<T>(
  ctx: ProviderFetchContext,
  apiSlug: string,
  staticFile: string,
  timeoutMs = 12_000
): Promise<{ data: T; viaProxy: boolean }> {
  const base = ctx.proxyBaseUrl.replace(/\/$/, '');
  const staticBase = ctx.staticDataBaseUrl.replace(/\/$/, '');

  if (base !== 'STATIC_ONLY') {
    const proxyUrl = `${base}/api/btc-oracle/${apiSlug}`;
    try {
      const data = await fetchJsonTimeout<T>(proxyUrl, ctx.signal, timeoutMs);
      if (data && typeof data === 'object') {
        return { data, viaProxy: true };
      }
    } catch {
      if (ctx.signal.aborted) throw new Error('ABORTED');
      // Fall through to static JSON snapshot (normal on static GitHub Pages)
    }
  }

  const staticUrl = `${staticBase}/${staticFile}`;
  const data = await fetchJsonTimeout<T>(staticUrl, ctx.signal, timeoutMs);
  return { data, viaProxy: false };
}
