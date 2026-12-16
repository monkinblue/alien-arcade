/**
 * Shared Node-only server fetchers for Bitcoin Oracle 2.0 (Institutional Analytics Edition).
 *
 * Powers BOTH:
 *  1. Vite dev middleware proxy (`/api/btc-oracle/{macro,cross-asset,onchain-flows}`)
 *  2. Scheduled static snapshot generator (`scripts/sync-btc-oracle-data.ts` -> `public/data/*.json`)
 *
 * SECURITY: Secret API keys (`FRED_API_KEY`, `GLASSNODE_API_KEY`, `CRYPTOQUANT_API_KEY`,
 * `COINGLASS_API_KEY`) live strictly in Node env / GitHub Secrets and are NEVER bundled into
 * client code or written into output snapshots/error messages.
 */

import type {
  CrossAssetSnapshotFile,
  DateValuePoint,
  EtfFlowDailyPoint,
  MacroSnapshotFile,
  OnChainFlowsSnapshotFile,
} from '../src/games/btcOracle/types';

export interface BtcOracleServerEnv {
  fredApiKey?: string;
  glassnodeApiKey?: string;
  cryptoquantApiKey?: string;
  coinglassApiKey?: string;
}

const FETCH_TIMEOUT_MS = 18_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; AlienArcadeBtcOracle/2.0; +https://alienarcade.net)';

function cleanSecret(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || /^your_[a-z0-9_]+_here$/i.test(trimmed)) return undefined;
  return trimmed;
}

export function readServerEnv(
  source: Record<string, string | undefined> = process.env
): BtcOracleServerEnv {
  return {
    fredApiKey: cleanSecret(source.FRED_API_KEY),
    glassnodeApiKey: cleanSecret(source.GLASSNODE_API_KEY),
    cryptoquantApiKey: cleanSecret(source.CRYPTOQUANT_API_KEY),
    coinglassApiKey: cleanSecret(source.COINGLASS_API_KEY),
  };
}

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw
    .replace(/api_key=[^&\s]+/gi, 'api_key=<REDACTED>')
    .replace(/apiKey=[^&\s]+/gi, 'apiKey=<REDACTED>')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer <REDACTED>');
}

function isoDateDaysAgo(days: number): string {
  const d = new Date(Date.now() - days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function todayUtcIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function computeLagDays(asOfDate: string): number {
  const asOfMs = Date.parse(`${asOfDate}T00:00:00Z`);
  if (!Number.isFinite(asOfMs)) return 0;
  const nowDayMs = Date.parse(`${todayUtcIso()}T00:00:00Z`);
  return Math.max(0, Math.round((nowDayMs - asOfMs) / 86_400_000));
}

function normalizeDateSeries(points: DateValuePoint[]): DateValuePoint[] {
  const byDate = new Map<string, number>();
  for (const pt of points) {
    if (!pt || !/^\d{4}-\d{2}-\d{2}$/.test(pt.date)) continue;
    if (!Number.isFinite(pt.value)) continue;
    byDate.set(pt.date, pt.value);
  }
  return Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, value]) => ({ date, value }));
}

function roundNum(n: number, decimals = 4): number {
  const f = Math.pow(10, decimals);
  return Math.round(n * f) / f;
}

async function fetchWithTimeout(
  url: string,
  headers: Record<string, string> = {},
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: '*/*',
        ...headers,
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

// =============================================================================
// 1. FRED FETCHERS (API JSON PRIMARY + KEYLESS FREDGRAPH CSV FALLBACK)
// =============================================================================

interface FredFetchResult {
  points: DateValuePoint[];
  usedApi: boolean;
}

async function fetchFredSeriesCsv(seriesId: string, startDate: string): Promise<DateValuePoint[]> {
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(
    seriesId
  )}&cosd=${encodeURIComponent(startDate)}`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) {
    throw new Error(`FRED CSV ${seriesId} HTTP ${res.status}`);
  }
  const csv = await res.text();
  const lines = csv.split(/\r?\n/);
  const out: DateValuePoint[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const comma = line.indexOf(',');
    if (comma < 0) continue;
    const date = line.slice(0, comma).trim();
    const valStr = line.slice(comma + 1).trim();
    if (!valStr || valStr === '.') continue;
    const value = Number(valStr);
    if (!Number.isFinite(value)) continue;
    out.push({ date, value });
  }
  return normalizeDateSeries(out);
}

async function fetchFredSeriesJson(
  seriesId: string,
  startDate: string,
  apiKey: string
): Promise<DateValuePoint[]> {
  const url =
    `https://api.stlouisfed.org/fred/series/observations` +
    `?series_id=${encodeURIComponent(seriesId)}` +
    `&api_key=${encodeURIComponent(apiKey)}` +
    `&file_type=json` +
    `&observation_start=${encodeURIComponent(startDate)}` +
    `&sort_order=asc`;
  const res = await fetchWithTimeout(url, { Accept: 'application/json' });
  if (!res.ok) {
    throw new Error(`FRED API ${seriesId} HTTP ${res.status}`);
  }
  const payload = (await res.json()) as {
    observations?: Array<{ date?: string; value?: string }>;
  };
  const out: DateValuePoint[] = [];
  for (const obs of payload.observations ?? []) {
    if (!obs.date || !obs.value || obs.value === '.') continue;
    const value = Number(obs.value);
    if (!Number.isFinite(value)) continue;
    out.push({ date: obs.date, value });
  }
  return normalizeDateSeries(out);
}

