/**
 * ============================================================================
 *  TUXAWALLET — Token Registry Hydration Service (v2 — JSON-only)
 * ============================================================================
 *  Archivo:   src/services/tokenRegistry.service.js
 *
 *  CAMBIOS v2 (JSON-only):
 *    - REBUILD semántica: al hidratar, TOKEN_MAP se limpia completamente
 *      (excepto `native`) y se repuebla con lo que devuelvan los JSONs.
 *      Antes era merge aditivo con bootstrap hardcoded.
 *    - Motivo: arquitectura JSON-only. Los JSONs son la única fuente de
 *      verdad para ERC-20 tokens. Bootstrap hardcoded eliminado (excepto
 *      native, que no es ERC-20).
 *    - Si ambos JSONs fallan → TOKEN_MAP queda solo con `native`. La app
 *      sigue funcional (balances vía trackedTokens, logos fallback Aurora
 *      CDN por symbol, precios fallback). Próximo reload reintenta.
 *
 *  COMPORTAMIENTO:
 *    - Idempotente: `hydrated` flag module-scoped. Una vez exitoso, no
 *      vuelve a correr en la sesión.
 *    - No bloqueante: fire-and-forget desde App.jsx. Mientras tanto, los
 *      consumidores leen TOKEN_MAP parcial (solo native).
 *    - Partial OK: si main OK pero community falla → main se hidrata, la
 *      siguiente llamada (reload) reintenta. Igual al revés.
 *
 *  CAMPOS HIDRATADOS POR TOKEN:
 *    - coingeckoId, symbol, name, decimals, isStable, logoURI, type, address
 *
 *  SEGURIDAD:
 *    - Solo fetch a dominios permitidos por CSP.
 *    - Validación de campos antes de mutar TOKEN_MAP.
 *    - No evalúa ningún campo del JSON.
 * ============================================================================
 */

import { TOKEN_MAP } from '../config/tokens.config.js';

const MAIN_TOKENLIST_URL =
  'https://raw.githubusercontent.com/luisnet11/TuxaWallet/main/tokenlist.json';
const COMMUNITY_TOKENLIST_URL =
  'https://raw.githubusercontent.com/luisnet11/tuxa-assets/main/tokenlist.json';
const COMMUNITY_TOKEN_BASE =
  'https://raw.githubusercontent.com/luisnet11/tuxa-assets/main/tokens';
const COMMUNITY_LOGO_BASE =
  'https://cdn.jsdelivr.net/gh/luisnet11/tuxa-assets@main/tokens';

// Estado del módulo
let hydrated = false;
let hydrationPromise = null;

/* ---------------------------------------------------------------------------
 * Helpers
 * ------------------------------------------------------------------------ */

function fetchJson(url) {
  return fetch(url, { cache: 'no-store' }).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  });
}

async function fetchMainTokens() {
  const data = await fetchJson(MAIN_TOKENLIST_URL);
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

/**
 * Repuebla TOKEN_MAP[addr] con datos del JSON. Reemplaza la entry completa
 * (no merge con bootstrap). Preserva `native` (nunca se sobreescribe).
 */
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

/* ---------------------------------------------------------------------------
 * API pública
 * ------------------------------------------------------------------------ */

/**
 * Hidrata TOKEN_MAP desde los 2 repositorios. Idempotente.
 * Fire-and-forget desde App.jsx.
 *
 * @returns {Promise<void>}
 */
export function hydrateRegistry() {
  if (hydrated) return Promise.resolve();
  if (hydrationPromise) return hydrationPromise;

  hydrationPromise = (async () => {
    try {
      const [mainResult, communityResult] = await Promise.allSettled([
        fetchMainTokens(),
        fetchCommunityTokens(),
      ]);

      const mainOk = mainResult.status === 'fulfilled';
      const communityOk = communityResult.status === 'fulfilled';

      if (!mainOk) {
        console.warn(
          '[TuxaWallet] Main tokenlist fetch failed:',
          mainResult.reason?.message
        );
      }
      if (!communityOk) {
        console.warn(
          '[TuxaWallet] Community tokenlist fetch failed:',
          communityResult.reason?.message
        );
      }

      // ← CAMBIO v2: REBUILD (wipe & repopulate) en vez de merge aditivo.
      // Preservamos `native` (no viene en JSON, es el gas token hardcoded).
      const nativeEntry = TOKEN_MAP['native'];
      Object.keys(TOKEN_MAP).forEach((k) => {
        if (k !== 'native') delete TOKEN_MAP[k];
      });
      if (nativeEntry) TOKEN_MAP['native'] = nativeEntry;

      if (mainOk) putTokensIntoMap(mainResult.value, 'bridged');
      if (communityOk) putTokensIntoMap(communityResult.value, 'native');

      // Marcar hidratado si al menos un repo respondió.
      // Si ambos fallan → hydrated=false → próximo hydrateRegistry reintenta
      // (ocurre al recargar la app, ya que module state se resetea).
      if (mainOk || communityOk) {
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

/**
 * ¿Se hidrató al menos una vez con éxito?
 * @returns {boolean}
 */
export function isRegistryHydrated() {
  return hydrated;
      }
