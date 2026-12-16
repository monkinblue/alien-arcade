import {
  computeCirculatingBtcFromHeight,
  computeCompositeRegime,
  computeCrossAssetRegimesSnapshot,
  computeDailyIndicators,
  computeDerivativesSnapshot,
  computeHashrateRibbons,
  computeMacroPlumbingSnapshot,
  computeMetricsSnapshot,
  computeOnChainFlowsSnapshot,
  formatDateUtc,
} from './BtcMetricsEngine';
import { todayDateUtc } from './providers/http';
import { createOracleProviders } from './providers/registry';
import type {
  CoinMetricsMvrvPayload,
  DerivativesRawPayload,
  LiveTreasuryAndNyFedPayload,
  OffshoreSpotQuote,
  OracleProviderBundle,
  OracleProviderConfig,
  ProviderFetchContext,
  StablecoinSupplyPayload,
} from './providers/types';
import {
  ABOVE_GROUND_GOLD_OZ,
  BTC_MAX_SUPPLY,
  type BtcFeedEvents,
  type BtcOracleDataState,
  type ConfirmedBlockInfo,
  type CrossAssetSnapshotFile,
  type DateValuePoint,
  type FeedCadence,
  type FeedHealthEntry,
  type FeedHealthMap,
  type FeedKey,
  type FeedStatus,
  type LiveSpotSnapshot,
  type MacroSnapshotFile,
  type MempoolProjectedBlock,
  type MempoolSnapshot,
  type OnChainFlowsSnapshotFile,
  type RawDailyCandle,
  type RiskZoneLabel,
} from './types';

const CACHE_KEY_CORE = 'muthur_btc_oracle_v2_core';
const CACHE_KEY_SNAPSHOTS = 'muthur_btc_oracle_v2_snapshots';
const FETCH_TIMEOUT_MS = 10_000;
const DAY_SEC = 86_400;

// Browser-direct CORS-verified core endpoints (zero custom headers -> CORS simple requests)
const URL_BLOCKCHAIN_HISTORY =
  'https://api.blockchain.info/charts/market-price?timespan=all&sampled=false&format=json&cors=true';
const URL_KRAKEN_OHLC = 'https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1440';
const URL_COINMETRICS_HISTORY =
  'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=PriceUSD,IssTotUSD,SplyCur&frequency=1d&start_time=2010-07-18&page_size=10000';
const URL_BITSTAMP_OHLC = 'https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400&limit=1000';
const URL_COINBASE_CANDLES =
  'https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400';

const URL_KRAKEN_TICKER = 'https://api.kraken.com/0/public/Ticker?pair=XBTUSD,PAXGUSD';
const URL_COINBASE_STATS = 'https://api.exchange.coinbase.com/products/BTC-USD/stats';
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

const WS_COINBASE = 'wss://ws-feed.exchange.coinbase.com';
const WS_KRAKEN = 'wss://ws.kraken.com/v2';
const WS_BITSTAMP = 'wss://ws.bitstamp.net';
const WS_MEMPOOL = 'wss://mempool.space/api/v1/ws';

type SpotWsProvider = 'COINBASE' | 'KRAKEN' | 'BITSTAMP';
const SPOT_WS_PROVIDERS: readonly SpotWsProvider[] = ['COINBASE', 'KRAKEN', 'BITSTAMP'];

// Emergency offline historical anchors (ONLY used before network hydration or if ALL live APIs fail)
const EMERGENCY_ARCHIVE_ANCHORS: ReadonlyArray<readonly [string, number]> = [
  ['2011-01-01', 0.3],
  ['2012-11-28', 12.3],
  ['2013-11-30', 1150],
  ['2015-01-14', 178],
  ['2016-07-09', 650],
  ['2017-12-17', 19665],
  ['2018-12-15', 3200],
  ['2020-05-11', 8600],
  ['2021-11-10', 68790],
  ['2022-11-21', 15750],
  ['2024-04-20', 64900],
  ['2024-12-17', 106100],
  ['2025-10-06', 126198],
  ['2026-06-01', 68000],
  ['2026-12-01', 48000],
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
      const wave = Math.sin(ts * 0.00017) * 0.02 + Math.cos(ts * 0.00043) * 0.012;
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
  const make = (key: FeedKey, label: string, cadence: FeedCadence): FeedHealthEntry => ({
    key,
    label,
    status: 'LOADING',
    cadence,
    source: 'SYNCING...',
    tier: 'FREE',
    asOfDateStr: todayDateUtc(),
    lastUpdatedMs: 0,
    errorMsg: null,
  });
  return {
    spot: make('spot', 'SPOT STREAM', 'LIVE_WS'),
    history: make('history', 'DAILY HISTORY', 'DAILY'),
    mempool: make('mempool', 'MEMPOOL & HASH', 'LIVE_WS'),
    derivatives: make('derivatives', 'PERPS & DERIBIT', 'INTRADAY'),
    onchain: make('onchain', 'ON-CHAIN VALUATION', 'DAILY'),
    etfFlows: make('etfFlows', 'SPOT ETF FLOWS', 'DAILY'),
    stablecoins: make('stablecoins', 'STABLECOIN SUPPLY', 'DAILY'),
    macroPlumbing: make('macroPlumbing', 'MACRO PLUMBING', 'WEEKLY_H41'),
    crossAsset: make('crossAsset', 'CROSS-ASSET & HY', 'DAILY'),
    gold: make('gold', 'GOLD XAU', 'DAILY'),
  };
}

interface PersistedCoreCache {
  savedAtMs: number;
  spotPrice: number;
  change24hPct: number;
  high24h: number;
  low24h: number;
  vol24hUsd: number;
  vol24hBtc: number;
  goldPriceUsd: number | null;
  historySource: string;
  rawCandles: Array<[number, number, number, number, number, number]>;
  krakenGoldDaily?: Array<[string, number]>;
  mempool: MempoolSnapshot;
}

interface PersistedSnapshotsCache {
  savedAtMs: number;
  macroFile: MacroSnapshotFile | null;
  crossAssetFile: CrossAssetSnapshotFile | null;
  onchainFlowsFile: OnChainFlowsSnapshotFile | null;
  liveTreasuryNyFed: LiveTreasuryAndNyFedPayload | null;
  stablecoins: StablecoinSupplyPayload | null;
  stablecoinsAsOf: string;
  coinMetricsMvrv: CoinMetricsMvrvPayload | null;
}

