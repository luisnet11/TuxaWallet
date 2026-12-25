import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWalletStore } from '../store/useWalletStore.js';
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
 *  TUXAWALLET — PendingTransactions (v5 — banner dismiss + umbral 8s)
 * ============================================================================
 *  CAMBIOS v5:
 *    - FIX CRÍTICO: banner auto-dismiss ahora usa `dismissBanner(hash)` en
 *      vez de `removeRecentlyConfirmed(hash)`. Motivo: removeRecentlyConfirmed
 *      (eliminado del store en este bloque) quitaba el item del array →
 *      badge verde en BottomNav desaparecía también aunque el usuario NO
 *      hubiera abierto Activities. Ahora:
 *        · dismissBanner solo marca bannerDismissed: true
 *        · badge verde sigue activo (recentlyConfirmedTxs.length > 0)
 *        · badge verde se limpia solo cuando user abre Activities
 *          (clearRecentlyConfirmed)
 *    - Banner lee `recentlyConfirmedTxs.filter(!bannerDismissed)` para no
 *      re-mostrarse si ya fue dismissed.
 *    - UMBRAL: 5s → 8s. Motivo: txs que tardan 5-7s mostraban widget 1-2s
 *      y desaparecían (flash visual). Con 8s: solo txs realmente lentas
 *      muestran widget (progreso real).
 * ============================================================================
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
  const recentlyConfirmedTxs = useWalletStore((s) => s.recentlyConfirmedTxs);
  const dismissBanner = useWalletStore((s) => s.dismissBanner);
  const trackedTokens = useWalletStore((s) => s.trackedTokens);

  const [tick, setTick] = useState(0);

  // ← CAMBIO: filtro `!bannerDismissed` + slice(-1)[0]
  const lastConfirmed =
    recentlyConfirmedTxs.filter((tx) => !tx.bannerDismissed).slice(-1)[0] || null;

  // ← CAMBIO: auto-dismiss usa dismissBanner (no removeRecentlyConfirmed)
  useEffect(() => {
    if (!lastConfirmed) return;
    const timeout = setTimeout(() => {
      dismissBanner(lastConfirmed.hash);
    }, 8000);
    return () => clearTimeout(timeout);
  }, [lastConfirmed?.hash, dismissBanner]);

  useEffect(() => {
    const interval = setInterval(() => setTick((t) => t + 1), 4000);
    return () => clearInterval(interval);
  }, []);

  // ← CAMBIO: umbral 5s → 8s
  const displayedPending = useMemo(() => {
    return pendingTransactions.filter((tx) => {
      if (tx.isComplex) return true;
      const age = Date.now() - (tx.sentAt || tx.timestamp || 0);
      return age > 8000;
    });
  }, [pendingTransactions, tick]);

  const getCustomLogoURI = (tokenAddress) => {
    if (!tokenAddress) return null;
    const lower = tokenAddress.toLowerCase();
    const t = trackedTokens.find(
      (x) => (x.address || '').toLowerCase() === lower
    );
    return t?.logoURI || null;
  };

  if (!lastConfirmed && displayedPending.length === 0) return null;

  const primary = displayedPending[0];
  const primaryAge = primary
    ? Math.floor((Date.now() - (primary.sentAt || primary.timestamp || 0)) / 1000)
    : 0;

  // ← CAMBIO: dismissBanner (no removeRecentlyConfirmed)
  const handleDismissBanner = () => {
    if (lastConfirmed) {
      dismissBanner(lastConfirmed.hash);
    }
  };
 
  return (
    <div className="mt-6 mb-2 space-y-2">
      {/* Banner: recién confirmada (auto-dismiss 8s, X dismiss) */}
      {lastConfirmed && (
        <div className="bg-gray-900 border border-white/10 rounded-2xl p-4 shadow-lg animate-in slide-in-from-top-2 relative">
          <button
            onClick={handleDismissBanner}
            className="absolute top-2 right-2 p-1 text-gray-500 hover:text-white"
            aria-label="Cerrar"
          >
            <X size={16} />
          </button>
          <div className="flex items-center space-x-3">
            {lastConfirmed.status === 'success' ? (
              <CheckCircle2 size={24} className="text-green-400" />
            ) : (
              <XCircle size={24} className="text-red-400" />
            )}
            <div className="flex-1 min-w-0">
              <p className="font-bold text-white text-sm">
                {lastConfirmed.status === 'success'
                  ? '¡Transacción confirmada!'
                  : 'Transacción fallida'}
              </p>
              <p className="text-xs text-gray-400 truncate">
                {lastConfirmed.amount} {lastConfirmed.symbol}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Pending card (complejas SIEMPRE; simples si age > 8s) */}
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
