import { useEffect } from 'react';
import { useWalletStore } from '../store/useWalletStore.js';
import { getTuxaPublicClient } from '../services/viemClient.js';

/**
 * ============================================================================
 *  TUXAWALLET — usePendingPolling (v2 — pasa accountAddress al confirmar)
 * ============================================================================
 *  CAMBIOS v2:
 *    - FIX CRÍTICO: al confirmar, ahora pasa `accountAddress: tx.accountAddress`
 *      al `addRecentlyConfirmed`. Motivo: sin esto, la confirmación se
 *      atribuía al `activeAccount` DEL MOMENTO DE CONFIRMAR (podía ser otra
 *      cuenta si el user cambió), generando badge verde en cuenta incorrecta.
 *    - Fallback: si tx.accountAddress es null (pending viejo), addRecentlyConfirmed
 *      hará fallback a activeAccount (comportamiento previo).
 * ============================================================================
 */

const POLL_INTERVAL_MS = 4000;

export default function usePendingPolling() {
  const isUnlocked = useWalletStore((s) => s.isUnlocked);

  useEffect(() => {
    if (!isUnlocked) return;

    const client = getTuxaPublicClient();
    let cancelled = false;

    const tick = async () => {
      if (cancelled) return;

      const pending = useWalletStore.getState().pendingTransactions || [];
      if (pending.length === 0) return;

      for (const tx of pending) {
        try {
          const receipt = await client.getTransactionReceipt({ hash: tx.hash });
          if (receipt) {
            useWalletStore.getState().removePendingTransaction(tx.hash);
            useWalletStore.getState().addRecentlyConfirmed({
              hash: tx.hash,
              status: receipt.status === 'success' ? 'success' : 'error',
              symbol: tx.symbol,
              amount: tx.amount,
              tokenAddress: tx.tokenAddress || null,
              isComplex: tx.isComplex || false,
              // ← NUEVO v2: atribuir a la cuenta que originó el envío
              // (no a la activeAccount del momento de confirmar)
              accountAddress: tx.accountAddress || null,
            });
          }
        } catch (e) {
          // TransactionReceiptNotFoundError → sigue pending, continuar
        }
      }
    };

    const interval = setInterval(tick, POLL_INTERVAL_MS);
    tick();

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [isUnlocked]);
}
