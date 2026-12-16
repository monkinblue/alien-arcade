import type { CrossAssetSnapshotFile, DateValuePoint } from '../types';
import { fetchJsonTimeout, fetchProxyWithStaticFallback, formatDateUtc, num, todayDateUtc } from './http';
import type { CrossAssetProvider, ProviderFetchContext, ProviderResult } from './types';

const URL_KRAKEN_PAXG_OHLC = 'https://api.kraken.com/0/public/OHLC?pair=PAXGUSD&interval=1440';

/**
 * Free-first Cross-Asset Regimes & Contagion provider:
 * - Server proxy `/api/btc-oracle/cross-asset` (FRED HY OAS/VIX/USDJPY + Yahoo Finance QQQ/NDX/GLD/DXY/USDJPY/VIX)
 *   -> static `/data/btc-cross-asset.json`
 * - Direct browser-CORS Kraken `PAXGUSD` 721d Gold OHLC
 * - Direct browser-CORS Frankfurter FX (`USD/JPY` & `EUR/USD`) fallback
 */
export class FreeCrossAssetProvider implements CrossAssetProvider {
  public readonly id = 'free-cross-asset-fred-yahoo-kraken';
  public readonly tier = 'FREE' as const;

  public async fetchCrossAssetSnapshot(
    ctx: ProviderFetchContext
  ): Promise<ProviderResult<CrossAssetSnapshotFile>> {
    const { data, viaProxy } = await fetchProxyWithStaticFallback<CrossAssetSnapshotFile>(
      ctx,
      'cross-asset',
      'btc-cross-asset.json',
      14_000
    );

    const qqq = data.yahoo?.QQQ ?? [];
    const hy = data.hyOasPct ?? [];
    const asOfDate =
      qqq[qqq.length - 1]?.date ?? hy[hy.length - 1]?.date ?? todayDateUtc();

    return {
      data,
      source: viaProxy ? 'FRED + YAHOO (PROXY)' : 'FRED + YAHOO (SNAPSHOT)',
      tier: 'FREE',
      cadence: 'DAILY',
      asOfDateStr: asOfDate,
      fetchedAtMs: data.generatedAtMs || Date.now(),
      isProxy: viaProxy,
    };
  }

  public async fetchKrakenGoldDaily(
    ctx: ProviderFetchContext
  ): Promise<ProviderResult<DateValuePoint[]>> {
    const json = await fetchJsonTimeout<{
      result?: Record<string, Array<Array<string | number>> | number>;
    }>(URL_KRAKEN_PAXG_OHLC, ctx.signal, 10_000);

    const rows = json?.result?.PAXGUSD;
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new Error('EMPTY_KRAKEN_PAXG');
    }

    const out: DateValuePoint[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const ts = num(r[0], 0);
      const close = num(r[4], 0);
      if (ts > 0 && close > 500) {
        out.push({ date: formatDateUtc(ts), value: close });
      }
    }

    if (out.length === 0) throw new Error('NO_VALID_PAXG_ROWS');
    return {
      data: out,
      source: 'KRAKEN PAXG OHLC',
      tier: 'FREE',
      cadence: 'DAILY',
      asOfDateStr: out[out.length - 1].date,
      fetchedAtMs: Date.now(),
      isProxy: false,
    };
  }

  public async fetchFrankfurterFxDaily(
    ctx: ProviderFetchContext
  ): Promise<ProviderResult<{ usdjpy: DateValuePoint[]; eurusd: DateValuePoint[] }>> {
    const startSec = Math.floor(Date.now() / 1000) - 400 * 86_400;
    const startStr = formatDateUtc(startSec);
    const url = `https://api.frankfurter.dev/v1/${startStr}..?base=USD&symbols=JPY,EUR`;

    const json = await fetchJsonTimeout<{
      rates?: Record<string, { JPY?: number; EUR?: number }>;
    }>(url, ctx.signal, 10_000);

    const rates = json?.rates;
    if (!rates || typeof rates !== 'object') {
      throw new Error('EMPTY_FRANKFURTER_FX');
    }

    const usdjpy: DateValuePoint[] = [];
    const eurusd: DateValuePoint[] = [];
    const dates = Object.keys(rates).sort();
    for (const d of dates) {
      const r = rates[d];
      const jpy = num(r?.JPY, 0);
      const eurPerUsd = num(r?.EUR, 0);
      if (jpy > 50) usdjpy.push({ date: d, value: jpy });
      if (eurPerUsd > 0.3) eurusd.push({ date: d, value: 1 / eurPerUsd });
    }

    const asOfDate = dates[dates.length - 1] ?? todayDateUtc();
    return {
      data: { usdjpy, eurusd },
      source: 'FRANKFURTER FX',
      tier: 'FREE',
      cadence: 'DAILY',
      asOfDateStr: asOfDate,
      fetchedAtMs: Date.now(),
      isProxy: false,
    };
  }
}
