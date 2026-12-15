/**
 * ============================================================================
 *  TUXAWALLET — Clasificador de Transacciones (v2 — Pipeline P2–P6)
 * ============================================================================
 *  Archivo:   src/services/transactionClassifier.js
 *  Propósito: Analizar una tx cruda de Blockscout + sus token-transfers
 *             asociados (ya cruzados por hash) y devolver una clasificación
 *             rica: type, category, direction.
 *
 *  ORDEN DEL PIPELINE:
 *    P2  Bridge      → method contiene bridge/withdrawtonear/deposit, O
 *                       algún transfer con type === 'token_burning'
 *    P3a Swap        → 2+ transfers con uno IN y uno OUT del usuario
 *    P3b Approve     → method contiene approve/allowance
 *    P4  Token P2P   → 1+ transfers (sin ser bridge/swap/approve)
 *    P5  Native P2P  → tx.value > 0n sin transfers
 *    P6  Contract    → tx.input !== '0x' sin regla aplicable
 *
 *  NOTA: P1 (DApps conocidas) se implementará en Etapa 2 cuando exista
 *        dapps-registry.json. Aquí dejamos el gancho documentado.
 *
 *  COMPATIBILIDAD:
 *    - El campo `type` mantiene los valores que los callers existentes ya
 *      esperan ('send', 'receive', 'token_send', 'token_receive', 'swap',
 *      'approve', 'bridge', 'nft', 'contract', 'unknown').
 *    - Se añaden `category` y `direction` para la UI nueva (píldora +
 *      burbuja del TxIcon).
 * ============================================================================
 */

/**
 * Clasifica una transacción.
 * @param {object} tx           - Tx cruda de /addresses/{a}/transactions
 * @param {string} userAddress  - Dirección del usuario (checksum o lowercase)
 * @param {Array}  transfersForTx - Token-transfers asociados a esta tx (ya cruzados)
 * @returns {{ type: string, category: string, direction: string }}
 */
export function classifyTransaction(tx, userAddress, transfersForTx = []) {
  if (!tx || !userAddress) {
    return { type: 'unknown', category: 'contract', direction: 'out' };
  }

  const user = userAddress.toLowerCase();
  const from = (tx.from?.hash || tx.from || '').toLowerCase();
  const to = (tx.to?.hash || tx.to || '').toLowerCase();
  const method = (tx.method || '').toLowerCase();
  const input = (tx.input || '').toLowerCase();
  const transfers = Array.isArray(transfersForTx) ? transfersForTx : [];

  // ────────────────────────────────────────────────────────────────────────
  // P2 — BRIDGE (Retiro/Depósito cross-chain a NEAR/Aurora)
  // ────────────────────────────────────────────────────────────────────────
  // Caso A: método explícito
  if (
    method.includes('withdrawtonear') ||
    method.includes('bridge') ||
    method.includes('deposit')
  ) {
    return {
      type: 'bridge',
      category: 'bridge',
      direction: from === user ? 'out' : 'in',
    };
  }
  // Caso B: transfer con type 'token_burning' (evidencia de puente)
  if (transfers.some((t) => (t.type || '').toLowerCase() === 'token_burning')) {
    return {
      type: 'bridge',
      category: 'bridge',
      direction: from === user ? 'out' : 'in',
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // P3a — SWAP (dos movimientos opuestos del usuario en la misma tx)
  // ────────────────────────────────────────────────────────────────────────
  if (transfers.length >= 2) {
    const hasIn = transfers.some(
      (t) => (t.to?.hash || t.to || '').toLowerCase() === user
    );
    const hasOut = transfers.some(
      (t) => (t.from?.hash || t.from || '').toLowerCase() === user
    );
    if (hasIn && hasOut) {
      return { type: 'swap', category: 'swap', direction: 'swap' };
    }
  }

  // ────────────────────────────────────────────────────────────────────────
  // P3b — APPROVE (autorización de gasto)
  // ────────────────────────────────────────────────────────────────────────
  if (method.includes('approve') || method.includes('allowance')) {
    return {
      type: 'approve',
      category: 'dapp',
      direction: 'out',
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // P4 — TOKEN P2P (hay token-transfers asociados)
  // ────────────────────────────────────────────────────────────────────────
  if (transfers.length > 0) {
    // Detectar NFT (ERC-721 / ERC-1155)
    const isNFT = transfers.some((t) => {
      const tt = (t.token_type || t.token?.type || '').toUpperCase();
      return tt === 'ERC-721' || tt === 'ERC-1155';
    });
    if (isNFT) {
      return {
        type: 'nft',
        category: 'p2p',
        direction: from === user ? 'out' : 'in',
      };
    }

    // P2P ERC-20: dirección según si el usuario es emisor o receptor
    const isIn = transfers.some(
      (t) => (t.to?.hash || t.to || '').toLowerCase() === user
    );
    const isOut = transfers.some(
      (t) => (t.from?.hash || t.from || '').toLowerCase() === user
    );

    // Auto-transferencia (from === to === user): usar tx.from para decidir
    if (isIn && isOut) {
      return { type: 'token_send', category: 'p2p', direction: 'self' };
    }
    if (isOut) {
      return { type: 'token_send', category: 'p2p', direction: 'out' };
    }
    if (isIn) {
      return { type: 'token_receive', category: 'p2p', direction: 'in' };
    }
  }

  // ────────────────────────────────────────────────────────────────────────
  // P5 — NATIVO P2P (tx.value > 0 sin transfers)
  // ────────────────────────────────────────────────────────────────────────
  let hasNativeValue = false;
  try {
    hasNativeValue = tx.value && BigInt(tx.value) > 0n;
  } catch {
    hasNativeValue = false;
  }

  if (hasNativeValue) {
    // Self-transfer nativo
    if (from === user && to === user) {
      return { type: 'send', category: 'p2p', direction: 'self' };
    }
    return {
      type: from === user ? 'send' : 'receive',
      category: 'p2p',
      direction: from === user ? 'out' : 'in',
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // P6 — FALLBACK (interacción con contrato sin regla aplicable)
  // ────────────────────────────────────────────────────────────────────────
  if (input && input !== '0x') {
    return { type: 'contract', category: 'contract', direction: 'out' };
  }

  // Sin transfers, sin value, sin input → desconocido (raro, pero defensivo)
  return {
    type: 'unknown',
    category: 'contract',
    direction: from === user ? 'out' : 'in',
  };
}

/**
 * TODO Fase 2:
 *  - P1: consultar `dappsRegistry.resolveDapp(tx.to)` y, si existe,
 *    mapear `tx.input.slice(0, 10)` (selector) para etiqueta de método
 *    y categoría 'dapp'. Devolver `category: 'dapp'` y un campo extra
 *    `dappName` que la UI use para la píldora.
 *  - El registry se servirá como `public/registry/dapps.json` vía jsDelivr.
 *    Este classifier llamará a `dappsRegistry.resolveDapp(address)` una
 *    vez exista ese servicio.
 */
