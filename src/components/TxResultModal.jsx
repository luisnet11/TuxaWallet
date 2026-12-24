import { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Copy,
  Check,
  ExternalLink,
  UserPlus,
  X,
} from 'lucide-react';
import { TUXACHAIN_EXPLORER_URL } from '../services/tuxachain.config.js';
import { useAddressBookStore } from '../store/useAddressBookStore.js';
import { useWalletStore } from '../store/useWalletStore.js';
import AddressModal from './AddressModal.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — TxResultModal (v4 — estado dinámico en vivo)
 * ============================================================================
 *  CAMBIOS v4 (fire-and-forget + Option C):
 *    - NUEVO: subscribe al store (pendingTransactions + recentlyConfirmedTxs)
 *      para actualizar el estado en VIVO. Si user mantiene el modal abierto,
 *      la tx confirma en ~2s y el modal cambia de "pending" → "success"
 *      automáticamente (sin tener que cerrar/reabrir).
 *    - X arriba derecha (header con título "Detalles"). Eliminado "Cerrar"
 *      texto abajo. Cierre por X o click en overlay.
 *    - ELIMINADO botón "Ver en Actividades" (era engañoso: Activities no
 *      muestra pending). User ve pending en Dashboard widget o en este modal.
 *    - "Ver en el Explorador" OCULTO mientras pending (hash puede no estar
 *      indexado en Blockscout aún). Aparece al confirmar.
 *    - Costo de red: default "Gratis" si feeEth es undefined (fire-and-forget
 *      no tiene fee en el resultado inicial; en Tuxachain casi todo es gratis).
 *
 *  CÓMO FUNCIONA EL ESTADO DINÁMICO:
 *    effectiveStatus =
 *      confirmedTx.status (si está en recentlyConfirmedTxs) >>
 *      'pending' (si está en pendingTransactions) >>
 *      result.status (fallback inicial)
 *
 *    Al confirmar: polling global (usePendingPolling) llama
 *    removePendingTransaction + addRecentlyConfirmed → modal re-renderiza
 *    automáticamente (Zustand subscription).
 * ============================================================================
 */

function isValidTxHash(hash) {
  if (typeof hash !== 'string') return false;
  return /^0x[a-fA-F0-9]{64}$/.test(hash);
}

