import { useState, useEffect } from 'react';
import { X, ShieldAlert } from 'lucide-react';
import { useWalletStore } from '../store/useWalletStore.js';
import { useAddressBookStore } from '../store/useAddressBookStore.js';
import { unlockWallet } from '../vault/walletVault.js';
import AccountAvatar from './AccountAvatar.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — ConfirmTxModal (v3 — FIX C6)
 * ============================================================================
 *  CAMBIOS v3:
 *    - FIX C6 CRÍTICO: password se limpia al cerrar el modal. Antes: useState
 *      persistía entre envíos (componente siempre montado en Send.jsx), lo
 *      que anulaba el modo paranoico: el campo ya venía relleno con la
 *      contraseña anterior.
 *    - NUEVO: rate limiting de 3 intentos → 60s lockout con persistencia en
 *      localStorage (patrón igual a Settings Reveal Seed + ApprovalModal).
 *      Antes: intentos ilimitados = brute force trivial.
 *    - NUEVO: password input + botón deshabilitados durante lockout.
 *    - NUEVO: placeholder dinámico muestra countdown "Bloqueado (Xs)".
 *    - NUEVO: mensaje de error con intentos restantes.
 * ============================================================================
 */

const MAX_PASSWORD_ATTEMPTS = 3;
const LOCKOUT_MS = 60 * 1000;
const LOCKOUT_KEY = 'tuxa_confirm_lockout_until';
const ATTEMPTS_KEY = 'tuxa_confirm_failed_attempts';

