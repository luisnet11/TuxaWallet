/**
 * ============================================================================
 *  TUXAWALLET — Historial de Transacciones (v2.1)
 * ============================================================================
 *  Archivo:   src/services/history.service.js
 *  Propósito: Descargar /transactions Y /token-transfers de Blockscout v2
 *             en paralelo, cruzar por hash, normalizar y devolver un array
 *             canónico que la UI consume sin más trabajo.
 *
 *  CAMBIOS v2.1 (fix 422):
 *    - ELIMINADO el query param `?t=Date.now()` que se añadía a TODAS las
 *      URLs. Blockscout v2 rechaza parámetros desconocidos con HTTP 422.
 *      El cache-busting ya se hace con la cabecera `Cache-Control` (vía
 *      `cache: 'no-store'` en fetch). No hace falta query param.
 *
 *  CAMBIOS v2 (Etapa 1):
 *    - Cruce tx + token-transfers por hash → arregla el bug de "-0.0000 ETH".
 *    - Objeto normalizado incluye: category, direction, transfers[],
 *      tokenAddress, decimals, value, rawMethod.
 *    - Modo degradado: si /token-transfers falla, seguimos con /transactions
 *      y marcamos `degraded: true` en la respuesta.
 *    - Paginación cruzada: nextPage guarda params independientes para cada
 *      endpoint. La UI llama "cargar más" → pedimos ambos en paralelo de nuevo.
 *
 *  SEGURIDAD:
 *    - NO exponemos `token.icon_url` de Blockscout. Es URL arbitraria del
 *      creador del token → riesgo XSS/tracking. Los logos de comunidad SOLO
 *      se cargan desde `useWalletStore.trackedTokens[].logoURI` (elegidos
 *      explícitamente por el usuario vía ImportToken).
 *    - NO ejecutamos ni evaluamos ningún campo de la respuesta.
 *
 *  TODO Fase 2:
 *    - Migrar lookup de `TOKEN_MAP` y logos a `registry/tokens.json` servido
 *      vía jsDelivr. Dejar `TOKEN_MAP` como bootstrap offline.
 * ============================================================================
 */

import { formatEther } from 'viem';
import { classifyTransaction } from './transactionClassifier.js';

const BLOCKSCOUT_API_URL = 'https://0x4e4542e3.explorer.aurora-cloud.dev/api/v2';

/* ---------------------------------------------------------------------------
 * Helpers
 * ------------------------------------------------------------------------ */

function buildUrl(path, params) {
  const url = new URL(`${BLOCKSCOUT_API_URL}${path}`);
  // NOTA: NO añadimos `?t=Date.now()`. Blockscout v2 rechaza parámetros de
  // query desconocidos con HTTP 422. El cache-busting se hace con la cabecera
  // `Cache-Control` (ver fetchJson → cache: 'no-store').
  if (params && typeof params === 'object') {
    Object.entries(params).forEach(([k, v]) => {
      if (v !== null && v !== undefined && v !== '' && typeof v !== 'object') {
        url.searchParams.set(k, String(v));
      }
    });
  }
  return url.toString();
}

async function fetchJson(url) {
  const response = await fetch(url, {
    method: 'GET',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    let detail = '';
    try {
      const errBody = await response.json();
      detail = errBody?.message ? ` - ${errBody.message}` : '';
    } catch (_) {}
    throw new Error(`Error en API del explorador (${response.status})${detail}`);
  }
  return response.json();
}

function formatMethodName(method) {
  if (!method) return 'Interacción';
  if (method.startsWith('0x') || method.length > 20) return 'Contrato';
  return method.charAt(0).toUpperCase() + method.slice(1);
}

/**
 * Formatea un monto atómico (string BigInt-compatible) con `decimals`.
 * Trunca a 4 decimales de fracción. Si es menor a 0.0001 muestra "<0.0001".
 */
function formatAmount(rawValue, decimals = 18) {
  if (rawValue === null || rawValue === undefined || rawValue === '') return '0';
  try {
    const dec = Number.isFinite(Number(decimals)) ? Number(decimals) : 18;
    const bigVal = BigInt(rawValue);
    if (bigVal === 0n) return '0';
    const divisor = BigInt(10) ** BigInt(dec);
    const whole = bigVal / divisor;
    const remainder = bigVal % divisor;
    const fracFull = remainder.toString().padStart(dec, '0');
    const frac4 = fracFull.slice(0, 4);
    if (whole === 0n && frac4 === '0000') {
      // Evitar mostrar "0.0000" cuando hay una cantidad ínfima
      if (remainder === 0n) return '0';
      return '<0.0001';
    }
    return `${whole.toString()}.${frac4}`;
  } catch {
    return '0';
  }
}

/**
 * Formatea un valor nativo (wei) con 4 decimales.
 */
function formatNativeEth(rawValue) {
  try {
    const ethStr = formatEther(BigInt(rawValue));
    const num = Number(ethStr);
    if (num === 0) return '0';
    if (num < 0.0001) return '<0.0001';
    return num.toFixed(4).replace(/\.?0+$/, '');
  } catch {
    return '0';
  }
}

/* ---------------------------------------------------------------------------
 * Fetch paralelo + cruce
 * ------------------------------------------------------------------------ */

async function fetchTransactions(address, pageParams) {
  const url = buildUrl(`/addresses/${address}/transactions`, pageParams);
  const data = await fetchJson(url);
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    nextPage: data?.next_page_params || null,
  };
}

