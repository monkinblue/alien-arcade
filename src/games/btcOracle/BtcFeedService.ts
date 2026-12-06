import {
  computeCirculatingBtcFromHeight,
  computeDailyIndicators,
  computeHashrateRibbons,
  computeMetricsSnapshot,
  formatDateUtc,
} from './BtcMetricsEngine';
import {
  ABOVE_GROUND_GOLD_OZ,
  BTC_MAX_SUPPLY,
  type BtcFeedEvents,
  type BtcOracleDataState,
  type ConfirmedBlockInfo,
  type CorporateTreasuriesSummary,
  type CorporateTreasuryEntry,
  type FearGreedPoint,
  type FearGreedSummary,
  type FeedHealthEntry,
  type FeedHealthMap,
  type FeedKey,
  type FeedStatus,
  type LiveSpotSnapshot,
  type MempoolProjectedBlock,
  type MempoolSnapshot,
  type RawDailyCandle,
  type RiskZoneLabel,
} from './types';

const CACHE_STORAGE_KEY = 'muthur_btc_oracle_cache_v1';
const COINGECKO_MIN_INTERVAL_MS = 6 * 60 * 1000; // 6 min to stay comfortably under CoinGecko free rate limits
const FETCH_TIMEOUT_MS = 10_000;
const DAY_SEC = 86_400;

// Verified CORS-enabled endpoints (zero custom headers so all GETs remain CORS simple requests)
const URL_BLOCKCHAIN_HISTORY =
  'https://api.blockchain.info/charts/market-price?timespan=all&sampled=false&format=json&cors=true';
const URL_KRAKEN_OHLC = 'https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1440';
const URL_COINMETRICS_HISTORY =
  'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=PriceUSD,IssTotUSD,SplyCur&frequency=1d&start_time=2010-07-18&page_size=10000';
const URL_BITSTAMP_OHLC = 'https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400&limit=1000';
const URL_COINBASE_CANDLES =
  'https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400';

const URL_KRAKEN_TICKER = 'https://api.kraken.com/0/public/Ticker?pair=XBTUSD,PAXGUSD,ETHXBT';
const URL_COINBASE_STATS = 'https://api.exchange.coinbase.com/products/BTC-USD/stats';
const URL_COINBASE_ETHBTC = 'https://api.exchange.coinbase.com/products/ETH-BTC/ticker';
const URL_COINPAPRIKA_BTC = 'https://api.coinpaprika.com/v1/tickers/btc-bitcoin';
const URL_MEMPOOL_PRICES = 'https://mempool.space/api/v1/prices';
const URL_GOLD_XAU = 'https://api.gold-api.com/price/XAU';

const URL_MEMPOOL_FEES = 'https://mempool.space/api/v1/fees/recommended';
const URL_MEMPOOL_BLOCKS = 'https://mempool.space/api/v1/blocks';
const URL_MEMPOOL_PROJECTED = 'https://mempool.space/api/v1/fees/mempool-blocks';
const URL_MEMPOOL_DIFFICULTY = 'https://mempool.space/api/v1/difficulty-adjustment';
const URL_MEMPOOL_HASHRATE = 'https://mempool.space/api/v1/mining/hashrate/1y';
const URL_BLOCKCHAIN_HASHRATE =
  'https://api.blockchain.info/charts/hash-rate?timespan=2years&format=json&cors=true';
const URL_MEMPOOL_TIP_HEIGHT = 'https://mempool.space/api/blocks/tip/height';

const URL_FNG = 'https://api.alternative.me/fng/?limit=365';
const URL_COINGECKO_GLOBAL = 'https://api.coingecko.com/api/v3/global';
const URL_COINGECKO_TREASURIES =
  'https://api.coingecko.com/api/v3/companies/public_treasury/bitcoin';
const URL_COINGECKO_SIMPLE =
  'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,pax-gold,ethereum&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true&include_market_cap=true';

const WS_COINBASE = 'wss://ws-feed.exchange.coinbase.com';
const WS_KRAKEN = 'wss://ws.kraken.com/v2';
const WS_BITSTAMP = 'wss://ws.bitstamp.net';
const WS_MEMPOOL = 'wss://mempool.space/api/v1/ws';

type SpotWsProvider = 'COINBASE' | 'KRAKEN' | 'BITSTAMP';
const SPOT_WS_PROVIDERS: readonly SpotWsProvider[] = ['COINBASE', 'KRAKEN', 'BITSTAMP'];

// Emergency offline historical anchors (ONLY used during pre-network hydration or if ALL live APIs fail)
const EMERGENCY_ARCHIVE_ANCHORS: ReadonlyArray<readonly [string, number]> = [
  ['2011-01-01', 0.3],
  ['2011-06-08', 29.6],
  ['2011-11-18', 2.1],
  ['2012-11-28', 12.3],
  ['2013-04-09', 230],
  ['2013-11-30', 1150],
  ['2015-01-14', 178],
  ['2016-07-09', 650],
  ['2017-01-01', 998],
  ['2017-06-11', 2950],
  ['2017-12-17', 19665],
  ['2018-12-15', 3200],
  ['2019-06-26', 12900],
  ['2020-03-12', 4950],
  ['2020-05-11', 8600],
  ['2020-12-31', 28990],
  ['2021-04-14', 63500],
  ['2021-07-20', 29800],
  ['2021-11-10', 68790],
  ['2022-06-18', 18900],
  ['2022-11-21', 15750],
  ['2023-07-01', 30600],
  ['2024-03-14', 73100],
  ['2024-04-20', 64900],
  ['2024-08-05', 54000],
  ['2024-12-17', 106100],
  ['2025-04-08', 76300],
  ['2025-10-06', 126198],
  ['2026-02-01', 84000],
  ['2026-06-01', 68000],
  ['2026-11-01', 52000],
];

// Fallback public treasury archive (ONLY used if CoinGecko is unreachable / rate-limited & no cache exists)
const FALLBACK_TREASURY_COMPANIES: ReadonlyArray<{
  name: string;
  ticker: string;
  country: string;
  btcHoldings: number;
  entryValueUsd: number | null;
}> = [
  { name: 'Strategy (MicroStrategy)', ticker: 'MSTR', country: 'US', btcHoldings: 499_096, entryValueUsd: 33_100_000_000 },
  { name: 'MARA Holdings', ticker: 'MARA', country: 'US', btcHoldings: 46_374, entryValueUsd: null },
  { name: 'Riot Platforms', ticker: 'RIOT', country: 'US', btcHoldings: 18_692, entryValueUsd: null },
  { name: 'CleanSpark', ticker: 'CLSK', country: 'US', btcHoldings: 11_177, entryValueUsd: null },
  { name: 'Tesla', ticker: 'TSLA', country: 'US', btcHoldings: 11_509, entryValueUsd: 336_000_000 },
  { name: 'Hut 8 Mining', ticker: 'HUT', country: 'US', btcHoldings: 10_237, entryValueUsd: null },
  { name: 'Coinbase Global', ticker: 'COIN', country: 'US', btcHoldings: 9_480, entryValueUsd: null },
  { name: 'Block, Inc.', ticker: 'XYZ', country: 'US', btcHoldings: 8_485, entryValueUsd: 220_000_000 },
  { name: 'Galaxy Digital', ticker: 'GLXY', country: 'CA', btcHoldings: 8_100, entryValueUsd: null },
  { name: 'Metaplanet', ticker: '3350.T', country: 'JP', btcHoldings: 2_888, entryValueUsd: null },
];

function num(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number.parseFloat(v) : Number.NaN;
  return Number.isFinite(n) ? n : fallback;
}

function roundFeeRate(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0;
  return v < 1 ? Math.round(v * 100) / 100 : Math.round(v * 10) / 10;
}

function mergeConfirmedBlocks(
  existing: readonly ConfirmedBlockInfo[],
  incoming: readonly ConfirmedBlockInfo[],
  maxCount = 10
): ConfirmedBlockInfo[] {
  const byHeight = new Map<number, ConfirmedBlockInfo>();
  for (let i = 0; i < existing.length; i++) {
    const b = existing[i];
    if (b && b.height > 0) byHeight.set(b.height, b);
  }
  for (let i = 0; i < incoming.length; i++) {
    const b = incoming[i];
    if (b && b.height > 0) byHeight.set(b.height, b);
  }
  return Array.from(byHeight.values())
    .sort((a, b) => b.height - a.height)
    .slice(0, maxCount);
}

function buildEmergencyArchiveCandles(): RawDailyCandle[] {
  const out: RawDailyCandle[] = [];
  for (let i = 0; i < EMERGENCY_ARCHIVE_ANCHORS.length - 1; i++) {
    const [d1, p1] = EMERGENCY_ARCHIVE_ANCHORS[i];
    const [d2, p2] = EMERGENCY_ARCHIVE_ANCHORS[i + 1];
    const t1 = Math.floor(Date.parse(`${d1}T00:00:00Z`) / 1000);
    const t2 = Math.floor(Date.parse(`${d2}T00:00:00Z`) / 1000);
    const steps = Math.max(1, Math.round((t2 - t1) / DAY_SEC));
    const logP1 = Math.log(Math.max(0.01, p1));
    const logP2 = Math.log(Math.max(0.01, p2));

    for (let s = 0; s < steps; s++) {
      const frac = s / steps;
      const ts = t1 + s * DAY_SEC;
      // Smooth log interpolation with tiny deterministic micro-variation for non-zero volatility
      const wave = Math.sin(ts * 0.00017) * 0.025 + Math.cos(ts * 0.00043) * 0.015;
      const close = Math.exp(logP1 + (logP2 - logP1) * frac + wave);
      out.push({
        timestampSec: ts,
        dateStr: formatDateUtc(ts),
        open: close,
        high: close * 1.015,
        low: close * 0.985,
        close,
        volume: 0,
      });
    }
  }
  const last = EMERGENCY_ARCHIVE_ANCHORS[EMERGENCY_ARCHIVE_ANCHORS.length - 1];
  const lastTs = Math.floor(Date.parse(`${last[0]}T00:00:00Z`) / 1000);
  out.push({
    timestampSec: lastTs,
    dateStr: last[0],
    open: last[1],
    high: last[1] * 1.01,
    low: last[1] * 0.99,
    close: last[1],
    volume: 0,
  });
  return out;
}

