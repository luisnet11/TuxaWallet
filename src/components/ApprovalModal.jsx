import { useEffect, useState, useMemo } from 'react';
import { X, Lock, AlertTriangle } from 'lucide-react';
import { useApprovalStore } from '../store/useApprovalStore.js';
import { useWalletStore } from '../store/useWalletStore.js';
import { unlockWallet } from '../vault/walletVault.js';
import { createAvatar } from '@dicebear/core';
import { shapes } from '@dicebear/collection';
import ApprovalConnectBody from './ApprovalConnectBody.jsx';
import ApprovalSignBody from './ApprovalSignBody.jsx';
import ApprovalTransactionBody from './ApprovalTransactionBody.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — ApprovalModal v2 (router principal)
 * ============================================================================
 *  Propósito: Modal único que renderiza el body correcto según `pending.kind`:
 *             'connect' | 'sign' | 'send'.
 *
 *  ARQUITECTURA:
 *    · Header con identicon DApp (DiceBear 'shapes' seeded desde hostname)
 *    · Body: uno de los 3 componentes (ApprovalConnectBody, ApprovalSignBody,
 *      ApprovalTransactionBody)
 *    · Password field (solo kind 'sign'|'send' + requirePasswordOnSign)
 *    · Footer: Rechazar + Confirmar/Firmar/Conectar
 *    · Timeout auto-reject (60s normal / 120s con password)
 *    · Rate limiting password: 3 intentos → 60s lockout
 *
 *  SEGURIDAD:
 *    · role="dialog" + aria-modal
 *    · safe-area-inset-bottom para mobile
 *    · Botón rojo si pending.dangerous
 *    · Origin warning visible en header
 * ============================================================================
 */

const APPROVAL_TIMEOUT_MS = 60 * 1000;
const APPROVAL_TIMEOUT_WITH_PASSWORD_MS = 120 * 1000;
const MAX_PASSWORD_ATTEMPTS = 3;
const LOCKOUT_MS = 60 * 1000;

/**
 * Identicon determinista para la DApp.
 * Usa DiceBear 'shapes' seeded desde hostname → mismo DApp siempre mismo
 * identicon, 0 requests externos, 0 CSP issues.
 */