async function fetchFredSeries(
  seriesId: string,
  startDate: string,
  fredApiKey?: string
): Promise<FredFetchResult> {
  if (fredApiKey) {
    try {
      const points = await fetchFredSeriesJson(seriesId, startDate, fredApiKey);
      if (points.length > 0) {
        return { points, usedApi: true };
      }
    } catch {
      // Automatically fall back to keyless fredgraph.csv
    }
  }
  const points = await fetchFredSeriesCsv(seriesId, startDate);
  return { points, usedApi: false };
}

async function fetchFredBatch<T extends string>(
  seriesIds: readonly T[],
  startDate: string,
  fredApiKey: string | undefined,
  errorsOut: string[]
): Promise<{ map: Record<T, DateValuePoint[]>; fredSource: 'FRED_API' | 'FRED_CSV' }> {
  const map = {} as Record<T, DateValuePoint[]>;
  let apiSuccessCount = 0;
  const concurrency = 4;

  for (let i = 0; i < seriesIds.length; i += concurrency) {
    const chunk = seriesIds.slice(i, i + concurrency);
    const results = await Promise.all(
      chunk.map(async (id) => {
        try {
          const r = await fetchFredSeries(id, startDate, fredApiKey);
          return { id, ...r, err: null as string | null };
        } catch (err) {
          return { id, points: [] as DateValuePoint[], usedApi: false, err: sanitizeErrorMessage(err) };
        }
      })
    );
    for (const r of results) {
      map[r.id] = r.points;
      if (r.usedApi) apiSuccessCount++;
      if (r.err) errorsOut.push(`FRED:${r.id}: ${r.err}`);
    }
  }

  return {
    map,
    fredSource: apiSuccessCount > 0 ? 'FRED_API' : 'FRED_CSV',
  };
}

// =============================================================================
// 2. US TREASURY FISCAL DATA — DAILY TGA (MILLIONS USD)
// =============================================================================

async function fetchDailyTgaMillionsUsd(lookbackDays = 210): Promise<DateValuePoint[]> {
  const startDate = isoDateDaysAgo(lookbackDays);
  const url =
    `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/dts/operating_cash_balance` +
    `?filter=record_date:gte:${startDate}&sort=-record_date&page[size]=500`;
  const res = await fetchWithTimeout(url, { Accept: 'application/json' });
  if (!res.ok) {
    throw new Error(`FiscalData TGA HTTP ${res.status}`);
  }
  const payload = (await res.json()) as {
    data?: Array<{
      record_date?: string;
      account_type?: string;
      open_today_bal?: string;
      close_today_bal?: string;
    }>;
  };
  const out: DateValuePoint[] = [];
  for (const row of payload.data ?? []) {
    if (!row.record_date || !row.account_type) continue;
    const acct = row.account_type.toLowerCase();
    // Critical guardrail: for "Treasury General Account (TGA) Closing Balance",
    // Fiscal Data puts "null" in close_today_bal and stores the actual Millions USD in open_today_bal!
    if (acct.includes('treasury general account') && acct.includes('closing balance')) {
      const candidate =
        row.close_today_bal && row.close_today_bal !== 'null'
          ? Number(row.close_today_bal)
          : Number(row.open_today_bal);
      if (Number.isFinite(candidate) && candidate > 0) {
        out.push({ date: row.record_date, value: roundNum(candidate, 2) });
      }
    }
  }
  return normalizeDateSeries(out);
}

// =============================================================================
// 3. MACRO SNAPSHOT (`btc-macro.json` / `/api/btc-oracle/macro`)
// =============================================================================

const MACRO_FRED_IDS = [
  'WALCL',
  'WDTGAL',
  'RRPONTSYD',
  'ECBASSETSW',
  'JPNASSETS',
  'DEXUSEU',
  'DEXJPUS',
  'DFII10',
  'DTWEXBGS',
  'WRESBAL',
  'SOFR',
  'IORB',
] as const;

export async function fetchMacroSnapshotFile(
  env: BtcOracleServerEnv = readServerEnv(),
  existing?: MacroSnapshotFile | null
): Promise<MacroSnapshotFile> {
  const errors: string[] = [];
  // 3+ years guarantees full 2-year G3 YoY% history + 13W RoC warm-up
  const startDate = isoDateDaysAgo(1120);

  const [{ map, fredSource }, tgaResult] = await Promise.all([
    fetchFredBatch(MACRO_FRED_IDS, startDate, env.fredApiKey, errors),
    fetchDailyTgaMillionsUsd(240).catch((err) => {
      errors.push(`FISCAL_DATA_TGA: ${sanitizeErrorMessage(err)}`);
      return [] as DateValuePoint[];
    }),
  ]);

  // Preserve prior valid series on partial network outage
  for (const id of MACRO_FRED_IDS) {
    if (map[id].length === 0 && existing?.series?.[id]?.length) {
      map[id] = existing.series[id];
    }
  }
  const dailyTgaMillionsUsd =
    tgaResult.length > 0 ? tgaResult : existing?.dailyTgaMillionsUsd ?? [];

  const nowMs = Date.now();
  return {
    schemaVersion: 2,
    generatedAtIso: new Date(nowMs).toISOString(),
    generatedAtMs: nowMs,
    fredSource,
    series: {
      WALCL: map.WALCL,
      WDTGAL: map.WDTGAL,
      RRPONTSYD: map.RRPONTSYD,
      ECBASSETSW: map.ECBASSETSW,
      JPNASSETS: map.JPNASSETS,
      DEXUSEU: map.DEXUSEU,
      DEXJPUS: map.DEXJPUS,
      DFII10: map.DFII10,
      DTWEXBGS: map.DTWEXBGS,
      WRESBAL: map.WRESBAL,
      SOFR: map.SOFR,
      IORB: map.IORB,
    },
    dailyTgaMillionsUsd,
    ...(errors.length > 0 ? { errors } : {}),
  };
}

