/**
 * Static Snapshot Generator for Bitcoin Oracle 2.0 (`npm run sync:btc-oracle`).
 *
 * Writes:
 *  - `public/data/btc-macro.json`
 *  - `public/data/btc-cross-asset.json`
 *  - `public/data/btc-onchain-flows.json`
 *
 * Reads server-side keys from `.env` (local) or GitHub Actions Secrets (`FRED_API_KEY`,
 * optional `GLASSNODE_API_KEY`, `CRYPTOQUANT_API_KEY`, `COINGLASS_API_KEY`).
 * NEVER prints or writes any API key into stdout or generated JSON files.
 */

import dotenv from 'dotenv';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  CrossAssetSnapshotFile,
  MacroSnapshotFile,
  OnChainFlowsSnapshotFile,
} from '../src/games/btcOracle/types';
import {
  fetchCrossAssetSnapshotFile,
  fetchMacroSnapshotFile,
  fetchOnChainFlowsSnapshotFile,
  readServerEnv,
} from './btcOracleServerFetchers';

dotenv.config({ quiet: true } as Parameters<typeof dotenv.config>[0]);

const OUT_DIR = path.resolve(process.cwd(), 'public', 'data');

async function readExistingJson<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await readFile(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function writeJsonPretty(filePath: string, data: unknown): Promise<number> {
  const json = `${JSON.stringify(data)}\n`;
  await writeFile(filePath, json, 'utf-8');
  return Buffer.byteLength(json, 'utf-8');
}

function lastDateOf(arr?: ReadonlyArray<{ date: string }>): string {
  if (!arr || arr.length === 0) return 'NONE';
  return arr[arr.length - 1].date;
}

async function main(): Promise<void> {
  const startedMs = Date.now();
  const env = readServerEnv(process.env);
  await mkdir(OUT_DIR, { recursive: true });

  const macroPath = path.join(OUT_DIR, 'btc-macro.json');
  const crossPath = path.join(OUT_DIR, 'btc-cross-asset.json');
  const onchainPath = path.join(OUT_DIR, 'btc-onchain-flows.json');

  const [existingMacro, existingCross, existingOnchain] = await Promise.all([
    readExistingJson<MacroSnapshotFile>(macroPath),
    readExistingJson<CrossAssetSnapshotFile>(crossPath),
    readExistingJson<OnChainFlowsSnapshotFile>(onchainPath),
  ]);

  console.log(
    `[btc-oracle:sync] Starting snapshot sync (FRED=${env.fredApiKey ? 'API_KEY' : 'CSV_FALLBACK'}, ` +
      `Glassnode=${env.glassnodeApiKey ? 'PAID' : 'FREE'}, CQ=${env.cryptoquantApiKey ? 'PAID' : 'FREE'})...`
  );

  const [macro, crossAsset, onchainFlows] = await Promise.all([
    fetchMacroSnapshotFile(env, existingMacro),
    fetchCrossAssetSnapshotFile(env, existingCross),
    fetchOnChainFlowsSnapshotFile(env, existingOnchain),
  ]);

  const [macroBytes, crossBytes, onchainBytes] = await Promise.all([
    writeJsonPretty(macroPath, macro),
    writeJsonPretty(crossPath, crossAsset),
    writeJsonPretty(onchainPath, onchainFlows),
  ]);

  const elapsedSec = ((Date.now() - startedMs) / 1000).toFixed(2);
  console.log(
    `[btc-oracle:sync] Wrote btc-macro.json (${(macroBytes / 1024).toFixed(1)} KB, ` +
      `source=${macro.fredSource}, WALCL=${lastDateOf(macro.series.WALCL)}, ` +
      `TGA=${lastDateOf(macro.dailyTgaMillionsUsd)}, SOFR=${lastDateOf(macro.series.SOFR)})`
  );
  console.log(
    `[btc-oracle:sync] Wrote btc-cross-asset.json (${(crossBytes / 1024).toFixed(1)} KB, ` +
      `HY_OAS=${lastDateOf(crossAsset.hyOasPct)}, QQQ=${lastDateOf(crossAsset.yahoo.QQQ)}, ` +
      `GLD=${lastDateOf(crossAsset.yahoo.GLD)}, USDJPY=${lastDateOf(crossAsset.yahoo.USDJPY)})`
  );
  console.log(
    `[btc-oracle:sync] Wrote btc-onchain-flows.json (${(onchainBytes / 1024).toFixed(1)} KB, ` +
      `ETF=${onchainFlows.etfFlows.source}/${onchainFlows.etfFlows.daily.length}d@${onchainFlows.etfFlows.asOfDate}, ` +
      `OnChain=${onchainFlows.onchain.source}@${onchainFlows.onchain.asOfDate} lag=${onchainFlows.onchain.lagDays}d)`
  );

  const allErrors = [
    ...(macro.errors ?? []),
    ...(crossAsset.errors ?? []),
    ...(onchainFlows.errors ?? []),
  ];
  if (allErrors.length > 0) {
    console.warn(`[btc-oracle:sync] Non-fatal warnings (${allErrors.length}):`);
    for (const e of allErrors) {
      console.warn(`  - ${e}`);
    }
  }

  // Hard guard: fail workflow if core required series are completely empty
  if (macro.series.WALCL.length === 0 || crossAsset.hyOasPct.length === 0) {
    console.error('[btc-oracle:sync] CRITICAL: Core FRED macro/HY-OAS series are empty.');
    process.exit(1);
  }
  if (crossAsset.yahoo.QQQ.length === 0 || onchainFlows.etfFlows.daily.length === 0) {
    console.error('[btc-oracle:sync] CRITICAL: Core Yahoo cross-asset or ETF flow series are empty.');
    process.exit(1);
  }

  console.log(`[btc-oracle:sync] Complete in ${elapsedSec}s.`);
}

main().catch((err) => {
  console.error('[btc-oracle:sync] Fatal error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