function createInitialHealth(): FeedHealthMap {
  const make = (key: FeedKey, label: string): FeedHealthEntry => ({
    key,
    label,
    status: 'LOADING',
    source: 'SYNCING...',
    lastUpdatedMs: 0,
    errorMsg: null,
  });
  return {
    spot: make('spot', 'SPOT STREAM'),
    history: make('history', 'DAILY HISTORY'),
    mempool: make('mempool', 'MEMPOOL & BLOCKS'),
    fng: make('fng', 'FEAR & GREED'),
    global: make('global', 'GLOBAL DOMINANCE'),
    treasuries: make('treasuries', 'TREASURIES'),
    gold: make('gold', 'GOLD XAU'),
  };
}

function buildTreasurySummary(
  entries: CorporateTreasuryEntry[],
  spotPrice: number,
  isLive: boolean,
  sourceLabel: string,
  asOfDate: string
): CorporateTreasuriesSummary {
  const safePrice = Math.max(1, spotPrice);
  let totalBtc = 0;
  let totalUsd = 0;
  const revalued = entries.map((e) => {
    const usdValue = e.btcHoldings * safePrice;
    totalBtc += e.btcHoldings;
    totalUsd += usdValue;
    return {
      ...e,
      usdValue,
      pctOf21M: (e.btcHoldings / BTC_MAX_SUPPLY) * 100,
    };
  });
  return {
    entries: revalued,
    totalBtc,
    totalUsd,
    pctOf21M: (totalBtc / BTC_MAX_SUPPLY) * 100,
    isLive,
    sourceLabel,
    asOfDate,
  };
}

interface PersistedOracleCache {
  savedAtMs: number;
  coingeckoSavedAtMs: number;
  spotPrice: number;
  change24hPct: number;
  high24h: number;
  low24h: number;
  vol24hUsd: number;
  vol24hBtc: number;
  btcDominance: number | null;
  ethBtc: number | null;
  goldPriceUsd: number | null;
  historySource: string;
  /** Compact tuples: [tsSec, open, high, low, close, volume] */
  rawCandles: Array<[number, number, number, number, number, number]>;
  mempool: MempoolSnapshot;
  fearGreed: FearGreedSummary;
  treasuries: CorporateTreasuriesSummary;
}

/**
 * Resilient multi-provider browser-CORS Live Telemetry & WebSocket Service for Slot 06 ("BITCOIN ORACLE").
 *
 * - Primary History: Blockchain.com (2010..today) overlaid with Kraken 721D true OHLCV; fallback CoinMetrics -> Bitstamp -> Coinbase.
 * - Primary Spot WS: Coinbase Exchange -> Kraken v2 -> Bitstamp, with automatic exponential-backoff reconnect & Kraken/Coinbase REST polling fallback.
 * - Live On-Chain: Mempool.space WebSocket (instant new mined block detection + mempool blocks) + Mempool.space REST (fees, blocks, difficulty, 1Y hashrate).
 * - Macro: Fear & Greed (alternative.me), Gold (gold-api.com -> Kraken PAXG), ETH/BTC (Kraken -> Coinbase), CoinGecko Global Dominance & Corporate Treasuries (rate-limit-safe cached).
 * - Zero leaks: stop() closes all WebSockets, clears all timers, and aborts all pending fetches.
 */
export class BtcFeedService {
  private events: BtcFeedEvents;
  private listeners = new Set<(state: BtcOracleDataState) => void>();

  private state: BtcOracleDataState;
  private rawCandles: RawDailyCandle[] = [];
  private historySource = 'OFFLINE ARCHIVE';
  private isArchiveFallback = true;

  private started = false;
  private generation = 0;
  private activeControllers = new Set<AbortController>();

  // WebSocket handles & reconnect timers
  private spotWs: WebSocket | null = null;
  private spotWsProviderIdx = 0;
  private spotWsBackoffMs = 1500;
  private spotWsReconnectTimer: number | null = null;

  private mempoolWs: WebSocket | null = null;
  private mempoolWsBackoffMs = 2000;
  private mempoolWsReconnectTimer: number | null = null;

  // Periodic REST poll timers & throttles
  private spotRestTimer: number | null = null;
  private mempoolRestTimer: number | null = null;
  private macroRestTimer: number | null = null;
  private persistTimer: number | null = null;

  private lastMetricsRecomputeMs = 0;
  private lastCoingeckoFetchMs = 0;
  private lastKnownRiskZone: RiskZoneLabel | null = null;

  constructor(events: BtcFeedEvents = {}) {
    this.events = events;
    this.state = this.createInitialState();
    this.hydrateFromCache();
  }

  public getState(): BtcOracleDataState {
    return this.state;
  }

