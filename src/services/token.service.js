/**
 * ============================================================================
 *  TUXAWALLET — Token Service (v5 — M3: precios por address)
 * ============================================================================
 *  Archivo:   src/services/token.service.js
 *
 *  CAMBIOS v5 (M3 — precios por address, Opción A estricta):
 *    - CRÍTICO: `fetchTokenPrices` ahora devuelve el map keyed por ADDRESS
 *      (`.toLowerCase()`), NO por symbol. Motivo: dos tokens con mismo
 *      symbol (ej. USDC legítimo + USDC spoofed) colisionaban en el mismo
 *      bucket → el spoofed heredaba el precio del legítimo → usuario veía
 *      $1.00/unidad para un token falso. Fix de seguridad.
 *    - CRÍTICO: `fetchTokenStats` y `fetchTokenChart` ahora reciben ADDRESS
 *      como primer parámetro (antes recibían symbol y hacían
 *      `Object.values(TOKEN_MAP).find(t => t.symbol === X)`). Mismo bug:
 *      TokenDetail de un token spoofed mostraba chart/stats del legítimo.
 *    - Cache disk bump `_v1` → `_v2` para invalidar cache viejo (symbol-
 *      keyed) que podría filtrar precios falsos al arrancar offline.
 *
 *  CAMBIOS v4 (Fase 1 fiat fix): stats/chart respetan fiatCurrency.
 *  CAMBIOS v3: disk cache de precios (offline).
 *  CAMBIOS v2: ensureRegistry() antes de leer TOKEN_MAP.
 * ============================================================================
 */

import { TOKEN_MAP } from '../config/tokens.config.js';
import { hydrateRegistry, isRegistryHydrated } from './tokenRegistry.service.js';

const COINGECKO_API = 'https://api.coingecko.com/api/v3';
const CACHE_TTL_MS = 60 * 1000;
const RETRY_DELAY_MS = 2000;
const MAX_RETRIES = 2;

const PRICE_DISK_PREFIX = 'tuxa_price_cache_';
const PRICE_DISK_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

// ← CAMBIO M3: bump `_v1` → `_v2`. Invalida cache disk viejo (symbol-keyed).
// El cache nuevo es address-keyed. Si dejáramos `_v1`, un usuario offline
// con cache viejo cargaría precios con shape symbol → consumers nuevos
// (address-keyed) no encontrarían precio → falsos `--` al arrancar offline.
function getPriceDiskKey(fiat) {
  return `${PRICE_DISK_PREFIX}${fiat}_v2`;
}

function loadPricesFromDisk(fiat) {
  try {
    const raw = localStorage.getItem(getPriceDiskKey(fiat));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.data) return null;
    const age = Date.now() - (parsed.timestamp || 0);
    if (age > PRICE_DISK_MAX_AGE_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function savePricesToDisk(fiat, data) {
  try {
    localStorage.setItem(
      getPriceDiskKey(fiat),
      JSON.stringify({ data, timestamp: Date.now() })
    );
  } catch {
    // Storage lleno o deshabilitado
  }
}

const cache = { prices: {}, stats: {}, charts: {} };

async function ensureRegistry() {
  if (isRegistryHydrated()) return;
  try {
    await hydrateRegistry();
  } catch {
    // Si hydrate falla, seguimos con bootstrap
  }
}

async function fetchWithRetry(url, retries = MAX_RETRIES) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url);
      if (res.status === 429) {
        console.warn('[TuxaWallet] CoinGecko Rate Limit. Reintentando...');
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (error) {
      if (i === retries - 1) throw error;
    }
  }
  throw new Error('Reintentos agotados');
}

/**
 * ← CAMBIO M3 CRÍTICO: map devuelto keyed por ADDRESS (`.toLowerCase()`),
 * NO por symbol.
 *
 * Contrato nuevo:
 *   input:  ['native', '0x8bec4...', '0x368ebb...', ...]
 *   output: {
 *     'native':        { price, change24h },
 *     '0x8bec4...':    { price, change24h },
 *     '0x368ebb...':   { price, change24h },
 *   }
 *
 * Tokens NO registrados en TOKEN_MAP (spoofed, community sin coingeckoId)
 * → NO tienen entrada → consumer hace `?? null` → UI muestra `--`.
 */
