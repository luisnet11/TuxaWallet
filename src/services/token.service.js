/**
 * ============================================================================
 *  TUXAWALLET — Token Service (v4 — stats/chart respetan fiat)
 * ============================================================================
 *  Archivo:   src/services/token.service.js
 *
 *  CAMBIOS v4 (Fase 1 fiat fix):
 *    - `fetchTokenStats` y `fetchTokenChart` ahora aceptan fiatCurrency
 *      (default 'usd') y lo usan en la URL de CoinGecko.
 *    - Antes: hardcodeado `vs_currency=usd` → el TokenDetail siempre mostraba
 *      precios en USD aunque el user cambiara a EUR.
 *    - Cache keys ahora incluyen fiat (`${coingeckoId}_${fiat}`).
 *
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

function getPriceDiskKey(fiat) {
  return `${PRICE_DISK_PREFIX}${fiat}_v1`;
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
        formatted[info.symbol] = {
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
 * ← CAMBIO v4: acepta fiatCurrency (antes hardcoded usd)
 */
export async function fetchTokenStats(tokenSymbol, fiatCurrency = 'usd') {
  await ensureRegistry();

  const tokenInfo = Object.values(TOKEN_MAP).find(
    (t) => t.symbol === tokenSymbol
  );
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
 * ← CAMBIO v4: acepta fiatCurrency
 */
export async function fetchTokenChart(tokenSymbol, fiatCurrency = 'usd') {
  await ensureRegistry();

  const tokenInfo = Object.values(TOKEN_MAP).find(
    (t) => t.symbol === tokenSymbol
  );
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
    console.warn(`[TuxaWallet] Chart error (${tokenSymbol}):`, error.message);
    return cache.charts[cacheKey]?.data || [];
  }
}