export default function ConfirmTxModal({ isOpen, onClose, token, amount, recipient, gasFee, onConfirm }) {
  const { vaultBlob, requirePasswordOnSign } = useWalletStore();
  const { contacts } = useAddressBookStore();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);

  // ← NEW: rate limiting state
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);

  // ← NEW: hydrate lockout from localStorage on mount
  useEffect(() => {
    const storedLockout = localStorage.getItem(LOCKOUT_KEY);
    const storedAttempts = localStorage.getItem(ATTEMPTS_KEY);
    if (storedLockout && Number(storedLockout) > Date.now()) {
      setLockoutUntil(Number(storedLockout));
    }
    if (storedAttempts) {
      setFailedAttempts(Number(storedAttempts));
    }
  }, []);

  // ← FIX C6: clear password + error when modal closes
  useEffect(() => {
    if (!isOpen) {
      setPassword('');
      setError('');
    }
  }, [isOpen]);

  // ← NEW: lockout countdown
  useEffect(() => {
    if (lockoutUntil <= Date.now()) return;
    const interval = setInterval(() => {
      const remaining = Math.ceil((lockoutUntil - Date.now()) / 1000);
      if (remaining <= 0) {
        setLockoutUntil(0);
        setFailedAttempts(0);
        setTimeLeft(0);
        localStorage.removeItem(LOCKOUT_KEY);
        localStorage.removeItem(ATTEMPTS_KEY);
        clearInterval(interval);
      } else {
        setTimeLeft(remaining);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [lockoutUntil]);

  if (!isOpen) return null;

  const isKnownContact = contacts.some(
    (c) => c.address.toLowerCase() === recipient.toLowerCase()
  );
  const truncatedRecipient = `${recipient.slice(0, 6)}...${recipient.slice(-4)}`;
  const requiresPassword = !isKnownContact || requirePasswordOnSign;
  const passwordReason =
    !isKnownContact && requirePasswordOnSign
      ? 'Dirección nueva + Modo seguro activado'
      : !isKnownContact
        ? 'Estás enviando a una dirección nueva'
        : 'Modo seguro activado';

  const isLockedOut = lockoutUntil > Date.now();

  const handleConfirm = async (e) => {
    e.preventDefault();
    setError('');

    if (isLockedOut) return;

    if (requiresPassword) {
      if (!password) return;
      setIsVerifying(true);
      try {
        await unlockWallet(vaultBlob, password);
        // Success: clear password & reset counters
        setPassword('');
        setFailedAttempts(0);
        setLockoutUntil(0);
        localStorage.removeItem(LOCKOUT_KEY);
        localStorage.removeItem(ATTEMPTS_KEY);
      } catch (err) {
        const newAttempts = failedAttempts + 1;
        setFailedAttempts(newAttempts);
        localStorage.setItem(ATTEMPTS_KEY, String(newAttempts));

        if (newAttempts >= MAX_PASSWORD_ATTEMPTS) {
          const unlockTime = Date.now() + LOCKOUT_MS;
          setLockoutUntil(unlockTime);
          setTimeLeft(Math.floor(LOCKOUT_MS / 1000));
          localStorage.setItem(LOCKOUT_KEY, String(unlockTime));
          setError('Demasiados intentos fallidos. Por seguridad, espera 60s.');
        } else {
          setError(
            `Contraseña incorrecta. ${MAX_PASSWORD_ATTEMPTS - newAttempts} intento(s) restante(s).`
          );
        }
        return;
      } finally {
        setIsVerifying(false);
      }
    }

    onConfirm();
  };

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex flex-col justify-end md:justify-center items-center z-[60]">
      <div className="bg-gray-900 w-full max-w-md mx-auto rounded-t-3xl md:rounded-3xl p-6 shadow-2xl border-t md:border border-white/10 relative max-h-[90vh] overflow-y-auto">
        <div className="w-12 h-1.5 bg-gray-700 rounded-full mx-auto mb-6 md:hidden"></div>

        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-bold">Revisar Transacción</h2>
          <button
            onClick={onClose}
            className="p-2 bg-gray-800 rounded-full text-gray-400 hover:text-white transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex flex-col items-center mb-6">
          <h1 className="text-4xl font-bold mb-2">
            {amount} <span className="text-2xl text-gray-400">{token.symbol}</span>
          </h1>
          <div className="flex items-center space-x-2 bg-gray-950 px-4 py-2 rounded-full border border-white/5">
            <span className="text-xs text-gray-500">Para:</span>
            <AccountAvatar address={recipient} size={20} />
            <span className="font-mono text-sm text-gray-300">
              {truncatedRecipient}
            </span>
          </div>
        </div>

        <div className="bg-gray-950 rounded-2xl p-4 mb-6 border border-white/5 space-y-3">
          <div className="flex justify-between items-center text-sm">
            <span className="text-gray-400">Red</span>
            <span className="font-medium text-white">Tuxachain</span>
          </div>
          <div className="flex justify-between items-center text-sm border-t border-white/5 pt-3">
            <span className="text-gray-400">Costo estimado de red</span>
            <span className="font-bold text-green-400">
              {gasFee.isFree ? 'Gratis (Subsidiado)' : `~ ${gasFee.feeEth} ETH`}
            </span>
          </div>
        </div>

        {requiresPassword && (
          <div className="mb-6">
            <div className="flex items-start space-x-2 bg-red-500/10 border border-red-500/20 p-3 rounded-xl mb-3">
              <ShieldAlert size={18} className="text-red-400 shrink-0 mt-0.5" />
              <p className="text-xs text-red-200">
                {passwordReason}. Ingresa tu contraseña para autorizar esta operación.
              </p>
            </div>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                isLockedOut ? `Bloqueado (${timeLeft}s)` : 'Contraseña maestra'
              }
              disabled={isLockedOut || isVerifying}
              className="w-full bg-gray-950 border border-red-500/30 rounded-xl p-4 text-sm focus:ring-1 focus:ring-red-500 outline-none transition-all disabled:opacity-50"
            />
            {error && (
              <p className="text-red-400 text-xs mt-2 font-bold">{error}</p>
            )}
          </div>
        )}

        <button
          onClick={handleConfirm}
          disabled={(requiresPassword && (!password || isLockedOut)) || isVerifying}
          className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-4 rounded-2xl transition-all shadow-[0_0_20px_rgba(147,51,234,0.3)] disabled:opacity-50 disabled:shadow-none"
        >
          {isVerifying
            ? 'Verificando...'
            : isLockedOut
              ? `Espera ${timeLeft}s`
              : 'Confirmar y Enviar'}
        </button>
      </div>
    </div>
  );
}