export async function fetchTokenPrices(tokenIdentifiers, fiatCurrency = 'usd') {
  await ensureRegistry();

  const targetFiat = fiatCurrency.toLowerCase();
  const ids = tokenIdentifiers
    .map(
      (a) =>
        TOKEN_MAP[a.toLowerCase()]?.coingeckoId || TOKEN_MAP[a]?.coingeckoId
    )
    .filter((id) => id);
  const uniqueIds = [...new Set(ids)];

  if (uniqueIds.length === 0) {
    const disk = loadPricesFromDisk(targetFiat);
    return disk || {};
  }

  const cacheKey = `${uniqueIds.join(',')}_${targetFiat}`;
  const now = Date.now();

  if (
    cache.prices[cacheKey] &&
    now - cache.prices[cacheKey].timestamp < CACHE_TTL_MS
  ) {
    return cache.prices[cacheKey].data;
  }

  try {
    const url = `${COINGECKO_API}/simple/price?ids=${uniqueIds.join(
      ','
    )}&vs_currencies=${targetFiat}&include_24hr_change=true`;
    const response = await fetchWithRetry(url);
    const rawData = await response.json();

    const formatted = {};
    tokenIdentifiers.forEach((addr) => {
      const info = TOKEN_MAP[addr.toLowerCase()] || TOKEN_MAP[addr];
      if (info && rawData[info.coingeckoId]?.[targetFiat]) {
        // ← CAMBIO M3: key por address (antes: `formatted[info.symbol]`)
        formatted[addr.toLowerCase()] = {
          price: rawData[info.coingeckoId][targetFiat],
          change24h: rawData[info.coingeckoId][`${targetFiat}_24h_change`] || 0,
        };
      }
    });

    cache.prices[cacheKey] = { data: formatted, timestamp: now };
    savePricesToDisk(targetFiat, formatted);
    return formatted;
  } catch (error) {
    if (cache.prices[cacheKey]?.data) {
      return cache.prices[cacheKey].data;
    }
    const disk = loadPricesFromDisk(targetFiat);
    if (disk) {
      return disk;
    }
    return {};
  }
}

/**
 * ← CAMBIO M3 CRÍTICO: recibe ADDRESS (antes recibía symbol y hacía
 * `Object.values(TOKEN_MAP).find(t => t.symbol === X)` — mismo bug de
 * colisión de symbol).
 *
 * Uso: `fetchTokenStats('0x368ebb46...', 'usd')` o `fetchTokenStats('native', 'usd')`
 */
export async function fetchTokenStats(tokenAddress, fiatCurrency = 'usd') {
  await ensureRegistry();

  // ← CAMBIO M3: lookup por address directo. Si es spoofed/community sin
  // coingeckoId → undefined → return null (UI muestra `--`, no precio real).
  const tokenInfo = TOKEN_MAP[tokenAddress.toLowerCase()];
  if (!tokenInfo?.coingeckoId) return null;

  const targetFiat = (fiatCurrency || 'usd').toLowerCase();
  const cacheKey = `${tokenInfo.coingeckoId}_${targetFiat}`;
  const now = Date.now();

  if (
    cache.stats[cacheKey] &&
    now - cache.stats[cacheKey].timestamp < CACHE_TTL_MS
  ) {
    return cache.stats[cacheKey].data;
  }

  try {
    const res = await fetchWithRetry(
      `${COINGECKO_API}/coins/markets?vs_currency=${targetFiat}&ids=${tokenInfo.coingeckoId}&order=market_cap_desc&sparkline=false&price_change_percentage=24h`
    );
    const data = await res.json();
    const stats = data[0];
    if (!stats) return null;

    const result = {
      price: stats.current_price,
      change24h: stats.price_change_percentage_24h || 0,
      high24h: stats.high_24h,
      low24h: stats.low_24h,
      volume: stats.total_volume,
      marketCap: stats.market_cap,
      lastUpdated: stats.last_updated,
    };

    cache.stats[cacheKey] = { data: result, timestamp: now };
    return result;
  } catch (error) {
    return cache.stats[cacheKey]?.data || null;
  }
}

/**
 * ← CAMBIO M3 CRÍTICO: recibe ADDRESS (mismo fix que fetchTokenStats)
 *
 * Uso: `fetchTokenChart('0x368ebb46...', 'usd')` o `fetchTokenChart('native', 'usd')`
 */
export async function fetchTokenChart(tokenAddress, fiatCurrency = 'usd') {
  await ensureRegistry();

  // ← CAMBIO M3: lookup por address directo
  const tokenInfo = TOKEN_MAP[tokenAddress.toLowerCase()];
  if (!tokenInfo?.coingeckoId) return null;

  const targetFiat = (fiatCurrency || 'usd').toLowerCase();
  const cacheKey = `${tokenInfo.coingeckoId}_${targetFiat}_1D`;
  const now = Date.now();

  if (
    cache.charts[cacheKey] &&
    now - cache.charts[cacheKey].timestamp < CACHE_TTL_MS
  ) {
    return cache.charts[cacheKey].data;
  }

  try {
    const res = await fetchWithRetry(
      `${COINGECKO_API}/coins/${tokenInfo.coingeckoId}/market_chart?vs_currency=${targetFiat}&days=1`
    );
    const data = await res.json();

    const result = data.prices
      .map((price) => ({
        time: Math.floor(price[0] / 1000),
        value: price[1],
      }))
      .sort((a, b) => a.time - b.time);

    cache.charts[cacheKey] = { data: result, timestamp: now };
    return result;
  } catch (error) {
    console.warn(`[TuxaWallet] Chart error (${tokenAddress}):`, error.message);
    return cache.charts[cacheKey]?.data || [];
  }
}