  public subscribe(listener: (state: BtcOracleDataState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public start(): void {
    if (this.started) return;
    this.started = true;
    this.generation++;
    const gen = this.generation;

    // 1. Fire live REST hydration concurrently (zero custom headers -> CORS simple requests)
    void this.fetchSpotAndMacroRest(gen);
    void this.fetchHistory(gen);
    void this.fetchMempoolRest(gen);
    void this.fetchFearGreed(gen);
    void this.fetchCoinGeckoGlobalAndTreasuries(gen, false);

    // 2. Open streaming WebSockets (Spot + Mempool live blocks)
    this.connectSpotWs(gen);
    this.connectMempoolWs(gen);

    // 3. Schedule steady fallback/refresh polls
    this.spotRestTimer = window.setInterval(() => {
      if (!this.started || this.generation !== gen) return;
      // Poll spot REST every 14s when WS isn't LIVE, or every ~42s to refresh Gold & ETH/BTC
      const wsLive = this.state.spot.wsStatus === 'LIVE';
      const staleSpot = Date.now() - this.state.spot.lastTickMs > 20_000;
      if (!wsLive || staleSpot) {
        void this.fetchSpotAndMacroRest(gen);
      }
    }, 14_000);

    this.mempoolRestTimer = window.setInterval(() => {
      if (!this.started || this.generation !== gen) return;
      void this.fetchMempoolRest(gen);
    }, 45_000);

    this.macroRestTimer = window.setInterval(() => {
      if (!this.started || this.generation !== gen) return;
      void this.fetchSpotAndMacroRest(gen);
      void this.fetchFearGreed(gen);
      void this.fetchCoinGeckoGlobalAndTreasuries(gen, false);
    }, 3 * 60_000);
  }

  public stop(): void {
    if (!this.started) return;
    this.started = false;
    this.generation++;

    // Abort all in-flight fetches
    for (const ctrl of this.activeControllers) {
      try {
        ctrl.abort();
      } catch {
        // Ignore
      }
    }
    this.activeControllers.clear();

    // Clear timers
    for (const timer of [
      this.spotWsReconnectTimer,
      this.mempoolWsReconnectTimer,
      this.spotRestTimer,
      this.mempoolRestTimer,
      this.macroRestTimer,
      this.persistTimer,
    ]) {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    }
    this.spotWsReconnectTimer = null;
    this.mempoolWsReconnectTimer = null;
    this.spotRestTimer = null;
    this.mempoolRestTimer = null;
    this.macroRestTimer = null;
    this.persistTimer = null;

    // Close WebSockets cleanly
    this.closeSocket(this.spotWs);
    this.spotWs = null;
    this.closeSocket(this.mempoolWs);
    this.mempoolWs = null;
  }

  public refreshAll(): void {
    if (!this.started) return;
    const gen = this.generation;
    void this.fetchSpotAndMacroRest(gen);
    void this.fetchHistory(gen);
    void this.fetchMempoolRest(gen);
    void this.fetchFearGreed(gen);
    void this.fetchCoinGeckoGlobalAndTreasuries(gen, true);
    if (!this.spotWs || this.spotWs.readyState !== WebSocket.OPEN) {
      this.spotWsBackoffMs = 1500;
      this.connectSpotWs(gen);
    }
    if (!this.mempoolWs || this.mempoolWs.readyState !== WebSocket.OPEN) {
      this.mempoolWsBackoffMs = 2000;
      this.connectMempoolWs(gen);
    }
  }

  // ===========================================================================
  // INITIAL STATE & LOCALSTORAGE CACHE HYDRATION
  // ===========================================================================

  private createInitialState(): BtcOracleDataState {
    const archiveCandles = buildEmergencyArchiveCandles();
    this.rawCandles = archiveCandles;
    this.isArchiveFallback = true;
    this.historySource = 'OFFLINE ARCHIVE';

    const defaultFng: FearGreedSummary = {
      value: 50,
      label: 'Neutral',
      prevDayValue: null,
      prevWeekValue: null,
      history30d: [],
      history365d: [],
      isLive: false,
      lastUpdatedMs: 0,
    };

    const computedHistory = computeDailyIndicators(archiveCandles);
    const seedPrice = computedHistory[computedHistory.length - 1]?.close ?? 65_000;
    const seedHeight = 890_000;
    const metrics = computeMetricsSnapshot(
      computedHistory,
      seedPrice,
      defaultFng,
      seedHeight,
      600_000,
      true
    );
    const circ = computeCirculatingBtcFromHeight(seedHeight);
    const defaultGoldPrice = 2_900;
    const goldMarketCapUsd = ABOVE_GROUND_GOLD_OZ * defaultGoldPrice;

    const spot: LiveSpotSnapshot = {
      price: seedPrice,
      change24hPct: 0,
      high24h: seedPrice * 1.01,
      low24h: seedPrice * 0.99,
      vol24hUsd: 0,
      vol24hBtc: 0,
      marketCap: seedPrice * circ,
      fdv21m: seedPrice * BTC_MAX_SUPPLY,
      btcDominance: null,
      ethBtc: null,
      goldPriceUsd: null,
      btcGoldOz: null,
      goldMarketCapUsd,
      btcPctOfGold: null,
      satsPerDollar: Math.round(100_000_000 / Math.max(1, seedPrice)),
      wsStatus: 'CONNECTING',
      wsSource: 'CONNECTING...',
      lastTickMs: 0,
      lastTickDir: 0,
      recentTrades: [],
      tickSparkline: [seedPrice],
    };

    const mempool: MempoolSnapshot = {
      blockHeight: seedHeight,
      feeRecommended: { fastest: 8, halfHour: 6, hour: 4, economy: 2, minimum: 1 },
      mempoolBlocks: [],
      confirmedBlocks: [],
      difficulty: {
        progressPct: 50,
        estimatedRetargetPct: 0,
        remainingBlocks: 1008,
        remainingTimeMs: 1008 * 600_000,
        avgBlockTimeMs: 600_000,
        previousRetargetPct: 0,
        nextRetargetHeight: Math.ceil(seedHeight / 2016) * 2016,
      },
      hashrateEh: 750,
      hashrateRibbonStatus: 'HEALTHY',
      hashrateHistory: [],
      mempoolTxCount: 0,
      mempoolVsizeMb: 0,
      mempoolTotalFeesBtc: 0,
      isLive: false,
      lastUpdatedMs: 0,
    };

    const fallbackEntries: CorporateTreasuryEntry[] = FALLBACK_TREASURY_COMPANIES.map((c) => ({
      name: c.name,
      ticker: c.ticker,
      country: c.country,
      btcHoldings: c.btcHoldings,
      usdValue: c.btcHoldings * seedPrice,
      pctOf21M: (c.btcHoldings / BTC_MAX_SUPPLY) * 100,
      entryValueUsd: c.entryValueUsd,
      isLive: false,
      asOfDate: '2026-03',
    }));

    const treasuries = buildTreasurySummary(
      fallbackEntries,
      seedPrice,
      false,
      'ARCHIVE (SYNCING...)',
      '2026-03'
    );

    return {
      spot,
      history: computedHistory,
      metrics,
      mempool,
      fearGreed: defaultFng,
      treasuries,
      health: createInitialHealth(),
      lastBlockDetectedHeight: 0,
      isInitialHydrated: false,
    };
  }

  private hydrateFromCache(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      const raw = window.localStorage.getItem(CACHE_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedOracleCache>;
      if (!parsed || typeof parsed.savedAtMs !== 'number') return;

      this.lastCoingeckoFetchMs = num(parsed.coingeckoSavedAtMs, 0);

      if (Array.isArray(parsed.rawCandles) && parsed.rawCandles.length >= 200) {
        this.rawCandles = parsed.rawCandles.map((t) => ({
          timestampSec: t[0],
          dateStr: formatDateUtc(t[0]),
          open: t[1],
          high: t[2],
          low: t[3],
          close: t[4],
          volume: t[5],
        }));
        this.isArchiveFallback = false;
        this.historySource = parsed.historySource || 'CACHED HISTORY';
        this.setHealth('history', 'CACHED', `${this.historySource} (CACHED)`, parsed.savedAtMs, null);
      }

      if (parsed.fearGreed && Number.isFinite(parsed.fearGreed.value)) {
        this.state.fearGreed = { ...parsed.fearGreed, isLive: false };
        this.setHealth('fng', 'CACHED', 'ALTERNATIVE.ME (CACHED)', parsed.fearGreed.lastUpdatedMs || parsed.savedAtMs, null);
      }

      if (parsed.mempool && parsed.mempool.blockHeight > 800_000) {
        const sortedCachedBlocks = Array.isArray(parsed.mempool.confirmedBlocks)
          ? mergeConfirmedBlocks([], parsed.mempool.confirmedBlocks)
          : [];
        const cachedHeight = Math.max(
          parsed.mempool.blockHeight,
          sortedCachedBlocks[0]?.height ?? 0
        );
        this.state.mempool = {
          ...parsed.mempool,
          blockHeight: cachedHeight,
          confirmedBlocks: sortedCachedBlocks,
          isLive: false,
        };
        this.state.lastBlockDetectedHeight = cachedHeight;
        this.setHealth('mempool', 'CACHED', 'MEMPOOL.SPACE (CACHED)', parsed.mempool.lastUpdatedMs || parsed.savedAtMs, null);
      }

      const cachedPrice = num(parsed.spotPrice, 0);
      if (cachedPrice > 1000) {
        this.state.spot = {
          ...this.state.spot,
          price: cachedPrice,
          change24hPct: num(parsed.change24hPct, 0),
          high24h: num(parsed.high24h, cachedPrice),
          low24h: num(parsed.low24h, cachedPrice),
          vol24hUsd: num(parsed.vol24hUsd, 0),
          vol24hBtc: num(parsed.vol24hBtc, 0),
          btcDominance: parsed.btcDominance ?? null,
          ethBtc: parsed.ethBtc ?? null,
          goldPriceUsd: parsed.goldPriceUsd ?? null,
          tickSparkline: [cachedPrice],
        };
        this.recomputeDerivedSpotFields();
        this.setHealth('spot', 'CACHED', 'CACHED SNAPSHOT', parsed.savedAtMs, null);
      }

      if (parsed.treasuries && Array.isArray(parsed.treasuries.entries) && parsed.treasuries.entries.length > 0) {
        this.state.treasuries = buildTreasurySummary(
          parsed.treasuries.entries,
          this.state.spot.price,
          parsed.treasuries.isLive,
          parsed.treasuries.sourceLabel,
          parsed.treasuries.asOfDate
        );
        if (parsed.treasuries.isLive) {
          this.setHealth('treasuries', 'CACHED', 'COINGECKO (CACHED)', this.lastCoingeckoFetchMs || parsed.savedAtMs, null);
        }
      }

      this.rebuildIndicatorsAndMetrics(true);
      this.state.isInitialHydrated = true;
    } catch {
      // Ignore corrupt or blocked localStorage
    }
  }

  private schedulePersistCache(): void {
    if (!this.started || this.persistTimer !== null) return;
    this.persistTimer = window.setTimeout(() => {
      this.persistTimer = null;
      this.persistCacheNow();
    }, 3500);
  }

  private persistCacheNow(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      if (this.isArchiveFallback || this.rawCandles.length < 200) return;

      const compactCandles: Array<[number, number, number, number, number, number]> =
        this.rawCandles.map((c) => [
          Math.round(c.timestampSec),
          Math.round(c.open * 100) / 100,
          Math.round(c.high * 100) / 100,
          Math.round(c.low * 100) / 100,
          Math.round(c.close * 100) / 100,
          Math.round(c.volume),
        ]);

      const payload: PersistedOracleCache = {
        savedAtMs: Date.now(),
        coingeckoSavedAtMs: this.lastCoingeckoFetchMs,
        spotPrice: this.state.spot.price,
        change24hPct: this.state.spot.change24hPct,
        high24h: this.state.spot.high24h,
        low24h: this.state.spot.low24h,
        vol24hUsd: this.state.spot.vol24hUsd,
        vol24hBtc: this.state.spot.vol24hBtc,
        btcDominance: this.state.spot.btcDominance,
        ethBtc: this.state.spot.ethBtc,
        goldPriceUsd: this.state.spot.goldPriceUsd,
        historySource: this.historySource,
        rawCandles: compactCandles,
        mempool: {
          ...this.state.mempool,
          confirmedBlocks: this.state.mempool.confirmedBlocks.slice(0, 10),
          mempoolBlocks: this.state.mempool.mempoolBlocks.slice(0, 8),
        },
        fearGreed: this.state.fearGreed,
        treasuries: this.state.treasuries,
      };
      window.localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota / storage errors
    }
  }

  // ===========================================================================
  // NETWORK HELPERS (ZERO CUSTOM HEADERS -> CORS SIMPLE REQUESTS)
  // ===========================================================================

  private async fetchJson<T>(url: string, gen: number, timeoutMs = FETCH_TIMEOUT_MS): Promise<T> {
    const ctrl = new AbortController();
    this.activeControllers.add(ctrl);
    const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as T;
      if (!this.started || this.generation !== gen) {
        throw new Error('ABORTED');
      }
      return data;
    } finally {
      window.clearTimeout(timer);
      this.activeControllers.delete(ctrl);
    }
  }

