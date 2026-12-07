import { TOKEN_MAP } from '../config/tokens.config.js';

const COINGECKO_API = 'https://api.coingecko.com/api/v3';
const CACHE_TTL_MS = 60 * 1000; // 1 minuto de caché para evitar Rate Limit

// Caché en memoria
const statsCache = {};
const chartCache = {};

export async function fetchTokenStats(tokenSymbol) {
  const tokenInfo = Object.values(TOKEN_MAP).find(t => t.symbol === tokenSymbol);
  if (!tokenInfo || !tokenInfo.coingeckoId) return null;

  const cacheKey = tokenInfo.coingeckoId;
  const now = Date.now();

  if (statsCache[cacheKey] && (now - statsCache[cacheKey].timestamp < CACHE_TTL_MS)) {
    return statsCache[cacheKey].data;
  }

  try {
    const res = await fetch(`${COINGECKO_API}/coins/markets?vs_currency=usd&ids=${tokenInfo.coingeckoId}&order=market_cap_desc&sparkline=false&price_change_percentage=24h`);
    if (!res.ok) throw new Error(`Error ${res.status} de CoinGecko`);
    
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

    statsCache[cacheKey] = { data: result, timestamp: now };
    return result;
  } catch (error) {
    console.warn(`[TuxaWallet] CoinGecko Stats Error (${tokenSymbol}):`, error.message);
    return null;
  }
}

export async function fetchTokenChart(tokenSymbol, timeframe = '1D') {
  const tokenInfo = Object.values(TOKEN_MAP).find(t => t.symbol === tokenSymbol);
  if (!tokenInfo || !tokenInfo.coingeckoId) return null;

  const daysMap = {
    '1D': '1', '1W': '7', '1M': '30', '1Y': '365', 'ALL': 'max'
  };
  const days = daysMap[timeframe] || '1';
  const cacheKey = `${tokenInfo.coingeckoId}_${days}`;
  const now = Date.now();

  if (chartCache[cacheKey] && (now - chartCache[cacheKey].timestamp < CACHE_TTL_MS)) {
    return chartCache[cacheKey].data;
  }

  try {
    const res = await fetch(`${COINGECKO_API}/coins/${tokenInfo.coingeckoId}/market_chart?vs_currency=usd&days=${days}`);
    if (!res.ok) throw new Error(`Error ${res.status} de CoinGecko`);

    const data = await res.json();
    
    // CORRECCIÓN: lightweight-charts exige timestamp UNIX en segundos
    const result = data.prices.map(price => ({
      time: Math.floor(price[0] / 1000), 
      value: price[1]
    }));

    chartCache[cacheKey] = { data: result, timestamp: now };
    return result;
  } catch (error) {
    console.warn(`[TuxaWallet] CoinGecko Chart Error (${tokenSymbol}):`, error.message);
    return [];
  }
}
