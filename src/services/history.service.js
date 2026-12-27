/**
 * ============================================================================
 *  TUXAWALLET — Historial de Transacciones (v2.7 — legacy tokentx fix)
 * ============================================================================
 *  Archivo:   src/services/history.service.js
 *
 *  CAMBIOS v2.7 (fix incoming ERC-20):
 *    - NUEVO: endpoint legacy `/api?module=account&action=tokentx` que devuelve
 *      TODAS las transferencias ERC-20 (enviadas y recibidas) como pseudo-txs.
 *      Motivo: Blockscout v2 `/transactions` NO incluye txs donde el user
 *      solo aparece en `token-transfers.to` (caso incoming ERC-20). Solo
 *      aparecen outgoing (from=user) o native incoming (to=user).
 *    - Nuevo `buildPseudoTxFromLegacy`: construye pseudo-tx con la forma del
 *      objeto normalizado a partir de entries legacy (mismo hash, filter
 *      user-involving).
 *    - Merge en fetchTransactionHistory: si hash está en /transactions →
 *      skip pseudo (ya está). Si hash solo está en legacy → crear pseudo-tx.
 *    - SOLO initial load: legacy se fetch solo cuando nextParams=null.
 *      Motivo: load more no debe recrear pseudo-txs para hashes ya en store
 *      (evitar overwrite).
 *    - Legacy con paginación propia → NO se pagina. Solo primera página (~100
 *      entries más recientes). Incoming antiguos (>100 entradas) no aparecen.
 *      Trade-off aceptado para MVP.
 *
 *  CAMBIOS v2.6: await hydrateDappRegistry antes de clasificar.
 *  CAMBIOS v2.5: campos dapp* en normalizado.
 *  CAMBIOS v2.4: console.error sanitizado.
 *  CAMBIOS v2.3: decimales adaptativos + counterparty real.
 *  CAMBIOS v2.1: fix 422 (sin ?t=Date.now()).
 *  CAMBIOS v2: cruce tx+transfers, degraded, paginación cruzada.
 * ============================================================================
 */

import { classifyTransaction } from './transactionClassifier.js';
import { hydrateDappRegistry } from './dappRegistry.service.js';

const BLOCKSCOUT_API_URL = 'https://0x4e4542e3.explorer.aurora-cloud.dev/api/v2';
const BLOCKSCOUT_API_V1 = 'https://0x4e4542e3.explorer.aurora-cloud.dev/api';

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
 * ← NUEVO v2.7: fetch legacy tokentx (estilo Etherscan).
 * Devuelve TODAS las transferencias ERC-20 involving la address
 * (tanto enviadas como recibidas).
 *
 * Defensivo: si el endpoint no responde o devuelve formato raro → retorna [].
 */
async function fetchLegacyTokenTransfers(address) {
  try {
    const url = `${BLOCKSCOUT_API_V1}?module=account&action=tokentx&address=${address}&page=1&offset=100&sort=desc`;
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      console.warn('[TuxaWallet] Legacy tokentx HTTP error:', res.status);
      return [];
    }
    const data = await res.json();

    // Etherscan standard: { status: '1'|'0', message: 'OK'|'NOTOK', result: [...] }
    if (data?.status !== '1' || !Array.isArray(data?.result)) {
      // Endpoint existe pero sin datos o no soportado
      return [];
    }
    return data.result;
  } catch (err) {
    console.warn('[TuxaWallet] Legacy tokentx fetch failed:', err?.message || err);
    return [];
  }
}

/**
 * ← NUEVO v2.7: construye pseudo-tx a partir de entries legacy.
 * Todas las entries comparten el mismo hash (multi-transfer mismo tx).
 * Filtrado previo: solo entries donde from o to === user.
 */
