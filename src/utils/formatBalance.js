/**
 * ============================================================================
 *  TUXAWALLET — Utilidades de Formato de Balance (v2 — fiat multi-currency)
 * ============================================================================
 *  Archivo:   src/utils/formatBalance.js
 *
 *  CAMBIOS v2 (Fase 1 fiat fix):
 *    - NUEVO: `formatFiat(amount, currency)` — usa Intl.NumberFormat con
 *      locale 'es' y la moneda seleccionada. Antes: formatUsd hardcoded `$`.
 *    - NUEVO: `formatFiatCompact(amount, currency)` — notación compacta
 *      (K/M/B) para volúmenes y market cap en la moneda correcta.
 *    - formatUsd mantenido como alias (compat con callers legacy).
 *
 *  COMPORTAMIENTO:
 *    - null/undefined → '--'
 *    - 0 → '0,00 XX' (moneda formateada)
 *    - >0 && <0.01 → '< 0,01 XX' (evita mostrar 0.00 para valores reales)
 *    - Resto → Intl.NumberFormat('es', { style: 'currency', currency })
 *
 *  LOCALE: 'es' (español genérico). El navegador elige el mejor formato
 *          regional automáticamente. Consistente con la app en español.
 * ============================================================================
 */

export function formatTokenAmount(value, decimals) {
  if (value === null || value === undefined) return '--';
  if (value === 0n) return '0.0000';

  const divisor = 10n ** BigInt(decimals);
  const integerPart = value / divisor;
  const fractionalPart = value % divisor;

  let fractionStr = fractionalPart.toString().padStart(decimals, '0');
  fractionStr = fractionStr.slice(0, 6).replace(/0+$/, '');

  if (fractionStr.length === 0) fractionStr = '0000';
  else if (fractionStr.length < 4) fractionStr = fractionStr.padEnd(4, '0');

  return `${integerPart}.${fractionStr}`;
}

export function toUsdNumber(value, decimals, price) {
  if (value === null || value === undefined || price === null || price === undefined) return null;
  const num = Number(value) / Math.pow(10, decimals);
  return num * price;
}

/**
 * Formatea un monto en la moneda fiat especificada.
 * @param {number|null|undefined} amount
 * @param {string} currency - código ISO (ej. 'usd', 'eur', 'ves')
 * @returns {string}
 */
export function formatFiat(amount, currency = 'usd') {
  if (amount === null || amount === undefined) return '--';
  if (amount === 0) return _fmtCurrency(0, currency);
  if (amount > 0 && amount < 0.01) {
    return `< ${_fmtCurrency(0.01, currency)}`;
  }
  return _fmtCurrency(amount, currency);
}

/**
 * Versión compacta (K, M, B) para volúmenes/market cap grandes.
 * Ej: 1500000 → "1,5 M US$" (en locale es)
 */
export function formatFiatCompact(amount, currency = 'usd') {
  if (amount === null || amount === undefined) return '--';
  const code = (currency || 'usd').toUpperCase();
  try {
    return new Intl.NumberFormat('es', {
      style: 'currency',
      currency: code,
      notation: 'compact',
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${code}`;
  }
}

function _fmtCurrency(amount, currency) {
  const code = (currency || 'usd').toUpperCase();
  try {
    return new Intl.NumberFormat('es', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    // Fallback para monedas no soportadas por el navegador (ej. VES en algunos Android)
    return `${amount.toFixed(2)} ${code}`;
  }
}

// Backward-compat: formatUsd = formatFiat con 'usd'
export function formatUsd(amount) {
  return formatFiat(amount, 'usd');
}
