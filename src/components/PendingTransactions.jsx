import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWalletStore } from '../store/useWalletStore.js';
import { getTuxaPublicClient } from '../services/viemClient.js';
import {
  CheckCircle2,
  XCircle,
  X,
  ArrowRight,
  Loader2,
  Clock,
} from 'lucide-react';
import TxIcon from './TxIcon.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — PendingTransactions (v3 — arquitectura nueva)
 * ============================================================================
 *  CAMBIOS v3 (fire-and-forget + arquitectura consistente con Activities):
 *    - POLLING de TODAS las pending (simples + complejas) cada 4s para
 *      detectar receipt.
 *    - Al confirmar: removePendingTransaction + addRecentlyConfirmed
 *      (triggera badge verde en BottomNav) + setRecentlyFinished (banner local).
 *    - FILTRO de render: complejas SIEMPRE visibles; simples solo si age >5s.
 *      Motivo: sends simples confirman en 1-2s en Tuxachain (no mostrar widget
 *      para algo que desaparece en seguida → ruido visual / layout shift).
 *    - TICK cada 4s para re-evaluar el filtro age-based sin depender de si el
 *      polling encontró receipt o no.
 *    - UI renovada con TxIcon + bubble + logo custom de trackedTokens
 *      (consistente con Activities).
 *    - Banner "recently finished" auto-dismiss tras 8s.
 *    - Banner + pending card pueden coexistir simultáneamente (si tx1 confirma
 *      mientras tx2 sigue pendiente).
 *
 *  ARQUITECTURA:
 *    · pendingTransactions (store): lista activa
 *    · removePendingTransaction: quita al confirmar
 *    · addRecentlyConfirmed: añade a recién confirmadas (para badge BottomNav)
 *    · recentlyConfirmedTxs NO se muestra aquí (se limpia al abrir Activities)
 *    · recentlyFinished (local): efímero, banner inmediato en Dashboard
 * ============================================================================
 */

/**
 * Bubble para el TxIcon. Pending txs son siempre sends (out).
 * Si en el futuro hay bridges/swaps pending (isComplex=true + type), usa
 * el bubble correspondiente. Forward-compatible.
 */
function getPendingBubble(tx) {
  if (tx.isComplex) {
    if (tx.type === 'bridge') return 'bridge';
    if (tx.type === 'swap') return 'swap';
    return 'contract';
  }
  return 'out';
}