// =============================================================================
// 4. YAHOO FINANCE 2Y DAILY CLOSES + CROSS-ASSET SNAPSHOT (`btc-cross-asset.json`)
// =============================================================================

async function fetchYahooDailyCloses(symbol: string): Promise<DateValuePoint[]> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?range=2y&interval=1d`;
  const res = await fetchWithTimeout(url, { Accept: 'application/json' });
  if (!res.ok) {
    throw new Error(`Yahoo ${symbol} HTTP ${res.status}`);
  }
  const payload = (await res.json()) as {
    chart?: {
      result?: Array<{
        timestamp?: number[];
        indicators?: {
          quote?: Array<{ close?: Array<number | null> }>;
        };
      }>;
    };
  };
  const result = payload.chart?.result?.[0];
  const timestamps = result?.timestamp ?? [];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  const out: DateValuePoint[] = [];
  const len = Math.min(timestamps.length, closes.length);
  for (let i = 0; i < len; i++) {
    const ts = timestamps[i];
    const close = closes[i];
    if (typeof ts !== 'number' || typeof close !== 'number' || !Number.isFinite(close) || close <= 0) {
      continue;
    }
    const date = new Date(ts * 1000).toISOString().slice(0, 10);
    out.push({ date, value: roundNum(close, 4) });
  }
  return normalizeDateSeries(out);
}

const CROSS_ASSET_FRED_IDS = ['BAMLH0A0HYM2', 'VIXCLS', 'DEXJPUS'] as const;

const YAHOO_SYMBOL_MAP = {
  QQQ: 'QQQ',
  NDX: '^NDX',
  GLD: 'GLD',
  USDJPY: 'JPY=X',
  DXY: 'DX-Y.NYB',
  VIX: '^VIX',
} as const;

type YahooKey = keyof typeof YAHOO_SYMBOL_MAP;

export async function fetchCrossAssetSnapshotFile(
  env: BtcOracleServerEnv = readServerEnv(),
  existing?: CrossAssetSnapshotFile | null
): Promise<CrossAssetSnapshotFile> {
  const errors: string[] = [];
  const startDate = isoDateDaysAgo(800);

  const yahooKeys = Object.keys(YAHOO_SYMBOL_MAP) as YahooKey[];

  const [fredRes, yahooEntries] = await Promise.all([
    fetchFredBatch(CROSS_ASSET_FRED_IDS, startDate, env.fredApiKey, errors),
    Promise.all(
      yahooKeys.map(async (key) => {
        const sym = YAHOO_SYMBOL_MAP[key];
        try {
          const pts = await fetchYahooDailyCloses(sym);
          return { key, pts, err: null as string | null };
        } catch (err) {
          return { key, pts: [] as DateValuePoint[], err: sanitizeErrorMessage(err) };
        }
      })
    ),
  ]);

  const yahoo = {} as CrossAssetSnapshotFile['yahoo'];
  for (const item of yahooEntries) {
    if (item.err) errors.push(`YAHOO:${item.key}: ${item.err}`);
    yahoo[item.key] =
      item.pts.length > 0 ? item.pts : existing?.yahoo?.[item.key] ?? [];
  }

  const hyOasPct =
    fredRes.map.BAMLH0A0HYM2.length > 0
      ? fredRes.map.BAMLH0A0HYM2
      : existing?.hyOasPct ?? [];
  const vixFred =
    fredRes.map.VIXCLS.length > 0 ? fredRes.map.VIXCLS : existing?.vixFred ?? [];
  const usdjpyFred =
    fredRes.map.DEXJPUS.length > 0 ? fredRes.map.DEXJPUS : existing?.usdjpyFred ?? [];

  const nowMs = Date.now();
  return {
    schemaVersion: 2,
    generatedAtIso: new Date(nowMs).toISOString(),
    generatedAtMs: nowMs,
    fredSource: fredRes.fredSource,
    hyOasPct,
    vixFred,
    usdjpyFred,
    yahoo,
    ...(errors.length > 0 ? { errors } : {}),
  };
}

// =============================================================================
// 5. SPOT BTC ETF FLOWS (BITBO PRIMARY + BGEOMETRICS FALLBACK + PAID HOOK)
// =============================================================================

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function parseBitboDateLabel(raw: string): string | null {
  const m = raw.trim().match(/^([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})$/);
  if (!m) return null;
  const mm = MONTH_MAP[m[1].toLowerCase()];
  if (!mm) return null;
  const dd = m[2].padStart(2, '0');
  return `${m[3]}-${mm}-${dd}`;
}

function getPreviousBusinessDayIso(msTimestamp: number): string {
  // Bitbo's inline ECharts timestamps are UTC-midnight of (US date + 1 day) and converted via
  // browser-local US timezone before shifting to the previous business day; shifting -5h (EST)
  // reproduces Bitbo's exact US market trading date (verified 1-to-1 against HTML table Totals).
  const d = new Date(msTimestamp - 5 * 3_600_000);
  const dow = d.getUTCDay();
  const shiftDays = dow === 0 ? 2 : dow === 1 ? 3 : 1;
  d.setUTCDate(d.getUTCDate() - shiftDays);
  return d.toISOString().slice(0, 10);
}

function parseNumericCell(raw: string): number | null {
  const cleaned = raw.replace(/[$,%\s,]/g, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned === 'N/A') return null;
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : null;
}

async function fetchBitboEtfFlows(
  btcPriceByDate: Map<string, number>,
  latestBtcPrice: number
): Promise<{ daily: EtfFlowDailyPoint[]; asOfDate: string }> {
  const res = await fetchWithTimeout('https://bitbo.io/treasuries/etf-flows/', {
    Accept: 'text/html,application/xhtml+xml',
  });
  if (!res.ok) {
    throw new Error(`Bitbo ETF HTTP ${res.status}`);
  }
  const html = await res.text();

  // A. Parse multi-month historical BTC net flow array embedded inside `displayUsdChart`:
  //    [ getPreviousBusinessDay(1797292800000), truncate(-8291 * 43370.79, 2) ]
  const btcByDate = new Map<string, number>();
  const histIdx = html.indexOf('historyUsd');
  if (histIdx >= 0) {
    const mergeIdx = html.indexOf('mergeConsecutiveSameDates', histIdx);
    const sliceEnd = mergeIdx > histIdx ? mergeIdx : Math.min(html.length, histIdx + 180_000);
    const snippet = html.slice(histIdx, sliceEnd);
    const tupleRegex =
      /getPreviousBusinessDay\(\s*(\d{12,14})\s*\)\s*,\s*truncate\(\s*([-+]?\d+(?:\.\d+)?)\s*\*\s*([-+]?\d+(?:\.\d+)?)/g;
    let match: RegExpExecArray | null;
    while ((match = tupleRegex.exec(snippet)) !== null) {
      const tsMs = Number(match[1]);
      const btcFlow = Number(match[2]);
      if (!Number.isFinite(tsMs) || !Number.isFinite(btcFlow)) continue;
      const date = getPreviousBusinessDayIso(tsMs);
      btcByDate.set(date, (btcByDate.get(date) ?? 0) + btcFlow);
    }
  }

  // B. Parse exact recent daily `US$m` rows from `<table class="stats-table larger-table">`
  const usdMByDate = new Map<string, number>();
  const unreportedDates = new Set<string>();
  const tblStart = html.indexOf('stats-table larger-table');
  if (tblStart >= 0) {
    const tblEnd = html.indexOf('</table>', tblStart);
    const tblHtml = tblEnd > tblStart ? html.slice(tblStart, tblEnd + 8) : html.slice(tblStart);
    const rowMatches = tblHtml.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
    for (let rIdx = 1; rIdx < rowMatches.length; rIdx++) {
      const cellMatches = rowMatches[rIdx].match(/<td[^>]*>[\s\S]*?<\/td>/gi) ?? [];
      if (cellMatches.length < 3) continue;
      const cells = cellMatches.map((c) => c.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
      const date = parseBitboDateLabel(cells[0]);
      if (!date) continue; // skips Total / Average / Maximum / Minimum summary rows

      const numericCells = cells.slice(1).map(parseNumericCell);
      const totalUsdM = numericCells[numericCells.length - 1];
      if (totalUsdM === null) continue;

      const fundVals = numericCells.slice(0, -1).filter((v): v is number => v !== null);
      const allFundsZero = fundVals.length > 0 && fundVals.every((v) => Math.abs(v) < 1e-6);
      if (rIdx === 1 && allFundsZero && Math.abs(totalUsdM) < 1e-6) {
        // Leading today placeholder row before US ETF issuers report EOD flows
        unreportedDates.add(date);
        continue;
      }
      usdMByDate.set(date, roundNum(totalUsdM, 2));
    }
  }

  // Merge all dates chronologically
  const allDates = new Set<string>([...btcByDate.keys(), ...usdMByDate.keys()]);
  for (const u of unreportedDates) {
    allDates.delete(u);
  }
  const sortedDates = Array.from(allDates).sort((a, b) => a.localeCompare(b));

  // Drop trailing zero-placeholder dates at the very end of the inline script array
  while (sortedDates.length > 5) {
    const last = sortedDates[sortedDates.length - 1];
    const hasUsd = usdMByDate.has(last);
    const btcVal = btcByDate.get(last) ?? 0;
    if (!hasUsd && Math.abs(btcVal) < 1e-6) {
      sortedDates.pop();
    } else {
      break;
    }
  }

  const lookupBtcPrice = (date: string): number => {
    const exact = btcPriceByDate.get(date);
    if (exact && exact > 0) return exact;
    // Search back up to 5 days for nearest daily BTC close
    const baseMs = Date.parse(`${date}T00:00:00Z`);
    if (Number.isFinite(baseMs)) {
      for (let d = 1; d <= 5; d++) {
        const prev = new Date(baseMs - d * 86_400_000).toISOString().slice(0, 10);
        const p = btcPriceByDate.get(prev);
        if (p && p > 0) return p;
      }
    }
    return latestBtcPrice > 0 ? latestBtcPrice : 60_000;
  };

  const daily: EtfFlowDailyPoint[] = [];
  for (const date of sortedDates) {
    const px = lookupBtcPrice(date);
    const hasBtc = btcByDate.has(date);
    const hasUsd = usdMByDate.has(date);

    let netFlowBtc: number | null = hasBtc ? roundNum(btcByDate.get(date)!, 2) : null;
    let netFlowUsdM: number | null = hasUsd ? usdMByDate.get(date)! : null;

    if (netFlowBtc === null && netFlowUsdM !== null && px > 0) {
      netFlowBtc = roundNum((netFlowUsdM * 1_000_000) / px, 2);
    }
    if (netFlowUsdM === null && netFlowBtc !== null && px > 0) {
      netFlowUsdM = roundNum((netFlowBtc * px) / 1_000_000, 2);
    }
    daily.push({ date, netFlowUsdM, netFlowBtc });
  }

  // Retain last 120 US trading days (~6 months) for clean compact snapshot & rich charts
  const trimmed = daily.slice(-120);
  const asOfDate = trimmed.length > 0 ? trimmed[trimmed.length - 1].date : todayUtcIso();
  return { daily: trimmed, asOfDate };
}

// =============================================================================
// 6. ON-CHAIN VALUATION (COINMETRICS + BGEOMETRICS + PAID GLASSNODE/CQ HOOKS)
// =============================================================================

interface CoinMetricsDailyRow {
  date: string;
  priceUsd: number;
  mvrv: number | null;
  splyCur: number | null;
  splyExNtv: number | null;
}

async function fetchCoinMetricsOnChain(days = 760): Promise<CoinMetricsDailyRow[]> {
  const startDate = isoDateDaysAgo(days);
  const url =
    `https://community-api.coinmetrics.io/v4/timeseries/asset-metrics` +
    `?assets=btc&metrics=PriceUSD,CapMVRVCur,SplyCur,SplyExNtv&frequency=1d` +
    `&start_time=${startDate}&page_size=2000`;
  const res = await fetchWithTimeout(url, { Accept: 'application/json' });
  if (!res.ok) {
    throw new Error(`CoinMetrics HTTP ${res.status}`);
  }
  const payload = (await res.json()) as {
    data?: Array<{
      time?: string;
      PriceUSD?: string;
      CapMVRVCur?: string;
      SplyCur?: string;
      SplyExNtv?: string;
    }>;
  };
  const out: CoinMetricsDailyRow[] = [];
  for (const row of payload.data ?? []) {
    if (!row.time) continue;
    const date = row.time.slice(0, 10);
    const priceUsd = Number(row.PriceUSD);
    if (!Number.isFinite(priceUsd) || priceUsd <= 0) continue;
    const mvrvRaw = Number(row.CapMVRVCur);
    const splyCurRaw = Number(row.SplyCur);
    const splyExRaw = Number(row.SplyExNtv);
    out.push({
      date,
      priceUsd,
      mvrv: Number.isFinite(mvrvRaw) && mvrvRaw > 0 ? roundNum(mvrvRaw, 4) : null,
      splyCur: Number.isFinite(splyCurRaw) && splyCurRaw > 0 ? splyCurRaw : null,
      splyExNtv: Number.isFinite(splyExRaw) && splyExRaw >= 0 ? splyExRaw : null,
    });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

function parseBGeometricsSeries(rawJson: unknown): DateValuePoint[] {
  const arr = Array.isArray(rawJson)
    ? rawJson
    : rawJson && typeof rawJson === 'object' && Array.isArray((rawJson as { data?: unknown }).data)
      ? ((rawJson as { data: unknown[] }).data)
      : [];
  const out: DateValuePoint[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const dateRaw = rec.d ?? rec.date ?? rec.time;
    if (typeof dateRaw !== 'string') continue;
    const date = dateRaw.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

    // Locate first numeric metric field (skipping metadata/timestamp keys)
    let val: number | null = null;
    for (const [k, v] of Object.entries(rec)) {
      if (k === 'd' || k === 'date' || k === 'time' || k === 'unixTs' || k === 'timestamp') {
        continue;
      }
      const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
      if (Number.isFinite(n)) {
        val = n;
        break;
      }
    }
    if (val !== null) {
      out.push({ date, value: roundNum(val, 4) });
    }
  }
  return normalizeDateSeries(out);
}

async function fetchBGeometricsEndpoint(path: string): Promise<{
  points: DateValuePoint[];
  rateLimited: boolean;
}> {
  const url = `https://bitcoin-data.com${path}`;
  const res = await fetchWithTimeout(url, { Accept: 'application/json' });
  if (res.status === 429) {
    return { points: [], rateLimited: true };
  }
  if (!res.ok) {
    throw new Error(`BGeometrics ${path} HTTP ${res.status}`);
  }
  const json: unknown = await res.json();
  return { points: parseBGeometricsSeries(json), rateLimited: false };
}

async function fetchGlassnodeMetric(
  endpoint: string,
  apiKey: string,
  lookbackDays = 540
): Promise<DateValuePoint[]> {
  const sinceSec = Math.floor((Date.now() - lookbackDays * 86_400_000) / 1000);
  const url =
    `https://api.glassnode.com/v1/metrics/${endpoint}` +
    `?a=BTC&i=24h&s=${sinceSec}&api_key=${encodeURIComponent(apiKey)}`;
  const res = await fetchWithTimeout(url, { Accept: 'application/json' });
  if (!res.ok) {
    throw new Error(`Glassnode ${endpoint} HTTP ${res.status}`);
  }
  const arr = (await res.json()) as Array<{ t?: number; v?: number }>;
  const out: DateValuePoint[] = [];
  for (const row of arr) {
    if (typeof row.t !== 'number' || typeof row.v !== 'number' || !Number.isFinite(row.v)) continue;
    const date = new Date(row.t * 1000).toISOString().slice(0, 10);
    out.push({ date, value: roundNum(row.v, 4) });
  }
  return normalizeDateSeries(out);
}

/**
 * Optional paid CryptoQuant adapter hook (activates automatically when CRYPTOQUANT_API_KEY is set).
 */
async function fetchCryptoQuantMetric(
  path: string,
  valueField: string,
  apiKey: string,
  limit = 400
): Promise<DateValuePoint[]> {
  const url = `https://api.cryptoquant.com/v1/btc/${path}?window=day&limit=${limit}`;
  const res = await fetchWithTimeout(url, {
    Accept: 'application/json',
    Authorization: `Bearer ${apiKey}`,
  });
  if (!res.ok) {
    throw new Error(`CryptoQuant ${path} HTTP ${res.status}`);
  }
  const payload = (await res.json()) as {
    result?: { data?: Array<Record<string, unknown>> };
  };
  const out: DateValuePoint[] = [];
  for (const row of payload.result?.data ?? []) {
    const rawDate = row.date ?? row.datetime;
    if (typeof rawDate !== 'string') continue;
    const date = rawDate.slice(0, 10);
    const val = Number(row[valueField]);
    if (!Number.isFinite(val)) continue;
    out.push({ date, value: roundNum(val, 4) });
  }
  return normalizeDateSeries(out);
}

/**
 * Computes transparent CoinMetrics-derived STH 155D cost-basis proxy, STH-SOPR proxy,
 * and Off-Exchange Cold-Storage 30D Net Position Change fallback when paid keys are absent
 * and BGeometrics free-tier 10 req/hr quota is exhausted.
 */
function deriveCoinMetricsOnChainProxy(rows: CoinMetricsDailyRow[]): {
  mvrv: DateValuePoint[];
  sthRealizedPrice: DateValuePoint[];
  sthSopr: DateValuePoint[];
  lthNetPositionChange30d: DateValuePoint[];
  asOfDate: string;
} {
  const mvrv: DateValuePoint[] = [];
  const sthRealizedPrice: DateValuePoint[] = [];
  const sthSopr: DateValuePoint[] = [];
  const lthNetPositionChange30d: DateValuePoint[] = [];

  const coldSupplyByIdx: Array<number | null> = rows.map((r) =>
    r.splyCur !== null && r.splyExNtv !== null ? r.splyCur - r.splyExNtv : null
  );

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.mvrv !== null) {
      mvrv.push({ date: r.date, value: r.mvrv });
    }

    // 155-day linearly recency-weighted cost-basis proxy
    if (i >= 30) {
      const start = Math.max(0, i - 154);
      let wSum = 0;
      let wpSum = 0;
      for (let j = start; j <= i; j++) {
        const w = j - start + 1;
        wSum += w;
        wpSum += w * rows[j].priceUsd;
      }
      if (wSum > 0) {
        const sthRp = wpSum / wSum;
        sthRealizedPrice.push({ date: r.date, value: roundNum(sthRp, 2) });
        sthSopr.push({ date: r.date, value: roundNum(r.priceUsd / sthRp, 4) });
      }
    }

    // 30-day change in off-exchange cold-storage supply (BTC)
    if (i >= 30) {
      const nowCold = coldSupplyByIdx[i];
      const prevCold = coldSupplyByIdx[i - 30];
      if (nowCold !== null && prevCold !== null) {
        lthNetPositionChange30d.push({
          date: r.date,
          value: roundNum(nowCold - prevCold, 1),
        });
      }
    }
  }

  const keep = 400;
  const asOfDate = rows.length > 0 ? rows[rows.length - 1].date : todayUtcIso();
  return {
    mvrv: mvrv.slice(-keep),
    sthRealizedPrice: sthRealizedPrice.slice(-keep),
    sthSopr: sthSopr.slice(-keep),
    lthNetPositionChange30d: lthNetPositionChange30d.slice(-keep),
    asOfDate,
  };
}