  private async fetchText(url: string, gen: number, timeoutMs = FETCH_TIMEOUT_MS): Promise<string> {
    const ctrl = new AbortController();
    this.activeControllers.add(ctrl);
    const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const text = await res.text();
      if (!this.started || this.generation !== gen) {
        throw new Error('ABORTED');
      }
      return text;
    } finally {
      window.clearTimeout(timer);
      this.activeControllers.delete(ctrl);
    }
  }

  private setHealth(
    key: FeedKey,
    status: FeedStatus,
    source: string,
    lastUpdatedMs: number,
    errorMsg: string | null
  ): void {
    this.state.health = {
      ...this.state.health,
      [key]: {
        key,
        label: this.state.health[key].label,
        status,
        source,
        lastUpdatedMs,
        errorMsg,
      },
    };
  }

  // ===========================================================================
  // A. HISTORICAL DAILY CANDLES (BLOCKCHAIN.COM + KRAKEN OHLCV OVERLAY)
  // ===========================================================================

  private async fetchHistory(gen: number): Promise<void> {
    // Run primary full-history (Blockchain.com) and primary recent OHLCV (Kraken 721d) in parallel
    const [bcRes, krakenRes] = await Promise.allSettled([
      this.fetchBlockchainHistory(gen),
      this.fetchKrakenOhlc(gen),
    ]);
    if (!this.started || this.generation !== gen) return;

    let baseCandles: RawDailyCandle[] =
      bcRes.status === 'fulfilled' && bcRes.value.length > 500 ? bcRes.value : [];
    let baseLabel = baseCandles.length > 0 ? 'BLOCKCHAIN.COM' : '';

    // Full-history fallback #1: CoinMetrics Community API (5,985+ days back to 2010)
    if (baseCandles.length === 0) {
      try {
        const cm = await this.fetchCoinMetricsHistory(gen);
        if (cm.length > 500) {
          baseCandles = cm;
          baseLabel = 'COINMETRICS';
        }
      } catch {
        // Proceed to OHLC fallbacks
      }
      if (!this.started || this.generation !== gen) return;
    }

    let recentOhlc: RawDailyCandle[] =
      krakenRes.status === 'fulfilled' && krakenRes.value.length > 50 ? krakenRes.value : [];
    let recentLabel = recentOhlc.length > 0 ? 'KRAKEN' : '';

    // Recent OHLCV fallbacks if Kraken failed: Bitstamp 1000d -> Coinbase 300d
    if (recentOhlc.length === 0) {
      try {
        const bs = await this.fetchBitstampOhlc(gen);
        if (bs.length > 50) {
          recentOhlc = bs;
          recentLabel = 'BITSTAMP';
        }
      } catch {
        try {
          const cb = await this.fetchCoinbaseCandles(gen);
          if (cb.length > 50) {
            recentOhlc = cb;
            recentLabel = 'COINBASE';
          }
        } catch {
          // None available
        }
      }
      if (!this.started || this.generation !== gen) return;
    }

    if (baseCandles.length === 0 && recentOhlc.length === 0) {
      // All live history feeds failed — keep cached live data if present, else explicitly mark OFFLINE ARCHIVE
      if (this.isArchiveFallback) {
        this.setHealth('history', 'OFFLINE', 'OFFLINE ARCHIVE', 0, 'ALL HISTORY FEEDS UNREACHABLE');
        this.emitState();
      } else {
        this.setHealth('history', 'STALE', `${this.historySource} (CACHED)`, this.state.health.history.lastUpdatedMs, 'REFRESH FAILED');
        this.emitState();
      }
      return;
    }

    // Merge recent true OHLCV candles on top of full-history daily series by UTC date
    const mergedMap = new Map<string, RawDailyCandle>();
    for (let i = 0; i < baseCandles.length; i++) {
      mergedMap.set(baseCandles[i].dateStr, baseCandles[i]);
    }
    for (let i = 0; i < recentOhlc.length; i++) {
      mergedMap.set(recentOhlc[i].dateStr, recentOhlc[i]);
    }

    const merged = Array.from(mergedMap.values()).sort((a, b) => a.timestampSec - b.timestampSec);
    this.rawCandles = merged;
    this.isArchiveFallback = false;
    this.historySource =
      baseLabel && recentLabel ? `${baseLabel} + ${recentLabel}` : baseLabel || recentLabel;

    // Seed spot price if live spot hasn't ticked yet
    const latestClose = merged[merged.length - 1]?.close ?? 0;
    if (this.state.spot.lastTickMs === 0 && latestClose > 0) {
      this.state.spot.price = latestClose;
      this.recomputeDerivedSpotFields();
    }

    this.setHealth('history', 'LIVE', this.historySource, Date.now(), null);
    this.rebuildIndicatorsAndMetrics(true);
    this.state.isInitialHydrated = true;
    this.emitState();
    this.schedulePersistCache();
  }

  private async fetchBlockchainHistory(gen: number): Promise<RawDailyCandle[]> {
    const data = await this.fetchJson<{ values?: Array<{ x?: number; y?: number }> }>(
      URL_BLOCKCHAIN_HISTORY,
      gen,
      12_000
    );
    if (!Array.isArray(data?.values)) return [];
    const out: RawDailyCandle[] = [];
    for (let i = 0; i < data.values.length; i++) {
      const pt = data.values[i];
      const ts = num(pt?.x, 0);
      const price = num(pt?.y, 0);
      if (ts > 1_260_000_000 && price > 0) {
        out.push({
          timestampSec: ts,
          dateStr: formatDateUtc(ts),
          open: price,
          high: price,
          low: price,
          close: price,
          volume: 0,
        });
      }
    }
    return out;
  }

  private async fetchKrakenOhlc(gen: number): Promise<RawDailyCandle[]> {
    const data = await this.fetchJson<{
      result?: Record<string, Array<Array<string | number>> | number>;
    }>(URL_KRAKEN_OHLC, gen);
    const rows = data?.result?.XXBTZUSD ?? data?.result?.XBTUSD;
    if (!Array.isArray(rows)) return [];
    const out: RawDailyCandle[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const ts = num(r[0], 0);
      const open = num(r[1], 0);
      const high = num(r[2], 0);
      const low = num(r[3], 0);
      const close = num(r[4], 0);
      const vwap = num(r[5], close);
      const volBtc = num(r[6], 0);
      if (ts > 0 && close > 0) {
        out.push({
          timestampSec: ts,
          dateStr: formatDateUtc(ts),
          open: open > 0 ? open : close,
          high: Math.max(high, close),
          low: low > 0 ? Math.min(low, close) : close,
          close,
          volume: Math.max(0, vwap * volBtc),
        });
      }
    }
    return out;
  }

  private async fetchCoinMetricsHistory(gen: number): Promise<RawDailyCandle[]> {
    const data = await this.fetchJson<{
      data?: Array<{ time?: string; PriceUSD?: string }>;
    }>(URL_COINMETRICS_HISTORY, gen, 14_000);
    if (!Array.isArray(data?.data)) return [];
    const out: RawDailyCandle[] = [];
    for (let i = 0; i < data.data.length; i++) {
      const row = data.data[i];
      const price = num(row?.PriceUSD, 0);
      const ms = row?.time ? Date.parse(row.time) : Number.NaN;
      if (Number.isFinite(ms) && price > 0) {
        const ts = Math.floor(ms / 1000);
        out.push({
          timestampSec: ts,
          dateStr: formatDateUtc(ts),
          open: price,
          high: price,
          low: price,
          close: price,
          volume: 0,
        });
      }
    }
    return out;
  }

  private async fetchBitstampOhlc(gen: number): Promise<RawDailyCandle[]> {
    const data = await this.fetchJson<{
      data?: {
        ohlc?: Array<{
          timestamp?: string;
          open?: string;
          high?: string;
          low?: string;
          close?: string;
          volume?: string;
        }>;
      };
    }>(URL_BITSTAMP_OHLC, gen);
    const rows = data?.data?.ohlc;
    if (!Array.isArray(rows)) return [];
    const out: RawDailyCandle[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const ts = num(r.timestamp, 0);
      const close = num(r.close, 0);
      if (ts > 0 && close > 0) {
        out.push({
          timestampSec: ts,
          dateStr: formatDateUtc(ts),
          open: num(r.open, close),
          high: Math.max(num(r.high, close), close),
          low: Math.min(num(r.low, close), close),
          close,
          volume: num(r.volume, 0) * close,
        });
      }
    }
    return out;
  }

  private async fetchCoinbaseCandles(gen: number): Promise<RawDailyCandle[]> {
    // Schema: [timeSec, low, high, open, close, volBtc] descending
    const rows = await this.fetchJson<Array<[number, number, number, number, number, number]>>(
      URL_COINBASE_CANDLES,
      gen
    );
    if (!Array.isArray(rows)) return [];
    const out: RawDailyCandle[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const ts = num(r[0], 0);
      const low = num(r[1], 0);
      const high = num(r[2], 0);
      const open = num(r[3], 0);
      const close = num(r[4], 0);
      const volBtc = num(r[5], 0);
      if (ts > 0 && close > 0) {
        out.push({
          timestampSec: ts,
          dateStr: formatDateUtc(ts),
          open: open > 0 ? open : close,
          high: Math.max(high, close),
          low: low > 0 ? Math.min(low, close) : close,
          close,
          volume: Math.max(0, volBtc * close),
        });
      }
    }
    return out.sort((a, b) => a.timestampSec - b.timestampSec);
  }

  // ===========================================================================
  // B. LIVE SPOT WEBSOCKET CASCADE (COINBASE -> KRAKEN V2 -> BITSTAMP)
  // ===========================================================================

  private connectSpotWs(gen: number): void {
    if (!this.started || this.generation !== gen) return;
    this.closeSocket(this.spotWs);
    this.spotWs = null;

    const provider = SPOT_WS_PROVIDERS[this.spotWsProviderIdx % SPOT_WS_PROVIDERS.length];
    const url =
      provider === 'COINBASE'
        ? WS_COINBASE
        : provider === 'KRAKEN'
          ? WS_KRAKEN
          : WS_BITSTAMP;

    if (this.state.spot.wsStatus !== 'POLLING') {
      this.state.spot = {
        ...this.state.spot,
        wsStatus: 'CONNECTING',
        wsSource: `CONNECTING ${provider}...`,
      };
    }

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleSpotWsReconnect(gen);
      return;
    }
    this.spotWs = ws;

    ws.onopen = () => {
      if (!this.started || this.generation !== gen || this.spotWs !== ws) {
        this.closeSocket(ws);
        return;
      }
      this.spotWsBackoffMs = 1500;
      try {
        if (provider === 'COINBASE') {
          ws.send(
            JSON.stringify({
              type: 'subscribe',
              product_ids: ['BTC-USD'],
              channels: ['ticker'],
            })
          );
        } else if (provider === 'KRAKEN') {
          ws.send(
            JSON.stringify({
              method: 'subscribe',
              params: { channel: 'ticker', symbol: ['BTC/USD', 'PAXG/USD'] },
            })
          );
        } else {
          ws.send(
            JSON.stringify({
              event: 'bts:subscribe',
              data: { channel: 'live_trades_btcusd' },
            })
          );
        }
      } catch {
        this.closeSocket(ws);
      }
    };

    ws.onmessage = (ev) => {
      if (!this.started || this.generation !== gen || this.spotWs !== ws) return;
      try {
        const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        if (provider === 'COINBASE') {
          this.handleCoinbaseWsMessage(msg);
        } else if (provider === 'KRAKEN') {
          this.handleKrakenWsMessage(msg);
        } else {
          this.handleBitstampWsMessage(msg);
        }
      } catch {
        // Ignore malformed WS frame
      }
    };

    ws.onerror = () => {
      // onclose will trigger fallback & reconnect
    };

    ws.onclose = () => {
      if (this.spotWs === ws) {
        this.spotWs = null;
      }
      if (!this.started || this.generation !== gen) return;
      // Rotate to next WS provider on failure
      this.spotWsProviderIdx = (this.spotWsProviderIdx + 1) % SPOT_WS_PROVIDERS.length;
      if (this.state.spot.lastTickMs > 0) {
        this.state.spot = {
          ...this.state.spot,
          wsStatus: 'POLLING',
          wsSource: 'REST POLLING',
        };
      }
      this.scheduleSpotWsReconnect(gen);
    };
  }

  private scheduleSpotWsReconnect(gen: number): void {
    if (!this.started || this.generation !== gen) return;
    if (this.spotWsReconnectTimer !== null) {
      window.clearTimeout(this.spotWsReconnectTimer);
    }
    const delay = this.spotWsBackoffMs;
    this.spotWsBackoffMs = Math.min(20_000, Math.round(this.spotWsBackoffMs * 1.7));
    this.spotWsReconnectTimer = window.setTimeout(() => {
      this.spotWsReconnectTimer = null;
      this.connectSpotWs(gen);
    }, delay);
  }

  private handleCoinbaseWsMessage(msg: Record<string, unknown>): void {
    if (msg.type !== 'ticker') return;
    const price = num(msg.price, 0);
    if (price <= 0) return;

    const open24h = num(msg.open_24h, 0);
    const high24h = num(msg.high_24h, this.state.spot.high24h);
    const low24h = num(msg.low_24h, this.state.spot.low24h);
    const vol24hBtc = num(msg.volume_24h, this.state.spot.vol24hBtc);
    const sizeBtc = num(msg.last_size, 0.02);
    const sideRaw = String(msg.side ?? '').toLowerCase();
    const side: 'BUY' | 'SELL' | 'UNKNOWN' =
      sideRaw === 'buy' ? 'BUY' : sideRaw === 'sell' ? 'SELL' : 'UNKNOWN';
    const change24hPct = open24h > 0 ? ((price - open24h) / open24h) * 100 : this.state.spot.change24hPct;

    this.applySpotTick({
      price,
      change24hPct,
      high24h,
      low24h,
      vol24hBtc,
      vol24hUsd: vol24hBtc > 0 ? vol24hBtc * price : this.state.spot.vol24hUsd,
      sizeBtc,
      side,
      wsStatus: 'LIVE',
      wsSource: 'COINBASE WS',
    });
  }

  private handleKrakenWsMessage(msg: Record<string, unknown>): void {
    if (msg.channel !== 'ticker') return;
    const items = msg.data;
    if (!Array.isArray(items)) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i] as Record<string, unknown>;
      const sym = String(item.symbol ?? '');
      const last = num(item.last, 0);
      if (last <= 0) continue;

      if (sym === 'PAXG/USD') {
        this.state.spot.goldPriceUsd = last;
        this.recomputeDerivedSpotFields();
        this.setHealth('gold', 'LIVE', 'KRAKEN PAXG WS', Date.now(), null);
        continue;
      }

      if (sym === 'BTC/USD') {
        const high24h = num(item.high, this.state.spot.high24h);
        const low24h = num(item.low, this.state.spot.low24h);
        const vol24hBtc = num(item.volume, this.state.spot.vol24hBtc);
        const vwap = num(item.vwap, last);
        const change24hPct = num(item.change_pct, this.state.spot.change24hPct);
        this.applySpotTick({
          price: last,
          change24hPct,
          high24h,
          low24h,
          vol24hBtc,
          vol24hUsd: vol24hBtc > 0 ? vol24hBtc * vwap : this.state.spot.vol24hUsd,
          sizeBtc: 0.05,
          side: 'UNKNOWN',
          wsStatus: 'LIVE',
          wsSource: 'KRAKEN WS',
        });
      }
    }
  }

  private handleBitstampWsMessage(msg: Record<string, unknown>): void {
    if (msg.event !== 'trade') return;
    const d = msg.data as Record<string, unknown> | undefined;
    if (!d) return;
    const price = num(d.price, 0);
    if (price <= 0) return;
    const sizeBtc = num(d.amount, 0.02);
    const side: 'BUY' | 'SELL' | 'UNKNOWN' = d.type === 0 ? 'BUY' : d.type === 1 ? 'SELL' : 'UNKNOWN';

    this.applySpotTick({
      price,
      change24hPct: this.state.spot.change24hPct,
      high24h: Math.max(this.state.spot.high24h, price),
      low24h: this.state.spot.low24h > 0 ? Math.min(this.state.spot.low24h, price) : price,
      vol24hBtc: this.state.spot.vol24hBtc,
      vol24hUsd: this.state.spot.vol24hUsd,
      sizeBtc,
      side,
      wsStatus: 'LIVE',
      wsSource: 'BITSTAMP WS',
    });
  }

  private applySpotTick(input: {
    price: number;
    change24hPct: number;
    high24h: number;
    low24h: number;
    vol24hBtc: number;
    vol24hUsd: number;
    sizeBtc: number;
    side: 'BUY' | 'SELL' | 'UNKNOWN';
    wsStatus: 'LIVE' | 'POLLING';
    wsSource: string;
  }): void {
    const now = Date.now();
    const prevPrice = this.state.spot.price;
    const dir: -1 | 0 | 1 =
      this.state.spot.lastTickMs === 0
        ? 0
        : input.price > prevPrice
          ? 1
          : input.price < prevPrice
            ? -1
            : 0;

    const spark = this.state.spot.tickSparkline.slice();
    if (spark.length === 0 || Math.abs(spark[spark.length - 1] - input.price) > 0.01 || spark.length < 3) {
      spark.push(input.price);
      if (spark.length > 64) spark.shift();
    }

    const trades = this.state.spot.recentTrades.slice();
    if (input.sizeBtc > 0) {
      trades.unshift({
        price: input.price,
        sizeBtc: input.sizeBtc,
        side: input.side,
        timestampMs: now,
      });
      if (trades.length > 20) trades.pop();
    }

    this.state.spot = {
      ...this.state.spot,
      price: input.price,
      change24hPct: input.change24hPct,
      high24h: input.high24h > 0 ? input.high24h : input.price,
      low24h: input.low24h > 0 ? input.low24h : input.price,
      vol24hBtc: input.vol24hBtc,
      vol24hUsd: input.vol24hUsd,
      wsStatus: input.wsStatus,
      wsSource: input.wsSource,
      lastTickMs: now,
      lastTickDir: dir,
      recentTrades: trades,
      tickSparkline: spark,
    };

    this.recomputeDerivedSpotFields();
    this.setHealth('spot', 'LIVE', input.wsSource, now, null);

    // Update corporate treasury USD valuations live with spot price
    if (this.state.treasuries.entries.length > 0) {
      this.state.treasuries = buildTreasurySummary(
        this.state.treasuries.entries,
        input.price,
        this.state.treasuries.isLive,
        this.state.treasuries.sourceLabel,
        this.state.treasuries.asOfDate
      );
    }

    // Throttle full metrics snapshot recomputation to max ~2 Hz during rapid WS ticks
    if (now - this.lastMetricsRecomputeMs >= 500) {
      this.recomputeMetricsOnly();
    }

    if (dir !== 0 || input.wsStatus === 'LIVE') {
      this.events.onSpotTick?.(input.price, dir, input.sizeBtc);
    }
    this.emitState();
  }

  private recomputeDerivedSpotFields(): void {
    const price = Math.max(1, this.state.spot.price);
    const circ = computeCirculatingBtcFromHeight(this.state.mempool.blockHeight);
    const marketCap = price * circ;
    const fdv21m = price * BTC_MAX_SUPPLY;
    const goldPrice = this.state.spot.goldPriceUsd;
    const goldMarketCapUsd =
      goldPrice && goldPrice > 0
        ? ABOVE_GROUND_GOLD_OZ * goldPrice
        : ABOVE_GROUND_GOLD_OZ * 2_900;

    this.state.spot.marketCap = marketCap;
    this.state.spot.fdv21m = fdv21m;
    this.state.spot.goldMarketCapUsd = goldMarketCapUsd;
    this.state.spot.btcGoldOz = goldPrice && goldPrice > 0 ? price / goldPrice : null;
    this.state.spot.btcPctOfGold =
      goldPrice && goldPrice > 0 ? (marketCap / goldMarketCapUsd) * 100 : null;
    this.state.spot.satsPerDollar = Math.round(100_000_000 / price);
  }

  // ===========================================================================
  // C. SPOT + GOLD + ETH/BTC REST POLLING FALLBACK
  // ===========================================================================

  private async fetchSpotAndMacroRest(gen: number): Promise<void> {
    const [krakenRes, goldRes] = await Promise.allSettled([
      this.fetchJson<{
        result?: Record<
          string,
          { c?: string[]; h?: string[]; l?: string[]; v?: string[]; p?: string[]; o?: string }
        >;
      }>(URL_KRAKEN_TICKER, gen),
      this.fetchJson<{ price?: number }>(URL_GOLD_XAU, gen),
    ]);
    if (!this.started || this.generation !== gen) return;

    const now = Date.now();
    let gotSpot = false;
    let gotEthBtc = false;
    let gotGold = false;

    // 1. Gold primary (gold-api.com XAU)
    if (goldRes.status === 'fulfilled') {
      const xau = num(goldRes.value?.price, 0);
      if (xau > 500) {
        this.state.spot.goldPriceUsd = xau;
        this.setHealth('gold', 'LIVE', 'GOLD-API XAU', now, null);
        gotGold = true;
      }
    }

    // 2. Kraken Ticker batch (BTC/USD + PAXG/USD + ETH/BTC in a single call!)
    if (krakenRes.status === 'fulfilled' && krakenRes.value?.result) {
      const res = krakenRes.value.result;
      const btc = res.XXBTZUSD ?? res.XBTUSD;
      if (btc) {
        const price = num(btc.c?.[0], 0);
        const open = num(btc.o, 0);
        const high24h = num(btc.h?.[1], price);
        const low24h = num(btc.l?.[1], price);
        const vol24hBtc = num(btc.v?.[1], 0);
        const vwap = num(btc.p?.[1], price);
        if (price > 0) {
          gotSpot = true;
          const change24hPct = open > 0 ? ((price - open) / open) * 100 : this.state.spot.change24hPct;
          // Only overwrite price/status if WS isn't currently LIVE; otherwise just hydrate 24h range/vol
          if (this.state.spot.wsStatus !== 'LIVE') {
            this.applySpotTick({
              price,
              change24hPct,
              high24h,
              low24h,
              vol24hBtc,
              vol24hUsd: vol24hBtc * vwap,
              sizeBtc: 0,
              side: 'UNKNOWN',
              wsStatus: 'POLLING',
              wsSource: 'KRAKEN REST',
            });
          } else {
            this.state.spot.high24h = high24h;
            this.state.spot.low24h = low24h;
            this.state.spot.vol24hBtc = vol24hBtc;
            this.state.spot.vol24hUsd = vol24hBtc * vwap;
            this.state.spot.change24hPct = change24hPct;
          }
        }
      }

      const eth = res.XETHXXBT ?? res.ETHXBT;
      if (eth) {
        const ethBtc = num(eth.c?.[0], 0);
        if (ethBtc > 0) {
          this.state.spot.ethBtc = ethBtc;
          gotEthBtc = true;
        }
      }

      const paxg = res.PAXGUSD;
      if (!gotGold && paxg) {
        const paxgPrice = num(paxg.c?.[0], 0);
        if (paxgPrice > 500) {
          this.state.spot.goldPriceUsd = paxgPrice;
          this.setHealth('gold', 'LIVE', 'KRAKEN PAXG', now, null);
          gotGold = true;
        }
      }
    }

    // 3. Fallbacks if Kraken didn't give spot or ETH/BTC
    if (!gotSpot && this.state.spot.wsStatus !== 'LIVE') {
      try {
        const cb = await this.fetchJson<{
          open?: string;
          high?: string;
          low?: string;
          last?: string;
          volume?: string;
        }>(URL_COINBASE_STATS, gen);
        const price = num(cb?.last, 0);
        if (price > 0) {
          const open = num(cb?.open, price);
          const volBtc = num(cb?.volume, 0);
          this.applySpotTick({
            price,
            change24hPct: open > 0 ? ((price - open) / open) * 100 : 0,
            high24h: num(cb?.high, price),
            low24h: num(cb?.low, price),
            vol24hBtc: volBtc,
            vol24hUsd: volBtc * price,
            sizeBtc: 0,
            side: 'UNKNOWN',
            wsStatus: 'POLLING',
            wsSource: 'COINBASE REST',
          });
          gotSpot = true;
        }
      } catch {
        try {
          const cp = await this.fetchJson<{
            quotes?: { USD?: { price?: number; volume_24h?: number; percent_change_24h?: number } };
          }>(URL_COINPAPRIKA_BTC, gen);
          const u = cp?.quotes?.USD;
          const price = num(u?.price, 0);
          if (price > 0) {
            this.applySpotTick({
              price,
              change24hPct: num(u?.percent_change_24h, 0),
              high24h: this.state.spot.high24h,
              low24h: this.state.spot.low24h,
              vol24hBtc: num(u?.volume_24h, 0) / price,
              vol24hUsd: num(u?.volume_24h, 0),
              sizeBtc: 0,
              side: 'UNKNOWN',
              wsStatus: 'POLLING',
              wsSource: 'COINPAPRIKA REST',
            });
            gotSpot = true;
          }
        } catch {
          try {
            const mp = await this.fetchJson<{ USD?: number }>(URL_MEMPOOL_PRICES, gen);
            const price = num(mp?.USD, 0);
            if (price > 0) {
              this.applySpotTick({
                price,
                change24hPct: this.state.spot.change24hPct,
                high24h: this.state.spot.high24h,
                low24h: this.state.spot.low24h,
                vol24hBtc: this.state.spot.vol24hBtc,
                vol24hUsd: this.state.spot.vol24hUsd,
                sizeBtc: 0,
                side: 'UNKNOWN',
                wsStatus: 'POLLING',
                wsSource: 'MEMPOOL REST',
              });
              gotSpot = true;
            }
          } catch {
            // All spot REST failed
          }
        }
      }
      if (!this.started || this.generation !== gen) return;
    }

    if (!gotEthBtc) {
      try {
        const ethCb = await this.fetchJson<{ price?: string }>(URL_COINBASE_ETHBTC, gen);
        const val = num(ethCb?.price, 0);
        if (val > 0) {
          this.state.spot.ethBtc = val;
        }
      } catch {
        // Non-critical
      }
      if (!this.started || this.generation !== gen) return;
    }

    if (!gotGold && this.state.spot.goldPriceUsd === null) {
      this.setHealth('gold', 'OFFLINE', 'UNAVAILABLE', 0, 'GOLD API UNREACHABLE');
    }

    if (!gotSpot && this.state.spot.wsStatus !== 'LIVE' && this.state.spot.lastTickMs === 0) {
      this.state.spot.wsStatus = 'OFFLINE';
      this.state.spot.wsSource = 'OFFLINE ARCHIVE';
      this.setHealth('spot', 'OFFLINE', 'OFFLINE ARCHIVE', 0, 'SPOT FEEDS UNREACHABLE');
    }

    this.recomputeDerivedSpotFields();
    this.emitState();
    this.schedulePersistCache();
  }

  // ===========================================================================
  // D. MEMPOOL.SPACE LIVE WEBSOCKET + REST
  // ===========================================================================

  private connectMempoolWs(gen: number): void {
    if (!this.started || this.generation !== gen) return;
    this.closeSocket(this.mempoolWs);
    this.mempoolWs = null;

    let ws: WebSocket;
    try {
      ws = new WebSocket(WS_MEMPOOL);
    } catch {
      this.scheduleMempoolWsReconnect(gen);
      return;
    }
    this.mempoolWs = ws;

    ws.onopen = () => {
      if (!this.started || this.generation !== gen || this.mempoolWs !== ws) {
        this.closeSocket(ws);
        return;
      }
      this.mempoolWsBackoffMs = 2000;
      try {
        ws.send(JSON.stringify({ action: 'want', data: ['blocks', 'stats', 'mempool-blocks'] }));
      } catch {
        this.closeSocket(ws);
      }
    };

    ws.onmessage = (ev) => {
      if (!this.started || this.generation !== gen || this.mempoolWs !== ws) return;
      try {
        const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        this.handleMempoolWsMessage(msg);
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onerror = () => {
      // Handled on close
    };

    ws.onclose = () => {
      if (this.mempoolWs === ws) {
        this.mempoolWs = null;
      }
      if (!this.started || this.generation !== gen) return;
      this.scheduleMempoolWsReconnect(gen);
    };
  }

  private scheduleMempoolWsReconnect(gen: number): void {
    if (!this.started || this.generation !== gen) return;
    if (this.mempoolWsReconnectTimer !== null) {
      window.clearTimeout(this.mempoolWsReconnectTimer);
    }
    const delay = this.mempoolWsBackoffMs;
    this.mempoolWsBackoffMs = Math.min(30_000, Math.round(this.mempoolWsBackoffMs * 1.7));
    this.mempoolWsReconnectTimer = window.setTimeout(() => {
      this.mempoolWsReconnectTimer = null;
      this.connectMempoolWs(gen);
    }, delay);
  }

  private parseConfirmedBlock(raw: Record<string, unknown>): ConfirmedBlockInfo | null {
    const height = Math.floor(num(raw.height, 0));
    if (height <= 0) return null;
    const extras = (raw.extras ?? {}) as Record<string, unknown>;
    const pool = (extras.pool ?? {}) as Record<string, unknown>;
    return {
      id: String(raw.id ?? ''),
      height,
      timestampSec: Math.floor(num(raw.timestamp, Date.now() / 1000)),
      txCount: Math.floor(num(raw.tx_count, 0)),
      sizeBytes: Math.floor(num(raw.size, 0)),
      weight: Math.floor(num(raw.weight, 0)),
      medianFee: roundFeeRate(num(extras.medianFee, 0)),
      totalFeesSats: Math.floor(num(extras.totalFees, 0)),
      poolName: String(pool.name ?? 'UNKNOWN POOL'),
    };
  }

  private parseProjectedBlocks(rawArr: unknown): MempoolProjectedBlock[] {
    if (!Array.isArray(rawArr)) return [];
    const out: MempoolProjectedBlock[] = [];
    for (let i = 0; i < Math.min(rawArr.length, 8); i++) {
      const b = rawArr[i] as Record<string, unknown>;
      const feeRangeArr = Array.isArray(b.feeRange) ? (b.feeRange as number[]) : [];
      const minFee = feeRangeArr.length > 0 ? num(feeRangeArr[0], 1) : num(b.medianFee, 1);
      const maxFee =
        feeRangeArr.length > 0 ? num(feeRangeArr[feeRangeArr.length - 1], minFee) : minFee;
      out.push({
        index: i,
        blockSize: Math.floor(num(b.blockSize, 0)),
        blockVSize: Math.floor(num(b.blockVSize, 0)),
        nTx: Math.floor(num(b.nTx, 0)),
        totalFeesSats: Math.floor(num(b.totalFees, 0)),
        medianFee: roundFeeRate(num(b.medianFee, minFee)),
        feeRange: [roundFeeRate(minFee), roundFeeRate(maxFee)],
      });
    }
    return out;
  }

  private handleMempoolWsMessage(msg: Record<string, unknown>): void {
    const now = Date.now();
    let changed = false;

    // Initial confirmed blocks array (NOTE: Mempool.space WS sends oldest-first/ascending!)
    if (Array.isArray(msg.blocks)) {
      const parsed: ConfirmedBlockInfo[] = [];
      for (let i = 0; i < msg.blocks.length; i++) {
        const b = this.parseConfirmedBlock(msg.blocks[i] as Record<string, unknown>);
        if (b) parsed.push(b);
      }
      const merged = mergeConfirmedBlocks(this.state.mempool.confirmedBlocks, parsed);
      if (merged.length > 0) {
        const prevHeight = this.state.lastBlockDetectedHeight;
        const tipBlock = merged[0];
        this.state.mempool.confirmedBlocks = merged;
        this.state.mempool.blockHeight = Math.max(this.state.mempool.blockHeight, tipBlock.height);
        if (prevHeight > 0 && tipBlock.height > prevHeight) {
          this.state.lastBlockDetectedHeight = tipBlock.height;
          this.events.onNewBlockMined?.(tipBlock);
        } else if (prevHeight === 0) {
          this.state.lastBlockDetectedHeight = tipBlock.height;
        }
        changed = true;
      }
    }

    // Live single NEWLY MINED block!
    if (msg.block && typeof msg.block === 'object') {
      const newBlock = this.parseConfirmedBlock(msg.block as Record<string, unknown>);
      if (newBlock) {
        const prevHeight = this.state.lastBlockDetectedHeight;
        const merged = mergeConfirmedBlocks(this.state.mempool.confirmedBlocks, [newBlock]);
        this.state.mempool.confirmedBlocks = merged;
        const tipHeight = merged[0]?.height ?? newBlock.height;
        this.state.mempool.blockHeight = Math.max(this.state.mempool.blockHeight, tipHeight);
        if (prevHeight > 0 && newBlock.height > prevHeight) {
          this.state.lastBlockDetectedHeight = tipHeight;
          this.events.onNewBlockMined?.(newBlock);
        } else if (prevHeight === 0) {
          this.state.lastBlockDetectedHeight = tipHeight;
        }
        changed = true;
      }
    }

    // Live projected mempool blocks
    if (Array.isArray(msg['mempool-blocks'])) {
      const proj = this.parseProjectedBlocks(msg['mempool-blocks']);
      if (proj.length > 0) {
        this.state.mempool.mempoolBlocks = proj;
        changed = true;
      }
    }

    // Live mempool aggregate stats
    if (msg.mempoolInfo && typeof msg.mempoolInfo === 'object') {
      const mi = msg.mempoolInfo as Record<string, unknown>;
      const txCount = Math.floor(num(mi.size, 0));
      const vsizeBytes = num(mi.bytes, 0);
      const totalFeeBtc = num(mi.total_fee, 0);
      if (txCount > 0 || vsizeBytes > 0) {
        this.state.mempool.mempoolTxCount = txCount;
        this.state.mempool.mempoolVsizeMb = Math.round((vsizeBytes / 1_000_000) * 100) / 100;
        this.state.mempool.mempoolTotalFeesBtc = Math.round(totalFeeBtc * 10000) / 10000;
        changed = true;
      }
    }

    // Live recommended fees
    if (msg.fees && typeof msg.fees === 'object') {
      const f = msg.fees as Record<string, unknown>;
      const fastest = num(f.fastestFee, 0);
      if (fastest > 0) {
        this.state.mempool.feeRecommended = {
          fastest,
          halfHour: num(f.halfHourFee, fastest),
          hour: num(f.hourFee, fastest),
          economy: num(f.economyFee, 1),
          minimum: num(f.minimumFee, 1),
        };
        changed = true;
      }
    }

    // Live difficulty adjustment
    if (msg.da && typeof msg.da === 'object') {
      this.applyDifficultyPayload(msg.da as Record<string, unknown>);
      changed = true;
    }

    if (changed) {
      this.backfillMempoolAggregateFromBlocks();
      this.state.mempool.isLive = true;
      this.state.mempool.lastUpdatedMs = now;
      this.setHealth('mempool', 'LIVE', 'MEMPOOL.SPACE WS', now, null);
      this.recomputeDerivedSpotFields();
      this.recomputeMetricsOnly();
      this.emitState();
    }
  }

  private applyDifficultyPayload(da: Record<string, unknown>): void {
    const progressPct = num(da.progressPercent, this.state.mempool.difficulty.progressPct);
    const estimatedRetargetPct = num(
      da.difficultyChange,
      this.state.mempool.difficulty.estimatedRetargetPct
    );
    const remainingBlocks = Math.floor(
      num(da.remainingBlocks, this.state.mempool.difficulty.remainingBlocks)
    );
    const remainingTimeMs = num(da.remainingTime, this.state.mempool.difficulty.remainingTimeMs);
    const avgBlockTimeMs = num(da.timeAvg, this.state.mempool.difficulty.avgBlockTimeMs);
    const previousRetargetPct = num(
      da.previousRetarget,
      this.state.mempool.difficulty.previousRetargetPct
    );
    const nextRetargetHeight = Math.floor(
      num(da.nextRetargetHeight, this.state.mempool.difficulty.nextRetargetHeight)
    );
    this.state.mempool.difficulty = {
      progressPct,
      estimatedRetargetPct,
      remainingBlocks,
      remainingTimeMs,
      avgBlockTimeMs: avgBlockTimeMs > 60_000 ? avgBlockTimeMs : 600_000,
      previousRetargetPct,
      nextRetargetHeight,
    };
  }

  private backfillMempoolAggregateFromBlocks(): void {
    if (this.state.mempool.mempoolTxCount > 0 || this.state.mempool.mempoolBlocks.length === 0) {
      return;
    }
    let txs = 0;
    let vsize = 0;
    let feesSats = 0;
    for (const b of this.state.mempool.mempoolBlocks) {
      txs += b.nTx;
      vsize += b.blockVSize;
      feesSats += b.totalFeesSats;
    }
    this.state.mempool.mempoolTxCount = txs;
    this.state.mempool.mempoolVsizeMb = Math.round((vsize / 1_000_000) * 100) / 100;
    this.state.mempool.mempoolTotalFeesBtc = Math.round((feesSats / 1e8) * 10000) / 10000;
  }

  private async fetchMempoolRest(gen: number): Promise<void> {
    const [feesRes, blocksRes, projRes, daRes, hashRes, tipRes] = await Promise.allSettled([
      this.fetchJson<Record<string, unknown>>(URL_MEMPOOL_FEES, gen),
      this.fetchJson<Array<Record<string, unknown>>>(URL_MEMPOOL_BLOCKS, gen),
      this.fetchJson<Array<Record<string, unknown>>>(URL_MEMPOOL_PROJECTED, gen),
      this.fetchJson<Record<string, unknown>>(URL_MEMPOOL_DIFFICULTY, gen),
      this.fetchJson<{
        hashrates?: Array<{ timestamp?: number; avgHashrate?: number }>;
        currentHashrate?: number;
      }>(URL_MEMPOOL_HASHRATE, gen),
      this.fetchText(URL_MEMPOOL_TIP_HEIGHT, gen),
    ]);
    if (!this.started || this.generation !== gen) return;

    const now = Date.now();
    let anySuccess = false;

    if (feesRes.status === 'fulfilled' && feesRes.value) {
      const f = feesRes.value;
      const fastest = num(f.fastestFee, 0);
      if (fastest > 0) {
        this.state.mempool.feeRecommended = {
          fastest,
          halfHour: num(f.halfHourFee, fastest),
          hour: num(f.hourFee, fastest),
          economy: num(f.economyFee, 1),
          minimum: num(f.minimumFee, 1),
        };
        anySuccess = true;
      }
    }

    if (blocksRes.status === 'fulfilled' && Array.isArray(blocksRes.value)) {
      const parsed: ConfirmedBlockInfo[] = [];
      for (let i = 0; i < blocksRes.value.length; i++) {
        const b = this.parseConfirmedBlock(blocksRes.value[i]);
        if (b) parsed.push(b);
      }
      const merged = mergeConfirmedBlocks(this.state.mempool.confirmedBlocks, parsed);
      if (merged.length > 0) {
        const prevHeight = this.state.lastBlockDetectedHeight;
        const tipBlock = merged[0];
        this.state.mempool.confirmedBlocks = merged;
        this.state.mempool.blockHeight = Math.max(this.state.mempool.blockHeight, tipBlock.height);
        if (prevHeight > 0 && tipBlock.height > prevHeight) {
          this.state.lastBlockDetectedHeight = tipBlock.height;
          this.events.onNewBlockMined?.(tipBlock);
        } else if (prevHeight === 0) {
          this.state.lastBlockDetectedHeight = tipBlock.height;
        }
        anySuccess = true;
      }
    }

    if (tipRes.status === 'fulfilled') {
      const tip = Number.parseInt(tipRes.value.trim(), 10);
      if (Number.isFinite(tip) && tip > 800_000) {
        this.state.mempool.blockHeight = Math.max(this.state.mempool.blockHeight, tip);
        if (this.state.lastBlockDetectedHeight === 0) {
          this.state.lastBlockDetectedHeight = tip;
        }
        anySuccess = true;
      }
    }

    if (projRes.status === 'fulfilled' && Array.isArray(projRes.value)) {
      const proj = this.parseProjectedBlocks(projRes.value);
      if (proj.length > 0) {
        this.state.mempool.mempoolBlocks = proj;
        anySuccess = true;
      }
    }

    if (daRes.status === 'fulfilled' && daRes.value) {
      this.applyDifficultyPayload(daRes.value);
      anySuccess = true;
    }

    let gotHashrate = false;
    if (hashRes.status === 'fulfilled' && hashRes.value) {
      const pts: Array<{ timestampSec: number; hashrateEh: number }> = [];
      if (Array.isArray(hashRes.value.hashrates)) {
        for (const h of hashRes.value.hashrates) {
          const ts = num(h.timestamp, 0);
          const eh = num(h.avgHashrate, 0) / 1e18;
          if (ts > 0 && eh > 1) pts.push({ timestampSec: ts, hashrateEh: eh });
        }
      }
      const curEh = num(hashRes.value.currentHashrate, 0) / 1e18;
      if (pts.length > 0) {
        const ribbons = computeHashrateRibbons(pts);
        this.state.mempool.hashrateHistory = ribbons.history;
        this.state.mempool.hashrateRibbonStatus = ribbons.status;
        this.state.mempool.hashrateEh = curEh > 1 ? curEh : ribbons.latestEh;
        gotHashrate = true;
        anySuccess = true;
      } else if (curEh > 1) {
        this.state.mempool.hashrateEh = curEh;
        gotHashrate = true;
        anySuccess = true;
      }
    }

    // Hashrate fallback: Blockchain.com 2Y hashrate chart (TH/s -> /1e6 for EH/s)
    if (!gotHashrate && this.state.mempool.hashrateHistory.length === 0) {
      try {
        const bcHash = await this.fetchJson<{ values?: Array<{ x?: number; y?: number }> }>(
          URL_BLOCKCHAIN_HASHRATE,
          gen
        );
        if (Array.isArray(bcHash?.values)) {
          const pts: Array<{ timestampSec: number; hashrateEh: number }> = [];
          for (const v of bcHash.values) {
            const ts = num(v.x, 0);
            const eh = num(v.y, 0) / 1e6;
            if (ts > 0 && eh > 1) pts.push({ timestampSec: ts, hashrateEh: eh });
          }
          if (pts.length > 0) {
            const ribbons = computeHashrateRibbons(pts);
            this.state.mempool.hashrateHistory = ribbons.history;
            this.state.mempool.hashrateRibbonStatus = ribbons.status;
            this.state.mempool.hashrateEh = ribbons.latestEh;
            anySuccess = true;
          }
        }
      } catch {
        // Non-critical fallback
      }
      if (!this.started || this.generation !== gen) return;
    }

    if (anySuccess) {
      this.backfillMempoolAggregateFromBlocks();
      this.state.mempool.isLive = true;
      this.state.mempool.lastUpdatedMs = now;
      const src =
        this.mempoolWs && this.mempoolWs.readyState === WebSocket.OPEN
          ? 'MEMPOOL.SPACE WS'
          : 'MEMPOOL.SPACE REST';
      this.setHealth('mempool', 'LIVE', src, now, null);
      this.recomputeDerivedSpotFields();
      this.recomputeMetricsOnly();
      this.emitState();
      this.schedulePersistCache();
    } else if (!this.state.mempool.isLive) {
      this.setHealth('mempool', 'OFFLINE', 'MEMPOOL UNAVAILABLE', 0, 'MEMPOOL.SPACE UNREACHABLE');
      this.emitState();
    }
  }

  // ===========================================================================
  // E. FEAR & GREED INDEX (ALTERNATIVE.ME)
  // ===========================================================================

  private async fetchFearGreed(gen: number): Promise<void> {
    try {
      const json = await this.fetchJson<{
        data?: Array<{ value?: string; value_classification?: string; timestamp?: string }>;
      }>(URL_FNG, gen);
      if (!Array.isArray(json?.data) || json.data.length === 0) return;

      const chrono: FearGreedPoint[] = [];
      for (let i = json.data.length - 1; i >= 0; i--) {
        const item = json.data[i];
        const value = Math.max(0, Math.min(100, Math.round(num(item.value, -1))));
        const ts = Math.floor(num(item.timestamp, 0));
        if (value >= 0 && ts > 0) {
          chrono.push({
            timestampSec: ts,
            dateStr: formatDateUtc(ts),
            value,
            label: String(item.value_classification ?? 'Neutral'),
          });
        }
      }
      if (chrono.length === 0) return;

      const latest = chrono[chrono.length - 1];
      const prevDay = chrono.length >= 2 ? chrono[chrono.length - 2].value : null;
      const prevWeek = chrono.length >= 8 ? chrono[chrono.length - 8].value : null;
      const now = Date.now();

      this.state.fearGreed = {
        value: latest.value,
        label: latest.label,
        prevDayValue: prevDay,
        prevWeekValue: prevWeek,
        history30d: chrono.slice(Math.max(0, chrono.length - 30)),
        history365d: chrono,
        isLive: true,
        lastUpdatedMs: now,
      };
      this.setHealth('fng', 'LIVE', 'ALTERNATIVE.ME', now, null);

      // Re-attach aligned Fear & Greed values onto daily candle points for the FNG oscillator!
      if (this.state.history.length > 0) {
        const fngMap = new Map<string, number>();
        for (const p of chrono) fngMap.set(p.dateStr, p.value);
        this.state.history = this.state.history.map((pt) => {
          const v = fngMap.get(pt.dateStr);
          return v !== undefined ? { ...pt, fngValue: v } : pt;
        });
      }

      this.recomputeMetricsOnly();
      this.emitState();
      this.schedulePersistCache();
    } catch (err) {
      if (!this.started || this.generation !== gen) return;
      if (!this.state.fearGreed.isLive) {
        this.setHealth(
          'fng',
          'OFFLINE',
          'FNG UNAVAILABLE',
          0,
          err instanceof Error ? err.message : 'ERROR'
        );
        this.emitState();
      }
    }
  }

  // ===========================================================================
  // F. COINGECKO GLOBAL DOMINANCE & CORPORATE TREASURIES (RATE-LIMIT GUARDED)
  // ===========================================================================

  private async fetchCoinGeckoGlobalAndTreasuries(gen: number, force: boolean): Promise<void> {
    const now = Date.now();
    const elapsed = now - this.lastCoingeckoFetchMs;
    const minWait = force ? 30_000 : COINGECKO_MIN_INTERVAL_MS;
    if (
      elapsed < minWait &&
      this.state.spot.btcDominance !== null &&
      this.state.treasuries.isLive
    ) {
      return;
    }

    const [globalRes, treasuriesRes] = await Promise.allSettled([
      this.fetchJson<{
        data?: { market_cap_percentage?: { btc?: number } };
      }>(URL_COINGECKO_GLOBAL, gen),
      this.fetchJson<{
        companies?: Array<{
          name?: string;
          symbol?: string;
          country?: string;
          total_holdings?: number;
          total_entry_value_usd?: number;
          total_current_value_usd?: number;
        }>;
      }>(URL_COINGECKO_TREASURIES, gen),
    ]);
    if (!this.started || this.generation !== gen) return;

    let anyCgOk = false;
    const fetchedAt = Date.now();

    if (globalRes.status === 'fulfilled') {
      const dom = num(globalRes.value?.data?.market_cap_percentage?.btc, 0);
      if (dom > 1 && dom < 100) {
        this.state.spot.btcDominance = Math.round(dom * 100) / 100;
        this.setHealth('global', 'LIVE', 'COINGECKO GLOBAL', fetchedAt, null);
        anyCgOk = true;
      }
    } else if (this.state.spot.btcDominance === null) {
      this.setHealth('global', 'ERROR', 'COINGECKO LIMITED', 0, 'RATE LIMITED / OFFLINE');
    }

    if (
      treasuriesRes.status === 'fulfilled' &&
      Array.isArray(treasuriesRes.value?.companies) &&
      treasuriesRes.value.companies.length > 0
    ) {
      const todayStr = formatDateUtc(Math.floor(fetchedAt / 1000));
      const parsed: CorporateTreasuryEntry[] = treasuriesRes.value.companies
        .map((c) => {
          const btcHoldings = num(c.total_holdings, 0);
          const entryRaw = num(c.total_entry_value_usd, 0);
          return {
            name: String(c.name ?? 'UNKNOWN'),
            ticker: String(c.symbol ?? '---').replace(/^[A-Z]+:/, ''),
            country: String(c.country ?? '--'),
            btcHoldings,
            usdValue: btcHoldings * Math.max(1, this.state.spot.price),
            pctOf21M: (btcHoldings / BTC_MAX_SUPPLY) * 100,
            entryValueUsd: entryRaw > 0 ? entryRaw : null,
            isLive: true,
            asOfDate: todayStr,
          };
        })
        .filter((e) => e.btcHoldings > 0)
        .sort((a, b) => b.btcHoldings - a.btcHoldings)
        .slice(0, 15);

      if (parsed.length > 0) {
        this.state.treasuries = buildTreasurySummary(
          parsed,
          this.state.spot.price,
          true,
          'COINGECKO LIVE',
          todayStr
        );
        this.setHealth('treasuries', 'LIVE', 'COINGECKO TREASURIES', fetchedAt, null);
        anyCgOk = true;
      }
    } else if (!this.state.treasuries.isLive) {
      this.state.treasuries = {
        ...this.state.treasuries,
        sourceLabel: 'SEC ARCHIVE (2026-03)',
      };
      this.setHealth('treasuries', 'STALE', 'SEC ARCHIVE', 0, 'COINGECKO LIMITED');
    }

    // If gold or ETH/BTC is still missing, try CoinGecko simple price as last-resort backup
    if (this.state.spot.goldPriceUsd === null || this.state.spot.ethBtc === null) {
      try {
        const simple = await this.fetchJson<{
          bitcoin?: { usd?: number };
          'pax-gold'?: { usd?: number };
          ethereum?: { usd?: number };
        }>(URL_COINGECKO_SIMPLE, gen);
        if (!this.started || this.generation !== gen) return;
        const paxgUsd = num(simple?.['pax-gold']?.usd, 0);
        const btcUsd = num(simple?.bitcoin?.usd, 0);
        const ethUsd = num(simple?.ethereum?.usd, 0);
        if (this.state.spot.goldPriceUsd === null && paxgUsd > 500) {
          this.state.spot.goldPriceUsd = paxgUsd;
          this.setHealth('gold', 'LIVE', 'COINGECKO PAXG', Date.now(), null);
          this.recomputeDerivedSpotFields();
        }
        if (this.state.spot.ethBtc === null && ethUsd > 0 && btcUsd > 0) {
          this.state.spot.ethBtc = ethUsd / btcUsd;
        }
      } catch {
        // Non-critical backup
      }
    }

    if (anyCgOk) {
      this.lastCoingeckoFetchMs = fetchedAt;
      this.schedulePersistCache();
    }
    this.emitState();
  }

  // ===========================================================================
  // INTERNAL INDICATOR REBUILD & SUBSCRIBER DISPATCH
  // ===========================================================================

  private rebuildIndicatorsAndMetrics(forceEmitCheck = false): void {
    this.state.history = computeDailyIndicators(
      this.rawCandles,
      this.state.fearGreed.history365d
    );
    this.recomputeMetricsOnly(forceEmitCheck);
  }

  private recomputeMetricsOnly(suppressRiskAlert = false): void {
    this.lastMetricsRecomputeMs = Date.now();
    const nextMetrics = computeMetricsSnapshot(
      this.state.history,
      this.state.spot.price,
      this.state.fearGreed,
      this.state.mempool.blockHeight,
      this.state.mempool.difficulty.avgBlockTimeMs,
      this.isArchiveFallback
    );

    const prevZone = this.lastKnownRiskZone;
    const nextZone = nextMetrics.risk.zone;
    this.lastKnownRiskZone = nextZone;
    this.state.metrics = nextMetrics;

    if (!suppressRiskAlert && prevZone !== null && prevZone !== nextZone) {
      this.events.onRiskZoneChange?.(prevZone, nextZone, nextMetrics.risk.score);
    }
  }

  private emitState(): void {
    const snapshot = this.state;
    this.events.onStateChange?.(snapshot);
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        // Isolate UI listener errors
      }
    }
  }

  private closeSocket(ws: WebSocket | null): void {
    if (!ws) return;
    try {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    } catch {
      // Ignore WebSocket close errors
    }
  }
}
