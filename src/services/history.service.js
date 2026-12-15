/**
 * ============================================================================
 *  TUXAWALLET — Historial de Transacciones (v2.3)
 * ============================================================================
 *  Archivo:   src/services/history.service.js
 *  Propósito: Descargar /transactions Y /token-transfers de Blockscout v2
 *             en paralelo, cruzar por hash, normalizar y devolver un array
 *             canónico que la UI consume sin más trabajo.
 *
 *  CAMBIOS v2.3 (decimales adaptativos + counterparty real):
 *    - formatAmount: hasta 8 decimales significativos. Si hay más ocultos
 *      añade `…`. Si es ínfimo (<0.00000001) → "<0.00000001".
 *      Ejemplos: 0.1 → "0.1", 1.0000 → "1", 0.00005 → "0.00005",
 *                0.123456789... → "0.12345678…", 0.000000001 → "<0.00000001".
 *    - formatNativeEth: delega a formatAmount (18 dec) — consistencia total.
 *    - NUEVO: campos `counterpartyFrom` y `counterpartyTo` en la tx normalizada.
 *      Para P2P ERC-20 (token_send/token_receive) y NFT: se calculan desde
 *      `transfers[0].from/.to` (destinatario real), NO desde tx.from/tx.to
 *      (que son del contrato del token). Para el resto (bridge, swap, approve,
 *      contract, native send/receive): counterparty = tx.from / tx.to.
 *
 *  CAMBIOS v2.2 (trim de ceros): formatAmount trimea ceros sobrantes.
 *  CAMBIOS v2.1 (fix 422): eliminado ?t=Date.now().
 *  CAMBIOS v2 (Etapa 1): cruce tx+transfers, degraded, paginación cruzada.
 *
 *  SEGURIDAD:
 *    - NO exponemos `token.icon_url` de Blockscout (URL arbitraria).
 *    - Logos de comunidad SOLO desde useWalletStore.trackedTokens[].logoURI.
 * ============================================================================
 */

import { classifyTransaction } from './transactionClassifier.js';

const BLOCKSCOUT_API_URL = 'https://0x4e4542e3.explorer.aurora-cloud.dev/api/v2';

/* ---------------------------------------------------------------------------
 * Helpers
 * ------------------------------------------------------------------------ */

function buildUrl(path, params) {
  const url = new URL(`${BLOCKSCOUT_API_URL}${path}`);
  // NO añadimos `?t=Date.now()`. Blockscout v2 → HTTP 422 con params desconocidos.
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
 * ← NUEVO v2.3: formateo adaptativo con hasta 8 decimales significativos.
 *
 * Reglas:
 *   - Cero exacto → "0"
 *   - Ínfimo (<0.00000001): first 8 decimals all zeros → "<0.00000001"
 *   - Hasta 8 decimales significativos con trim de ceros finales
 *   - Si tras 8 hay más significativos → añade "…"
 *
 * Ejemplos:
 *   0.1                  → "0.1"
 *   1.0000               → "1"
 *   0.00005              → "0.00005"
 *   0.123456789012345678 → "0.12345678…"
 *   0.000000001          → "<0.00000001"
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

    // String con exactamente `dec` decimales (padded con ceros)
    const fracFull = remainder.toString().padStart(dec, '0');

    // Solo primeros 8 (o todos si dec < 8)
    const frac8 = fracFull.slice(0, 8);
    const fracTrimmed = frac8.replace(/0+$/, '');

    // ¿Existen decimales significativos más allá de los 8 primeros?
    const hasMore = fracFull.slice(8).replace(/0+$/, '').length > 0;

    // Ínfimo: whole=0 y primeros 8 decimals todos ceros
    if (whole === 0n && fracTrimmed === '') {
      if (remainder === 0n) return '0';
      return '<0.00000001';
    }

    const suffix = hasMore ? '…' : '';

    if (fracTrimmed === '') {
      // Monto entero (ej. "1" o "1…" si hay decimales ocultos)
      return whole.toString() + suffix;
    }
    return `${whole.toString()}.${fracTrimmed}${suffix}`;
  } catch {
    return '0';
  }
}

/**
 * ← CAMBIO v2.3: formatea wei delegando a formatAmount (18 dec).
 * Antes: fixed 4 dec vía formatEther + Number. Ahora: adaptativo con la
 * misma lógica y trim. Consistencia total entre nativo y ERC-20.
 */
