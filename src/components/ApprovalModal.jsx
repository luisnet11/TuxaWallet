import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useApprovalStore } from '../store/useApprovalStore.js';
import { useWalletStore } from '../store/useWalletStore.js';
import { unlockWallet } from '../vault/walletVault.js';

/**
 * ============================================================================
 *  TUXAWALLET — ApprovalModal (v3 — password + rate limiting)
 * ============================================================================
 *  CAMBIOS v3 (Tier 2 — Item 9):
 *    - Si requirePasswordOnSign está activo Y el kind es 'sign' o 'send',
 *      pide contraseña maestra antes de aprobar.
 *    - Rate limiting: 3 intentos fallidos → 60s de lockout.
 *    - Auto-reject extendido a 120s cuando password es requerido (vs 60s
 *      en el caso normal).
 *    - kind='connect' NO pide contraseña (conectar no mueve fondos).
 * ============================================================================
 */

const APPROVAL_TIMEOUT_MS = 60 * 1000;
const APPROVAL_TIMEOUT_WITH_PASSWORD_MS = 120 * 1000;
const MAX_PASSWORD_ATTEMPTS = 3;
const LOCKOUT_MS = 60 * 1000;

export default function ApprovalModal() {
  const pending = useApprovalStore((s) => s.pending);
  const settle = useApprovalStore((s) => s.settle);
  const requirePasswordOnSign = useWalletStore((s) => s.requirePasswordOnSign);

  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);

  // Reset password input cuando llega una nueva solicitud
  useEffect(() => {
    setPassword('');
    setPasswordError('');
  }, [pending?.id]);

  // Countdown del lockout
  useEffect(() => {
    if (lockoutUntil <= Date.now()) return;
    const interval = setInterval(() => {
      const remaining = Math.ceil((lockoutUntil - Date.now()) / 1000);
      if (remaining <= 0) {
        setLockoutUntil(0);
        setFailedAttempts(0);
        setTimeLeft(0);
        clearInterval(interval);
      } else {
        setTimeLeft(remaining);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [lockoutUntil]);

  // ¿Pide contraseña?
  const requiresPassword = Boolean(
    requirePasswordOnSign &&
      pending &&
      (pending.kind === 'sign' || pending.kind === 'send')
  );

  // Auto-reject tras timeout
  useEffect(() => {
    if (!pending) return;
    const timeoutMs = requiresPassword
      ? APPROVAL_TIMEOUT_WITH_PASSWORD_MS
      : APPROVAL_TIMEOUT_MS;
    const timeout = setTimeout(() => settle(false), timeoutMs);
    return () => clearTimeout(timeout);
  }, [pending, settle, requiresPassword]);

  if (!pending) return null;

  const isLockedOut = lockoutUntil > Date.now();

  const handleApprove = async () => {
    if (isLockedOut) return;

    if (requiresPassword) {
      if (!password) {
        setPasswordError('Ingresa tu contraseña');
        return;
      }
      setIsVerifying(true);
      try {
        const { vaultBlob } = useWalletStore.getState();
        await unlockWallet(vaultBlob, password);
        setPassword('');
        setPasswordError('');
        setFailedAttempts(0);
        setLockoutUntil(0);
        settle(true);
      } catch (err) {
        const newAttempts = failedAttempts + 1;
        setFailedAttempts(newAttempts);
        if (newAttempts >= MAX_PASSWORD_ATTEMPTS) {
          const lockout = Date.now() + LOCKOUT_MS;
          setLockoutUntil(lockout);
          setTimeLeft(Math.floor(LOCKOUT_MS / 1000));
          setPasswordError('Demasiados intentos. Espera 60s.');
        } else {
          setPasswordError(
            `Contraseña incorrecta. ${MAX_PASSWORD_ATTEMPTS - newAttempts} intento(s) restante(s).`
          );
        }
      } finally {
        setIsVerifying(false);
      }
    } else {
      settle(true);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-[60]"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-gray-900 border border-purple-500/30 rounded-2xl w-full max-w-sm p-6 shadow-2xl">
        <h2 className="text-lg font-bold text-white mb-1 text-center">{pending.title}</h2>
        <p className="text-xs text-gray-400 text-center mb-4 break-all">{pending.origin}</p>
        <div className="bg-gray-950 rounded-xl p-3 mb-5 space-y-1 text-xs font-mono text-gray-200 break-all max-h-48 overflow-y-auto">
          {pending.lines.map(([k, v]) => (
            <p key={k}>
              <span className="text-gray-500">{k}: </span>
              {v}
            </p>
          ))}
        </div>

        {requiresPassword && (
          <div className="mb-4">
            <div className="flex items-start space-x-2 bg-yellow-500/10 border border-yellow-500/20 p-2 rounded-lg mb-2">
              <ShieldAlert size={14} className="text-yellow-400 shrink-0 mt-0.5" />
              <p className="text-[11px] text-yellow-200">
                Modo seguro activado. Ingresa tu contraseña maestra para continuar.
              </p>
            </div>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isLockedOut ? `Bloqueado (${timeLeft}s)` : 'Contraseña maestra'}
              disabled={isLockedOut || isVerifying}
              autoFocus
              className="w-full bg-gray-950 border border-yellow-500/30 rounded-xl p-3 text-sm focus:ring-1 focus:ring-yellow-500 outline-none disabled:opacity-50"
            />
            {passwordError && (
              <p className="text-red-400 text-xs mt-1">{passwordError}</p>
            )}
          </div>
        )}

        <div className="flex space-x-2">
          <button
            onClick={() => settle(false)}
            disabled={isVerifying}
            className="flex-1 bg-gray-800 text-white py-3 rounded-xl text-sm font-bold disabled:opacity-50"
          >
            Rechazar
          </button>
          <button
            onClick={handleApprove}
            disabled={(requiresPassword && (!password || isLockedOut)) || isVerifying}
            className="flex-1 bg-purple-600 hover:bg-purple-500 text-white py-3 rounded-xl text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isVerifying ? 'Verificando...' : 'Aprobar'}
          </button>
        </div>
        <p className="text-[10px] text-gray-500 text-center mt-3">
          Se rechazará automáticamente en {requiresPassword ? '120' : '60'} segundos
        </p>
      </div>
    </div>
  );
}