export default function PendingTransactions() {
  const navigate = useNavigate();

  const pendingTransactions = useWalletStore((s) => s.pendingTransactions);
  const removePendingTransaction = useWalletStore((s) => s.removePendingTransaction);
  const addRecentlyConfirmed = useWalletStore((s) => s.addRecentlyConfirmed);
  const trackedTokens = useWalletStore((s) => s.trackedTokens);

  // Banner local (efímero, auto-dismiss 8s)
  const [recentlyFinished, setRecentlyFinished] = useState(null);

  // Tick para re-evaluar filtro age-based (cada 4s)
  const [tick, setTick] = useState(0);

  // Deps estables por hash (evita re-runs innecesarios del effect)
  const pendingHashesKey = useMemo(
    () => (pendingTransactions || []).map((tx) => tx.hash).join(','),
    [pendingTransactions]
  );

  // Polling de todas las pending (simples + complejas)
  useEffect(() => {
    if (!pendingHashesKey) return;

    const client = getTuxaPublicClient();
    const interval = setInterval(async () => {
      const pendingNow = useWalletStore.getState().pendingTransactions || [];
      if (pendingNow.length === 0) return;

      for (const tx of pendingNow) {
        try {
          const receipt = await client.getTransactionReceipt({ hash: tx.hash });
          if (receipt) {
            removePendingTransaction(tx.hash);
            const confirmedTx = {
              hash: tx.hash,
              status: receipt.status === 'success' ? 'success' : 'error',
              symbol: tx.symbol,
              amount: tx.amount,
              tokenAddress: tx.tokenAddress || null,
              isComplex: tx.isComplex || false,
            };
            // Store → badge verde en BottomNav
            addRecentlyConfirmed(confirmedTx);
            // State local → banner inmediato en Dashboard
            setRecentlyFinished(confirmedTx);
          }
        } catch (e) {
          // Receipt no existe aún → sigue pending
        }
      }

      // Force re-render para actualizar filtro age-based
      setTick((t) => t + 1);
    }, 4000);

    return () => clearInterval(interval);
  }, [pendingHashesKey, removePendingTransaction, addRecentlyConfirmed]);

  // Auto-dismiss del banner tras 8s
  useEffect(() => {
    if (!recentlyFinished) return;
    const timeout = setTimeout(() => setRecentlyFinished(null), 8000);
    return () => clearTimeout(timeout);
  }, [recentlyFinished]);

  // Logo custom (data URI) desde trackedTokens (consistente con Activities)
  const getCustomLogoURI = (tokenAddress) => {
    if (!tokenAddress) return null;
    const lower = tokenAddress.toLowerCase();
    const t = trackedTokens.find(
      (x) => (x.address || '').toLowerCase() === lower
    );
    return t?.logoURI || null;
  };

  // Filtro: complejas siempre; simples solo si age > 5s
  const displayedPending = useMemo(() => {
    return pendingTransactions.filter((tx) => {
      if (tx.isComplex) return true;
      const age = Date.now() - (tx.sentAt || tx.timestamp || 0);
      return age > 5000;
    });
  }, [pendingTransactions, tick]);
  
  // Nada que mostrar (sin recién confirmadas y sin pending visibles)
  if (!recentlyFinished && displayedPending.length === 0) return null;

  const primary = displayedPending[0];
  const primaryAge = primary
    ? Math.floor(
        (Date.now() - (primary.sentAt || primary.timestamp || 0)) / 1000
      )
    : 0;

  return (
    <div className="mt-6 mb-2 space-y-2">
      {/* Banner: recién confirmada */}
      {recentlyFinished && (
        <div className="bg-gray-900 border border-white/10 rounded-2xl p-4 shadow-lg animate-in slide-in-from-top-2 relative">
          <button
            onClick={() => setRecentlyFinished(null)}
            className="absolute top-2 right-2 p-1 text-gray-500 hover:text-white"
            aria-label="Cerrar"
          >
            <X size={16} />
          </button>
          <div className="flex items-center space-x-3">
            {recentlyFinished.status === 'success' ? (
              <CheckCircle2 size={24} className="text-green-400" />
            ) : (
              <XCircle size={24} className="text-red-400" />
            )}
            <div className="flex-1 min-w-0">
              <p className="font-bold text-white text-sm">
                {recentlyFinished.status === 'success'
                  ? '¡Transacción confirmada!'
                  : 'Transacción fallida'}
              </p>
              <p className="text-xs text-gray-400 truncate">
                {recentlyFinished.amount} {recentlyFinished.symbol}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Pending activa (card con TxIcon + barra de progreso) */}
      {primary && (
        <div className="bg-gray-900 border border-white/10 rounded-2xl p-4 shadow-lg animate-in slide-in-from-top-2">
          <div className="flex justify-between items-center mb-3">
            <div className="flex items-center space-x-2">
              <h3 className="text-sm font-bold text-white">Actividad en curso</h3>
              <span className="bg-yellow-500/20 text-yellow-400 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center space-x-1">
                <Loader2 size={10} className="animate-spin" /> <span>EN RED</span>
              </span>
            </div>
            <span className="text-xs text-gray-500">
              {displayedPending.length === 1
                ? 'En curso'
                : `${displayedPending.length} en curso`}
            </span>
          </div>

          <div className="bg-gray-950 rounded-xl p-3 border border-white/5">
            <div className="flex items-center space-x-3 mb-3">
              <TxIcon
                tokenAddress={primary.tokenAddress}
                symbol={primary.symbol}
                logoURI={getCustomLogoURI(primary.tokenAddress)}
                bubble={getPendingBubble(primary)}
                size={40}
              />
              <div className="flex-1 min-w-0">
                <p className="font-bold text-sm text-white truncate">
                  Envío de {primary.amount} {primary.symbol}
                </p>
                <p className="text-xs text-gray-400 truncate flex items-center gap-1">
                  <Clock size={10} />
                  Hace {primaryAge}s
                  {primary.to && (
                    <>
                      {' · '}Para: {primary.to.slice(0, 6)}...
                      {primary.to.slice(-4)}
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* Barra de progreso visual */}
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
      )}
    </div>
  );
}
