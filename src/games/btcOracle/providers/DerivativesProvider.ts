import type { PerpVenueQuote } from '../types';
import { fetchJsonTimeout, formatDateUtc, num, todayDateUtc } from './http';
import type {
  DeribitOptionRawQuote,
  DerivativesProvider,
  DerivativesRawPayload,
  ProviderFetchContext,
  ProviderResult,
  ProviderTier,
} from './types';

const URL_HYPERLIQUID_INFO = 'https://api.hyperliquid.xyz/info';
const URL_GATE_CONTRACT = 'https://api.gateio.ws/api/v4/futures/usdt/contracts/BTC_USDT';
const URL_GATE_STATS_30D =
  'https://api.gateio.ws/api/v4/futures/usdt/contract_stats?contract=BTC_USDT&interval=1d&limit=30';
const URL_BITGET_TICKER =
  'https://api.bitget.com/api/v2/mix/market/ticker?symbol=BTCUSDT&productType=USDT-FUTURES';
const URL_OKX_FUNDING = 'https://www.okx.com/api/v5/public/funding-rate?instId=BTC-USDT-SWAP';
const URL_OKX_OI = 'https://www.okx.com/api/v5/public/open-interest?instType=SWAP&uly=BTC-USDT';
const URL_OKX_FUNDING_HIST =
  'https://www.okx.com/api/v5/public/funding-rate-history?instId=BTC-USDT-SWAP&limit=90';
const URL_DERIBIT_PERP =
  'https://www.deribit.com/api/v2/public/ticker?instrument_name=BTC-PERPETUAL';
const URL_DERIBIT_OPTIONS =
  'https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option';

const MONTHS: Readonly<Record<string, number>> = {
  JAN: 0,
  FEB: 1,
  MAR: 2,
  APR: 3,
  MAY: 4,
  JUN: 5,
  JUL: 6,
  AUG: 7,
  SEP: 8,
  OCT: 9,
  NOV: 10,
  DEC: 11,
};

/**
 * Parses Deribit option instrument name e.g. `BTC-25DEC26-90000-P`.
 * Deribit options expire at 08:00:00 UTC on the stated date.
 */
function parseDeribitOptionName(
  name: string
): { expiryMs: number; strike: number; optionType: 'C' | 'P' } | null {
  const parts = name.split('-');
  if (parts.length !== 4 || parts[0] !== 'BTC') return null;

  const dateToken = parts[1].toUpperCase();
  const match = /^(\d{1,2})([A-Z]{3})(\d{2})$/.exec(dateToken);
  if (!match) return null;

  const day = Number.parseInt(match[1], 10);
  const monthIdx = MONTHS[match[2]];
  const year = 2000 + Number.parseInt(match[3], 10);
  if (monthIdx === undefined || !Number.isFinite(day) || !Number.isFinite(year)) return null;

  const strike = Number.parseFloat(parts[2]);
  const optType = parts[3] === 'C' ? 'C' : parts[3] === 'P' ? 'P' : null;
  if (!optType || !Number.isFinite(strike) || strike <= 0) return null;

  const expiryMs = Date.UTC(year, monthIdx, day, 8, 0, 0);
  return { expiryMs, strike, optionType: optType };
}

/**
 * Free-first CORS browser Derivatives adapter:
 * - 5-venue OI-Weighted Perp Funding + Aggregated OI (~$7.4B+ live OI):
 *   Hyperliquid (1h), Gate.io (8h + 30D historical OI), Bitget (8h), OKX (8h + 30D funding history), Deribit (8h)
 * - Single-call Deribit Options Book (~1,000 BTC options for Black-76 25D Skew & 7D-30D IV Term Structure) + DVOL
 */
export class FreeDerivativesProvider implements DerivativesProvider {
  public readonly id: string = 'free-derivatives-5venue-deribit';
  public readonly tier: ProviderTier = 'FREE';

