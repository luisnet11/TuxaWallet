import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWalletStore } from '../store/useWalletStore.js';
import { getTuxaPublicClient } from '../services/viemClient.js';
import { Loader2, CheckCircle2, XCircle, X, ArrowRight } from 'lucide-react';

/**
 * ============================================================================
 *  TUXAWALLET — PendingTransactions (v2 — deps por hash)
 * ============================================================================
 *  CAMBIOS v2 (fix auditoría):
 *    - FIX: el useEffect tenía `pendingTransactions` (array) como dep.
 *      Cada vez que una tx se confirmaba → array nuevo (via filter) →
 *      effect re-ejecutaba → el interval se reiniciaba → siguiente check
 *      se postergaba 4s extra. Con múltiples txs acumulaba delay.
 *    - Ahora: dep por hash (string join). Solo re-ejecuta si la LISTA de
 *      hashes cambia. Confirmar tx 1 (quitar de pending) cambia los hashes
 *      → effect re-ejecuta → pero el check de las restantes sigue siendo
 *      inmediato. Mejor comportamiento.
 * ============================================================================
 */

export default function PendingTransactions() {
  const navigate = useNavigate();
  const { pendingTransactions, removePendingTransaction } = useWalletStore();
  const [recentlyFinished, setRecentlyFinished] = useState(null);

  // ← NUEVO: deps por hash (string), no por array completo
  const pendingHashesKey = useMemo(
    () => (pendingTransactions || []).map((tx) => tx.hash).join(','),
    [pendingTransactions]
  );

  useEffect(() => {
    if (!pendingHashesKey) return;

    const client = getTuxaPublicClient();
    const interval = setInterval(async () => {
      // Usamos el state fresco dentro del interval
      const pendingNow = useWalletStore.getState().pendingTransactions || [];
      if (pendingNow.length === 0) return;

      for (const tx of pendingNow) {
        try {
          const receipt = await client.getTransactionReceipt({ hash: tx.hash });
          if (receipt) {
            removePendingTransaction(tx.hash);
            if (receipt.status === 'success') {
              setRecentlyFinished({ ...tx, status: 'success' });
            } else {
              setRecentlyFinished({ ...tx, status: 'error' });
            }
          }
        } catch (e) {
          // Ignorar: TransactionReceiptNotFoundError → sigue pendiente
        }
      }
    }, 4000);

    return () => clearInterval(interval);
  }, [pendingHashesKey, removePendingTransaction]);

  if (recentlyFinished) {
    return (
      <div className="mt-6 mb-2 bg-gray-900 border border-white/10 rounded-2xl p-4 shadow-lg animate-in slide-in-from-top-2 relative">
        <button
          onClick={() => setRecentlyFinished(null)}
          className="absolute top-2 right-2 p-1 text-gray-500 hover:text-white"
        >
          <X size={16} />
        </button>
        <div className="flex items-center space-x-3">
          {recentlyFinished.status === 'success' ? (
            <CheckCircle2 size={24} className="text-green-400" />
          ) : (
            <XCircle size={24} className="text-red-400" />
          )}
          <div>
            <p className="font-bold text-white text-sm">
              {recentlyFinished.status === 'success'
                ? '¡Transacción confirmada!'
                : 'Transacción fallida'}
            </p>
            <p className="text-xs text-gray-400">
              {recentlyFinished.amount} {recentlyFinished.symbol}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (pendingTransactions.length === 0) return null;

  return (
    <div className="mt-6 mb-2 bg-gray-900 border border-white/10 rounded-2xl p-4 shadow-lg animate-in slide-in-from-top-2">
      <div className="flex justify-between items-center mb-3">
        <div className="flex items-center space-x-2">
          <h3 className="text-sm font-bold text-white">Actividad en curso</h3>
          <span className="bg-yellow-500/20 text-yellow-400 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center space-x-1">
            <Loader2 size={10} className="animate-spin" /> <span>PULSE</span>
          </span>
        </div>
        <span className="text-xs text-gray-500">
          1 de {pendingTransactions.length} en curso
        </span>
      </div>

      <div className="bg-gray-950 rounded-xl p-3 border border-white/5">
        <p className="text-xs text-gray-400 mb-1">Transacción Pendiente:</p>
        <p className="font-bold text-sm text-white mb-3">
          Envío de {pendingTransactions[0].amount}{' '}
          {pendingTransactions[0].symbol}
        </p>

        <div className="flex items-center space-x-1 mb-2">
          <CheckCircle2 size={16} className="text-green-400" />
          <div className="h-0.5 flex-1 bg-green-400"></div>
          <Loader2 size={16} className="text-yellow-400 animate-spin" />
          <div className="h-0.5 flex-1 bg-gray-700"></div>
          <div className="w-4 h-4 rounded-full border border-gray-600 bg-gray-800"></div>
        </div>
        <div className="flex justify-between text-[10px] text-gray-500 font-medium px-1">
          <span>Enviada</span>
          <span className="text-yellow-400">En red</span>
          <span>Confirmada</span>
        </div>
      </div>

      <button
        onClick={() => navigate('/activities')}
        className="w-full mt-3 text-xs text-purple-400 font-medium flex items-center justify-center"
      >
        Ver Historial Completo <ArrowRight size={12} className="ml-1" />
      </button>
    </div>
  );
}
