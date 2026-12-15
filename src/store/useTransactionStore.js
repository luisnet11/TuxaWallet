import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

/**
 * ============================================================================
 *  TUXAWALLET — Store de Transacciones (caché persistente)
 * ============================================================================
 *  Archivo:   src/store/useTransactionStore.js
 *  Propósito: Cachear en localStorage las txs normalizadas por dirección
 *             (últimas 100) para carga rápida y offline.
 *
 *  CAMBIOS v3 (fix merge + trim visible):
 *    - FIX CRÍTICO en `addTransactions`: el orden de fusión estaba
 *      invertido: `[...newTxs, ...currentTxs]`. Al construir el Map,
 *      los datos VIEJOS sobrescribían a los nuevos (misma key = hash).
 *      Resultado: aunque `history.service.js` devolviera "0.1 BLES",
 *      la caché seguía mostrando "0.1000 BLES" del fetch anterior.
 *      Ahora: `[...currentTxs, ...newTxs]` → el nuevo pisa al viejo. ✅
 *    - Version bump 2 → 3 con migrate que descarta caché antigua
 *      (para que este fix se aplique desde el primer fetch tras el deploy).
 *
 *  CAMBIOS v2 (Etapa 1 — Activities rewrite):
 *    - Forma de cada tx: añade category, direction, transfers[], tokenAddress,
 *      decimals, value, rawMethod, _degraded.
 *    - Version bump 1 → 2 + migrate que descartó caché pre-Etapa-1.
 *
 *  SEGURIDAD:
 *    - NO se persiste mnemonicSession ni llaves privadas.
 *    - Solo datos públicos de transacciones ya minadas.
 * ============================================================================
 */

export const useTransactionStore = create(
  persist(
    (set, get) => ({
      // Estructura: { "0xDireccion": [txNormalizada1, txNormalizada2, ...] }
      transactions: {},

      addTransactions: (address, newTxs) => {
        if (!address || !Array.isArray(newTxs)) return;
        const key = address.toLowerCase();
        const currentTxs = get().transactions[key] || [];

        // ← FIX CRÍTICO: orden INVERTIDO respecto a v2.
        //   - currentTxs PRIMERO (se itera primero → se setea primero)
        //   - newTxs AL FINAL (se itera después → sobrescribe en el Map)
        // Con `[...newTxs, ...currentTxs]` (bug) los viejos pisaban a los
        // nuevos porque Map.set(key, value) sobrescribe en cada iteración.
        const combined = [...currentTxs, ...newTxs];
        const uniqueMap = new Map();
        combined.forEach((tx) => {
          if (tx && tx.hash) uniqueMap.set(tx.hash, tx);
        });

        // Ordenar por fecha descendente y limitar a 100 para no saturar localStorage
        const sortedAndLimited = Array.from(uniqueMap.values())
          .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
          .slice(0, 100);

        set((state) => ({
          transactions: {
            ...state.transactions,
            [key]: sortedAndLimited,
          },
        }));
      },

      clearTransactions: (address) => {
        if (!address) return;
        const key = address.toLowerCase();
        set((state) => {
          const newTxs = { ...state.transactions };
          delete newTxs[key];
          return { transactions: newTxs };
        });
      },
    }),
    {
      name: 'tuxawallet-transactions-cache',
      storage: createJSONStorage(() => localStorage),
      // ← CAMBIO: bump 2 → 3 por el fix del merge.
      // El migrate descarta caché antigua para que el fix del trim se vea
      // desde el primer fetch tras el deploy (sin esperar a que se refresque
      // naturalmente con el botón "Actualizar").
      version: 3,
      migrate: (persistedState, version) => {
        if (version < 3) {
          return { transactions: {} };
        }
        return persistedState;
      },
    }
  )
);
