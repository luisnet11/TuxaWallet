import { useEffect } from 'react';
import { useWalletStore } from '../store/useWalletStore.js';
import { getTuxaPublicClient } from '../services/viemClient.js';

/**
 * ============================================================================
 *  TUXAWALLET — usePendingPolling (NUEVO)
 * ============================================================================
 *  Propósito: Polling GLOBAL de receipts para las `pendingTransactions` activas.
 *             Detecta confirmación y actualiza los stores en consecuencia.
 *
 *  DÓNDE SE LLAMA: `App.jsx` → `AppContent` → `usePendingPolling()`
 *                  (una sola vez, mientras `isUnlocked` sea true)
 *
 *  POR QUÉ GLOBAL Y NO EN PendingTransactions:
 *    · Antes: el polling vivía en el componente PendingTransactions (Dashboard).
 *      Al navegar a otra pantalla → Dashboard se desmonta → polling se detenía
 *      → las txs no se marcaban como confirmadas hasta volver a Dashboard.
 *    · Ahora: polling a nivel App → activo en TODAS las pantallas. Sin bug.
 *
 *  COMPORTAMIENTO:
 *    · Corre cada 4s mientras `isUnlocked === true`.
 *    · Tick inmediato al montar (por si hay pendings al iniciar sesión).
 *    · Al detectar receipt: removePendingTransaction + addRecentlyConfirmed.
 *    · Limpieza al bloquear wallet (`isUnlocked` false) → clearInterval.
 *    · No re-renderiza nada. Solo actualiza Zustand stores.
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

      // Leer estado fresco del store (no captura stale)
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
            });
          }
        } catch (e) {
          // TransactionReceiptNotFoundError → sigue pending, continuar
        }
      }
    };

    const interval = setInterval(tick, POLL_INTERVAL_MS);
    // Tick inmediato al montar
    tick();

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [isUnlocked]);
}
