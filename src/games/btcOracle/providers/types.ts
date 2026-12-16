import type {
  CrossAssetSnapshotFile,
  DateValuePoint,
  FeedCadence,
  MacroSnapshotFile,
  OnChainFlowsSnapshotFile,
  PerpVenueQuote,
} from '../types';

export type ProviderTier = 'FREE' | 'PAID_KEY';

export interface ProviderResult<T> {
  data: T;
  source: string;
  tier: ProviderTier;
  cadence: FeedCadence;
  asOfDateStr: string;
  fetchedAtMs: number;
  isProxy: boolean;
}

export interface ProviderFetchContext {
  signal: AbortSignal;
  /** Optional proxy base URL (e.g. '' for same-origin `/api/btc-oracle`, or Cloudflare Worker URL) */
  proxyBaseUrl: string;
  /** Base path for static JSON fallback snapshots (default '/data') */
  staticDataBaseUrl: string;
}

// =============================================================================
// 1. SPOT & FLOWS PROVIDER (COINBASE PREMIUM, STABLECOINS, ETF FLOWS)
// =============================================================================

export interface OffshoreSpotQuote {
  coinbasePrice: number | null;
  coinbaseTsMs: number;
  offshorePrice: number | null;
  offshoreTsMs: number;
  offshoreVenueLabel: string;
}

export interface StablecoinSupplyPayload {
  totalMcapUsdB: number;
  change30dUsdB: number;
  change30dPct: number;
  history90d: Array<{ dateStr: string; mcapUsdB: number }>;
}

export interface SpotFlowProvider {
  readonly id: string;
  readonly tier: ProviderTier;
  fetchCoinbaseAndOffshoreSpot(ctx: ProviderFetchContext): Promise<ProviderResult<OffshoreSpotQuote>>;
  fetchStablecoinSupply(ctx: ProviderFetchContext): Promise<ProviderResult<StablecoinSupplyPayload>>;
}

// =============================================================================
// 2. DERIVATIVES PROVIDER (MULTI-VENUE PERP OI/FUNDING + DERIBIT OPTIONS)
// =============================================================================

export interface DeribitOptionRawQuote {
  instrumentName: string;
  expiryMs: number;
  strike: number;
  optionType: 'C' | 'P';
  underlyingPrice: number;
  markIvPct: number; // % e.g. 58.4
  openInterest: number;
  volume: number;
}

export interface DerivativesRawPayload {
  venues: PerpVenueQuote[];
  oiHistory30d: Array<{ dateStr: string; oiUsd: number }>;
  fundingHistory30d: Array<{ dateStr: string; fundingAnnPct: number }>;
  options: DeribitOptionRawQuote[];
  dvolIndex: number | null;
}

export interface DerivativesProvider {
  readonly id: string;
  readonly tier: ProviderTier;
  fetchDerivativesRaw(ctx: ProviderFetchContext): Promise<ProviderResult<DerivativesRawPayload>>;
}

// =============================================================================
// 3. ON-CHAIN & ETF FLOWS PROVIDER (COINMETRICS + SNAPSHOT + PAID PLUG-INS)
// =============================================================================

export interface CoinMetricsMvrvPayload {
  mvrvHistory: DateValuePoint[];
  latestMvrv: number;
  asOfDate: string;
}

export interface OnChainProvider {
  readonly id: string;
  readonly tier: ProviderTier;
  fetchCoinMetricsMvrv(ctx: ProviderFetchContext): Promise<ProviderResult<CoinMetricsMvrvPayload>>;
  fetchOnChainFlowsSnapshot(
    ctx: ProviderFetchContext
  ): Promise<ProviderResult<OnChainFlowsSnapshotFile>>;
}

// =============================================================================
// 4. MACRO PLUMBING PROVIDER (FRED SNAPSHOT + LIVE FISCAL DATA TGA & NY FED)
// =============================================================================

export interface LiveTreasuryAndNyFedPayload {
  dailyTgaMillionsUsd: DateValuePoint[];
  nyFedSofrPct: DateValuePoint[];
  nyFedRrpBillionsUsd: DateValuePoint[];
}

export interface MacroProvider {
  readonly id: string;
  readonly tier: ProviderTier;
  fetchMacroSnapshot(ctx: ProviderFetchContext): Promise<ProviderResult<MacroSnapshotFile>>;
  fetchLiveTreasuryAndNyFed(
    ctx: ProviderFetchContext
  ): Promise<ProviderResult<LiveTreasuryAndNyFedPayload>>;
}

// =============================================================================
// 5. CROSS-ASSET PROVIDER (HY OAS, YAHOO EQUITIES/FX, KRAKEN GOLD, FRANKFURTER)
// =============================================================================

export interface CrossAssetProvider {
  readonly id: string;
  readonly tier: ProviderTier;
  fetchCrossAssetSnapshot(
    ctx: ProviderFetchContext
  ): Promise<ProviderResult<CrossAssetSnapshotFile>>;
  fetchKrakenGoldDaily(ctx: ProviderFetchContext): Promise<ProviderResult<DateValuePoint[]>>;
  fetchFrankfurterFxDaily(
    ctx: ProviderFetchContext
  ): Promise<ProviderResult<{ usdjpy: DateValuePoint[]; eurusd: DateValuePoint[] }>>;
}

// =============================================================================
// PROVIDER REGISTRY & OPTIONAL PAID-KEY EXTENSION HOOKS
// =============================================================================

export interface OracleProviderConfig {
  /** Optional proxy base URL (e.g. `import.meta.env.VITE_ORACLE_PROXY_BASE`) */
  proxyBaseUrl?: string;
  /** Static JSON snapshot directory (default `/data`) */
  staticDataBaseUrl?: string;
  /**
   * Optional paid-tier endpoint flags (server-side proxy uses `FRED_API_KEY`,
   * `GLASSNODE_API_KEY`, `CRYPTOQUANT_API_KEY`, `COINGLASS_API_KEY` from Node `.env`
   * / GitHub Secrets — NEVER expose secret keys in client `VITE_` env vars!).
   */
  preferPaidServerTier?: boolean;
}

export interface OracleProviderBundle {
  spotFlow: SpotFlowProvider;
  derivatives: DerivativesProvider;
  onchain: OnChainProvider;
  macro: MacroProvider;
  crossAsset: CrossAssetProvider;
  config: Required<OracleProviderConfig>;
}