/**
 * Cadence-aware Institutional Telemetry & WebSocket Orchestrator for Bitcoin Dashboard 2.0.
 *
 * - Real-time WebSockets: Coinbase -> Kraken -> Bitstamp spot cascade + Mempool.space live blocks/fees.
 * - Intraday CORS providers (30s–60s): 5-venue Perp OI/Funding + Deribit Options Surface (25D Skew, 7D–30D IV),
 *   Coinbase vs Offshore Spot Premium.
 * - Daily / Weekly H.4.1 providers: US Treasury Fiscal Data daily TGA, NY Fed daily SOFR & ON RRP, DefiLlama Stablecoins,
 *   CoinMetrics T-1 MVRV, Kraken PAXG 721d Gold, Frankfurter FX, plus `/api/btc-oracle/*` -> `/data/btc-*.json` snapshots.
 * - Zero leaks: stop() closes all WebSockets, clears all timers, and aborts all pending requests.
 */
export class BtcFeedService {
  private readonly events: BtcFeedEvents;
  private readonly providers: OracleProviderBundle;
  private listeners = new Set<(state: BtcOracleDataState) => void>();

  private state: BtcOracleDataState;
  private rawCandles: RawDailyCandle[] = [];
  private historySource = 'OFFLINE ARCHIVE';
  private isArchiveFallback = true;

  // Institutional domain raw caches
  private derivativesRaw: DerivativesRawPayload | null = null;
  private derivativesSource = 'SYNCING...';
  private derivativesTier: 'FREE' | 'PAID_KEY' = 'FREE';
  private derivativesFetchedMs = 0;

  private coinMetricsMvrv: CoinMetricsMvrvPayload | null = null;
  private onchainFlowsFile: OnChainFlowsSnapshotFile | null = null;
  private offshoreQuote: OffshoreSpotQuote | null = null;
  private premiumHistory: Array<{ timestampMs: number; premiumPct: number }> = [];
  private stablecoins: StablecoinSupplyPayload | null = null;
  private stablecoinsAsOf = '';
  private stablecoinsUpdatedMs = 0;

  private macroFile: MacroSnapshotFile | null = null;
  private macroSource = 'SYNCING...';
  private liveTreasuryNyFed: LiveTreasuryAndNyFedPayload | null = null;

  private crossAssetFile: CrossAssetSnapshotFile | null = null;
  private crossAssetSource = 'SYNCING...';
  private krakenGoldDaily: DateValuePoint[] = [];
  private frankfurterUsdjpy: DateValuePoint[] = [];

  private started = false;
  private generation = 0;
  private lifecycleAbort: AbortController | null = null;
  private activeControllers = new Set<AbortController>();

  // WebSockets & reconnect timers
  private spotWs: WebSocket | null = null;
  private spotWsProviderIdx = 0;
  private spotWsBackoffMs = 1500;
  private spotWsReconnectTimer: number | null = null;

  private mempoolWs: WebSocket | null = null;
  private mempoolWsBackoffMs = 2000;
  private mempoolWsReconnectTimer: number | null = null;

  // Cadence-separated poll timers
  private spotRestTimer: number | null = null;
  private intradayTimer: number | null = null;
  private mempoolRestTimer: number | null = null;
  private dailyMacroTimer: number | null = null;
  private persistTimer: number | null = null;

  private lastMetricsRecomputeMs = 0;
  private lastKnownRiskZone: RiskZoneLabel | null = null;
  private prevActiveAlertIds = new Set<string>();

  constructor(events: BtcFeedEvents = {}, providerConfig?: OracleProviderConfig) {
    this.events = events;
    this.providers = createOracleProviders(providerConfig);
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
    this.lifecycleAbort = new AbortController();

    // 1. Fire live concurrent hydration across all cadences
    void this.fetchSpotAndGoldRest(gen);
    void this.fetchHistory(gen);
    void this.fetchMempoolRest(gen);
    void this.fetchCoinbasePremium(gen);
    void this.fetchDerivatives(gen);
    void this.fetchOnChainAndFlows(gen);
    void this.fetchMacroPlumbing(gen);
    void this.fetchCrossAsset(gen);

    // 2. Open streaming WebSockets (Live Spot + Live Mempool Blocks)
    this.connectSpotWs(gen);
    this.connectMempoolWs(gen);

    // 3. Cadence-tiered refresh schedules
    // Spot REST fallback (14s if WS disconnected)
    this.spotRestTimer = window.setInterval(() => {
      if (!this.started || this.generation !== gen) return;
      const wsLive = this.state.spot.wsStatus === 'LIVE';
      const staleSpot = Date.now() - this.state.spot.lastTickMs > 20_000;
      if (!wsLive || staleSpot) {
        void this.fetchSpotAndGoldRest(gen);
      }
    }, 14_000);

    // Intraday microstructure cadence (45s: Coinbase Premium + 5-venue Perps + Deribit Options)
    this.intradayTimer = window.setInterval(() => {
      if (!this.started || this.generation !== gen) return;
      void this.fetchCoinbasePremium(gen);
      void this.fetchDerivatives(gen);
    }, 45_000);

    // Mempool / Hashrate cadence (60s REST backup)
    this.mempoolRestTimer = window.setInterval(() => {
      if (!this.started || this.generation !== gen) return;
      void this.fetchMempoolRest(gen);
    }, 60_000);

    // Daily / Weekly H.4.1 cadence (15m: Fiscal Data TGA, NY Fed SOFR/RRP, FRED/Yahoo/ETF snapshots, DefiLlama, CoinMetrics)
    this.dailyMacroTimer = window.setInterval(() => {
      if (!this.started || this.generation !== gen) return;
      void this.fetchSpotAndGoldRest(gen);
      void this.fetchOnChainAndFlows(gen);
      void this.fetchMacroPlumbing(gen);
      void this.fetchCrossAsset(gen);
    }, 15 * 60_000);
  }

  public stop(): void {
    if (!this.started) return;
    this.started = false;
    this.generation++;

    try {
      this.lifecycleAbort?.abort();
    } catch {
      // Ignore
    }
    this.lifecycleAbort = null;

    for (const ctrl of this.activeControllers) {
      try {
        ctrl.abort();
      } catch {
        // Ignore
      }
    }
    this.activeControllers.clear();

    for (const timer of [
      this.spotWsReconnectTimer,
      this.mempoolWsReconnectTimer,
      this.spotRestTimer,
      this.intradayTimer,
      this.mempoolRestTimer,
      this.dailyMacroTimer,
      this.persistTimer,
    ]) {
      if (timer !== null) window.clearTimeout(timer);
    }
    this.spotWsReconnectTimer = null;
    this.mempoolWsReconnectTimer = null;
    this.spotRestTimer = null;
    this.intradayTimer = null;
    this.mempoolRestTimer = null;
    this.dailyMacroTimer = null;
    this.persistTimer = null;

    this.closeSocket(this.spotWs);
    this.spotWs = null;
    this.closeSocket(this.mempoolWs);
    this.mempoolWs = null;
  }

