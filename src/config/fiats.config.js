/**
 * ============================================================================
 *  TUXAWALLET — Configuración de Monedas Fiat (CoinGecko-compatible)
 * ============================================================================
 *  Archivo:   src/config/fiats.config.js  (NUEVO)
 *  Propósito: Lista completa de monedas fiat soportadas por CoinGecko para
 *             el selector de moneda en Settings + `formatFiat()` en
 *             `formatBalance.js`.
 *
 *  COBERTURA:
 *    - Tier 1 (primero en lista): USD, EUR, VES, GBP, JPY, CNY
 *    - LATAM: COP, PEN, ARS, BRL, MXN, CLP
 *    - Major globales: CAD, AUD, NZD, CHF, INR, KRW, SGD, HKD, TWD, RUB, TRY
 *    - Asia-Pacífico: THB, IDR, MYR, PHP, VND, PKR, BDT, LKR, MMK
 *    - Europa: PLN, CZK, HUF, DKK, SEK, NOK, UAH, GEL
 *    - Medio Oriente / África: AED, SAR, KWD, BHD, ILS, NGN, ZAR
 *    - Otros: BMD, XDR
 *
 *  EXCLUSIONES:
 *    - VEF (Bolívar viejo, deprecado en CoinGecko)
 *    - Criptos (BTC, ETH, etc. — no son fiat)
 *    - Metales (XAU, XAG — no son fiat)
 * ============================================================================
 */

export const FIAT_CURRENCIES = [
  // Tier 1 — más usados
  { code: 'usd', name: 'Dólar Estadounidense' },
  { code: 'eur', name: 'Euro' },
  { code: 'ves', name: 'Bolívar Venezolano' },
  { code: 'gbp', name: 'Libra Esterlina' },
  { code: 'jpy', name: 'Yen Japonés' },
  { code: 'cny', name: 'Yuan Chino' },

  // LATAM
  { code: 'cop', name: 'Peso Colombiano' },
  { code: 'pen', name: 'Sol Peruano' },
  { code: 'ars', name: 'Peso Argentino' },
  { code: 'brl', name: 'Real Brasileño' },
  { code: 'mxn', name: 'Peso Mexicano' },
  { code: 'clp', name: 'Peso Chileno' },

  // Major globales
  { code: 'cad', name: 'Dólar Canadiense' },
  { code: 'aud', name: 'Dólar Australiano' },
  { code: 'nzd', name: 'Dólar Neozelandés' },
  { code: 'chf', name: 'Franco Suizo' },
  { code: 'inr', name: 'Rupia India' },
  { code: 'krw', name: 'Won Surcoreano' },
  { code: 'sgd', name: 'Dólar de Singapur' },
  { code: 'hkd', name: 'Dólar de Hong Kong' },
  { code: 'twd', name: 'Nuevo Dólar Taiwanés' },
  { code: 'rub', name: 'Rublo Ruso' },
  { code: 'try', name: 'Lira Turca' },

  // Asia-Pacífico
  { code: 'thb', name: 'Baht Tailandés' },
  { code: 'idr', name: 'Rupia Indonesia' },
  { code: 'myr', name: 'Ringgit Malasio' },
  { code: 'php', name: 'Peso Filipino' },
  { code: 'vnd', name: 'Dong Vietnamita' },
  { code: 'pkr', name: 'Rupia Pakistaní' },
  { code: 'bdt', name: 'Taka Bangladesí' },
  { code: 'lkr', name: 'Rupia de Sri Lanka' },
  { code: 'mmk', name: 'Kyat Birmano' },

  // Europa
  { code: 'pln', name: 'Zloty Polaco' },
  { code: 'czk', name: 'Corona Checa' },
  { code: 'huf', name: 'Forinto Húngaro' },
  { code: 'dkk', name: 'Corona Danesa' },
  { code: 'sek', name: 'Corona Sueca' },
  { code: 'nok', name: 'Corona Noruega' },
  { code: 'uah', name: 'Grivna Ucraniana' },
  { code: 'gel', name: 'Lari Georgiano' },

  // Medio Oriente / África
  { code: 'aed', name: 'Dírham de los EAU' },
  { code: 'sar', name: 'Riyal Saudí' },
  { code: 'kwd', name: 'Dinar Kuwaití' },
  { code: 'bhd', name: 'Dinar Bahreiní' },
  { code: 'ils', name: 'Nuevo Séquel Israelí' },
  { code: 'ngn', name: 'Naira Nigeriana' },
  { code: 'zar', name: 'Rand Sudafricano' },

  // Otros
  { code: 'bmd', name: 'Dólar Bermudeño' },
  { code: 'xdr', name: 'Derechos Especiales de Giro' },
];

/**
 * Busca un fiat por su código (case-insensitive).
 * @param {string} code - 'usd' | 'EUR' | 'ves' | ...
 * @returns {{ code: string, name: string } | null}
 */
export function findFiatByCode(code) {
  if (!code) return null;
  const lower = String(code).toLowerCase();
  return FIAT_CURRENCIES.find((f) => f.code === lower) || null;
}