async function fetchGateOiHistoryDaily(limit = 60): Promise<DateValuePoint[]> {
  const url = `https://api.gateio.ws/api/v4/futures/usdt/contract_stats?contract=BTC_USDT&interval=1d&limit=${limit}`;
  const res = await fetchWithTimeout(url, { Accept: 'application/json' });
  if (!res.ok) {
    throw new Error(`Gate OI stats HTTP ${res.status}`);
  }
  const rows = (await res.json()) as Array<{
    time?: number;
    open_interest_usd?: number | string;
  }>;
  const out: DateValuePoint[] = [];
  for (const row of rows) {
    if (typeof row.time !== 'number') continue;
    const oiUsd = Number(row.open_interest_usd);
    if (!Number.isFinite(oiUsd) || oiUsd <= 0) continue;
    const date = new Date(row.time * 1000).toISOString().slice(0, 10);
    out.push({ date, value: roundNum(oiUsd, 0) });
  }
  return normalizeDateSeries(out);
}

export async function fetchOnChainFlowsSnapshotFile(
  env: BtcOracleServerEnv = readServerEnv(),
  existing?: OnChainFlowsSnapshotFile | null
): Promise<OnChainFlowsSnapshotFile> {
  const errors: string[] = [];

  // 1. CoinMetrics daily BTC price + T-1 MVRV + off-exchange supply (fast, reliable, 6000 req/hr)
  let cmRows: CoinMetricsDailyRow[] = [];
  try {
    cmRows = await fetchCoinMetricsOnChain(760);
  } catch (err) {
    errors.push(`COINMETRICS: ${sanitizeErrorMessage(err)}`);
  }

  const btcPriceByDate = new Map<string, number>();
  for (const r of cmRows) {
    btcPriceByDate.set(r.date, r.priceUsd);
  }
  const latestBtcPrice = cmRows.length > 0 ? cmRows[cmRows.length - 1].priceUsd : 60_000;

  // 2. Fetch Bitbo ETF flows + Gate.io daily OI history in parallel
  const [etfRes, oiHistoryRes] = await Promise.all([
    fetchBitboEtfFlows(btcPriceByDate, latestBtcPrice).catch((err) => {
      errors.push(`BITBO_ETF: ${sanitizeErrorMessage(err)}`);
      return null;
    }),
    fetchGateOiHistoryDaily(60).catch((err) => {
      errors.push(`GATE_OI: ${sanitizeErrorMessage(err)}`);
      return [] as DateValuePoint[];
    }),
  ]);

  let etfDaily = etfRes?.daily ?? [];
  let etfSource = 'BITBO';
  let etfTier: 'FREE' | 'PAID_KEY' = 'FREE';
  let etfAsOf = etfRes?.asOfDate ?? todayUtcIso();

  // Optional CoinGlass paid ETF hook if key supplied and Bitbo ever fails
  if (etfDaily.length === 0 && env.coinglassApiKey) {
    try {
      const cgRes = await fetchWithTimeout(
        'https://open-api-v3.coinglass.com/api/etf/bitcoin/flow-history',
        { Accept: 'application/json', 'CG-API-KEY': env.coinglassApiKey }
      );
      if (cgRes.ok) {
        const cgJson = (await cgRes.json()) as {
          data?: Array<{ timestamp?: number; flow_usd?: number }>;
        };
        const parsed: EtfFlowDailyPoint[] = [];
        for (const item of cgJson.data ?? []) {
          if (typeof item.timestamp !== 'number' || typeof item.flow_usd !== 'number') continue;
          const date = new Date(item.timestamp).toISOString().slice(0, 10);
          const px = btcPriceByDate.get(date) ?? latestBtcPrice;
          parsed.push({
            date,
            netFlowUsdM: roundNum(item.flow_usd / 1_000_000, 2),
            netFlowBtc: px > 0 ? roundNum(item.flow_usd / px, 2) : null,
          });
        }
        if (parsed.length > 0) {
          etfDaily = parsed.sort((a, b) => a.date.localeCompare(b.date)).slice(-120);
          etfSource = 'COINGLASS';
          etfTier = 'PAID_KEY';
          etfAsOf = etfDaily[etfDaily.length - 1].date;
        }
      }
    } catch (err) {
      errors.push(`COINGLASS_ETF: ${sanitizeErrorMessage(err)}`);
    }
  }

  // Fallback to BGeometrics ETF flows or prior disk snapshot if Bitbo unavailable
  let bgeoRateLimited = false;
  if (etfDaily.length === 0) {
    try {
      const bgEtf = await fetchBGeometricsEndpoint('/v1/etf-flow-btc');
      if (bgEtf.rateLimited) {
        bgeoRateLimited = true;
      } else if (bgEtf.points.length > 0) {
        etfDaily = bgEtf.points.slice(-120).map((pt) => {
          const px = btcPriceByDate.get(pt.date) ?? latestBtcPrice;
          return {
            date: pt.date,
            netFlowBtc: pt.value,
            netFlowUsdM: px > 0 ? roundNum((pt.value * px) / 1_000_000, 2) : null,
          };
        });
        etfSource = 'BGEOMETRICS';
        etfAsOf = etfDaily[etfDaily.length - 1].date;
      }
    } catch (err) {
      errors.push(`BGEOMETRICS_ETF: ${sanitizeErrorMessage(err)}`);
    }
  }

  if (etfDaily.length === 0 && existing?.etfFlows?.daily?.length) {
    etfDaily = existing.etfFlows.daily;
    etfSource = existing.etfFlows.source;
    etfTier = existing.etfFlows.tier;
    etfAsOf = existing.etfFlows.asOfDate;
  }

  // 3. On-Chain Valuation Series (Paid Glassnode/CryptoQuant -> Free BGeometrics STH + CoinMetrics T-1 MVRV/Cold-Storage)
  const cmDerived = deriveCoinMetricsOnChainProxy(cmRows);

  let onchainSource = 'COINMETRICS_PROXY';
  let onchainTier: 'FREE' | 'PAID_KEY' = 'FREE';
  let isDelayedFreeTier = false;
  let mvrvIsEntityAdjusted = false;
  let sthIsProxy = true;
  let lthSource = 'COINMETRICS_COLD_STORAGE_PROXY';
  let lthIsProxy = true;

  let mvrvSeries: DateValuePoint[] = [];
  let sthRpSeries: DateValuePoint[] = [];
  let sthSoprSeries: DateValuePoint[] = [];
  let lthChangeSeries: DateValuePoint[] = [];

  // 3A. Paid Glassnode Tier (T-0 Entity-Adjusted)
  if (env.glassnodeApiKey) {
    try {
      const [gnMvrv, gnSthRp, gnSthSopr, gnLth] = await Promise.all([
        fetchGlassnodeMetric('market/mvrv_account_based', env.glassnodeApiKey),
        fetchGlassnodeMetric('indicators/realized_price_sth', env.glassnodeApiKey),
        fetchGlassnodeMetric('indicators/sopr_less_155', env.glassnodeApiKey),
        fetchGlassnodeMetric('supply/lth_net_position_change', env.glassnodeApiKey),
      ]);
      if (gnMvrv.length > 0 && gnSthRp.length > 0) {
        mvrvSeries = gnMvrv.slice(-400);
        sthRpSeries = gnSthRp.slice(-400);
        sthSoprSeries = gnSthSopr.slice(-400);
        lthChangeSeries = gnLth.slice(-400);
        onchainSource = 'GLASSNODE';
        onchainTier = 'PAID_KEY';
        isDelayedFreeTier = false;
        mvrvIsEntityAdjusted = true;
        sthIsProxy = false;
        lthSource = 'GLASSNODE';
        lthIsProxy = false;
      }
    } catch (err) {
      errors.push(`GLASSNODE: ${sanitizeErrorMessage(err)}`);
    }
  }

  // 3B. Paid CryptoQuant Tier (if Glassnode absent/failed)
  if (mvrvSeries.length === 0 && env.cryptoquantApiKey) {
    try {
      const [cqMvrv, cqSopr] = await Promise.all([
        fetchCryptoQuantMetric('market-indicator/mvrv', 'mvrv', env.cryptoquantApiKey),
        fetchCryptoQuantMetric('market-indicator/sopr', 'sth_sopr', env.cryptoquantApiKey),
      ]);
      if (cqMvrv.length > 0) {
        mvrvSeries = cqMvrv.slice(-400);
        sthSoprSeries = cqSopr.slice(-400);
        onchainSource = 'CRYPTOQUANT';
        onchainTier = 'PAID_KEY';
        isDelayedFreeTier = false;
        mvrvIsEntityAdjusted = true;
      }
    } catch (err) {
      errors.push(`CRYPTOQUANT: ${sanitizeErrorMessage(err)}`);
    }
  }

  // 3C. Free-First Tier:
  // - MVRV uses live T-1 CoinMetrics Network MVRV (`CapMVRVCur`, 6,000 req/hr, mvrvIsEntityAdjusted: false)
  // - STH-RP & STH-SOPR query ONLY 2 BGeometrics endpoints (respecting 10 req/hr & 15 req/day free quota)
  // - LTH 30D uses CoinMetrics Off-Exchange Cold Storage Proxy (`SplyCur - SplyExNtv`, lthIsProxy: true)
  const hasCachedBgeoSth =
    existing?.onchain?.source === 'BGEOMETRICS' &&
    existing.onchain.sthRealizedPrice.length > 10 &&
    existing.onchain.sthSopr.length > 10;

  if (sthRpSeries.length === 0 && !bgeoRateLimited) {
    const bgSpecs = [
      { key: 'sthRp' as const, path: '/v1/sth-realized-price' },
      { key: 'sthSopr' as const, path: '/v1/sth-sopr' },
    ];
    const bgResults: Partial<Record<'sthRp' | 'sthSopr', DateValuePoint[]>> = {};
    for (let idx = 0; idx < bgSpecs.length; idx++) {
      if (idx > 0) await sleepMs(650);
      try {
        const res = await fetchBGeometricsEndpoint(bgSpecs[idx].path);
        if (res.rateLimited) {
          bgeoRateLimited = true;
          if (!hasCachedBgeoSth) {
            errors.push('BGEOMETRICS: 429 quota reached (falling back to 155D STH proxy)');
          }
          break;
        }
        bgResults[bgSpecs[idx].key] = res.points.slice(-400);
      } catch (err) {
        errors.push(`BGEOMETRICS:${bgSpecs[idx].key}: ${sanitizeErrorMessage(err)}`);
      }
    }

    if (
      (bgResults.sthRp?.length ?? 0) > 10 &&
      (bgResults.sthSopr?.length ?? 0) > 10
    ) {
      onchainSource = 'BGEOMETRICS';
      onchainTier = 'FREE';
      isDelayedFreeTier = true;
      sthIsProxy = false;
      sthRpSeries = bgResults.sthRp ?? [];
      sthSoprSeries = bgResults.sthSopr ?? [];
    }
  }

  // Cleanly preserve valid cached BGeometrics STH cohort series when 429-limited (keeps true sthAsOfDate & 7D lag)
  if (sthRpSeries.length === 0 && hasCachedBgeoSth && existing) {
    onchainSource = 'BGEOMETRICS';
    onchainTier = existing.onchain.tier;
    isDelayedFreeTier = true;
    sthIsProxy = false;
    sthRpSeries = existing.onchain.sthRealizedPrice;
    sthSoprSeries = existing.onchain.sthSopr;
  }

  // Fill MVRV, LTH Cold-Storage Proxy, and fallback 155D STH proxy from CoinMetrics T-1
  if (mvrvSeries.length === 0) {
    mvrvSeries = cmDerived.mvrv;
    mvrvIsEntityAdjusted = false;
  }
  if (sthRpSeries.length === 0) {
    sthRpSeries = cmDerived.sthRealizedPrice;
    onchainSource = 'COINMETRICS_PROXY';
    isDelayedFreeTier = false;
    sthIsProxy = true;
  }
  if (sthSoprSeries.length === 0) {
    sthSoprSeries = cmDerived.sthSopr;
  }
  if (lthChangeSeries.length === 0) {
    lthChangeSeries = cmDerived.lthNetPositionChange30d;
    lthSource = 'COINMETRICS_COLD_STORAGE_PROXY';
    lthIsProxy = true;
  }

  const mvrvAsOfDate = mvrvSeries[mvrvSeries.length - 1]?.date ?? cmDerived.asOfDate;
  const sthAsOfDate = sthRpSeries[sthRpSeries.length - 1]?.date ?? cmDerived.asOfDate;
  const lthAsOfDate = lthChangeSeries[lthChangeSeries.length - 1]?.date ?? cmDerived.asOfDate;
  const latestOnChainDate = sthAsOfDate;
  const lagDays = computeLagDays(sthAsOfDate);

  const oiHistoryDaily =
    oiHistoryRes.length > 0 ? oiHistoryRes : existing?.oiHistoryDaily ?? [];

  const nowMs = Date.now();
  return {
    schemaVersion: 2,
    generatedAtIso: new Date(nowMs).toISOString(),
    generatedAtMs: nowMs,
    etfFlows: {
      source: etfSource,
      tier: etfTier,
      asOfDate: etfAsOf,
      daily: etfDaily,
    },
    onchain: {
      source: onchainSource,
      tier: onchainTier,
      isDelayedFreeTier,
      lagDays,
      asOfDate: latestOnChainDate,
      mvrvIsEntityAdjusted,
      mvrvAsOfDate,
      sthIsProxy,
      sthAsOfDate,
      lthSource,
      lthIsProxy,
      lthAsOfDate,
      mvrv: mvrvSeries,
      sthRealizedPrice: sthRpSeries,
      sthSopr: sthSoprSeries,
      lthNetPositionChange30d: lthChangeSeries,
    },
    oiHistoryDaily,
    ...(errors.length > 0 ? { errors } : {}),
  };
}
