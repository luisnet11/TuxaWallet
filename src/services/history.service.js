/**
 * ============================================================================
 *  TUXAWALLET — Historial de Transacciones (v2.8 — pseudo-tx desde transfers v2)
 * ============================================================================
 *  Archivo:   src/services/history.service.js
 *
 *  CAMBIOS v2.8 (fix definitivo incoming ERC-20):
 *    - ELIMINADO: endpoint legacy tokentx (devuelve 503 en Tuxachain).
 *    - NUEVO: construye pseudo-txs directamente desde `/api/v2/addresses/{addr}/
 *      token-transfers`, para los hashes que NO aparecen en `/transactions`.
 *    - Lógica: transfers huérfanos (hash no en /transactions) → agrupados por
 *      hash → pseudo-tx con el shape normalizado.
 *    - Solo initial load: no recrea pseudo-txs en load more (evita overwrite).
 *
 *  POR QUÉ ESTO FUNCIONA:
 *    Blockscout v2 `/transactions` NO incluye token_transfers (diseño
 *    intencional). Para incoming ERC-20, tu dirección NO es from/to de la tx
 *    (es to del transfer). Pero SÍ aparece en `/token-transfers`. Construimos
 *    la pseudo-tx desde ahí.
 *
 *  TRADE-OFF:
 *    - Pseudo-tx no tiene gasUsed/gasPrice/nonce (no vienen en el transfer).
 *      Se muestran "—" en el modal. Aceptable.
 *    - Status se asume 'ok' (si el transfer está on-chain, la tx fue exitosa).
 * ============================================================================
 */

import { classifyTransaction } from './transactionClassifier.js';
import { hydrateDappRegistry } from './dappRegistry.service.js';

const BLOCKSCOUT_API_URL = 'https://0x4e4542e3.explorer.aurora-cloud.dev/api/v2';

function buildUrl(path, params) {
  const url = new URL(`${BLOCKSCOUT_API_URL}${path}`);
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
    const frac8 = fracFull.slice(0, 8);
    const fracTrimmed = frac8.replace(/0+$/, '');
    const hasMore = fracFull.slice(8).replace(/0+$/, '').length > 0;

    if (whole === 0n && fracTrimmed === '') {
      if (remainder === 0n) return '0';
      return '<0.00000001';
    }

    const suffix = hasMore ? '…' : '';

    if (fracTrimmed === '') {
      return whole.toString() + suffix;
    }
    return `${whole.toString()}.${fracTrimmed}${suffix}`;
  } catch {
    return '0';
  }
}

function formatNativeEth(rawValue) {
  try {
    const bigVal = BigInt(rawValue);
    if (bigVal === 0n) return '0';
    return formatAmount(bigVal.toString(), 18);
  } catch {
    return '0';
  }
}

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

/**
 * Construye pseudo-tx desde transfers huérfanos (v2 shape).
 * Todos los transfers comparten el mismo hash.
 */
