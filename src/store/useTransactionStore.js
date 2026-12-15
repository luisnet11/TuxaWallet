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
 *  CAMBIOS v2 (Etapa 1 — Activities rewrite):
 *    - La forma de cada tx cambió: añade `category`, `direction`, `transfers[]`,
 *      `tokenAddress`, `decimals`, `value`, `rawMethod`, `_degraded`.
 *    - Se hizo bump de versión (1 → 2) con `migrate` que descarta la caché
 *      anterior, evitando que convivan objetos viejos y nuevos (que
 *      romperían la UI nueva al hacer `tx.transfers.find(...)`).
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

        // Fusionar y eliminar duplicados por hash
        const combined = [...newTxs, ...currentTxs];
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
      // ← NUEVO: bump de versión por cambio de forma de las txs
      version: 2,
      migrate: (persistedState, version) => {
        // v<2 → caché con forma antigua (sin transfers[], sin category, etc.)
        // Se descarta: se re-poblará en el siguiente fetch al abrir Actividades.
        if (version < 2) {
          return { transactions: {} };
        }
        return persistedState;
      },
    }
  )
);
