import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Copy,
  Check,
  ExternalLink,
  UserPlus,
} from 'lucide-react';
import { TUXACHAIN_EXPLORER_URL } from '../services/tuxachain.config.js';
import { useAddressBookStore } from '../store/useAddressBookStore.js';
import AddressModal from './AddressModal.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — TxResultModal (v3 — estado pending)
 * ============================================================================
 *  CAMBIOS v3 (fire-and-forget):
 *    - NUEVO estado `pending` cuando result.status === 'pending' (post-broadcast
 *      sin esperar receipt). Antes solo había success/error (esperaba receipt).
 *    - Ícono Clock amarillo + título "Tx enviada" + subtítulo "Pendiente de
 *      confirmación".
 *    - Botón "Ver en Actividades" (navega directo, cierra modal).
 *    - Costo de red solo se muestra si está disponible (pending no tiene fee
 *      real, se calcula al confirmar).
 *    - "Guardar en Libreta" se mantiene (dirección ya conocida).
 *
 *  CAMBIOS v2 (bloque auditoría): isValidTxHash + botones condicionales.
 * ============================================================================
 */

function isValidTxHash(hash) {
  if (typeof hash !== 'string') return false;
  return /^0x[a-fA-F0-9]{64}$/.test(hash);
}

export default function TxResultModal({ isOpen, onClose, result, tokenSymbol, amount, recipient }) {
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const [showAddressModal, setShowAddressModal] = useState(false);
  const { contacts } = useAddressBookStore();

  if (!isOpen || !result) return null;

  // ← NUEVO: detección de estado (pending / success / error)
  const status = result.status || (result.success ? 'success' : 'error');
  const isPending = status === 'pending';
  const isSuccess = status === 'success';
  const isError = status === 'error';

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

  // ← NUEVO: navegar a Activities (cierra modal + navega)
  const handleViewActivities = () => {
    navigate('/activities');
  };

  // Config visual por estado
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
  
  return (
    <>
      <div
        className="fixed inset-0 bg-black/80 backdrop-blur-sm flex flex-col justify-end md:justify-center items-center z-[70]"
        onClick={isPending ? undefined : onClose}
      >
        <div
          className="bg-gray-900 w-full max-w-md mx-auto rounded-t-3xl md:rounded-3xl p-6 shadow-2xl border-t md:border border-white/10 relative animate-in slide-in-from-bottom md:zoom-in-95 duration-200 text-center max-h-[90vh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-12 h-1.5 bg-gray-700 rounded-full mx-auto mb-6 md:hidden"></div>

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
            {/* ← CAMBIO: solo mostrar fee si está disponible (pending no tiene fee real aún) */}
            {!isPending && (
              <div className="flex justify-between border-t border-white/5 pt-2 mt-2">
                <span className="text-xs text-gray-500">Costo de red:</span>
                <span className="text-xs font-bold text-gray-300">
                  {result.feeEth === '0.0000' ? 'Gratis' : `${result.feeEth} ETH`}
                </span>
              </div>
            )}
          </div>

          <div className="space-y-2">
            {/* "Ver en Actividades" solo en pending */}
            {isPending && (
              <button
                onClick={handleViewActivities}
                className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-3 rounded-xl transition-colors flex items-center justify-center space-x-2 shadow-[0_0_20px_rgba(147,51,234,0.3)]"
              >
                <span>Ver en Actividades</span>
              </button>
            )}

            {isSuccess && !isAlreadySaved && (
              <button
                onClick={() => setShowAddressModal(true)}
                className="w-full bg-purple-600/20 hover:bg-purple-600/30 text-purple-400 border border-purple-500/30 font-bold py-3 rounded-xl transition-colors flex items-center justify-center space-x-2"
              >
                <UserPlus size={18} />
                <span>Guardar en Libreta</span>
              </button>
            )}

            {hasValidHash ? (
              <a
                href={`${TUXACHAIN_EXPLORER_URL}/tx/${result.hash}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full bg-gray-800 hover:bg-gray-700 text-white font-bold py-3 rounded-xl transition-colors flex items-center justify-center space-x-2"
              >
                <span>Ver en el Explorador</span>
                <ExternalLink size={16} />
              </a>
            ) : (
              <button
                disabled
                className="w-full bg-gray-900 text-gray-600 font-bold py-3 rounded-xl cursor-not-allowed flex items-center justify-center space-x-2 opacity-50"
              >
                <span>Ver en el Explorador</span>
                <ExternalLink size={16} />
              </button>
            )}

            <button
              onClick={onClose}
              className="w-full bg-gray-900 hover:bg-gray-800 text-gray-400 font-bold py-3 rounded-xl transition-colors"
            >
              {isPending ? 'Cerrar' : 'Cerrar'}
            </button>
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