function formatNativeEth(rawValue) {
  try {
    const bigVal = BigInt(rawValue);
    if (bigVal === 0n) return '0';
    return formatAmount(bigVal.toString(), 18);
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

  const cls = classifyTransaction(tx, userAddress, transfers);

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
      type: t.type || 'token_transfer',
    };
  });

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
      const tIn = transfersNorm.find((t) => t.direction === 'in');
      const tPrimary = tIn || transfersNorm[0];
      amount = tPrimary.amount;
      symbol = tPrimary.symbol;
      decimals = tPrimary.decimals;
      tokenAddress = tPrimary.tokenAddress;
    } else if (cls.type === 'bridge') {
      const tBurn =
        transfersNorm.find((t) => t.type === 'token_burning') ||
        transfersNorm.find((t) => t.direction === 'out') ||
        transfersNorm[0];
      amount = tBurn.amount;
      symbol = tBurn.symbol;
      decimals = tBurn.decimals;
      tokenAddress = tBurn.tokenAddress;
    } else {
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

  // ────────────────────────────────────────────────────────────────────────
  // ← NUEVO v2.3: counterparty real
  // ────────────────────────────────────────────────────────────────────────
  // Por defecto: counterparty = tx.from / tx.to. Esto es CORRECTO para:
  //   - Native P2P (send/receive): tx.to es el destinatario real.
  //   - Bridge: tx.to es el contrato del puente (se quema ahí).
  //   - Swap: tx.to es el contrato del DEX/pool.
  //   - Approve: tx.to es el contrato del token.
  //   - Contract: tx.to es el contrato.
  //
  // Pero para P2P ERC-20 (token_send/token_receive) y NFT:
  //   tx.from = contrato del token (NO el remitente real)
  //   tx.to   = contrato del token (NO el destinatario real)
  // Los reales están en transfers[0].from / transfers[0].to.
  let counterpartyFrom = fromHash;
  let counterpartyTo = toHash;

  if (
    (cls.type === 'token_send' ||
      cls.type === 'token_receive' ||
      cls.type === 'nft') &&
    transfersNorm.length > 0
  ) {
    const primaryTransfer =
      transfersNorm.find(
        (t) =>
          t.direction === 'out' ||
          t.direction === 'in' ||
          t.direction === 'self'
      ) || transfersNorm[0];
    if (primaryTransfer) {
      if (primaryTransfer.from) counterpartyFrom = primaryTransfer.from;
      if (primaryTransfer.to) counterpartyTo = primaryTransfer.to;
    }
  }

  const gasUsedStr = tx.gas_used ? BigInt(tx.gas_used).toString() : '0';
  const gasPriceStr = tx.gas_price ? BigInt(tx.gas_price).toString() : '0';

  const confirmations =
    tx.confirmations !== undefined && tx.confirmations !== null
      ? Number(tx.confirmations)
      : null;

  return {
    hash: tx.hash,
    timestamp: tx.timestamp,
    type: cls.type,
    category: cls.category,
    direction: cls.direction,
    status: tx.status === 'ok' ? 'ok' : 'error',
    from: fromHash,
    to: toHash,
    isSender,
    // ← NUEVO: counterparty real (destinatario/remitente según tipo)
    counterpartyFrom,
    counterpartyTo,
    amount,
    symbol,
    decimals,
    tokenAddress,
    transfers: transfersNorm,
    method: formatMethodName(tx.method),
    rawMethod: tx.method || null,
    blockNumber: tx.block_number ?? null,
    confirmations,
    gasUsed: gasUsedStr,
    gasPrice: gasPriceStr,
    nonce: tx.nonce ?? null,
    value: tx.value ? String(tx.value) : '0',
    _degraded: !!degraded,
  };
}

/* ---------------------------------------------------------------------------
 * API pública
 * ------------------------------------------------------------------------ */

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

    const txParams = nextParams?.tx || null;
    const transferParams = nextParams?.transfers || null;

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
      degradedReason =
        transfersRes.reason?.message || 'No se pudieron cargar los token-transfers';
    }

    const transfersByHash = new Map();
    transferPage.items.forEach((t) => {
      const h = (t.transaction_hash || '').toLowerCase();
      if (!h) return;
      if (!transfersByHash.has(h)) transfersByHash.set(h, []);
      transfersByHash.get(h).push(t);
    });

    const normalized = txPage.items.map((tx) => {
      const h = (tx.hash || '').toLowerCase();
      const txTransfers = transfersByHash.get(h) || [];
      return normalizeTx(tx, txTransfers, cleanAddress, degraded);
    });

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