function buildPseudoTxFromLegacy(entries, userAddress) {
  if (!Array.isArray(entries) || entries.length === 0) return null;

  const user = userAddress.toLowerCase();
  const first = entries[0];

  // Timestamp validation (legacy usa Unix seconds)
  const tsSec = Number(first.timeStamp ?? 0);
  if (!tsSec || tsSec <= 0) return null;
  const timestampIso = new Date(tsSec * 1000).toISOString();

  // Normalizar transfers (mismo shape que normalizeTx)
  const transfers = entries.map((e) => {
    const from = (e.from || '').toLowerCase();
    const to = (e.to || '').toLowerCase();
    let direction = 'other';
    if (from === user && to === user) direction = 'self';
    else if (from === user) direction = 'out';
    else if (to === user) direction = 'in';

    const decimals = Number(e.tokenDecimal ?? 18);
    return {
      from,
      to,
      amount: formatAmount(e.value ?? '0', decimals),
      rawAmount: String(e.value ?? '0'),
      symbol: e.tokenSymbol || 'TOKEN',
      name: e.tokenName || 'Unknown',
      decimals,
      tokenAddress: (e.contractAddress || '').toLowerCase(),
      tokenType: 'ERC-20',
      direction,
      type: 'token_transfer',
    };
  });

  // Determinar type/direction del pseudo-tx según transfers
  const hasIn = transfers.some((t) => t.direction === 'in');
  const hasOut = transfers.some((t) => t.direction === 'out');
  const hasSelf = transfers.some((t) => t.direction === 'self');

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

  // Primary transfer (para amount/symbol/decimals/tokenAddress)
  const primary =
    transfers.find((t) => t.direction === 'in') || transfers[0];

  // Counterparty: real sender/receiver (transfer.from/to, NO tx.from/to)
  const counterpartyFrom = primary.from;
  const counterpartyTo = primary.to;

  // tx.from y tx.to del pseudo-tx:
  // - from = transfer.from (sender real; para incoming es el counterparty)
  // - to = token contract (como una tx ERC-20 real)
  const txFrom = counterpartyFrom;
  const txTo = primary.tokenAddress;

  const isSender = direction === 'out';

  // Status: intentar leer txreceipt_status si existe (algunos explorers v1 lo incluyen)
  const receiptStatus = first.txreceipt_status;
  const status =
    receiptStatus === undefined || receiptStatus === '1' ? 'ok' : 'error';

  return {
    hash: first.hash,
    timestamp: timestampIso,
    type,
    category,
    direction,
    status,
    from: txFrom,
    to: txTo,
    isSender,
    counterpartyFrom,
    counterpartyTo,
    amount: primary.amount,
    symbol: primary.symbol,
    decimals: primary.decimals,
    tokenAddress: primary.tokenAddress,
    transfers,
    method: 'Transfer',
    rawMethod: 'transfer',
    blockNumber: first.blockNumber ? Number(first.blockNumber) : null,
    confirmations: first.confirmations ? Number(first.confirmations) : null,
    gasUsed: first.gasUsed ? String(first.gasUsed) : '0',
    gasPrice: first.gasPrice ? String(first.gasPrice) : '0',
    nonce: first.nonce ? Number(first.nonce) : null,
    value: '0',
    _degraded: false,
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
    // Esperar a que el DApp registry hidrate antes de clasificar
    await hydrateDappRegistry();

    const cleanAddress = address.trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(cleanAddress)) {
      throw new Error('Dirección EVM inválida');
    }

    // ← NUEVO v2.7: legacy tokentx SOLO en initial load
    // Motivo: en load more, recrear pseudo-txs para hashes ya en store →
    // overwrite del real tx por pseudo (peor dato). Legacy es solo primera
    // página (~100 entries recientes) → cubre incoming recientes.
    const isInitialLoad = !nextParams;

    const txParams = nextParams?.tx || null;
    const transferParams = nextParams?.transfers || null;

    const [txRes, transfersRes, legacyRes] = await Promise.allSettled([
      fetchTransactions(cleanAddress, txParams),
      fetchTokenTransfers(cleanAddress, transferParams),
      isInitialLoad
        ? fetchLegacyTokenTransfers(cleanAddress)
        : Promise.resolve([]),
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

    // ← NUEVO v2.7: merge pseudo-txs desde legacy (solo initial load)
    const legacyPseudoTxs = [];
    const legacyItems =
      legacyRes.status === 'fulfilled' ? legacyRes.value : [];

    if (isInitialLoad && legacyItems.length > 0) {
      const existingHashes = new Set(
        normalized.map((tx) => (tx.hash || '').toLowerCase())
      );

      // Agrupar entries legacy por hash (multi-transfer mismo tx)
      const legacyByHash = new Map();
      legacyItems.forEach((entry) => {
        const h = (entry.hash || '').toLowerCase();
        if (!h) return;
        if (!legacyByHash.has(h)) legacyByHash.set(h, []);
        legacyByHash.get(h).push(entry);
      });

      const u = cleanAddress.toLowerCase();
      legacyByHash.forEach((entries, hash) => {
        // Skip si ya existe en /transactions (normalizeTx lo maneja)
        if (existingHashes.has(hash)) return;

        // Filter entries user-involving (defensive: legacy puede devolver
        // entries donde user no aparece si hay spam)
        const userEntries = entries.filter((e) => {
          const from = (e.from || '').toLowerCase();
          const to = (e.to || '').toLowerCase();
          return from === u || to === u;
        });
        if (userEntries.length === 0) return;

        const pseudo = buildPseudoTxFromLegacy(userEntries, cleanAddress);
        if (pseudo) legacyPseudoTxs.push(pseudo);
      });
    }

    // Merge + sort por timestamp desc (más reciente primero)
    const allNormalized = [...normalized, ...legacyPseudoTxs];
    allNormalized.sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    // nextPage: solo de txPage/transferPage (legacy no se pagina)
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