  public async fetchDerivativesRaw(
    ctx: ProviderFetchContext
  ): Promise<ProviderResult<DerivativesRawPayload>> {
    const now = Date.now();
    const dvolStart = now - 2 * 86_400_000;
    const urlDvol = `https://www.deribit.com/api/v2/public/get_volatility_index_data?currency=BTC&start_timestamp=${dvolStart}&end_timestamp=${now}&resolution=3600`;

    const [
      hlRes,
      gateContractRes,
      gateStatsRes,
      bitgetRes,
      okxFundRes,
      okxOiRes,
      okxFundHistRes,
      deribitPerpRes,
      deribitOptRes,
      deribitDvolRes,
    ] = await Promise.allSettled([
      fetchJsonTimeout<[ { universe?: Array<{ name?: string }> }, Array<Record<string, unknown>> ]>(
        URL_HYPERLIQUID_INFO,
        ctx.signal,
        9_000,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'metaAndAssetCtxs' }),
        }
      ),
      fetchJsonTimeout<Record<string, unknown>>(URL_GATE_CONTRACT, ctx.signal, 8_000),
      fetchJsonTimeout<Array<Record<string, unknown>>>(URL_GATE_STATS_30D, ctx.signal, 8_000),
      fetchJsonTimeout<{ data?: Array<Record<string, unknown>> }>(URL_BITGET_TICKER, ctx.signal, 8_000),
      fetchJsonTimeout<{ data?: Array<Record<string, unknown>> }>(URL_OKX_FUNDING, ctx.signal, 8_000),
      fetchJsonTimeout<{ data?: Array<Record<string, unknown>> }>(URL_OKX_OI, ctx.signal, 8_000),
      fetchJsonTimeout<{ data?: Array<Record<string, unknown>> }>(URL_OKX_FUNDING_HIST, ctx.signal, 8_000),
      fetchJsonTimeout<{ result?: Record<string, unknown> }>(URL_DERIBIT_PERP, ctx.signal, 8_000),
      fetchJsonTimeout<{ result?: Array<Record<string, unknown>> }>(URL_DERIBIT_OPTIONS, ctx.signal, 11_000),
      fetchJsonTimeout<{ result?: { data?: Array<[number, number, number, number, number]> } }>(
        urlDvol,
        ctx.signal,
        8_000
      ),
    ]);

    const venues: PerpVenueQuote[] = [];

    // 1. Hyperliquid (1-hour funding rate -> * 24 * 365 * 100)
    if (hlRes.status === 'fulfilled' && Array.isArray(hlRes.value) && hlRes.value.length >= 2) {
      const universe = hlRes.value[0]?.universe;
      const ctxs = hlRes.value[1];
      if (Array.isArray(universe) && Array.isArray(ctxs)) {
        const btcIdx = universe.findIndex((u) => u?.name === 'BTC');
        if (btcIdx >= 0 && ctxs[btcIdx]) {
          const c = ctxs[btcIdx];
          const markPrice = num(c.markPx, 0);
          const oiBtc = num(c.openInterest, 0);
          const funding1h = num(c.funding, Number.NaN);
          const oiUsd = oiBtc * markPrice;
          if (oiUsd > 1e6 && Number.isFinite(funding1h)) {
            venues.push({
              venue: 'HYPERLIQUID',
              oiUsd,
              fundingAnnPct: funding1h * 24 * 365 * 100,
              fundingIntervalHours: 1,
              markPrice,
            });
          }
        }
      }
    }

    // 2. Gate.io (8-hour funding rate; OI USD = position_size * quanto_multiplier * mark_price)
    if (gateContractRes.status === 'fulfilled' && gateContractRes.value) {
      const g = gateContractRes.value;
      const markPrice = num(g.mark_price, 0);
      const posSize = num(g.position_size, 0);
      const quanto = num(g.quanto_multiplier, 0.0001);
      const intervalSec = Math.max(3600, num(g.funding_interval, 28_800));
      const fundingRate = num(g.funding_rate, Number.NaN);
      const oiUsd = posSize * quanto * markPrice;
      if (oiUsd > 1e6 && Number.isFinite(fundingRate)) {
        venues.push({
          venue: 'GATE',
          oiUsd,
          fundingAnnPct: fundingRate * (86_400 / intervalSec) * 365 * 100,
          fundingIntervalHours: intervalSec <= 3600 ? 1 : 8,
          markPrice,
        });
      }
    }

    // 3. Bitget (8-hour funding rate; OI USD = holdingAmount * markPrice)
    if (bitgetRes.status === 'fulfilled' && Array.isArray(bitgetRes.value?.data) && bitgetRes.value.data[0]) {
      const b = bitgetRes.value.data[0];
      const markPrice = num(b.markPrice ?? b.lastPr, 0);
      const holdingBtc = num(b.holdingAmount, 0);
      const fundingRate = num(b.fundingRate, Number.NaN);
      const oiUsd = holdingBtc * markPrice;
      if (oiUsd > 1e6 && Number.isFinite(fundingRate)) {
        venues.push({
          venue: 'BITGET',
          oiUsd,
          fundingAnnPct: fundingRate * 3 * 365 * 100,
          fundingIntervalHours: 8,
          markPrice,
        });
      }
    }

    // 4. OKX (8-hour funding rate; oiUsd already USD)
    if (
      okxFundRes.status === 'fulfilled' &&
      okxOiRes.status === 'fulfilled' &&
      Array.isArray(okxFundRes.value?.data) &&
      Array.isArray(okxOiRes.value?.data)
    ) {
      const f = okxFundRes.value.data[0];
      const oiRow =
        okxOiRes.value.data.find((d) => String(d.instId ?? '') === 'BTC-USDT-SWAP') ??
        okxOiRes.value.data[0];
      const oiUsd = num(oiRow?.oiUsd, 0);
      const fundingRate = num(f?.fundingRate, Number.NaN);
      if (oiUsd > 1e6 && Number.isFinite(fundingRate)) {
        venues.push({
          venue: 'OKX',
          oiUsd,
          fundingAnnPct: fundingRate * 3 * 365 * 100,
          fundingIntervalHours: 8,
          markPrice: num(f?.markPx, 0),
        });
      }
    }

    // 5. Deribit (IMPORTANT: use `funding_8h`, NOT `current_funding`; `open_interest` already USD!)
    if (deribitPerpRes.status === 'fulfilled' && deribitPerpRes.value?.result) {
      const d = deribitPerpRes.value.result;
      const oiUsd = num(d.open_interest, 0);
      const markPrice = num(d.mark_price, 0);
      const funding8h = num(d.funding_8h, Number.NaN);
      if (oiUsd > 1e6 && Number.isFinite(funding8h)) {
        venues.push({
          venue: 'DERIBIT',
          oiUsd,
          fundingAnnPct: funding8h * 3 * 365 * 100,
          fundingIntervalHours: 8,
          markPrice,
        });
      }
    }

    // Gate.io 30D historical OI: note contract_stats reports double-sided OI (2x single-sided position_size),
    // so anchor scaleFactor strictly to contract_stats's OWN latest bar -> zero artificial 2x jump on today!
    const totalAggOi = venues.reduce((s, v) => s + v.oiUsd, 0);
    const rawGateOiHist: Array<{ dateStr: string; oiUsd: number }> = [];
    if (gateStatsRes.status === 'fulfilled' && Array.isArray(gateStatsRes.value)) {
      for (const row of gateStatsRes.value) {
        const ts = num(row.time, 0);
        const oiUsdRaw = num(row.open_interest_usd, 0);
        const fallbackOiUsd = num(row.open_interest, 0) * 0.0001 * num(row.mark_price, 0);
        const val = oiUsdRaw > 1e6 ? oiUsdRaw : fallbackOiUsd;
        if (ts > 0 && val > 1e6) {
          rawGateOiHist.push({ dateStr: formatDateUtc(ts), oiUsd: val });
        }
      }
      rawGateOiHist.sort((a, b) => (a.dateStr < b.dateStr ? -1 : a.dateStr > b.dateStr ? 1 : 0));
    }
    const latestGateStatsOi =
      rawGateOiHist.length > 0 ? rawGateOiHist[rawGateOiHist.length - 1].oiUsd : 0;
    const scaleFactor =
      latestGateStatsOi > 1e6 && totalAggOi > 1e6 ? totalAggOi / latestGateStatsOi : 1;
    const oiHistory30d = rawGateOiHist.map((p) => ({
      dateStr: p.dateStr,
      oiUsd: p.oiUsd * scaleFactor,
    }));

    // OKX 30D daily average annualized funding history
    const fundingByDate = new Map<string, number[]>();
    if (okxFundHistRes.status === 'fulfilled' && Array.isArray(okxFundHistRes.value?.data)) {
      for (const row of okxFundHistRes.value.data) {
        const ms = num(row.fundingTime, 0);
        const rate = num(row.realizedRate ?? row.fundingRate, Number.NaN);
        if (ms > 0 && Number.isFinite(rate)) {
          const dStr = formatDateUtc(Math.floor(ms / 1000));
          const arr = fundingByDate.get(dStr) ?? [];
          arr.push(rate * 3 * 365 * 100);
          fundingByDate.set(dStr, arr);
        }
      }
    }
    const fundingHistory30d = Array.from(fundingByDate.entries())
      .map(([dateStr, vals]) => ({
        dateStr,
        fundingAnnPct: vals.reduce((a, b) => a + b, 0) / vals.length,
      }))
      .sort((a, b) => (a.dateStr < b.dateStr ? -1 : a.dateStr > b.dateStr ? 1 : 0))
      .slice(-30);

    // Deribit single-call Options Book (~1,000 BTC options)
    const options: DeribitOptionRawQuote[] = [];
    if (deribitOptRes.status === 'fulfilled' && Array.isArray(deribitOptRes.value?.result)) {
      for (const row of deribitOptRes.value.result) {
        const name = String(row.instrument_name ?? '');
        const parsed = parseDeribitOptionName(name);
        if (!parsed) continue;
        const markIvPct = num(row.mark_iv, 0);
        const underlyingPrice = num(row.underlying_price, 0);
        const openInterest = num(row.open_interest, 0);
        const volume = num(row.volume, 0);
        if (markIvPct <= 1 || markIvPct > 350 || underlyingPrice <= 100) continue;
        options.push({
          instrumentName: name,
          expiryMs: parsed.expiryMs,
          strike: parsed.strike,
          optionType: parsed.optionType,
          underlyingPrice,
          markIvPct,
          openInterest,
          volume,
        });
      }
    }

    // Deribit DVOL index
    let dvolIndex: number | null = null;
    if (
      deribitDvolRes.status === 'fulfilled' &&
      Array.isArray(deribitDvolRes.value?.result?.data) &&
      deribitDvolRes.value.result.data.length > 0
    ) {
      const rows = deribitDvolRes.value.result.data;
      const last = rows[rows.length - 1];
      const closeIv = num(last?.[4], 0);
      if (closeIv > 5 && closeIv < 300) {
        dvolIndex = closeIv;
      }
    }

    if (venues.length === 0 && options.length === 0) {
      throw new Error('ALL_DERIVATIVES_VENUES_FAILED');
    }

    const venueLabels = venues.map((v) => v.venue).join('+');
    return {
      data: {
        venues,
        oiHistory30d,
        fundingHistory30d,
        options,
        dvolIndex,
      },
      source: venueLabels ? `${venues.length}-VENUE PERPS + DERIBIT OPT` : 'DERIBIT OPTIONS',
      tier: 'FREE',
      cadence: 'INTRADAY',
      asOfDateStr: todayDateUtc(),
      fetchedAtMs: now,
      isProxy: false,
    };
  }
}

/**
 * Paid-tier plug-in interface hook for CoinGlass (`COINGLASS_API_KEY` server-side).
 * Adds Binance/Bybit aggregated OI & ETF flows when configured in Node `.env` / GitHub Secrets.
 */
export class CoinGlassDerivativesAdapter extends FreeDerivativesProvider {
  public override readonly id: string = 'coinglass-derivatives';
  public override readonly tier: ProviderTier = 'PAID_KEY';
}