  public refreshAll(): void {
    if (!this.started) return;
    const gen = this.generation;
    void this.fetchSpotAndGoldRest(gen);
    void this.fetchHistory(gen);
    void this.fetchMempoolRest(gen);
    void this.fetchCoinbasePremium(gen);
    void this.fetchDerivatives(gen);
    void this.fetchOnChainAndFlows(gen);
    void this.fetchMacroPlumbing(gen);
    void this.fetchCrossAsset(gen);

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
  // INITIAL STATE & LOCALSTORAGE HYDRATION
  // ===========================================================================

  private createProviderCtx(): ProviderFetchContext {
    return {
      signal: this.lifecycleAbort?.signal ?? new AbortController().signal,
      proxyBaseUrl: this.providers.config.proxyBaseUrl,
      staticDataBaseUrl: this.providers.config.staticDataBaseUrl,
    };
  }

  private createInitialState(): BtcOracleDataState {
    const archiveCandles = buildEmergencyArchiveCandles();
    this.rawCandles = archiveCandles;
    this.isArchiveFallback = true;
    this.historySource = 'OFFLINE ARCHIVE';

    const computedHistory = computeDailyIndicators(archiveCandles);
    const seedPrice = computedHistory[computedHistory.length - 1]?.close ?? 65_000;
    const seedHeight = 900_000;
    const metrics = computeMetricsSnapshot(computedHistory, seedPrice, seedHeight, 600_000, true);
    const circ = computeCirculatingBtcFromHeight(seedHeight);
    const goldMarketCapUsd = ABOVE_GROUND_GOLD_OZ * 2_900;

    const spot: LiveSpotSnapshot = {
      price: seedPrice,
      change24hPct: 0,
      change7dPct: metrics.change7dPct,
      high24h: seedPrice * 1.01,
      low24h: seedPrice * 0.99,
      vol24hUsd: 0,
      vol24hBtc: 0,
      marketCap: seedPrice * circ,
      fdv21m: seedPrice * BTC_MAX_SUPPLY,
      satsPerDollar: Math.round(100_000_000 / Math.max(1, seedPrice)),
      coinbasePriceUsd: null,
      offshorePriceUsd: null,
      offshoreSource: 'OFFSHORE',
      coinbasePremiumPct: null,
      goldPriceUsd: null,
      btcGoldOz: null,
      goldMarketCapUsd,
      btcPctOfGold: null,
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
      hashrateEh: 850,
      hashrateRibbonStatus: 'HEALTHY',
      hashrateHistory: [],
      mempoolTxCount: 0,
      mempoolVsizeMb: 0,
      mempoolTotalFeesBtc: 0,
      isLive: false,
      lastUpdatedMs: 0,
    };

    const derivatives = computeDerivativesSnapshot(
      { venues: [], oiHistory30d: [], fundingHistory30d: [], options: [], dvolIndex: null },
      spot.marketCap,
      'SYNCING...',
      'FREE',
      0
    );

    const onchainFlows = computeOnChainFlowsSnapshot({
      history: computedHistory,
      livePrice: seedPrice,
      dailyIssuanceBtc: metrics.supply.dailyNewBtc,
      coinMetricsMvrv: null,
      snapshot: null,
      offshoreQuote: null,
      premiumHistory: [],
      stablecoins: null,
      stablecoinsAsOf: todayDateUtc(),
      stablecoinsUpdatedMs: 0,
    });

    const macroPlumbing = computeMacroPlumbingSnapshot(null, null, 'SYNCING...');
    const crossAsset = computeCrossAssetRegimesSnapshot({
      btcHistory: computedHistory,
      liveBtcPrice: seedPrice,
      liveGoldPriceUsd: null,
      circulatingBtc: circ,
      crossAssetFile: null,
      krakenGoldDaily: [],
      frankfurterUsdjpy: [],
      broadUsdFallback: [],
      sourceLabel: 'SYNCING...',
    });

    const regime = computeCompositeRegime({
      metrics,
      derivatives,
      onchainFlows,
      macroPlumbing,
      crossAsset,
      mempool,
    });

    return {
      spot,
      history: computedHistory,
      metrics,
      regime,
      derivatives,
      onchainFlows,
      macroPlumbing,
      crossAsset,
      mempool,
      health: createInitialHealth(),
      lastBlockDetectedHeight: 0,
      isInitialHydrated: false,
    };
  }

  private hydrateFromCache(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;

      const coreRaw = window.localStorage.getItem(CACHE_KEY_CORE);
      if (coreRaw) {
        const parsed = JSON.parse(coreRaw) as Partial<PersistedCoreCache>;
        if (parsed && typeof parsed.savedAtMs === 'number') {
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
            this.setHealth(
              'history',
              'CACHED',
              'DAILY',
              `${this.historySource} (CACHED)`,
              'FREE',
              this.rawCandles[this.rawCandles.length - 1]?.dateStr ?? todayDateUtc(),
              parsed.savedAtMs,
              null
            );
          }

          if (Array.isArray(parsed.krakenGoldDaily) && parsed.krakenGoldDaily.length > 0) {
            this.krakenGoldDaily = parsed.krakenGoldDaily
              .filter((t) => Array.isArray(t) && typeof t[0] === 'string' && num(t[1], 0) > 500)
              .map((t) => ({ date: t[0], value: num(t[1], 0) }));
          }

          if (parsed.mempool && parsed.mempool.blockHeight > 800_000) {
            const sortedBlocks = Array.isArray(parsed.mempool.confirmedBlocks)
              ? mergeConfirmedBlocks([], parsed.mempool.confirmedBlocks)
              : [];
            const h = Math.max(parsed.mempool.blockHeight, sortedBlocks[0]?.height ?? 0);
            this.state.mempool = {
              ...parsed.mempool,
              blockHeight: h,
              confirmedBlocks: sortedBlocks,
              isLive: false,
            };
            this.state.lastBlockDetectedHeight = h;
            this.setHealth(
              'mempool',
              'CACHED',
              'LIVE_WS',
              'MEMPOOL.SPACE (CACHED)',
              'FREE',
              todayDateUtc(),
              parsed.mempool.lastUpdatedMs || parsed.savedAtMs,
              null
            );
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
              goldPriceUsd: parsed.goldPriceUsd ?? null,
              tickSparkline: [cachedPrice],
            };
            this.recomputeDerivedSpotFields();
            this.setHealth(
              'spot',
              'CACHED',
              'LIVE_WS',
              'CACHED SNAPSHOT',
              'FREE',
              todayDateUtc(),
              parsed.savedAtMs,
              null
            );
          }
        }
      }

