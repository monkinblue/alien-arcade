import { fetchJsonTimeout, formatDateUtc, num, todayDateUtc } from './http';
import type {
  OffshoreSpotQuote,
  ProviderFetchContext,
  ProviderResult,
  ProviderTier,
  SpotFlowProvider,
  StablecoinSupplyPayload,
} from './types';

const URL_COINBASE_TICKER = 'https://api.exchange.coinbase.com/products/BTC-USD/ticker';
const URL_OKX_SPOT = 'https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT';
const URL_BITGET_SPOT = 'https://api.bitget.com/api/v2/spot/market/tickers?symbol=BTCUSDT';
const URL_GATE_SPOT = 'https://api.gateio.ws/api/v4/spot/tickers?currency_pair=BTC_USDT';
const URL_DEFILLAMA_STABLES = 'https://stablecoins.llama.fi/stablecoincharts/all';

/**
 * Free-first CORS browser Spot & Stablecoin Flows adapter:
 * - Coinbase BTC-USD vs 3-venue Offshore USDT spot median (OKX, Bitget, Gate.io)
 * - DefiLlama Total Stablecoin Market Cap (summing all currencies in totalCirculatingUSD)
 */
export class FreeSpotFlowProvider implements SpotFlowProvider {
  public readonly id: string = 'free-spot-flow';
  public readonly tier: ProviderTier = 'FREE';

  public async fetchCoinbaseAndOffshoreSpot(
    ctx: ProviderFetchContext
  ): Promise<ProviderResult<OffshoreSpotQuote>> {
    const [cbRes, okxRes, bitgetRes, gateRes] = await Promise.allSettled([
      fetchJsonTimeout<{ price?: string }>(URL_COINBASE_TICKER, ctx.signal, 7_000),
      fetchJsonTimeout<{ data?: Array<{ last?: string }> }>(URL_OKX_SPOT, ctx.signal, 7_000),
      fetchJsonTimeout<{ data?: Array<{ lastPr?: string }> }>(URL_BITGET_SPOT, ctx.signal, 7_000),
      fetchJsonTimeout<Array<{ last?: string }>>(URL_GATE_SPOT, ctx.signal, 7_000),
    ]);

    const now = Date.now();
    const coinbasePrice =
      cbRes.status === 'fulfilled' && num(cbRes.value?.price, 0) > 100
        ? num(cbRes.value.price, 0)
        : null;

    const offshoreQuotes: Array<{ venue: string; price: number }> = [];
    if (okxRes.status === 'fulfilled') {
      const p = num(okxRes.value?.data?.[0]?.last, 0);
      if (p > 100) offshoreQuotes.push({ venue: 'OKX', price: p });
    }
    if (bitgetRes.status === 'fulfilled') {
      const p = num(bitgetRes.value?.data?.[0]?.lastPr, 0);
      if (p > 100) offshoreQuotes.push({ venue: 'BITGET', price: p });
    }
    if (gateRes.status === 'fulfilled' && Array.isArray(gateRes.value)) {
      const p = num(gateRes.value[0]?.last, 0);
      if (p > 100) offshoreQuotes.push({ venue: 'GATE', price: p });
    }

    let offshorePrice: number | null = null;
    let offshoreVenueLabel = 'OFFSHORE';
    if (offshoreQuotes.length > 0) {
      const sorted = offshoreQuotes.map((q) => q.price).sort((a, b) => a - b);
      const mid = sorted.length >> 1;
      offshorePrice =
        sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
      offshoreVenueLabel = offshoreQuotes.map((q) => q.venue).join('+');
    }

    return {
      data: {
        coinbasePrice,
        coinbaseTsMs: coinbasePrice !== null ? now : 0,
        offshorePrice,
        offshoreTsMs: offshorePrice !== null ? now : 0,
        offshoreVenueLabel,
      },
      source: `COINBASE VS ${offshoreVenueLabel}`,
      tier: 'FREE',
      cadence: 'INTRADAY',
      asOfDateStr: todayDateUtc(),
      fetchedAtMs: now,
      isProxy: false,
    };
  }

  public async fetchStablecoinSupply(
    ctx: ProviderFetchContext
  ): Promise<ProviderResult<StablecoinSupplyPayload>> {
    const rows = await fetchJsonTimeout<
      Array<{ date?: string; totalCirculatingUSD?: Record<string, number> }>
    >(URL_DEFILLAMA_STABLES, ctx.signal, 14_000);

    if (!Array.isArray(rows) || rows.length < 35) {
      throw new Error('EMPTY_DEFILLAMA_STABLES');
    }

    const parsed: Array<{ dateStr: string; mcapUsdB: number }> = [];
    for (let i = Math.max(0, rows.length - 120); i < rows.length; i++) {
      const r = rows[i];
      const ts = num(r?.date, 0);
      const circMap = r?.totalCirculatingUSD;
      if (ts <= 0 || !circMap || typeof circMap !== 'object') continue;

      // Sum ALL currency pegs inside totalCirculatingUSD (USD + EUR + others)
      let totalUsd = 0;
      for (const val of Object.values(circMap)) {
        if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
          totalUsd += val;
        }
      }
      if (totalUsd > 1e9) {
        parsed.push({
          dateStr: formatDateUtc(ts),
          mcapUsdB: totalUsd / 1e9,
        });
      }
    }

    if (parsed.length < 31) {
      throw new Error('INSUFFICIENT_STABLECOIN_HISTORY');
    }

    const latest = parsed[parsed.length - 1];
    const prior30 = parsed[Math.max(0, parsed.length - 31)];
    const change30dUsdB = latest.mcapUsdB - prior30.mcapUsdB;
    const change30dPct = prior30.mcapUsdB > 0 ? (change30dUsdB / prior30.mcapUsdB) * 100 : 0;

    return {
      data: {
        totalMcapUsdB: latest.mcapUsdB,
        change30dUsdB,
        change30dPct,
        history90d: parsed.slice(Math.max(0, parsed.length - 90)),
      },
      source: 'DEFILLAMA STABLECOINS',
      tier: 'FREE',
      cadence: 'DAILY',
      asOfDateStr: latest.dateStr,
      fetchedAtMs: Date.now(),
      isProxy: false,
    };
  }
}

/**
 * Paid-tier plug-in interface hook for CryptoQuant (`CRYPTOQUANT_API_KEY` server-side).
 * Extend `FreeSpotFlowProvider` and route Coinbase Premium historical index via server proxy
 * when `CRYPTOQUANT_API_KEY` is configured in Node `.env` / GitHub Secrets.
 */
export class CryptoQuantSpotFlowAdapter extends FreeSpotFlowProvider {
  public override readonly id: string = 'cryptoquant-spot-flow';
  public override readonly tier: ProviderTier = 'PAID_KEY';
}
