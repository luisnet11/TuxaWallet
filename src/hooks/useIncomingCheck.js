import { useEffect } from 'react';
import { useWalletStore } from '../store/useWalletStore.js';
import { fetchTransactionHistory } from '../services/history.service.js';

/**
 * ============================================================================
 *  TUXAWALLET — useIncomingCheck (NUEVO)
 * ============================================================================
 *  Propósito: Detecta txs incoming no vistas para la cuenta activa y activa
 *             el flag `hasUnseenIncoming` (badge cyan en BottomNav Activities).
 *
 *  DÓNDE SE LLAMA: `Dashboard.jsx` → on mount (o cambio de cuenta)
 *
 *  LÓGICA:
 *    1. Fetch tx history de la cuenta activa.
 *    2. Para cada tx con direction='in':
 *       · Verificar que timestamp > lastActivitiesViewAtByAccount[addr]
 *         (el usuario no la ha "visto" aún)
 *       · Verificar que el token esté en trackedTokens (o sea nativo ETH)
 *         → FILTRO DE SEGURIDAD: excluye tokens scam / desconocidos
 *    3. Si encuentra alguna → markIncomingReceived() (hasUnseenIncoming = true)
 *       Si no encuentra → markIncomingSeen() (hasUnseenIncoming = false)
 *
 *  COMPORTAMIENTO EN ERRORES:
 *    · Si fetch falla (red, rate limit) → NO toca hasUnseenIncoming.
 *      El badge mantiene su último valor conocido (conservador).
 *
 *  RENDIMIENTO:
 *    · 1 fetch por Dashboard mount. Aceptable para MVP.
 *    · Si en el futuro se necesita polling continuo, se puede añadir
 *      un setInterval dentro del mismo effect.
 *
 *  MULTI-ACCOUNT:
 *    · Timestamps son per-account (lastActivitiesViewAtByAccount).
 *    · hasUnseenIncoming es global (refleja la cuenta activa actual).
 *    · Al cambiar cuenta → hook re-run (address en deps) → recompute.
 * ============================================================================
 */

export default function useIncomingCheck() {
  const address = useWalletStore((s) => s.activeAccount?.address);
  const trackedTokens = useWalletStore((s) => s.trackedTokens);
  const lastActivitiesViewAtByAccount = useWalletStore(
    (s) => s.lastActivitiesViewAtByAccount
  );

  useEffect(() => {
    if (!address) return;

    let cancelled = false;
    const addrLower = address.toLowerCase();
    const lastView = lastActivitiesViewAtByAccount[addrLower] || 0;
    const trackedSet = new Set(
      trackedTokens.map((t) => t.address.toLowerCase())
    );

    const check = async () => {
      try {
        const result = await fetchTransactionHistory(address);
        if (cancelled || result.error) return;

        const hasNew = (result.data || []).some((tx) => {
          // Solo incoming
          if (tx.direction !== 'in') return false;

          // Debe ser más reciente que la última vista
          const ts = new Date(tx.timestamp).getTime();
          if (ts <= lastView) return false;

          // Filtro de seguridad: solo trackedTokens + native ETH
          const tokenAddr = tx.tokenAddress?.toLowerCase();
          if (!tokenAddr) return true; // native ETH
          return trackedSet.has(tokenAddr);
        });

        if (cancelled) return;

        if (hasNew) {
          useWalletStore.getState().markIncomingReceived();
        } else {
          useWalletStore.getState().markIncomingSeen();
        }
      } catch (e) {
        // Silent fail - mantiene último estado conocido de hasUnseenIncoming
      }
    };

    check();

    return () => {
      cancelled = true;
    };
  }, [address, trackedTokens, lastActivitiesViewAtByAccount]);
}