function DappIdenticon({ hostname, size = 48 }) {
  const uri = useMemo(() => {
    if (!hostname) return '';
    try {
      return createAvatar(shapes, {
        seed: String(hostname).toLowerCase(),
        size,
        shape1Color: ['8b5cf6', '6366f1', 'a855f7', 'ec4899'],
        shape2Color: ['0ea5e9', '06b6d4', '14b8a6'],
        shape3Color: ['f59e0b', 'f97316', 'ef4444'],
        backgroundColor: ['13111c'],
      }).toDataUri();
    } catch {
      return '';
    }
  }, [hostname, size]);

  if (!uri) return null;
  return (
    <img
      src={uri}
      alt={hostname || 'DApp'}
      className="rounded-xl border border-white/10"
      style={{ width: size, height: size }}
    />
  );
}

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

  // Reset password en cada nueva request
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

  // Password solo requerido en sign/send con paranoid mode activo
  const requiresPassword = Boolean(
    requirePasswordOnSign &&
      pending &&
      (pending.kind === 'sign' || pending.kind === 'send')
  );

  // Auto-reject timeout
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
  const isDangerous = pending.dangerous || false;
  const originInfo = pending.originInfo || {};
  const hostname = originInfo.hostname || pending.origin || 'DApp desconocida';

  const approveLabel =
    pending.kind === 'connect'
      ? 'Conectar'
      : pending.kind === 'sign'
        ? 'Firmar'
        : 'Confirmar';

  const titleLabel =
    pending.kind === 'connect'
      ? 'Solicitud de conexión'
      : pending.kind === 'sign'
        ? 'Solicitud de firma'
        : 'Solicitud de transacción';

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
      } catch {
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
      className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-end md:items-center justify-center z-[60] p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="approval-title"
    >
      <div
        className="bg-gray-900 border border-purple-500/30 md:rounded-2xl rounded-t-2xl w-full max-w-sm flex flex-col shadow-2xl max-h-[90vh] overflow-hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {/* HEADER */}
        <div className="relative px-5 pt-6 pb-3 flex flex-col items-center border-b border-white/5">
          <button
            onClick={() => settle(false)}
            disabled={isVerifying}
            className="absolute top-3 right-3 p-1.5 bg-gray-800 rounded-full text-gray-400 hover:text-white transition-colors disabled:opacity-50"
            aria-label="Rechazar"
          >
            <X size={16} />
          </button>

          <DappIdenticon hostname={hostname} size={48} />

          <p className="text-[11px] text-gray-400 mt-2">{titleLabel}</p>

          <h2
            id="approval-title"
            className="text-base font-bold text-white mt-0.5 text-center break-all"
          >
            {hostname}
          </h2>

          {originInfo.warning && (
            <div className="mt-2 bg-yellow-500/10 border border-yellow-500/30 px-2.5 py-1 rounded-lg flex items-center gap-1.5 max-w-full">
              <AlertTriangle size={12} className="text-yellow-400 shrink-0" />
              <span className="text-[10px] text-yellow-200 text-center">
                {originInfo.warningMessage}
              </span>
            </div>
          )}
        </div>

        {/* BODY (scrollable) */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {pending.kind === 'connect' && (
            <ApprovalConnectBody pending={pending} />
          )}
          {pending.kind === 'sign' && (
            <ApprovalSignBody pending={pending} />
          )}
          {pending.kind === 'send' && (
            <ApprovalTransactionBody pending={pending} />
          )}

          {/* Password field (paranoid mode) */}
          {requiresPassword && (
            <div className="pt-2">
              <div className="flex items-start space-x-2 bg-yellow-500/10 border border-yellow-500/20 p-2 rounded-lg mb-2">
                <Lock size={14} className="text-yellow-400 shrink-0 mt-0.5" />
                <p className="text-[11px] text-yellow-200">
                  Modo seguro activado. Ingresa tu contraseña maestra para continuar.
                </p>
              </div>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !isVerifying &&
                    !isLockedOut &&
                    password
                  ) {
                    handleApprove();
                  }
                }}
                placeholder={
                  isLockedOut ? `Bloqueado (${timeLeft}s)` : 'Contraseña maestra'
                }
                disabled={isLockedOut || isVerifying}
                autoFocus
                className="w-full bg-gray-950 border border-yellow-500/30 rounded-xl p-3 text-sm focus:ring-1 focus:ring-yellow-500 outline-none disabled:opacity-50"
              />
              {passwordError && (
                <p className="text-red-400 text-xs mt-1">{passwordError}</p>
              )}
            </div>
          )}
        </div>

        {/* FOOTER — botones */}
        <div className="px-5 pt-3 pb-3 border-t border-white/5 flex space-x-2">
          <button
            onClick={() => settle(false)}
            disabled={isVerifying}
            className="flex-1 bg-gray-800 hover:bg-gray-700 text-white py-3 rounded-xl text-sm font-bold transition-colors disabled:opacity-50"
          >
            Rechazar
          </button>
          <button
            onClick={handleApprove}
            disabled={
              (requiresPassword && (!password || isLockedOut)) || isVerifying
            }
            className={`flex-1 text-white py-3 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
              isDangerous
                ? 'bg-red-600 hover:bg-red-500'
                : 'bg-purple-600 hover:bg-purple-500'
            }`}
          >
            {isVerifying ? 'Verificando...' : approveLabel}
          </button>
        </div>

        {/* Timeout hint */}
        <p className="text-[10px] text-gray-500 text-center pb-3">
          Se rechazará automáticamente en {requiresPassword ? '120' : '60'} segundos
        </p>
      </div>
    </div>
  );
}
