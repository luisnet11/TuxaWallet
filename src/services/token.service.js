import { TOKEN_MAP } from '../config/tokens.config.js';

const COINGECKO_API = 'https://api.coingecko.com/api/v3';
const CACHE_TTL_MS = 60 * 1000; // 1 minuto de caché
const RETRY_DELAY_MS = 2000;
const MAX_RETRIES = 3;

// CACHÉ GLOBAL COMPARTIDA
const cache = {
  prices: {},
  stats: {},
  charts: {}
};

// Función auxiliar para manejar el Rate Limit (Error 429)
async function fetchWithRetry(url, retries = MAX_RETRIES) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url);
      if (res.status === 429) {
        console.warn(`[TuxaWallet] CoinGecko Rate Limit. Reintentando en ${RETRY_DELAY_MS / 1000}s... (Intento ${i + 1}/${retries})`);
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
        continue;
      }
      if (!res.ok) throw new Error(`Error HTTP ${res.status}`);
      return res;
    } catch (error) {
      if (i === retries - 1) throw error;
    }
  }
  throw new Error('Se agotaron los reintentos');
}

/**
 * 1. PRECIOS BÁSICOS (Dashboard, Assets, Send)
 */
export async function fetchTokenPrices(tokenIdentifiers, fiatCurrency = 'usd') {
  const targetFiat = fiatCurrency.toLowerCase();
  
  // Obtener IDs únicos de CoinGecko
  const ids = tokenIdentifiers
    .map(addr => TOKEN_MAP[addr.toLowerCase()]?.coingeckoId || TOKEN_MAP[addr]?.coingeckoId)
    .filter(id => id);
    
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) return {};

  const cacheKey = `${uniqueIds.join(',')}_${targetFiat}`;
  const now = Date.now();

  if (cache.prices[cacheKey] && (now - cache.prices[cacheKey].timestamp < CACHE_TTL_MS)) {
    return cache.prices[cacheKey].data;
  }

  try {
    const url = `${COINGECKO_API}/simple/price?ids=${uniqueIds.join(',')}&vs_currencies=${targetFiat}&include_24hr_change=true`;
    const response = await fetchWithRetry(url);
    const rawData = await response.json();

    const formatted = {};
    tokenIdentifiers.forEach(addr => {
      const info = TOKEN_MAP[addr.toLowerCase()] || TOKEN_MAP[addr];
      if (info && rawData[info.coingeckoId] && rawData[info.coingeckoId][targetFiat]) {
        formatted[info.symbol] = {
          price: rawData[info.coingeckoId][targetFiat],
          change24h: rawData[info.coingeckoId][`${targetFiat}_24h_change`] || 0
        };
      }
    });

    cache.prices[cacheKey] = { data: formatted, timestamp: now };
    return formatted;
  } catch (error) {
    console.warn('[TuxaWallet] Error obteniendo precios:', error.message);
    // Fallback: si hay caché vieja, devolverla
    return cache.prices[cacheKey]?.data || {};
  }
}

/**
 * 2. ESTADÍSTICAS (TokenDetail)
 */
export async function fetchTokenStats(tokenSymbol) {
  const tokenInfo = Object.values(TOKEN_MAP).find(t => t.symbol === tokenSymbol);
  if (!tokenInfo || !tokenInfo.coingeckoId) return null;

  const cacheKey = tokenInfo.coingeckoId;
  const now = Date.now();

  if (cache.stats[cacheKey] && (now - cache.stats[cacheKey].timestamp < CACHE_TTL_MS)) {
    return cache.stats[cacheKey].data;
  }

  try {
    const res = await fetchWithRetry(`${COINGECKO_API}/coins/markets?vs_currency=usd&ids=${tokenInfo.coingeckoId}&order=market_cap_desc&sparkline=false&price_change_percentage=24h`);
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
      lastUpdated: stats.last_updated
    };

    cache.stats[cacheKey] = { data: result, timestamp: now };
    return result;
  } catch (error) {
    console.warn(`[TuxaWallet] Error obteniendo stats (${tokenSymbol}):`, error.message);
    return cache.stats[cacheKey]?.data || null;
  }
}

/**
 * 3. GRÁFICO HISTÓRICO (TokenDetail)
 */
export async function fetchTokenChart(tokenSymbol, timeframe = '1D') {
  const tokenInfo = Object.values(TOKEN_MAP).find(t => t.symbol === tokenSymbol);
  if (!tokenInfo || !tokenInfo.coingeckoId) return null;

  const daysMap = {
    '1D': '1', '1W': '7', '1M': '30', '1Y': '365', 'ALL': 'max'
  };
  const days = daysMap[timeframe] || '1';
  const cacheKey = `${tokenInfo.coingeckoId}_${days}`;
  const now = Date.now();

  if (cache.charts[cacheKey] && (now - cache.charts[cacheKey].timestamp < CACHE_TTL_MS)) {
    return cache.charts[cacheKey].data;
  }

  try {
    const res = await fetchWithRetry(`${COINGECKO_API}/coins/${tokenInfo.coingeckoId}/market_chart?vs_currency=usd&days=${days}`);
    const data = await res.json();
    
    const result = data.prices.map(price => ({
      time: Math.floor(price[0] / 1000), 
      value: price[1]
    }));

    cache.charts[cacheKey] = { data: result, timestamp: now };
    return result;
  } catch (error) {
    console.warn(`[TuxaWallet] Error obteniendo gráfico (${tokenSymbol}):`, error.message);
    return cache.charts[cacheKey]?.data || [];
  }
      }