function buildPseudoTxFromTransfers(transfers, userAddress) {
  if (!Array.isArray(transfers) || transfers.length === 0) return null;

  const user = userAddress.toLowerCase();
  const first = transfers[0];

  // Timestamp (ISO en v2)
  const timestamp = first.timestamp;
  if (!timestamp) return null;

  // Normalizar transfers (mismo shape que normalizeTx)
  const transfersNorm = transfers.map((t) => {
    const from = (t.from?.hash || t.from || '').toLowerCase();
    const to = (t.to?.hash || t.to || '').toLowerCase();
    let direction = 'other';
    if (from === user && to === user) direction = 'self';
    else if (from === user) direction = 'out';
    else if (to === user) direction = 'in';

    const decimals = Number(t.token?.decimals ?? t.total?.decimals ?? 18);
    const rawValue = t.total?.value ?? t.value ?? '0';
    return {
      from,
      to,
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

  // Determinar type/direction
  const hasIn = transfersNorm.some((t) => t.direction === 'in');
  const hasOut = transfersNorm.some((t) => t.direction === 'out');
  const hasSelf = transfersNorm.some((t) => t.direction === 'self');

  let type, direction, category;
  if (hasIn && hasOut) {
    type = 'swap';
    direction = 'swap';
    category = 'swap';
  } else if (hasSelf) {
    type = 'token_send';
    direction = 'self';
    category = 'p2p';
  } else if (hasIn) {
    type = 'token_receive';
    direction = 'in';
    category = 'p2p';
  } else if (hasOut) {
    type = 'token_send';
    direction = 'out';
    category = 'p2p';
  } else {
    return null;
  }

  // Primary transfer
  const primary = transfersNorm.find((t) => t.direction === 'in') || transfersNorm[0];

  // Counterparty real (transfer.from/to, no tx.from/to)
  const counterpartyFrom = primary.from;
  const counterpartyTo = primary.to;

  // tx.from/to del pseudo-tx
  const txFrom = counterpartyFrom;
  const txTo = primary.tokenAddress;
  const isSender = direction === 'out';

  return {
    hash: first.transaction_hash || first.hash,
    timestamp,
    type,
    category,
    direction,
    status: 'ok', // Asumimos éxito si el transfer está on-chain
    from: txFrom,
    to: txTo,
    isSender,
    counterpartyFrom,
    counterpartyTo,
    amount: primary.amount,
    symbol: primary.symbol,
    decimals: primary.decimals,
    tokenAddress: primary.tokenAddress,
    transfers: transfersNorm,
    method: 'Transfer',
    rawMethod: 'transfer',
    blockNumber: first.block_number ?? null,
    confirmations: null,
    gasUsed: '0',
    gasPrice: '0',
    nonce: null,
    value: '0',
    _degraded: false,
    // DApp fields vacíos (se clasifican después si aplica)
    dappName: null,
    dappLogoURI: null,
    dappCategory: null,
    dappKind: null,
    dappAction: null,
  };
}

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
    dappName: cls.dappName || null,
    dappLogoURI: cls.dappLogoURI || null,
    dappCategory: cls.dappCategory || null,
    dappKind: cls.dappKind || null,
    dappAction: cls.dappAction || null,
  };
}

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
    await hydrateDappRegistry();

    const cleanAddress = address.trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(cleanAddress)) {
      throw new Error('Dirección EVM inválida');
    }

    const isInitialLoad = !nextParams;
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
        transfersRes.reason?.message ||
        'No se pudieron cargar los token-transfers';
    }

    // Agrupar transfers por hash
    const transfersByHash = new Map();
    transferPage.items.forEach((t) => {
      const h = (t.transaction_hash || '').toLowerCase();
      if (!h) return;
      if (!transfersByHash.has(h)) transfersByHash.set(h, []);
      transfersByHash.get(h).push(t);
    });

    // Normalizar txs de /transactions
    const normalized = txPage.items.map((tx) => {
      const h = (tx.hash || '').toLowerCase();
      const txTransfers = transfersByHash.get(h) || [];
      return normalizeTx(tx, txTransfers, cleanAddress, degraded);
    });

    // ← NUEVO: construir pseudo-txs para hashes huérfanos (solo initial load)
    const pseudoTxs = [];
    if (isInitialLoad) {
      const existingHashes = new Set(
        normalized.map((tx) => (tx.hash || '').toLowerCase())
      );

      transfersByHash.forEach((transfers, hash) => {
        if (existingHashes.has(hash)) return;

        // Filtrar transfers donde el user participa
        const u = cleanAddress.toLowerCase();
        const userTransfers = transfers.filter((t) => {
          const from = (t.from?.hash || t.from || '').toLowerCase();
          const to = (t.to?.hash || t.to || '').toLowerCase();
          return from === u || to === u;
        });
        if (userTransfers.length === 0) return;

        const pseudo = buildPseudoTxFromTransfers(userTransfers, cleanAddress);
        if (pseudo) pseudoTxs.push(pseudo);
      });
    }

    // Merge + sort por timestamp desc
    const allNormalized = [...normalized, ...pseudoTxs];
    allNormalized.sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    const nextPage =
      txPage.nextPage || transferPage.nextPage
        ? {
            tx: txPage.nextPage || null,
            transfers: transferPage.nextPage || null,
          }
        : null;

    return {
      data: allNormalized,
      nextPage,
      error: null,
      degraded,
      degradedReason,
    };
  } catch (error) {
    console.error(
      '[TuxaWallet] History error:',
      error?.message || 'unknown error'
    );
    return {
      data: [],
      nextPage: null,
      error: error?.message || 'No se pudo consultar el historial',
      degraded: false,
      degradedReason: null,
    };
  }
}
