/**
 * ============================================================================
 *  TUXAWALLET — Token Registry Hydration Service (v3)
 * ============================================================================
 *  Archivo:   src/services/tokenRegistry.service.js
 *
 *  CAMBIOS v3 (arquitectura unificada):
 *    - Bridged tokens ahora vienen de `tuxa-assets/bridget-token.json`
 *      (antes: TuxaWallet/tokenlist.json, eliminado del repo main).
 *    - Community index sigue en `tuxa-assets/tokenlist.json`.
 *    - Community per-token metadata sigue en `tuxa-assets/tokens/<folder>/token.json`.
 *    - Sin cambios de comportamiento: rebuild de TOKEN_MAP, preservando native.
 *
 *  FUENTES:
 *    - Bridged: tuxa-assets/bridget-token.json (metadata completa)
 *    - Community: tuxa-assets/tokenlist.json (índice) +
 *                 tuxa-assets/tokens/<folder>/token.json (metadata) +
 *                 cdn.jsdelivr.net/.../tokens/<folder>/logo.svg (logo)
 * ============================================================================
 */

import { TOKEN_MAP } from '../config/tokens.config.js';

const BRIDGED_TOKENLIST_URL =
  'https://raw.githubusercontent.com/luisnet11/tuxa-assets/main/bridget-token.json';
const COMMUNITY_TOKENLIST_URL =
  'https://raw.githubusercontent.com/luisnet11/tuxa-assets/main/tokenlist.json';
const COMMUNITY_TOKEN_BASE =
  'https://raw.githubusercontent.com/luisnet11/tuxa-assets/main/tokens';
const COMMUNITY_LOGO_BASE =
  'https://cdn.jsdelivr.net/gh/luisnet11/tuxa-assets@main/tokens';

let hydrated = false;
let hydrationPromise = null;

function fetchJson(url) {
  return fetch(url, { cache: 'no-store' }).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  });
}

async function fetchBridgedTokens() {
  const data = await fetchJson(BRIDGED_TOKENLIST_URL);
  const tokens = Array.isArray(data?.tokens) ? data.tokens : [];
  return tokens.filter((t) => t?.address && t?.symbol);
}

async function fetchCommunityTokens() {
  const index = await fetchJson(COMMUNITY_TOKENLIST_URL);
  const entries = Array.isArray(index?.tokens) ? index.tokens : [];

  if (entries.length === 0) return [];

  const metas = await Promise.all(
    entries.map(async (entry) => {
      if (!entry?.folder) return null;
      try {
        const tokenUrl = `${COMMUNITY_TOKEN_BASE}/${entry.folder}/token.json`;
        const meta = await fetchJson(tokenUrl);
        if (!meta?.address || !meta?.symbol) return null;
        return {
          ...meta,
          logoURI: `${COMMUNITY_LOGO_BASE}/${entry.folder}/logo.svg`,
          type: meta.type || 'native',
        };
      } catch (e) {
        console.warn(
          '[TuxaWallet] Community token fetch failed:',
          entry.folder,
          e?.message
        );
        return null;
      }
    })
  );

  return metas.filter(Boolean);
}

function putTokensIntoMap(tokens, defaultType) {
  tokens.forEach((t) => {
    const addr = String(t?.address || '').toLowerCase();
    if (!addr || addr === 'native') return;

    TOKEN_MAP[addr] = {
      coingeckoId: t.coingeckoId ?? null,
      symbol: t.symbol,
      name: t.name,
      decimals: t.decimals,
      isStable: typeof t.isStable === 'boolean' ? t.isStable : false,
      logoURI: t.logoURI ?? null,
      type: t.type ?? defaultType,
      address: t.address,
    };
  });
}

export function hydrateRegistry() {
  if (hydrated) return Promise.resolve();
  if (hydrationPromise) return hydrationPromise;

  hydrationPromise = (async () => {
    try {
      const [bridgedResult, communityResult] = await Promise.allSettled([
        fetchBridgedTokens(),
        fetchCommunityTokens(),
      ]);

      const bridgedOk = bridgedResult.status === 'fulfilled';
      const communityOk = communityResult.status === 'fulfilled';

      if (!bridgedOk) {
        console.warn(
          '[TuxaWallet] Bridged tokenlist fetch failed:',
          bridgedResult.reason?.message
        );
      }
      if (!communityOk) {
        console.warn(
          '[TuxaWallet] Community tokenlist fetch failed:',
          communityResult.reason?.message
        );
      }

      const nativeEntry = TOKEN_MAP['native'];
      Object.keys(TOKEN_MAP).forEach((k) => {
        if (k !== 'native') delete TOKEN_MAP[k];
      });
      if (nativeEntry) TOKEN_MAP['native'] = nativeEntry;

      if (bridgedOk) putTokensIntoMap(bridgedResult.value, 'bridged');
      if (communityOk) putTokensIntoMap(communityResult.value, 'native');

      if (bridgedOk || communityOk) {
        hydrated = true;
      }
    } catch (err) {
      console.warn('[TuxaWallet] Registry hydration error:', err?.message);
    } finally {
      hydrationPromise = null;
    }
  })();

  return hydrationPromise;
}

export function isRegistryHydrated() {
  return hydrated;
}
