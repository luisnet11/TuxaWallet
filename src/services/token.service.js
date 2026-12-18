/**
 * ============================================================================
 *  TUXAWALLET — Token Service (v2 — fix race condition hydrate)
 * ============================================================================
 *  Archivo:   src/services/token.service.js
 *
 *  CAMBIOS v2 (fix precios faltantes):
 *    - NUEVO: `await ensureRegistry()` al inicio de fetchTokenPrices,
 *      fetchTokenStats y fetchTokenChart.
 *    - Motivo: estos métodos leían TOKEN_MAP síncronamente. Si el Dashboard
 *      monta antes de que hydrateRegistry() termine (típico: ~500ms), solo
 *      native (ETH) tiene coingeckoId → los demás precios salen sin datos.
 *    - Fix: si aún no está hidratado, esperar. La primera llamada tarda
 *      ~500ms extra pero trae TODOS los IDs. Después, cache + hydrated=true.
 *    - Si hydrate falla (offline), ensureRegistry retorna sin bloquear y
 *      los precios quedan solo para native (comportamiento degradado).
 * ============================================================================
 */

import { TOKEN_MAP } from '../config/tokens.config.js';
import { hydrateRegistry, isRegistryHydrated } from './tokenRegistry.service.js';

const COINGECKO_API = 'https://api.coingecko.com/api/v3';
const CACHE_TTL_MS = 60 * 1000;
const RETRY_DELAY_MS = 2000;
const MAX_RETRIES = 2;

const cache = { prices: {}, stats: {}, charts: {} };

/**
 * ← NUEVO v2: asegura que el registry esté hidratado antes de leer TOKEN_MAP.
 * Si ya está, retorna en 0ms. Si no, espera (máx ~500ms).
 */
async function ensureRegistry() {
  if (isRegistryHydrated()) return;
  try {
    await hydrateRegistry();
  } catch {
    // Si hydrate falla, seguimos con bootstrap (degradado)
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
  // ← CAMBIO v2: esperar hydrate antes de leer TOKEN_MAP
  await ensureRegistry();

  const targetFiat = fiatCurrency.toLowerCase();
  const ids = tokenIdentifiers
    .map(
      (a) =>
        TOKEN_MAP[a.toLowerCase()]?.coingeckoId || TOKEN_MAP[a]?.coingeckoId
    )
    .filter((id) => id);
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) return {};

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
          change24h:
            rawData[info.coingeckoId][`${targetFiat}_24h_change`] || 0,
        };
      }
    });

    cache.prices[cacheKey] = { data: formatted, timestamp: now };
    return formatted;
  } catch (error) {
    return cache.prices[cacheKey]?.data || {};
  }
}

export async function fetchTokenStats(tokenSymbol) {
  // ← CAMBIO v2
  await ensureRegistry();

  const tokenInfo = Object.values(TOKEN_MAP).find(
    (t) => t.symbol === tokenSymbol
  );
  if (!tokenInfo?.coingeckoId) return null;

  const cacheKey = tokenInfo.coingeckoId;
  const now = Date.now();

  if (
    cache.stats[cacheKey] &&
    now - cache.stats[cacheKey].timestamp < CACHE_TTL_MS
  ) {
    return cache.stats[cacheKey].data;
  }

  try {
    const res = await fetchWithRetry(
      `${COINGECKO_API}/coins/markets?vs_currency=usd&ids=${tokenInfo.coingeckoId}&order=market_cap_desc&sparkline=false&price_change_percentage=24h`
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

export async function fetchTokenChart(tokenSymbol) {
  // ← CAMBIO v2
  await ensureRegistry();

  const tokenInfo = Object.values(TOKEN_MAP).find(
    (t) => t.symbol === tokenSymbol
  );
  if (!tokenInfo?.coingeckoId) return null;

  const cacheKey = `${tokenInfo.coingeckoId}_1D`;
  const now = Date.now();

  if (
    cache.charts[cacheKey] &&
    now - cache.charts[cacheKey].timestamp < CACHE_TTL_MS
  ) {
    return cache.charts[cacheKey].data;
  }

  try {
    const res = await fetchWithRetry(
      `${COINGECKO_API}/coins/${tokenInfo.coingeckoId}/market_chart?vs_currency=usd&days=1`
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
