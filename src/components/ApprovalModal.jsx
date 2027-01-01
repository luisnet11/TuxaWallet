import { useEffect, useState, useMemo, useRef } from 'react';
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
 *  TUXAWALLET — ApprovalModal v4.1 (M8.5: locked → modal con password)
 * ============================================================================
 *  CAMBIOS v4.1 (fix sobre v4):
 *    - FIX REGRESIÓN PARANOID MODE: v4 llamaba unlockExistingWallet() que
 *      setea activeAccount=firstVisible. En modo paranoico (wallet ya
 *      unlocked), eso voltea activeAccount a Cuenta 0 si el user estaba en
 *      Cuenta 1 → regresión vs v3 (que solo verify con unlockWallet sin
 *      mutar store). Ahora: si está unlocked → solo `unlockWallet` (verify,
 *      NO toca store). Si está locked → verify + setState con activeAccount
 *      = pending.account (la cuenta que el DApp pidió).
 *    - FIX CONSISTENCIA LOCKED: cuando locked y DApp pidió Cuenta 1,
 *      activeAccount post-unlock = Cuenta 1 (no Cuenta 0 por firstVisible).
 *      Motivo: activeAccount debe coincidir con la cuenta que firmó (DApp
 *      puede consultar eth_accounts post-sign). Antes: firma con Cuenta 1
 *      (vía preSession.account.index) pero eth_accounts = Cuenta 0 → mismatch.
 *
 *  CAMBIOS v4 (M8.5):
 *    - requiresPassword incluye `!isUnlocked` (locked → password en cualquier kind).
 *    - Copy diferencial: "Billetera bloqueada..." vs "Modo seguro activado...".
 *    - Copy reconnect: "Desbloquear billetera" / "Desbloquear".
 *
 *  CAMBIOS v3: C2 fix (settle con id + buttonsLock 500ms).
 * ============================================================================
 */

