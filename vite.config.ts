import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import {
  fetchCrossAssetSnapshotFile,
  fetchMacroSnapshotFile,
  fetchOnChainFlowsSnapshotFile,
  readServerEnv,
  type BtcOracleServerEnv,
} from './scripts/btcOracleServerFetchers';

type OracleEndpointKey = 'macro' | 'cross-asset' | 'onchain-flows';

interface CacheEntry {
  json: string;
  data: unknown;
  expiresAtMs: number;
}

const ENDPOINT_CONFIG: Record<
  OracleEndpointKey,
  { ttlMs: number; staticFile: string }
> = {
  macro: { ttlMs: 30 * 60_000, staticFile: 'btc-macro.json' }, // 30m dev cache (weekly/daily macro)
  'cross-asset': { ttlMs: 15 * 60_000, staticFile: 'btc-cross-asset.json' }, // 15m dev cache
  'onchain-flows': { ttlMs: 30 * 60_000, staticFile: 'btc-onchain-flows.json' }, // 30m dev cache (protects free quotas)
};

function btcOracleDevProxyPlugin(serverEnv: BtcOracleServerEnv): Plugin {
  const cache = new Map<OracleEndpointKey, CacheEntry>();
  const inflight = new Map<OracleEndpointKey, Promise<CacheEntry>>();

  async function readStaticSeed(fileName: string): Promise<unknown> {
    try {
      const fullPath = path.resolve(process.cwd(), 'public', 'data', fileName);
      const raw = await readFile(fullPath, 'utf-8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  async function resolveEndpoint(key: OracleEndpointKey, forceRefresh: boolean): Promise<CacheEntry> {
    const now = Date.now();
    const cached = cache.get(key);
    if (!forceRefresh && cached && cached.expiresAtMs > now) {
      return cached;
    }

    const pending = inflight.get(key);
    if (pending) return pending;

    const cfg = ENDPOINT_CONFIG[key];
    const work = (async (): Promise<CacheEntry> => {
      const seed = (cached?.data ?? (await readStaticSeed(cfg.staticFile))) as never;
      let fresh: unknown;
      if (key === 'macro') {
        fresh = await fetchMacroSnapshotFile(serverEnv, seed);
      } else if (key === 'cross-asset') {
        fresh = await fetchCrossAssetSnapshotFile(serverEnv, seed);
      } else {
        fresh = await fetchOnChainFlowsSnapshotFile(serverEnv, seed);
      }
      const entry: CacheEntry = {
        data: fresh,
        json: JSON.stringify(fresh),
        expiresAtMs: Date.now() + cfg.ttlMs,
      };
      cache.set(key, entry);
      return entry;
    })().finally(() => {
      inflight.delete(key);
    });

    inflight.set(key, work);
    return work;
  }

  return {
    name: 'btc-oracle-dev-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url ?? '';
        const [pathname, queryStr = ''] = rawUrl.split('?');
        if (!pathname.startsWith('/api/btc-oracle/')) {
          next();
          return;
        }
        const slug = pathname.slice('/api/btc-oracle/'.length).replace(/\/+$/, '');
        if (slug !== 'macro' && slug !== 'cross-asset' && slug !== 'onchain-flows') {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: `Unknown btc-oracle endpoint: ${slug}` }));
          return;
        }

        const forceRefresh = new URLSearchParams(queryStr).get('refresh') === '1';
        try {
          const entry = await resolveEndpoint(slug, forceRefresh);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(entry.json);
        } catch (err) {
          // Graceful fallback to static snapshot on disk if live upstream fails
          const fallback = await readStaticSeed(ENDPOINT_CONFIG[slug].staticFile);
          if (fallback) {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('X-Oracle-Fallback', 'static-disk');
            res.end(JSON.stringify(fallback));
            return;
          }
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Upstream fetch failed',
            })
          );
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Load ALL env vars (including non-VITE_ FRED_API_KEY) strictly inside Node config!
  const envAll = loadEnv(mode, process.cwd(), '');
  const serverEnv = readServerEnv({ ...process.env, ...envAll });

  return {
    base: '/',
    plugins: [btcOracleDevProxyPlugin(serverEnv)],
    build: {
      target: 'es2022',
      outDir: 'dist',
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks: {
            firebase: ['firebase/app', 'firebase/firestore'],
          },
        },
      },
    },
    server: {
      host: true,
      port: 5173,
      strictPort: false,
    },
  };
});