async function fetchTokenTransfers(address, pageParams) {
  const url = buildUrl(`/addresses/${address}/token-transfers`, pageParams);
  const data = await fetchJson(url);
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    nextPage: data?.next_page_params || null,
  };
}

/* ---------------------------------------------------------------------------
 * Normalización de una tx + sus transfers
 * ------------------------------------------------------------------------ */

function normalizeTx(tx, transfers, userAddress, degraded) {
  const user = userAddress.toLowerCase();
  const fromHash = (tx.from?.hash || tx.from || '').toLowerCase();
  const toHash = (tx.to?.hash || tx.to || '').toLowerCase();
  const isSender = fromHash === user;

  // Clasificación rica
  const cls = classifyTransaction(tx, userAddress, transfers);

  // Normalizar los transfers a una forma plana (independiente de Blockscout)
  const transfersNorm = transfers.map((t) => {
    const tFrom = (t.from?.hash || t.from || '').toLowerCase();
    const tTo = (t.to?.hash || t.to || '').toLowerCase();
    let direction = 'other';
    if (tFrom === user && tTo === user) direction = 'self';
    else if (tFrom === user) direction = 'out';
    else if (tTo === user) direction = 'in';

    const decimals = Number(t.token?.decimals ?? t.total?.decimals ?? 18);
    const rawValue = t.total?.value ?? t.value ?? '0';
    return {
      from: tFrom,
      to: tTo,
      amount: formatAmount(rawValue, decimals),
      rawAmount: String(rawValue),
      symbol: t.token?.symbol || 'TOKEN',
      name: t.token?.name || 'Unknown',
      decimals,
      tokenAddress: (t.token?.address_hash || '').toLowerCase(),
      tokenType: t.token_type || t.token?.type || 'ERC-20',
      direction,
      // type: 'token_transfer' | 'token_burning' (útil para detectar bridge)
      type: t.type || 'token_transfer',
      // SEGURIDAD: NO guardamos `token.icon_url`. Ver comentario arriba.
    };
  });

  // Determinar monto principal, symbol, decimals y tokenAddress que la UI usará
  let amount = '0';
  let symbol = 'ETH';
  let decimals = 18;
  let tokenAddress = null;

  if (
    transfersNorm.length > 0 &&
    (cls.type === 'token_send' ||
      cls.type === 'token_receive' ||
      cls.type === 'swap' ||
      cls.type === 'bridge' ||
      cls.type === 'nft')
  ) {
    if (cls.type === 'swap') {
      // En swap: mostramos el lado IN (lo que recibió el usuario) como principal
      const tIn = transfersNorm.find((t) => t.direction === 'in');
      const tPrimary = tIn || transfersNorm[0];
      amount = tPrimary.amount;
      symbol = tPrimary.symbol;
      decimals = tPrimary.decimals;
      tokenAddress = tPrimary.tokenAddress;
    } else if (cls.type === 'bridge') {
      // En bridge: mostramos el token quemado / enviado
      const tBurn =
        transfersNorm.find((t) => t.type === 'token_burning') ||
        transfersNorm.find((t) => t.direction === 'out') ||
        transfersNorm[0];
      amount = tBurn.amount;
      symbol = tBurn.symbol;
      decimals = tBurn.decimals;
      tokenAddress = tBurn.tokenAddress;
    } else {
      // P2P: el primer transfer del usuario (in u out)
      const tPrimary =
        transfersNorm.find(
          (t) => t.direction === 'out' || t.direction === 'in'
        ) || transfersNorm[0];
      amount = tPrimary.amount;
      symbol = tPrimary.symbol;
      decimals = tPrimary.decimals;
      tokenAddress = tPrimary.tokenAddress;
    }
  } else if (tx.value) {
    try {
      if (BigInt(tx.value) > 0n) {
        amount = formatNativeEth(tx.value);
        symbol = 'ETH';
        decimals = 18;
        tokenAddress = null;
      }
    } catch {
      /* noop */
    }
  }

  // Datos técnicos (formateados como strings BigInt-compatible para persistencia)
  const gasUsedStr = tx.gas_used ? BigInt(tx.gas_used).toString() : '0';
  const gasPriceStr = tx.gas_price ? BigInt(tx.gas_price).toString() : '0';

  // Confirmaciones: si Blockscout las provee las usamos; si no, dejamos null
  // (la UI las calculará al abrir el modal con getBlockNumber).
  const confirmations =
    tx.confirmations !== undefined && tx.confirmations !== null
      ? Number(tx.confirmations)
      : null;

  return {
    // Identidad
    hash: tx.hash,
    timestamp: tx.timestamp,

    // Clasificación (compat + nueva)
    type: cls.type,
    category: cls.category,
    direction: cls.direction,

    // Estado
    status: tx.status === 'ok' ? 'ok' : 'error',

    // Partes de la tx
    from: fromHash,
    to: toHash,
    isSender,

    // Monto principal (bug fix: ya no es 0.0000 ETH en ERC-20)
    amount,
    symbol,
    decimals,
    tokenAddress,

    // Detalle completo de transfers (para el modal y swaps)
    transfers: transfersNorm,

    // Metadata
    method: formatMethodName(tx.method),
    rawMethod: tx.method || null,

    // Datos técnicos
    blockNumber: tx.block_number ?? null,
    confirmations,
    gasUsed: gasUsedStr,
    gasPrice: gasPriceStr,
    nonce: tx.nonce ?? null,
    value: tx.value ? String(tx.value) : '0',

    // Marca de degradado (si /token-transfers falló en este fetch)
    _degraded: !!degraded,
  };
}

