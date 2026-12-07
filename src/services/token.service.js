import { TOKEN_MAP } from '../config/tokens.config.js';

const COINGECKO_API = 'https://api.coingecko.com/api/v3';

/**
 * Obtiene los detalles de mercado (precio, variación, volumen, etc.)
 */
export async function fetchTokenStats(tokenSymbol) {
  // Buscar el ID de CoinGecko en el TOKEN_MAP
  const tokenInfo = Object.values(TOKEN_MAP).find(t => t.symbol === tokenSymbol);
  if (!tokenInfo || !tokenInfo.coingeckoId) {
    return null; // No mapeado a CoinGecko
  }

  try {
    const res = await fetch(`${COINGECKO_API}/coins/markets?vs_currency=usd&ids=${tokenInfo.coingeckoId}&order=market_cap_desc&sparkline=false&price_change_percentage=24h`);
    if (!res.ok) throw new Error('Error al obtener datos de CoinGecko');
    
    const data = await res.json();
    const stats = data[0];

    return {
      price: stats.current_price,
      change24h: stats.price_change_percentage_24h,
      high24h: stats.high_24h,
      low24h: stats.low_24h,
      volume: stats.total_volume,
      marketCap: stats.market_cap,
      lastUpdated: stats.last_updated
    };
  } catch (error) {
    console.warn(`[TuxaWallet] No se pudo obtener estadísticas para ${tokenSymbol}:`, error.message);
    return null;
  }
}

/**
 * Obtiene la serie histórica de precios para el gráfico.
 * @param {string} tokenSymbol - Símbolo del token (ej. 'ETH')
 * @param {string} timeframe - '1D' | '1W' | '1M' | '1Y' | 'ALL'
 */
export async function fetchTokenChart(tokenSymbol, timeframe = '1D') {
  const tokenInfo = Object.values(TOKEN_MAP).find(t => t.symbol === tokenSymbol);
  if (!tokenInfo || !tokenInfo.coingeckoId) {
    return null;
  }

  // Mapeo de timeframe a días para CoinGecko
  const daysMap = {
    '1D': '1',
    '1W': '7',
    '1M': '30',
    '1Y': '365',
    'ALL': 'max'
  };

  const days = daysMap[timeframe] || '1';

  try {
    // CoinGecko usa granuralidad automática según los días
    const res = await fetch(`${COINGECKO_API}/coins/${tokenInfo.coingeckoId}/market_chart?vs_currency=usd&days=${days}`);
    if (!res.ok) throw new Error('Error al obtener gráfico de CoinGecko');

    const data = await res.json();
    
    // Transformar los datos al formato de lightweight-charts
    // time: { year, month, day } o { year, month, day, hour, minute }
    return data.prices.map(price => {
      const date = new Date(price[0]);
      if (timeframe === '1D') {
        return { time: { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(), hour: date.getHours(), minute: date.getMinutes() }, value: price[1] };
      }
      return { time: { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() }, value: price[1] };
    });
  } catch (error) {
    console.warn(`[TuxaWallet] No se pudo obtener gráfico para ${tokenSymbol}:`, error.message);
    return [];
  }
}
