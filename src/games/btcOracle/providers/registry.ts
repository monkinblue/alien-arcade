import { FreeCrossAssetProvider } from './CrossAssetProvider';
import { CoinGlassDerivativesAdapter, FreeDerivativesProvider } from './DerivativesProvider';
import { FreeMacroProvider } from './MacroProvider';
import { FreeOnChainProvider, GlassnodeOnChainAdapter } from './OnChainProvider';
import { CryptoQuantSpotFlowAdapter, FreeSpotFlowProvider } from './SpotFlowProvider';
import type { OracleProviderBundle, OracleProviderConfig } from './types';

function readProxyBaseFromEnv(): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const raw = env?.VITE_ORACLE_PROXY_BASE;
    if (typeof raw === 'string' && raw.trim().length > 0) {
      return raw.trim();
    }
  } catch {
    // Ignore outside Vite runtime
  }
  return '';
}

/**
 * Instantiates the modular free-first provider suite for Bitcoin Dashboard 2.0.
 * Paid adapters (`FRED_API_KEY`, `GLASSNODE_API_KEY`, `CRYPTOQUANT_API_KEY`, `COINGLASS_API_KEY`)
 * run strictly server-side (Vite dev middleware / GitHub Actions sync / optional Worker proxy)
 * and never ship secret credentials in client bundles.
 */
export function createOracleProviders(config: OracleProviderConfig = {}): OracleProviderBundle {
  const resolved: Required<OracleProviderConfig> = {
    proxyBaseUrl: config.proxyBaseUrl ?? readProxyBaseFromEnv(),
    staticDataBaseUrl: config.staticDataBaseUrl ?? '/data',
    preferPaidServerTier: config.preferPaidServerTier ?? false,
  };

  return {
    spotFlow: resolved.preferPaidServerTier
      ? new CryptoQuantSpotFlowAdapter()
      : new FreeSpotFlowProvider(),
    derivatives: resolved.preferPaidServerTier
      ? new CoinGlassDerivativesAdapter()
      : new FreeDerivativesProvider(),
    onchain: resolved.preferPaidServerTier
      ? new GlassnodeOnChainAdapter()
      : new FreeOnChainProvider(),
    macro: new FreeMacroProvider(),
    crossAsset: new FreeCrossAssetProvider(),
    config: resolved,
  };
}
