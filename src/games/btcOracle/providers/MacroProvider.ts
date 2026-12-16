import type { DateValuePoint, MacroSnapshotFile } from '../types';
import { fetchJsonTimeout, fetchProxyWithStaticFallback, num, todayDateUtc } from './http';
import type {
  LiveTreasuryAndNyFedPayload,
  MacroProvider,
  ProviderFetchContext,
  ProviderResult,
} from './types';

const URL_TREASURY_TGA =
  'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/dts/operating_cash_balance?sort=-record_date&page[size]=60';
const URL_NYFED_SOFR = 'https://markets.newyorkfed.org/api/rates/secured/sofr/last/30.json';
const URL_NYFED_RRP = 'https://markets.newyorkfed.org/api/rp/reverserepo/all/results/last/30.json';

/**
 * Free-first Macro Plumbing provider:
 * - Server proxy `/api/btc-oracle/macro` (uses FRED_API_KEY in Node or keyless fredgraph.csv) -> static `/data/btc-macro.json`
 * - Direct browser-CORS daily overlays:
 *   1. US Treasury Fiscal Data Daily TGA (`open_today_bal` for "Treasury General Account (TGA) Closing Balance", Millions USD)
 *   2. NY Fed Markets API Daily SOFR (%)
 *   3. NY Fed Markets API Daily ON RRP (`totalAmtAccepted / 1e9` -> Billions USD)
 */
export class FreeMacroProvider implements MacroProvider {
  public readonly id = 'free-fred-treasury-nyfed-macro';
  public readonly tier = 'FREE' as const;

  public async fetchMacroSnapshot(
    ctx: ProviderFetchContext
  ): Promise<ProviderResult<MacroSnapshotFile>> {
    const { data, viaProxy } = await fetchProxyWithStaticFallback<MacroSnapshotFile>(
      ctx,
      'macro',
      'btc-macro.json',
      14_000
    );

    const walcl = data.series?.WALCL ?? [];
    const asOfDate = walcl.length > 0 ? walcl[walcl.length - 1].date : todayDateUtc();

    return {
      data,
      source: viaProxy
        ? `FRED (${data.fredSource === 'FRED_API' ? 'API' : 'CSV'} PROXY)`
        : `FRED (${data.fredSource === 'FRED_API' ? 'API' : 'CSV'} SNAPSHOT)`,
      tier: 'FREE',
      cadence: 'WEEKLY_H41',
      asOfDateStr: asOfDate,
      fetchedAtMs: data.generatedAtMs || Date.now(),
      isProxy: viaProxy,
    };
  }

  public async fetchLiveTreasuryAndNyFed(
    ctx: ProviderFetchContext
  ): Promise<ProviderResult<LiveTreasuryAndNyFedPayload>> {
    const [tgaRes, sofrRes, rrpRes] = await Promise.allSettled([
      fetchJsonTimeout<{
        data?: Array<{
          record_date?: string;
          account_type?: string;
          open_today_bal?: string;
          close_today_bal?: string;
        }>;
      }>(URL_TREASURY_TGA, ctx.signal, 10_000),
      fetchJsonTimeout<{
        refRates?: Array<{ effectiveDate?: string; percentRate?: number }>;
      }>(URL_NYFED_SOFR, ctx.signal, 9_000),
      fetchJsonTimeout<{
        repo?: {
          operations?: Array<{
            operationDate?: string;
            totalAmtAccepted?: number;
          }>;
        };
      }>(URL_NYFED_RRP, ctx.signal, 9_000),
    ]);

    // 1. US Treasury Fiscal Data Daily TGA (CRITICAL: for "TGA Closing Balance", value lives in `open_today_bal`!)
    const tgaByDate = new Map<string, number>();
    if (tgaRes.status === 'fulfilled' && Array.isArray(tgaRes.value?.data)) {
      for (const row of tgaRes.value.data) {
        const acct = String(row.account_type ?? '');
        const date = String(row.record_date ?? '').slice(0, 10);
        if (date.length !== 10) continue;
        const isClosingRow = acct === 'Treasury General Account (TGA) Closing Balance';
        const isOpeningRow = acct === 'Treasury General Account (TGA) Opening Balance';
        if (!isClosingRow && !isOpeningRow) continue;

        const openBal = num(row.open_today_bal, Number.NaN);
        const closeBal = num(row.close_today_bal, Number.NaN);
        const balMillions = isClosingRow
          ? Number.isFinite(closeBal) && closeBal > 0
            ? closeBal
            : openBal
          : closeBal;

        if (Number.isFinite(balMillions) && balMillions > 1_000) {
          // Prefer exact closing row over opening row if both appear for a date
          if (isClosingRow || !tgaByDate.has(date)) {
            tgaByDate.set(date, balMillions);
          }
        }
      }
    }
    const dailyTgaMillionsUsd: DateValuePoint[] = Array.from(tgaByDate.entries())
      .map(([date, value]) => ({ date, value }))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

    // 2. NY Fed Daily SOFR (%)
    const nyFedSofrPct: DateValuePoint[] = [];
    if (sofrRes.status === 'fulfilled' && Array.isArray(sofrRes.value?.refRates)) {
      for (const r of sofrRes.value.refRates) {
        const date = String(r.effectiveDate ?? '').slice(0, 10);
        const rate = num(r.percentRate, Number.NaN);
        if (date.length === 10 && Number.isFinite(rate)) {
          nyFedSofrPct.push({ date, value: rate });
        }
      }
      nyFedSofrPct.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    }

    // 3. NY Fed Daily ON RRP (totalAmtAccepted is raw USD -> divide by 1e9 for $B)
    const rrpByDate = new Map<string, number>();
    if (rrpRes.status === 'fulfilled' && Array.isArray(rrpRes.value?.repo?.operations)) {
      for (const op of rrpRes.value.repo.operations) {
        const date = String(op.operationDate ?? '').slice(0, 10);
        const acceptedUsd = num(op.totalAmtAccepted, Number.NaN);
        if (date.length === 10 && Number.isFinite(acceptedUsd) && acceptedUsd >= 0) {
          rrpByDate.set(date, (rrpByDate.get(date) ?? 0) + acceptedUsd / 1e9);
        }
      }
    }
    const nyFedRrpBillionsUsd: DateValuePoint[] = Array.from(rrpByDate.entries())
      .map(([date, value]) => ({ date, value }))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

    const latestDate =
      nyFedSofrPct[nyFedSofrPct.length - 1]?.date ??
      dailyTgaMillionsUsd[dailyTgaMillionsUsd.length - 1]?.date ??
      todayDateUtc();

    return {
      data: {
        dailyTgaMillionsUsd,
        nyFedSofrPct,
        nyFedRrpBillionsUsd,
      },
      source: 'TREASURY FISCAL DATA + NY FED',
      tier: 'FREE',
      cadence: 'DAILY',
      asOfDateStr: latestDate,
      fetchedAtMs: Date.now(),
      isProxy: false,
    };
  }
}