const APPROVAL_TIMEOUT_MS = 60 * 1000;
const APPROVAL_TIMEOUT_WITH_PASSWORD_MS = 120 * 1000;
const MAX_PASSWORD_ATTEMPTS = 3;
const LOCKOUT_MS = 60 * 1000;
const BUTTON_LOCK_MS = 500;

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
  const isUnlocked = useWalletStore((s) => s.isUnlocked);

  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);

  const [buttonsLocked, setButtonsLocked] = useState(false);
  const prevPendingIdRef = useRef(null);

  useEffect(() => {
    setPassword('');
    setPasswordError('');
  }, [pending?.id]);

  useEffect(() => {
    if (!pending) {
      prevPendingIdRef.current = null;
      setButtonsLocked(false);
      return;
    }
    if (
      prevPendingIdRef.current !== null &&
      prevPendingIdRef.current !== pending.id
    ) {
      setButtonsLocked(true);
      const timer = setTimeout(() => setButtonsLocked(false), BUTTON_LOCK_MS);
      prevPendingIdRef.current = pending.id;
      return () => clearTimeout(timer);
    }
    prevPendingIdRef.current = pending.id;
  }, [pending?.id]);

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

  const requiresPassword = Boolean(
    pending &&
      (!isUnlocked ||
        (requirePasswordOnSign &&
          (pending.kind === 'sign' || pending.kind === 'send')))
  );

  useEffect(() => {
    if (!pending) return;
    const requestId = pending.id;
    const timeoutMs = requiresPassword
      ? APPROVAL_TIMEOUT_WITH_PASSWORD_MS
      : APPROVAL_TIMEOUT_MS;
    const timeout = setTimeout(() => settle(false, requestId), timeoutMs);
    return () => clearTimeout(timeout);
  }, [pending?.id, settle, requiresPassword]);

  if (!pending) return null;

  const isLockedOut = lockoutUntil > Date.now();
  const isDangerous = pending.dangerous || false;
  const originInfo = pending.originInfo || {};
  const hostname = originInfo.hostname || pending.origin || 'DApp desconocida';
  const isReconnect = pending.reconnect === true;

  const approveLabel = isReconnect
    ? 'Desbloquear'
    : pending.kind === 'connect'
      ? 'Conectar'
      : pending.kind === 'sign'
        ? 'Firmar'
        : 'Confirmar';

  const titleLabel = isReconnect
    ? 'Desbloquear billetera'
    : pending.kind === 'connect'
      ? 'Solicitud de conexión'
      : pending.kind === 'sign'
        ? 'Solicitud de firma'
        : 'Solicitud de transacción';

  const passwordReasonMsg = isUnlocked
    ? 'Modo seguro activado. Ingresa tu contraseña maestra para continuar.'
    : 'Billetera bloqueada. Ingresa tu contraseña maestra para desbloquear y continuar.';

  const handleApprove = async () => {
    if (isLockedOut || buttonsLocked) return;

    const requestId = pending.id;

    if (requiresPassword) {
      if (!password) {
        setPasswordError('Ingresa tu contraseña');
        return;
      }
      setIsVerifying(true);
      try {
        const store = useWalletStore.getState();
        if (!store.vaultBlob) {
          throw new Error('No hay billetera configurada.');
        }

        if (!store.isUnlocked) {
          // ← FIX v4.1: locked → verify + setState con activeAccount = pending.account
          //    (la cuenta que el DApp pidió — NO firstVisible).
          const { mnemonic } = await unlockWallet(store.vaultBlob, password);
          const vault = Array.isArray(store.vaultBlob?.accounts)
            ? store.vaultBlob.accounts
            : [];
          const targetAcc = pending.account;
          const validAcc = targetAcc
            ? vault.find((a) => a.index === targetAcc.index && !a.hidden)
            : null;
          if (!validAcc) {
            throw new Error('Cuenta solicitada no disponible en la billetera.');
          }
          useWalletStore.setState({
            isUnlocked: true,
            mnemonicSession: mnemonic,
            activeAccount: {
              index: validAcc.index,
              address: validAcc.address,
              name: validAcc.name || `Cuenta ${validAcc.index}`,
            },
            error: null,
          });
        } else {
          // ← FIX v4.1: paranoid mode (ya unlocked) → verify ONLY.
          //    NO mutar activeAccount (regresión vs v3 evitada).
          await unlockWallet(store.vaultBlob, password);
        }

        setPassword('');
        setPasswordError('');
        setFailedAttempts(0);
        setLockoutUntil(0);
        settle(true, requestId);
      } catch (err) {
        // Diferenciar error de contraseña vs error de cuenta no disponible
        const msg = err?.message || '';
        const isAccountError = msg.includes('disponible') || msg.includes('billetera configurada');
        if (isAccountError) {
          setPasswordError(msg);
        } else {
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
        }
      } finally {
        setIsVerifying(false);
      }
    } else {
      settle(true, requestId);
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
        <div className="relative px-5 pt-6 pb-3 flex flex-col items-center border-b border-white/5">
          <button
            onClick={() => settle(false, pending.id)}
            disabled={isVerifying || buttonsLocked}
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

          {requiresPassword && (
            <div className="pt-2">
              <div className="flex items-start space-x-2 bg-yellow-500/10 border border-yellow-500/20 p-2 rounded-lg mb-2">
                <Lock size={14} className="text-yellow-400 shrink-0 mt-0.5" />
                <p className="text-[11px] text-yellow-200">{passwordReasonMsg}</p>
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
                    !buttonsLocked &&
                    password
                  ) {
                    handleApprove();
                  }
                }}
                placeholder={
                  isLockedOut ? `Bloqueado (${timeLeft}s)` : 'Contraseña maestra'
                }
                disabled={isLockedOut || isVerifying || buttonsLocked}
                autoFocus
                className="w-full bg-gray-950 border border-yellow-500/30 rounded-xl p-3 text-sm focus:ring-1 focus:ring-yellow-500 outline-none disabled:opacity-50"
              />
              {passwordError && (
                <p className="text-red-400 text-xs mt-1">{passwordError}</p>
              )}
            </div>
          )}
        </div>

        <div className="px-5 pt-3 pb-3 border-t border-white/5 flex space-x-2">
          <button
            onClick={() => settle(false, pending.id)}
            disabled={isVerifying || buttonsLocked}
            className="flex-1 bg-gray-800 hover:bg-gray-700 text-white py-3 rounded-xl text-sm font-bold transition-colors disabled:opacity-50"
          >
            Rechazar
          </button>
          <button
            onClick={handleApprove}
            disabled={
              (requiresPassword && (!password || isLockedOut)) ||
              isVerifying ||
              buttonsLocked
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

        <p className="text-[10px] text-gray-500 text-center pb-3">
          Se rechazará automáticamente en {requiresPassword ? '120' : '60'} segundos
        </p>
      </div>
    </div>
  );
}