/* ---------------------------------------------------------------------------
 * API pública
 * ------------------------------------------------------------------------ */

/**
 * Descarga el historial de una dirección.
 * @param {string} address
 * @param {object|null} nextParams  - { tx, transfers } del fetch previo, o null
 * @returns {Promise<{
 *   data: Array,
 *   nextPage: { tx: object|null, transfers: object|null } | null,
 *   error: string | null,
 *   degraded: boolean,
 *   degradedReason: string | null
 * }>}
 */
export async function fetchTransactionHistory(address, nextParams = null) {
  if (!address) {
    return {
      data: [],
      nextPage: null,
      error: 'Dirección no proporcionada',
      degraded: false,
      degradedReason: null,
    };
  }

  try {
    const cleanAddress = address.trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(cleanAddress)) {
      throw new Error('Dirección EVM inválida');
    }

    // Params para cada endpoint (soporta paginación cruzada)
    const txParams = nextParams?.tx || null;
    const transferParams = nextParams?.transfers || null;

    // Fetch paralelo con allSettled → si transfers falla, seguimos con tx
    const [txRes, transfersRes] = await Promise.allSettled([
      fetchTransactions(cleanAddress, txParams),
      fetchTokenTransfers(cleanAddress, transferParams),
    ]);

    if (txRes.status === 'rejected') {
      throw txRes.reason;
    }

    const txPage = txRes.value;
    let transferPage = { items: [], nextPage: null };
    let degraded = false;
    let degradedReason = null;

    if (transfersRes.status === 'fulfilled') {
      transferPage = transfersRes.value;
    } else {
      degraded = true;
      degradedReason = transfersRes.reason?.message || 'No se pudieron cargar los token-transfers';
    }

    // Agrupar transfers por hash de tx (lowercase para cruce seguro)
    const transfersByHash = new Map();
    transferPage.items.forEach((t) => {
      const h = (t.transaction_hash || '').toLowerCase();
      if (!h) return;
      if (!transfersByHash.has(h)) transfersByHash.set(h, []);
      transfersByHash.get(h).push(t);
    });

    // Normalizar cada tx con sus transfers asociados
    const normalized = txPage.items.map((tx) => {
      const h = (tx.hash || '').toLowerCase();
      const txTransfers = transfersByHash.get(h) || [];
      return normalizeTx(tx, txTransfers, cleanAddress, degraded);
    });

    // Construir nextPage: cada endpoint mantiene su propio cursor
    const nextPage =
      txPage.nextPage || transferPage.nextPage
        ? {
            tx: txPage.nextPage || null,
            transfers: transferPage.nextPage || null,
          }
        : null;

    return {
      data: normalized,
      nextPage,
      error: null,
      degraded,
      degradedReason,
    };
  } catch (error) {
    console.error('[TuxaWallet] Error al obtener historial:', error);
    return {
      data: [],
      nextPage: null,
      error: error?.message || 'No se pudo consultar el historial',
      degraded: false,
      degradedReason: null,
    };
  }
                                 }
