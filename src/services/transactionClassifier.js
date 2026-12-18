/**
 * ============================================================================
 *  TUXAWALLET — Clasificador de Transacciones (v3 — Pipeline P1-P6)
 * ============================================================================
 *  Archivo:   src/services/transactionClassifier.js
 *
 *  CAMBIOS v3 (Etapa 2 — DApps Registry):
 *    - NUEVO P1: consulta `dappRegistry.service.resolveDapp(tx.to)` al inicio.
 *      Si es DApp conocida → extrae selector (input.slice(0,10)) y mapea
 *      kind/label del registry. Enriquece el retorno con campos dapp*.
 *    - Los campos `dapp*` son null cuando NO es DApp (compat total con UI).
 *    - P2-P6 sin cambios.
 *
 *  ORDEN DEL PIPELINE:
 *    P1  DApp conocida  → registry lookup por tx.to + selector input
 *    P2  Bridge         → method/type indica bridge
 *    P3a Swap           → 2+ transfers in+out del user
 *    P3b Approve        → method approve/allowance
 *    P4  Token P2P      → 1+ transfers
 *    P5  Native P2P     → tx.value > 0
 *    P6  Contract       → fallback
 *
 *  RETORNO:
 *    {
 *      type, category, direction,        // ← existentes
 *      dappName, dappLogoURI, dappCategory, dappKind, dappAction  // ← nuevos
 *    }
 * ============================================================================
 */

import { resolveDapp } from './dappRegistry.service.js';
import { DEFAULT_DAPP_KIND } from '../config/dappKinds.config.js';

/** Campos DApp "vacíos" para casos sin DApp. Compartido por spread (inmutable). */
const NO_DAPP = {
  dappName: null,
  dappLogoURI: null,
  dappCategory: null,
  dappKind: null,
  dappAction: null,
};

export function classifyTransaction(tx, userAddress, transfersForTx = []) {
  if (!tx || !userAddress) {
    return { ...NO_DAPP, type: 'unknown', category: 'contract', direction: 'out' };
  }

  const user = userAddress.toLowerCase();
  const from = (tx.from?.hash || tx.from || '').toLowerCase();
  const to = (tx.to?.hash || tx.to || '').toLowerCase();
  const method = (tx.method || '').toLowerCase();
  const input = (tx.input || '').toLowerCase();
  const transfers = Array.isArray(transfersForTx) ? transfersForTx : [];

  // ────────────────────────────────────────────────────────────────────────
  // P1 — DAPP CONOCIDA (Etapa 2 — Nuevo)
  // ────────────────────────────────────────────────────────────────────────
  const dapp = resolveDapp(to);
  if (dapp) {
    // Extraer selector (primeros 4 bytes del input)
    const selector = input.length >= 10 ? input.slice(0, 10) : null;
    const methodEntry = selector && dapp.methods?.[selector] ? dapp.methods[selector] : null;

    const dappKind = methodEntry?.kind || DEFAULT_DAPP_KIND;
    const dappAction = methodEntry?.label || 'Interacción';

    // Determinar type/category según kind
    let type = 'contract';
    let category = 'dapp';
    if (dappKind === 'swap') {
      type = 'swap';
      category = 'swap';
    } else if (dappKind === 'approve') {
      type = 'approve';
      category = 'dapp';
    } else if (dappKind === 'bridge') {
      type = 'bridge';
      category = 'bridge';
    }

    // Determinar direction según transfers (IN/OUT/SWAP/OUT)
    let direction = 'out';
    if (transfers.length > 0) {
      const hasIn = transfers.some((t) => (t.to?.hash || t.to || '').toLowerCase() === user);
      const hasOut = transfers.some((t) => (t.from?.hash || t.from || '').toLowerCase() === user);
      if (hasIn && hasOut) direction = 'swap';
      else if (hasIn) direction = 'in';
      else if (hasOut) direction = 'out';
    }

    return {
      type,
      category,
      direction,
      dappName: dapp.name,
      dappLogoURI: dapp.logoURI || null,
      dappCategory: dapp.category || null,
      dappKind,
      dappAction,
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // P2 — BRIDGE
  // ────────────────────────────────────────────────────────────────────────
  if (
    method.includes('withdrawtonear') ||
    method.includes('bridge') ||
    method.includes('deposit')
  ) {
    return { ...NO_DAPP, type: 'bridge', category: 'bridge', direction: from === user ? 'out' : 'in' };
  }
  if (transfers.some((t) => (t.type || '').toLowerCase() === 'token_burning')) {
    return { ...NO_DAPP, type: 'bridge', category: 'bridge', direction: from === user ? 'out' : 'in' };
  }

  // ────────────────────────────────────────────────────────────────────────
  // P3a — SWAP
  // ────────────────────────────────────────────────────────────────────────
  if (transfers.length >= 2) {
    const hasIn = transfers.some((t) => (t.to?.hash || t.to || '').toLowerCase() === user);
    const hasOut = transfers.some((t) => (t.from?.hash || t.from || '').toLowerCase() === user);
    if (hasIn && hasOut) {
      return { ...NO_DAPP, type: 'swap', category: 'swap', direction: 'swap' };
    }
  }

  // ────────────────────────────────────────────────────────────────────────
  // P3b — APPROVE
  // ────────────────────────────────────────────────────────────────────────
  if (method.includes('approve') || method.includes('allowance')) {
    return { ...NO_DAPP, type: 'approve', category: 'dapp', direction: 'out' };
  }

  // ────────────────────────────────────────────────────────────────────────
  // P4 — TOKEN P2P
  // ────────────────────────────────────────────────────────────────────────
  if (transfers.length > 0) {
    const isNFT = transfers.some((t) => {
      const tt = (t.token_type || t.token?.type || '').toUpperCase();
      return tt === 'ERC-721' || tt === 'ERC-1155';
    });
    if (isNFT) {
      return { ...NO_DAPP, type: 'nft', category: 'p2p', direction: from === user ? 'out' : 'in' };
    }

    const isIn = transfers.some((t) => (t.to?.hash || t.to || '').toLowerCase() === user);
    const isOut = transfers.some((t) => (t.from?.hash || t.from || '').toLowerCase() === user);

    if (isIn && isOut) return { ...NO_DAPP, type: 'token_send', category: 'p2p', direction: 'self' };
    if (isOut) return { ...NO_DAPP, type: 'token_send', category: 'p2p', direction: 'out' };
    if (isIn) return { ...NO_DAPP, type: 'token_receive', category: 'p2p', direction: 'in' };
  }

  // ────────────────────────────────────────────────────────────────────────
  // P5 — NATIVO P2P
  // ────────────────────────────────────────────────────────────────────────
  let hasNativeValue = false;
  try {
    hasNativeValue = tx.value && BigInt(tx.value) > 0n;
  } catch {
    hasNativeValue = false;
  }

  if (hasNativeValue) {
    if (from === user && to === user) {
      return { ...NO_DAPP, type: 'send', category: 'p2p', direction: 'self' };
    }
    return { ...NO_DAPP, type: from === user ? 'send' : 'receive', category: 'p2p', direction: from === user ? 'out' : 'in' };
  }

  // ────────────────────────────────────────────────────────────────────────
  // P6 — FALLBACK
  // ────────────────────────────────────────────────────────────────────────
  if (input && input !== '0x') {
    return { ...NO_DAPP, type: 'contract', category: 'contract', direction: 'out' };
  }

  return { ...NO_DAPP, type: 'unknown', category: 'contract', direction: from === user ? 'out' : 'in' };
}