export default function TxResultModal({ isOpen, onClose, result, tokenSymbol, amount, recipient }) {
  const [copied, setCopied] = useState(false);
  const [showAddressModal, setShowAddressModal] = useState(false);
  const { contacts } = useAddressBookStore();

  // ← NUEVO v4: subscribe al store para estado dinámico
  const hash = result?.hash;
  const isStillPending = useWalletStore((s) =>
    s.pendingTransactions.some((tx) => tx.hash === hash)
  );
  const confirmedTx = useWalletStore((s) =>
    s.recentlyConfirmedTxs.find((tx) => tx.hash === hash)
  );

  if (!isOpen || !result) return null;

  // ← NUEVO v4: estado efectivo (confirmed > pending > initial)
  const effectiveStatus =
    confirmedTx?.status ||
    (isStillPending ? 'pending' : result?.status || 'pending');
  const isPending = effectiveStatus === 'pending';
  const isSuccess = effectiveStatus === 'success';
  const isError = effectiveStatus === 'error';

  const hasValidHash = isValidTxHash(result.hash);
  const truncatedRecipient = `${recipient.slice(0, 6)}...${recipient.slice(-4)}`;
  const isAlreadySaved = contacts.some(
    (c) => c.address.toLowerCase() === recipient.toLowerCase()
  );

  const handleCopy = () => {
    if (!hasValidHash) return;
    navigator.clipboard.writeText(result.hash);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const statusConfig = isPending
    ? {
        Icon: Clock,
        iconColor: 'text-yellow-400',
        bgColor: 'bg-yellow-500/10',
        title: 'Tx enviada',
        subtitle: 'Pendiente de confirmación',
      }
    : isSuccess
      ? {
          Icon: CheckCircle2,
          iconColor: 'text-green-400',
          bgColor: 'bg-green-500/10',
          title: '¡Envío Exitoso!',
          subtitle: 'Se ha completado el envío',
        }
      : {
          Icon: XCircle,
          iconColor: 'text-red-400',
          bgColor: 'bg-red-500/10',
          title: 'Transacción Fallida',
          subtitle: 'La red rechazó la transacción',
        };

  const { Icon: StatusIcon, iconColor, bgColor, title, subtitle } = statusConfig;

  // Fee display: default "Gratis" si feeEth es undefined o '0'
  const feeEth = confirmedTx?.feeEth ?? result?.feeEth;
  const feeDisplay =
    feeEth && feeEth !== '0.0000' && feeEth !== '0' ? `${feeEth} ETH` : 'Gratis';
  
  return (
    <>
      <div
        className="fixed inset-0 bg-black/80 backdrop-blur-sm flex flex-col justify-end md:justify-center items-center z-[70]"
        onClick={onClose}
      >
        <div
          className="bg-gray-900 w-full max-w-md mx-auto rounded-t-3xl md:rounded-3xl p-6 shadow-2xl border-t md:border border-white/10 relative animate-in slide-in-from-bottom md:zoom-in-95 duration-200 text-center max-h-[90vh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-12 h-1.5 bg-gray-700 rounded-full mx-auto mb-6 md:hidden"></div>

          {/* Header con X arriba derecha */}
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-xl font-bold">Detalles</h2>
            <button
              onClick={onClose}
              className="p-2 bg-gray-800 rounded-full text-gray-400 hover:text-white transition-colors"
              aria-label="Cerrar"
            >
              <X size={20} />
            </button>
          </div>

          <div className="flex justify-center mb-4">
            <div className={`w-20 h-20 ${bgColor} rounded-full flex items-center justify-center`}>
              <StatusIcon size={48} className={iconColor} />
            </div>
          </div>

          <h2 className="text-2xl font-bold mb-1">{title}</h2>
          <p className="text-gray-400 text-sm mb-4">{subtitle}</p>

          <h1 className="text-3xl font-bold mb-2">
            {amount} {tokenSymbol}
          </h1>
          <p className="text-sm text-gray-400 font-mono mb-6">
            Para: {truncatedRecipient}
          </p>

          <div className="bg-gray-950 rounded-xl p-4 mb-4 text-left border border-white/5">
            <p className="text-xs text-gray-500 mb-1">Hash de la Transacción</p>
            <div className="flex items-center justify-between">
              <p
                className={`font-mono text-sm truncate mr-2 ${
                  hasValidHash ? 'text-gray-300' : 'text-gray-500 italic'
                }`}
              >
                {result.hash}
              </p>
              <button
                onClick={handleCopy}
                disabled={!hasValidHash}
                className={`p-2 bg-gray-800 rounded-lg transition-colors ${
                  hasValidHash
                    ? 'text-gray-400 hover:text-white'
                    : 'text-gray-600 cursor-not-allowed opacity-50'
                }`}
                aria-label="Copiar hash"
              >
                {copied ? (
                  <Check size={16} className="text-green-400" />
                ) : (
                  <Copy size={16} />
                )}
              </button>
            </div>
            {!isPending && (
              <div className="flex justify-between border-t border-white/5 pt-2 mt-2">
                <span className="text-xs text-gray-500">Costo de red:</span>
                <span className="text-xs font-bold text-gray-300">{feeDisplay}</span>
              </div>
            )}
          </div>

          <div className="space-y-2">
            {isSuccess && !isAlreadySaved && (
              <button
                onClick={() => setShowAddressModal(true)}
                className="w-full bg-purple-600/20 hover:bg-purple-600/30 text-purple-400 border border-purple-500/30 font-bold py-3 rounded-xl transition-colors flex items-center justify-center space-x-2"
              >
                <UserPlus size={18} />
                <span>Guardar en Libreta</span>
              </button>
            )}

            {/* Explorer link: oculto mientras pending */}
            {!isPending && hasValidHash && (
              <a
                href={`${TUXACHAIN_EXPLORER_URL}/tx/${result.hash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full bg-gray-800 hover:bg-gray-700 text-white font-bold py-3 rounded-xl transition-colors flex items-center justify-center space-x-2"
              >
                <span>Ver en el Explorador</span>
                <ExternalLink size={16} />
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="z-[80] relative">
        <AddressModal
          isOpen={showAddressModal}
          onClose={() => setShowAddressModal(false)}
          prefilledAddress={recipient}
        />
      </div>
    </>
  );
}