      const snapRaw = window.localStorage.getItem(CACHE_KEY_SNAPSHOTS);
      if (snapRaw) {
        const s = JSON.parse(snapRaw) as Partial<PersistedSnapshotsCache>;
        if (s && typeof s.savedAtMs === 'number') {
          if (s.macroFile) {
            this.macroFile = s.macroFile;
            this.macroSource = 'FRED (CACHED)';
            this.setHealth(
              'macroPlumbing',
              'CACHED',
              'WEEKLY_H41',
              'FRED (CACHED)',
              'FREE',
              s.macroFile.series?.WALCL?.slice(-1)[0]?.date ?? todayDateUtc(),
              s.macroFile.generatedAtMs || s.savedAtMs,
              null
            );
          }
          if (s.liveTreasuryNyFed) this.liveTreasuryNyFed = s.liveTreasuryNyFed;
          if (s.crossAssetFile) {
            this.crossAssetFile = s.crossAssetFile;
            this.crossAssetSource = 'FRED + YAHOO (CACHED)';
            this.setHealth(
              'crossAsset',
              'CACHED',
              'DAILY',
              'FRED + YAHOO (CACHED)',
              'FREE',
              s.crossAssetFile.hyOasPct?.slice(-1)[0]?.date ?? todayDateUtc(),
              s.crossAssetFile.generatedAtMs || s.savedAtMs,
              null
            );
          }
          if (s.onchainFlowsFile) {
            this.onchainFlowsFile = s.onchainFlowsFile;
          }
          if (s.coinMetricsMvrv) {
            this.coinMetricsMvrv = s.coinMetricsMvrv;
          }
          if (s.stablecoins) {
            this.stablecoins = s.stablecoins;
            this.stablecoinsAsOf = s.stablecoinsAsOf || todayDateUtc();
            this.stablecoinsUpdatedMs = s.savedAtMs;
          }
        }
      }

