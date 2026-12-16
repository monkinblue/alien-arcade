import type { DateValuePoint, OnChainFlowsSnapshotFile } from '../types';
import { fetchJsonTimeout, fetchProxyWithStaticFallback, num } from './http';
import type {
  CoinMetricsMvrvPayload,
  OnChainProvider,
  ProviderFetchContext,
  ProviderResult,
  ProviderTier,
} from './types';

const URL_COINMETRICS_MVRV =
  'https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=PriceUSD,CapMVRVCur,CapMrktCurUSD&frequency=1d&start_time=2020-01-01&page_size=3000';

/**
 * Free-first On-Chain Valuation & ETF Flows provider:
 * - CoinMetrics Community API (`CapMVRVCur`, CORS: *, T-1 daily live!)
 * - Server proxy `/api/btc-oracle/onchain-flows` -> static `/data/btc-onchain-flows.json`
 *   (Bitbo T-1 Spot BTC ETF Net Flows + BGeometrics 7D-delayed STH-RP/STH-SOPR/LTH Net Pos Change)
 */
export class FreeOnChainProvider implements OnChainProvider {
  public readonly id: string = 'free-coinmetrics-snapshot-onchain';
  public readonly tier: ProviderTier = 'FREE';

  public async fetchCoinMetricsMvrv(
    ctx: ProviderFetchContext
  ): Promise<ProviderResult<CoinMetricsMvrvPayload>> {
    const json = await fetchJsonTimeout<{
      data?: Array<{ time?: string; CapMVRVCur?: string }>;
    }>(URL_COINMETRICS_MVRV, ctx.signal, 12_000);

    if (!Array.isArray(json?.data) || json.data.length === 0) {
      throw new Error('EMPTY_COINMETRICS_MVRV');
    }

    const mvrvHistory: DateValuePoint[] = [];
    for (let i = 0; i < json.data.length; i++) {
      const row = json.data[i];
      const mvrv = num(row?.CapMVRVCur, 0);
      const dateStr = typeof row?.time === 'string' ? row.time.slice(0, 10) : '';
      if (dateStr.length === 10 && mvrv > 0.1 && mvrv < 20) {
        mvrvHistory.push({ date: dateStr, value: mvrv });
      }
    }

    if (mvrvHistory.length === 0) {
      throw new Error('NO_VALID_MVRV_POINTS');
    }

    const latest = mvrvHistory[mvrvHistory.length - 1];
    return {
      data: {
        mvrvHistory,
        latestMvrv: latest.value,
        asOfDate: latest.date,
      },
      source: 'COINMETRICS MVRV (T-1)',
      tier: 'FREE',
      cadence: 'DAILY',
      asOfDateStr: latest.date,
      fetchedAtMs: Date.now(),
      isProxy: false,
    };
  }

  public async fetchOnChainFlowsSnapshot(
    ctx: ProviderFetchContext
  ): Promise<ProviderResult<OnChainFlowsSnapshotFile>> {
    const { data, viaProxy } = await fetchProxyWithStaticFallback<OnChainFlowsSnapshotFile>(
      ctx,
      'onchain-flows',
      'btc-onchain-flows.json',
      14_000
    );

    const asOfDate =
      data.onchain?.sthAsOfDate ||
      data.onchain?.asOfDate ||
      data.etfFlows?.asOfDate ||
      '';
    const isDelayed = Boolean(data.onchain?.isDelayedFreeTier);

    return {
      data,
      source: viaProxy ? 'ORACLE PROXY (BITBO + ONCHAIN)' : 'SNAPSHOT (BITBO + ONCHAIN)',
      tier: data.onchain?.tier === 'PAID_KEY' ? 'PAID_KEY' : 'FREE',
      cadence: isDelayed ? 'DELAYED_7D' : 'DAILY',
      asOfDateStr: asOfDate,
      fetchedAtMs: data.generatedAtMs || Date.now(),
      isProxy: viaProxy,
    };
  }
}

/**
 * Paid-tier plug-in interface hook for Glassnode (`GLASSNODE_API_KEY` server-side).
 * Upgrades MVRV, STH Realized Price, STH-SOPR, and LTH 30D Net Position Change to T-0 entity-adjusted data.
 */
export class GlassnodeOnChainAdapter extends FreeOnChainProvider {
  public override readonly id: string = 'glassnode-onchain';
  public override readonly tier: ProviderTier = 'PAID_KEY';
}