      this.rebuildAllComputedState(true);
      this.state.isInitialHydrated = true;
    } catch {
      // Ignore corrupt or restricted localStorage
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

      if (!this.isArchiveFallback && this.rawCandles.length >= 200) {
        const compactCandles: Array<[number, number, number, number, number, number]> =
          this.rawCandles.map((c) => [
            Math.round(c.timestampSec),
            Math.round(c.open * 100) / 100,
            Math.round(c.high * 100) / 100,
            Math.round(c.low * 100) / 100,
            Math.round(c.close * 100) / 100,
            Math.round(c.volume),
          ]);
        const corePayload: PersistedCoreCache = {
          savedAtMs: Date.now(),
          spotPrice: this.state.spot.price,
          change24hPct: this.state.spot.change24hPct,
          high24h: this.state.spot.high24h,
          low24h: this.state.spot.low24h,
          vol24hUsd: this.state.spot.vol24hUsd,
          vol24hBtc: this.state.spot.vol24hBtc,
          goldPriceUsd: this.state.spot.goldPriceUsd,
          historySource: this.historySource,
          rawCandles: compactCandles,
          krakenGoldDaily: this.krakenGoldDaily.map((g) => [g.date, Math.round(g.value * 100) / 100]),
          mempool: {
            ...this.state.mempool,
            confirmedBlocks: this.state.mempool.confirmedBlocks.slice(0, 10),
            mempoolBlocks: this.state.mempool.mempoolBlocks.slice(0, 8),
          },
        };
        window.localStorage.setItem(CACHE_KEY_CORE, JSON.stringify(corePayload));
      }

      const snapPayload: PersistedSnapshotsCache = {
        savedAtMs: Date.now(),
        macroFile: this.macroFile,
        crossAssetFile: this.crossAssetFile,
        onchainFlowsFile: this.onchainFlowsFile,
        liveTreasuryNyFed: this.liveTreasuryNyFed,
        stablecoins: this.stablecoins,
        stablecoinsAsOf: this.stablecoinsAsOf,
        coinMetricsMvrv: this.coinMetricsMvrv
          ? {
              ...this.coinMetricsMvrv,
              mvrvHistory: this.coinMetricsMvrv.mvrvHistory.slice(-400),
            }
          : null,
      };
      window.localStorage.setItem(CACHE_KEY_SNAPSHOTS, JSON.stringify(snapPayload));
    } catch {
      // Ignore quota / private mode storage errors
    }
  }

  // ===========================================================================
  // NETWORK HELPERS & HEALTH UPDATER
  // ===========================================================================

  private async fetchJson<T>(url: string, gen: number, timeoutMs = FETCH_TIMEOUT_MS): Promise<T> {
    const ctrl = new AbortController();
    this.activeControllers.add(ctrl);
    const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as T;
      if (!this.started || this.generation !== gen) throw new Error('ABORTED');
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
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!this.started || this.generation !== gen) throw new Error('ABORTED');
      return text;
    } finally {
      window.clearTimeout(timer);
      this.activeControllers.delete(ctrl);
    }
  }

  private setHealth(
    key: FeedKey,
    status: FeedStatus,
    cadence: FeedCadence,
    source: string,
    tier: 'FREE' | 'PAID_KEY',
    asOfDateStr: string,
    lastUpdatedMs: number,
    errorMsg: string | null
  ): void {
    this.state.health = {
      ...this.state.health,
      [key]: {
        key,
        label: this.state.health[key].label,
        status,
        cadence,
        source,
        tier,
        asOfDateStr,
        lastUpdatedMs,
        errorMsg,
      },
    };
  }

  // ===========================================================================
  // 1. INSTITUTIONAL PROVIDER ORCHESTRATION (TABS 2, 3, 4, 5)
  // ===========================================================================

  private async fetchCoinbasePremium(gen: number): Promise<void> {
    try {
      const res = await this.providers.spotFlow.fetchCoinbaseAndOffshoreSpot(
        this.createProviderCtx()
      );
      if (!this.started || this.generation !== gen) return;
      this.offshoreQuote = res.data;

      if (
        res.data.coinbasePrice !== null &&
        res.data.offshorePrice !== null &&
        res.data.offshorePrice > 0 &&
        Math.abs(res.data.coinbaseTsMs - res.data.offshoreTsMs) < 60_000
      ) {
        const prem =
          ((res.data.coinbasePrice - res.data.offshorePrice) / res.data.offshorePrice) * 100;
        this.premiumHistory.push({ timestampMs: res.fetchedAtMs, premiumPct: prem });
        if (this.premiumHistory.length > 60) this.premiumHistory.shift();
        this.state.spot.coinbasePriceUsd = res.data.coinbasePrice;
        this.state.spot.offshorePriceUsd = res.data.offshorePrice;
        this.state.spot.offshoreSource = res.data.offshoreVenueLabel;
        this.state.spot.coinbasePremiumPct = prem;
      }

      this.recomputeInstitutionalPillars();
      this.emitState();
    } catch {
      // Non-fatal intraday poll failure
    }
  }

  private async fetchDerivatives(gen: number): Promise<void> {
    try {
      const res = await this.providers.derivatives.fetchDerivativesRaw(this.createProviderCtx());
      if (!this.started || this.generation !== gen) return;
      this.derivativesRaw = res.data;
      this.derivativesSource = res.source;
      this.derivativesTier = res.tier;
      this.derivativesFetchedMs = res.fetchedAtMs;

      this.setHealth(
        'derivatives',
        'LIVE',
        'INTRADAY',
        res.source,
        res.tier,
        res.asOfDateStr,
        res.fetchedAtMs,
        null
      );
      this.recomputeInstitutionalPillars();
      this.emitState();
    } catch (err) {
      if (!this.started || this.generation !== gen) return;
      if (!this.derivativesRaw) {
        this.setHealth(
          'derivatives',
          'OFFLINE',
          'INTRADAY',
          'DERIVATIVES UNAVAILABLE',
          'FREE',
          todayDateUtc(),
          0,
          err instanceof Error ? err.message : 'ERROR'
        );
        this.emitState();
      }
    }
  }

  private async fetchOnChainAndFlows(gen: number): Promise<void> {
    const ctx = this.createProviderCtx();
    const [cmRes, snapRes, stablesRes] = await Promise.allSettled([
      this.providers.onchain.fetchCoinMetricsMvrv(ctx),
      this.providers.onchain.fetchOnChainFlowsSnapshot(ctx),
      this.providers.spotFlow.fetchStablecoinSupply(ctx),
    ]);
    if (!this.started || this.generation !== gen) return;

    let needIndicatorRebuild = false;

    if (cmRes.status === 'fulfilled') {
      this.coinMetricsMvrv = cmRes.value.data;
      needIndicatorRebuild = true;
      this.setHealth(
        'onchain',
        'LIVE',
        'DAILY',
        cmRes.value.source,
        cmRes.value.tier,
        cmRes.value.asOfDateStr,
        cmRes.value.fetchedAtMs,
        null
      );
    }

    if (snapRes.status === 'fulfilled') {
      this.onchainFlowsFile = snapRes.value.data;
      needIndicatorRebuild = true;
      const etf = snapRes.value.data.etfFlows;
      this.setHealth(
        'etfFlows',
        etf.daily.length > 0 ? 'LIVE' : 'STALE',
        'DAILY',
        etf.source || 'BITBO ETF',
        etf.tier,
        etf.asOfDate || todayDateUtc(),
        snapRes.value.fetchedAtMs,
        null
      );
      if (cmRes.status !== 'fulfilled' && snapRes.value.data.onchain.mvrv.length > 0) {
        this.setHealth(
          'onchain',
          'LIVE',
          snapRes.value.cadence,
          snapRes.value.data.onchain.source,
          snapRes.value.data.onchain.tier,
          snapRes.value.data.onchain.asOfDate,
          snapRes.value.fetchedAtMs,
          null
        );
      }
    } else if (!this.onchainFlowsFile) {
      this.setHealth(
        'etfFlows',
        'OFFLINE',
        'DAILY',
        'ETF SNAPSHOT PENDING',
        'FREE',
        todayDateUtc(),
        0,
        'SNAPSHOT UNAVAILABLE'
      );
    }

    if (stablesRes.status === 'fulfilled') {
      this.stablecoins = stablesRes.value.data;
      this.stablecoinsAsOf = stablesRes.value.asOfDateStr;
      this.stablecoinsUpdatedMs = stablesRes.value.fetchedAtMs;
      this.setHealth(
        'stablecoins',
        'LIVE',
        'DAILY',
        stablesRes.value.source,
        'FREE',
        stablesRes.value.asOfDateStr,
        stablesRes.value.fetchedAtMs,
        null
      );
    } else if (!this.stablecoins) {
      this.setHealth(
        'stablecoins',
        'OFFLINE',
        'DAILY',
        'DEFILLAMA UNAVAILABLE',
        'FREE',
        todayDateUtc(),
        0,
        'FETCH FAILED'
      );
    }

    if (needIndicatorRebuild) {
      this.rebuildAllComputedState(false);
    } else {
      this.recomputeInstitutionalPillars();
    }
    this.emitState();
    this.schedulePersistCache();
  }

  private async fetchMacroPlumbing(gen: number): Promise<void> {
    const ctx = this.createProviderCtx();
    const [macroRes, liveRes] = await Promise.allSettled([
      this.providers.macro.fetchMacroSnapshot(ctx),
      this.providers.macro.fetchLiveTreasuryAndNyFed(ctx),
    ]);
    if (!this.started || this.generation !== gen) return;

    if (liveRes.status === 'fulfilled') {
      this.liveTreasuryNyFed = liveRes.value.data;
    }

    if (macroRes.status === 'fulfilled') {
      this.macroFile = macroRes.value.data;
      this.macroSource = macroRes.value.source;
      const latestDate =
        liveRes.status === 'fulfilled'
          ? liveRes.value.asOfDateStr
          : macroRes.value.asOfDateStr;
      this.setHealth(
        'macroPlumbing',
        'LIVE',
        liveRes.status === 'fulfilled' ? 'DAILY' : 'WEEKLY_H41',
        liveRes.status === 'fulfilled'
          ? `${macroRes.value.source} + TREASURY/NYFED`
          : macroRes.value.source,
        'FREE',
        latestDate,
        Date.now(),
        null
      );
    } else if (liveRes.status === 'fulfilled') {
      this.macroSource = liveRes.value.source;
      this.setHealth(
        'macroPlumbing',
        'LIVE',
        'DAILY',
        liveRes.value.source,
        'FREE',
        liveRes.value.asOfDateStr,
        liveRes.value.fetchedAtMs,
        null
      );
    } else if (!this.macroFile) {
      this.setHealth(
        'macroPlumbing',
        'OFFLINE',
        'WEEKLY_H41',
        'MACRO SNAPSHOT PENDING',
        'FREE',
        todayDateUtc(),
        0,
        'FRED SNAPSHOT UNAVAILABLE'
      );
    }

    this.recomputeInstitutionalPillars();
    this.emitState();
    this.schedulePersistCache();
  }

  private async fetchCrossAsset(gen: number): Promise<void> {
    const ctx = this.createProviderCtx();
    const [crossRes, goldRes, fxRes] = await Promise.allSettled([
      this.providers.crossAsset.fetchCrossAssetSnapshot(ctx),
      this.providers.crossAsset.fetchKrakenGoldDaily(ctx),
      this.providers.crossAsset.fetchFrankfurterFxDaily(ctx),
    ]);
    if (!this.started || this.generation !== gen) return;

    if (goldRes.status === 'fulfilled' && goldRes.value.data.length > 0) {
      this.krakenGoldDaily = goldRes.value.data;
      const latestGold = goldRes.value.data[goldRes.value.data.length - 1].value;
      if (this.state.spot.goldPriceUsd === null && latestGold > 500) {
        this.state.spot.goldPriceUsd = latestGold;
        this.recomputeDerivedSpotFields();
      }
      this.setHealth(
        'gold',
        'LIVE',
        'DAILY',
        goldRes.value.source,
        'FREE',
        goldRes.value.asOfDateStr,
        goldRes.value.fetchedAtMs,
        null
      );
    }

    if (fxRes.status === 'fulfilled' && fxRes.value.data.usdjpy.length > 0) {
      this.frankfurterUsdjpy = fxRes.value.data.usdjpy;
    }

    if (crossRes.status === 'fulfilled') {
      this.crossAssetFile = crossRes.value.data;
      this.crossAssetSource = crossRes.value.source;
      this.setHealth(
        'crossAsset',
        'LIVE',
        'DAILY',
        crossRes.value.source,
        'FREE',
        crossRes.value.asOfDateStr,
        crossRes.value.fetchedAtMs,
        null
      );
    } else if (!this.crossAssetFile && this.krakenGoldDaily.length === 0) {
      this.setHealth(
        'crossAsset',
        'OFFLINE',
        'DAILY',
        'CROSS-ASSET PENDING',
        'FREE',
        todayDateUtc(),
        0,
        'SNAPSHOT UNAVAILABLE'
      );
    }

    this.recomputeInstitutionalPillars();
    this.emitState();
    this.schedulePersistCache();
  }

  // ===========================================================================
  // 2. HISTORICAL DAILY BTC/USD PIPELINE (COINMETRICS + KRAKEN OHLCV PRIMARY)
  // ===========================================================================

  private async fetchHistory(gen: number): Promise<void> {
    // CoinMetrics Community (HTTP 200, CORS: *, back to 2010-07-18) + Kraken 721d OHLCV run FIRST;
    // Blockchain.com is strictly a secondary fallback (avoids 503 no-CORS console noise).
    const [cmRes, krakenRes] = await Promise.allSettled([
      this.fetchCoinMetricsHistory(gen),
      this.fetchKrakenOhlc(gen),
    ]);
    if (!this.started || this.generation !== gen) return;

    let baseCandles: RawDailyCandle[] =
      cmRes.status === 'fulfilled' && cmRes.value.length > 500 ? cmRes.value : [];
    let baseLabel = baseCandles.length > 0 ? 'COINMETRICS' : '';

    if (baseCandles.length === 0) {
      try {
        const bc = await this.fetchBlockchainHistory(gen);
        if (bc.length > 500) {
          baseCandles = bc;
          baseLabel = 'BLOCKCHAIN.COM';
        }
      } catch {
        // Proceed to OHLC fallbacks
      }
      if (!this.started || this.generation !== gen) return;
    }

    let recentOhlc: RawDailyCandle[] =
      krakenRes.status === 'fulfilled' && krakenRes.value.length > 50 ? krakenRes.value : [];
    let recentLabel = recentOhlc.length > 0 ? 'KRAKEN' : '';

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
      if (this.isArchiveFallback) {
        this.setHealth(
          'history',
          'OFFLINE',
          'DAILY',
          'OFFLINE ARCHIVE',
          'FREE',
          todayDateUtc(),
          0,
          'ALL HISTORY FEEDS UNREACHABLE'
        );
        this.emitState();
      }
      return;
    }

    const mergedMap = new Map<string, RawDailyCandle>();
    for (const c of baseCandles) mergedMap.set(c.dateStr, c);
    for (const c of recentOhlc) mergedMap.set(c.dateStr, c);

    const merged = Array.from(mergedMap.values()).sort((a, b) => a.timestampSec - b.timestampSec);
    this.rawCandles = merged;
    this.isArchiveFallback = false;
    this.historySource =
      baseLabel && recentLabel ? `${baseLabel} + ${recentLabel}` : baseLabel || recentLabel;

    const latestClose = merged[merged.length - 1]?.close ?? 0;
    if (this.state.spot.lastTickMs === 0 && latestClose > 0) {
      this.state.spot.price = latestClose;
      this.recomputeDerivedSpotFields();
    }

    this.setHealth(
      'history',
      'LIVE',
      'DAILY',
      this.historySource,
      'FREE',
      merged[merged.length - 1]?.dateStr ?? todayDateUtc(),
      Date.now(),
      null
    );
    this.rebuildAllComputedState(true);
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
    for (const pt of data.values) {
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
    for (const r of rows) {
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
    for (const row of data.data) {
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
    for (const r of rows) {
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
    const rows = await this.fetchJson<Array<[number, number, number, number, number, number]>>(
      URL_COINBASE_CANDLES,
      gen
    );
    if (!Array.isArray(rows)) return [];
    const out: RawDailyCandle[] = [];
    for (const r of rows) {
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
  // 3. LIVE SPOT WEBSOCKET CASCADE + SPOT/GOLD REST FALLBACK
  // ===========================================================================

  private connectSpotWs(gen: number): void {
    if (!this.started || this.generation !== gen) return;
    this.closeSocket(this.spotWs);
    this.spotWs = null;

    const provider = SPOT_WS_PROVIDERS[this.spotWsProviderIdx % SPOT_WS_PROVIDERS.length];
    const url =
      provider === 'COINBASE' ? WS_COINBASE : provider === 'KRAKEN' ? WS_KRAKEN : WS_BITSTAMP;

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
        if (provider === 'COINBASE') this.handleCoinbaseWsMessage(msg);
        else if (provider === 'KRAKEN') this.handleKrakenWsMessage(msg);
        else this.handleBitstampWsMessage(msg);
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onerror = () => {
      // Handled in onclose
    };

    ws.onclose = () => {
      if (this.spotWs === ws) this.spotWs = null;
      if (!this.started || this.generation !== gen) return;
      this.spotWsProviderIdx = (this.spotWsProviderIdx + 1) % SPOT_WS_PROVIDERS.length;
      if (this.state.spot.lastTickMs > 0) {
        this.state.spot = { ...this.state.spot, wsStatus: 'POLLING', wsSource: 'REST POLLING' };
      }
      this.scheduleSpotWsReconnect(gen);
    };
  }

  private scheduleSpotWsReconnect(gen: number): void {
    if (!this.started || this.generation !== gen) return;
    if (this.spotWsReconnectTimer !== null) window.clearTimeout(this.spotWsReconnectTimer);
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
    const change24hPct =
      open24h > 0 ? ((price - open24h) / open24h) * 100 : this.state.spot.change24hPct;

    // Keep live Coinbase quote fresh for Coinbase Premium calculation!
    if (this.offshoreQuote) {
      this.offshoreQuote = {
        ...this.offshoreQuote,
        coinbasePrice: price,
        coinbaseTsMs: Date.now(),
      };
    }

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
    if (msg.channel !== 'ticker' || !Array.isArray(msg.data)) return;
    for (const rawItem of msg.data) {
      const item = rawItem as Record<string, unknown>;
      const sym = String(item.symbol ?? '');
      const last = num(item.last, 0);
      if (last <= 0) continue;

      if (sym === 'PAXG/USD') {
        this.state.spot.goldPriceUsd = last;
        this.recomputeDerivedSpotFields();
        this.setHealth('gold', 'LIVE', 'LIVE_WS', 'KRAKEN PAXG WS', 'FREE', todayDateUtc(), Date.now(), null);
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
    this.setHealth(
      'spot',
      'LIVE',
      input.wsStatus === 'LIVE' ? 'LIVE_WS' : 'INTRADAY',
      input.wsSource,
      'FREE',
      todayDateUtc(),
      now,
      null
    );

    // Throttle heavy metrics + composite regime recompute to max 2 Hz during high-frequency WS ticks
    if (now - this.lastMetricsRecomputeMs >= 500) {
      this.recomputeMetricsAndRegime(false);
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

  private async fetchSpotAndGoldRest(gen: number): Promise<void> {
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
    let gotGold = false;

    if (goldRes.status === 'fulfilled') {
      const xau = num(goldRes.value?.price, 0);
      if (xau > 500) {
        this.state.spot.goldPriceUsd = xau;
        this.setHealth('gold', 'LIVE', 'INTRADAY', 'GOLD-API XAU', 'FREE', todayDateUtc(), now, null);
        gotGold = true;
      }
    }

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
          const change24hPct =
            open > 0 ? ((price - open) / open) * 100 : this.state.spot.change24hPct;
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

      const paxg = res.PAXGUSD;
      if (!gotGold && paxg) {
        const paxgPrice = num(paxg.c?.[0], 0);
        if (paxgPrice > 500) {
          this.state.spot.goldPriceUsd = paxgPrice;
          this.setHealth('gold', 'LIVE', 'INTRADAY', 'KRAKEN PAXG', 'FREE', todayDateUtc(), now, null);
          gotGold = true;
        }
      }
    }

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

    if (!gotSpot && this.state.spot.wsStatus !== 'LIVE' && this.state.spot.lastTickMs === 0) {
      this.state.spot.wsStatus = 'OFFLINE';
      this.state.spot.wsSource = 'OFFLINE ARCHIVE';
      this.setHealth('spot', 'OFFLINE', 'LIVE_WS', 'OFFLINE ARCHIVE', 'FREE', todayDateUtc(), 0, 'UNREACHABLE');
    }

    this.recomputeDerivedSpotFields();
    if (gotGold) {
      this.recomputeInstitutionalPillars();
    }
    this.emitState();
    this.schedulePersistCache();
  }

  // ===========================================================================
  // 4. MEMPOOL.SPACE LIVE WEBSOCKET + 1Y HASH RIBBONS REST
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
      if (this.mempoolWs === ws) this.mempoolWs = null;
      if (!this.started || this.generation !== gen) return;
      this.scheduleMempoolWsReconnect(gen);
    };
  }

  private scheduleMempoolWsReconnect(gen: number): void {
    if (!this.started || this.generation !== gen) return;
    if (this.mempoolWsReconnectTimer !== null) window.clearTimeout(this.mempoolWsReconnectTimer);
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

    if (Array.isArray(msg.blocks)) {
      const parsed: ConfirmedBlockInfo[] = [];
      for (const raw of msg.blocks) {
        const b = this.parseConfirmedBlock(raw as Record<string, unknown>);
        if (b) parsed.push(b);
      }
      const merged = mergeConfirmedBlocks(this.state.mempool.confirmedBlocks, parsed);
      if (merged.length > 0) {
        const prevHeight = this.state.lastBlockDetectedHeight;
        const tip = merged[0];
        this.state.mempool.confirmedBlocks = merged;
        this.state.mempool.blockHeight = Math.max(this.state.mempool.blockHeight, tip.height);
        if (prevHeight > 0 && tip.height > prevHeight) {
          this.state.lastBlockDetectedHeight = tip.height;
          this.events.onNewBlockMined?.(tip);
        } else if (prevHeight === 0) {
          this.state.lastBlockDetectedHeight = tip.height;
        }
        changed = true;
      }
    }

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

    if (Array.isArray(msg['mempool-blocks'])) {
      const proj = this.parseProjectedBlocks(msg['mempool-blocks']);
      if (proj.length > 0) {
        this.state.mempool.mempoolBlocks = proj;
        changed = true;
      }
    }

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

    if (msg.da && typeof msg.da === 'object') {
      this.applyDifficultyPayload(msg.da as Record<string, unknown>);
      changed = true;
    }

    if (changed) {
      this.state.mempool.isLive = true;
      this.state.mempool.lastUpdatedMs = now;
      this.setHealth('mempool', 'LIVE', 'LIVE_WS', 'MEMPOOL.SPACE WS', 'FREE', todayDateUtc(), now, null);
      this.recomputeDerivedSpotFields();
      this.recomputeMetricsAndRegime(false);
      this.emitState();
    }
  }

  private applyDifficultyPayload(da: Record<string, unknown>): void {
    const prev = this.state.mempool.difficulty;
    const avgMs = num(da.timeAvg, prev.avgBlockTimeMs);
    this.state.mempool.difficulty = {
      progressPct: num(da.progressPercent, prev.progressPct),
      estimatedRetargetPct: num(da.difficultyChange, prev.estimatedRetargetPct),
      remainingBlocks: Math.floor(num(da.remainingBlocks, prev.remainingBlocks)),
      remainingTimeMs: num(da.remainingTime, prev.remainingTimeMs),
      avgBlockTimeMs: avgMs > 60_000 ? avgMs : 600_000,
      previousRetargetPct: num(da.previousRetarget, prev.previousRetargetPct),
      nextRetargetHeight: Math.floor(num(da.nextRetargetHeight, prev.nextRetargetHeight)),
    };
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
      for (const raw of blocksRes.value) {
        const b = this.parseConfirmedBlock(raw);
        if (b) parsed.push(b);
      }
      const merged = mergeConfirmedBlocks(this.state.mempool.confirmedBlocks, parsed);
      if (merged.length > 0) {
        const prevHeight = this.state.lastBlockDetectedHeight;
        const tip = merged[0];
        this.state.mempool.confirmedBlocks = merged;
        this.state.mempool.blockHeight = Math.max(this.state.mempool.blockHeight, tip.height);
        if (prevHeight > 0 && tip.height > prevHeight) {
          this.state.lastBlockDetectedHeight = tip.height;
          this.events.onNewBlockMined?.(tip);
        } else if (prevHeight === 0) {
          this.state.lastBlockDetectedHeight = tip.height;
        }
        anySuccess = true;
      }
    }

    if (tipRes.status === 'fulfilled') {
      const tip = Number.parseInt(tipRes.value.trim(), 10);
      if (Number.isFinite(tip) && tip > 800_000) {
        this.state.mempool.blockHeight = Math.max(this.state.mempool.blockHeight, tip);
        if (this.state.lastBlockDetectedHeight === 0) this.state.lastBlockDetectedHeight = tip;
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
      }
    }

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
        // Non-critical
      }
      if (!this.started || this.generation !== gen) return;
    }

    if (anySuccess) {
      this.state.mempool.isLive = true;
      this.state.mempool.lastUpdatedMs = now;
      const src =
        this.mempoolWs && this.mempoolWs.readyState === WebSocket.OPEN
          ? 'MEMPOOL.SPACE WS'
          : 'MEMPOOL.SPACE REST';
      this.setHealth('mempool', 'LIVE', 'LIVE_WS', src, 'FREE', todayDateUtc(), now, null);
      this.recomputeDerivedSpotFields();
      this.recomputeMetricsAndRegime(false);
      this.emitState();
      this.schedulePersistCache();
    }
  }

  // ===========================================================================
  // 5. UNIFIED RECOMPUTE PIPELINE (ALL 5 TABS + COMPOSITE REGIME)
  // ===========================================================================

  private rebuildAllComputedState(suppressAlerts: boolean): void {
    const mvrvOverlay =
      this.onchainFlowsFile?.onchain.tier === 'PAID_KEY' &&
      this.onchainFlowsFile.onchain.mvrv.length > 0
        ? this.onchainFlowsFile.onchain.mvrv
        : this.coinMetricsMvrv?.mvrvHistory ?? this.onchainFlowsFile?.onchain.mvrv;

    this.state.history = computeDailyIndicators(this.rawCandles, {
      mvrv: mvrvOverlay,
      sthRealizedPrice: this.onchainFlowsFile?.onchain.sthRealizedPrice,
      sthSopr: this.onchainFlowsFile?.onchain.sthSopr,
    });

    this.recomputeMetricsAndRegime(suppressAlerts);
  }

  private recomputeMetricsAndRegime(suppressAlerts: boolean): void {
    this.lastMetricsRecomputeMs = Date.now();
    const nextMetrics = computeMetricsSnapshot(
      this.state.history,
      this.state.spot.price,
      this.state.mempool.blockHeight,
      this.state.mempool.difficulty.avgBlockTimeMs,
      this.isArchiveFallback
    );

    const prevZone = this.lastKnownRiskZone;
    const nextZone = nextMetrics.risk.zone;
    this.lastKnownRiskZone = nextZone;
    this.state.metrics = nextMetrics;
    this.state.spot.change7dPct = nextMetrics.change7dPct;

    this.recomputeInstitutionalPillars(suppressAlerts);

    if (!suppressAlerts && prevZone !== null && prevZone !== nextZone) {
      this.events.onRiskZoneChange?.(prevZone, nextZone, nextMetrics.risk.score);
    }
  }

  private recomputeInstitutionalPillars(suppressAlerts = false): void {
    const circ = computeCirculatingBtcFromHeight(this.state.mempool.blockHeight);

    // Tab 2: Derivatives
    if (this.derivativesRaw) {
      this.state.derivatives = computeDerivativesSnapshot(
        this.derivativesRaw,
        this.state.spot.marketCap,
        this.derivativesSource,
        this.derivativesTier,
        this.derivativesFetchedMs || Date.now()
      );
    }

    // Tab 3: On-Chain & Absorption Flows
    this.state.onchainFlows = computeOnChainFlowsSnapshot({
      history: this.state.history,
      livePrice: this.state.spot.price,
      dailyIssuanceBtc: this.state.metrics.supply.dailyNewBtc,
      coinMetricsMvrv: this.coinMetricsMvrv,
      snapshot: this.onchainFlowsFile,
      offshoreQuote: this.offshoreQuote,
      premiumHistory: this.premiumHistory,
      stablecoins: this.stablecoins,
      stablecoinsAsOf: this.stablecoinsAsOf,
      stablecoinsUpdatedMs: this.stablecoinsUpdatedMs,
    });

    // Tab 4: Macro Plumbing
    this.state.macroPlumbing = computeMacroPlumbingSnapshot(
      this.macroFile,
      this.liveTreasuryNyFed,
      this.macroSource
    );

    // Tab 5: Cross-Asset Regimes & Risk Contagion
    this.state.crossAsset = computeCrossAssetRegimesSnapshot({
      btcHistory: this.state.history,
      liveBtcPrice: this.state.spot.price,
      liveGoldPriceUsd: this.state.spot.goldPriceUsd,
      circulatingBtc: circ,
      crossAssetFile: this.crossAssetFile,
      krakenGoldDaily: this.krakenGoldDaily,
      frankfurterUsdjpy: this.frankfurterUsdjpy,
      broadUsdFallback: this.macroFile?.series?.DTWEXBGS ?? [],
      sourceLabel: this.crossAssetSource,
    });

    // Tab 1: Composite Regime Score (0-100) + 4 Pillars + 6 Institutional Trigger Lamps
    const nextRegime = computeCompositeRegime({
      metrics: this.state.metrics,
      derivatives: this.state.derivatives,
      onchainFlows: this.state.onchainFlows,
      macroPlumbing: this.state.macroPlumbing,
      crossAsset: this.state.crossAsset,
      mempool: this.state.mempool,
    });
    this.state.regime = nextRegime;

    // Emit audio/UI alert callback when a new institutional stress/opportunity flag activates
    for (const flag of nextRegime.alerts) {
      if (flag.active && !this.prevActiveAlertIds.has(flag.id)) {
        if (!suppressAlerts && this.state.isInitialHydrated) {
          this.events.onRegimeAlert?.(flag);
        }
        this.prevActiveAlertIds.add(flag.id);
      } else if (!flag.active) {
        this.prevActiveAlertIds.delete(flag.id);
      }
    }
  }

  private emitState(): void {
    const snapshot = this.state;
    this.events.onStateChange?.(snapshot);
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        // Isolate subscriber errors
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
      // Ignore close errors
    }
  }
}
