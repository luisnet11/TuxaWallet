import { useState, useEffect } from 'react';
import { X, Download, Lock, AlertTriangle, ShieldCheck } from 'lucide-react';
import { useWalletStore } from '../store/useWalletStore.js';
import { useAddressBookStore } from '../store/useAddressBookStore.js';
import { unlockWallet } from '../vault/walletVault.js';
import { validatePasswordStrength } from '../vault/crypto.service.js';
import { createBackupFile } from '../services/backup.service.js';
import PasswordInput from './PasswordInput.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — ExportBackupModal (v2 — FIX M4: incluye accounts metadata)
 * ============================================================================
 *  CAMBIOS v2:
 *    - FIX M4: `dataToBackup` ahora incluye `accounts: walletState.vaultBlob.
 *      accounts`. Sin esto, las cuentas adicionales (Cuenta 1, Cuenta 2, ...)
 *      se perdían al restaurar (solo se restauraba Cuenta 0).
 * ============================================================================
 */

const MAX_ATTEMPTS = 3;
const LOCKOUT_MS = 60 * 1000;
const LOCKOUT_KEY = 'tuxa_export_lockout_until';
const ATTEMPTS_KEY = 'tuxa_export_failed_attempts';

export default function ExportBackupModal({ isOpen, onClose }) {
  const [masterPassword, setMasterPassword] = useState('');
  const [showMasterPassword, setShowMasterPassword] = useState(false);
  const [backupPassword, setBackupPassword] = useState('');
  const [confirmBackupPassword, setConfirmBackupPassword] = useState('');
  const [error, setError] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);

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

  useEffect(() => {
    if (!isOpen) {
      setMasterPassword('');
      setBackupPassword('');
      setConfirmBackupPassword('');
      setError('');
      setShowMasterPassword(false);
    }
  }, [isOpen]);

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

  const isLockedOut = lockoutUntil > Date.now();
  const validation = validatePasswordStrength(backupPassword);
  const passwordsMatch =
    backupPassword === confirmBackupPassword && backupPassword.length > 0;
  const canSubmit =
    !isLockedOut &&
    !isProcessing &&
    masterPassword.length > 0 &&
    validation.valid &&
    passwordsMatch;

  const handleExport = async (e) => {
    e.preventDefault();
    setError('');
    if (!canSubmit) return;

    setIsProcessing(true);

    const { vaultBlob } = useWalletStore.getState();
    if (!vaultBlob) {
      setError('No hay billetera.');
      setIsProcessing(false);
      return;
    }

    let mnemonic;
    try {
      const result = await unlockWallet(vaultBlob, masterPassword);
      mnemonic = result.mnemonic;
    } catch {
      const newAttempts = failedAttempts + 1;
      setFailedAttempts(newAttempts);
      localStorage.setItem(ATTEMPTS_KEY, String(newAttempts));

      if (newAttempts >= MAX_ATTEMPTS) {
        const unlockTime = Date.now() + LOCKOUT_MS;
        setLockoutUntil(unlockTime);
        setTimeLeft(Math.floor(LOCKOUT_MS / 1000));
        localStorage.setItem(LOCKOUT_KEY, String(unlockTime));
        setError('Demasiados intentos fallidos. Por seguridad, espera 60s.');
      } else {
        setError(
          `Contraseña maestra incorrecta. ${MAX_ATTEMPTS - newAttempts} intento(s) restante(s).`
        );
      }
      setIsProcessing(false);
      return;
    }

    try {
      const walletState = useWalletStore.getState();
      const { contacts } = useAddressBookStore.getState();

      const dataToBackup = {
        // ← FIX M4: incluir accounts metadata del vaultBlob
        accounts: walletState.vaultBlob?.accounts || [],
        trackedTokens: walletState.trackedTokens,
        favoriteTokens: walletState.favoriteTokens,
        hiddenTokens: walletState.hiddenTokens,
        fiatCurrency: walletState.fiatCurrency,
        addressBook: contacts,
      };

      const encryptedFile = await createBackupFile(dataToBackup, backupPassword, mnemonic);

      const blob = new Blob([JSON.stringify(encryptedFile, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tuxawallet-backup-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setFailedAttempts(0);
      setLockoutUntil(0);
      localStorage.removeItem(ATTEMPTS_KEY);
      localStorage.removeItem(LOCKOUT_KEY);

      alert('¡Respaldo generado y descargado con éxito!');
      onClose();
    } catch (err) {
      setError('Error al generar el respaldo: ' + (err?.message || 'Desconocido'));
    } finally {
      setIsProcessing(false);
    }
  };

  const handleClose = () => {
    if (isProcessing) return;
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-black/90 flex items-center justify-center p-4 z-50"
      onClick={handleClose}
    >
      <div
        className="bg-gray-900 border border-white/10 rounded-2xl w-full max-w-sm p-6 shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-lg font-bold">Exportar Respaldo</h2>
          <button
            onClick={handleClose}
            disabled={isProcessing}
            className="text-gray-400 hover:text-white disabled:opacity-50"
          >
            <X size={20} />
          </button>
        </div>

        <div className="bg-blue-500/10 border border-blue-500/20 p-3 rounded-lg mb-4 flex items-start space-x-2">
          <ShieldCheck size={16} className="text-blue-400 shrink-0 mt-0.5" />
          <p className="text-xs text-blue-200">
            El respaldo incluirá tu semilla, contactos, tokens <strong>y todas tus cuentas</strong>. Se descargará un archivo cifrado con la contraseña que elijas a continuación.
          </p>
        </div>

        <form onSubmit={handleExport} className="space-y-4">
          <div>
            <div className="bg-yellow-500/10 border border-yellow-500/20 p-3 rounded-lg mb-3 flex items-start space-x-2">
              <AlertTriangle size={16} className="text-yellow-500 shrink-0 mt-0.5" />
              <p className="text-xs text-yellow-200">
                Ingresa tu <strong>contraseña maestra</strong> para autorizar la exportación. Máximo {MAX_ATTEMPTS} intentos.
              </p>
            </div>
            <label className="block text-sm font-medium text-gray-300 mb-2">
              Contraseña maestra
            </label>
            <div className="relative">
              <input
                type={showMasterPassword ? 'text' : 'password'}
                value={masterPassword}
                onChange={(e) => setMasterPassword(e.target.value)}
                disabled={isLockedOut || isProcessing}
                placeholder={
                  isLockedOut ? `Bloqueado (${timeLeft}s)` : 'Tu contraseña maestra'
                }
                className="w-full px-4 py-3 pr-16 bg-gray-950 border border-yellow-500/30 rounded-lg focus:outline-none focus:ring-2 focus:ring-yellow-500 text-white placeholder-gray-500 disabled:opacity-50 disabled:cursor-not-allowed"
              />
              <button
                type="button"
                onClick={() => setShowMasterPassword(!showMasterPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white text-xs"
              >
                {showMasterPassword ? 'Ocultar' : 'Ver'}
              </button>
            </div>
          </div>

          <div className="border-t border-white/5 pt-4">
            <p className="text-xs text-gray-400 mb-3 flex items-center gap-1">
              <Lock size={12} />
              Nueva contraseña para cifrar el archivo
            </p>

            <PasswordInput
              label="Contraseña del respaldo"
              value={backupPassword}
              onChange={(e) => setBackupPassword(e.target.value)}
              placeholder="Mínimo 12 caracteres"
              isValid={validation.valid}
            />
            <PasswordInput
              label="Confirmar contraseña"
              value={confirmBackupPassword}
              onChange={(e) => setConfirmBackupPassword(e.target.value)}
              placeholder="Repite la contraseña"
              isValid={passwordsMatch}
            />

            <div className="bg-gray-950/50 border border-gray-800 p-3 rounded-lg">
              <p className="text-xs text-gray-400 mb-2 font-semibold">Requisitos:</p>
              <ul className="text-xs space-y-1">
                {validation.errors.length === 0 ? (
                  <li className="text-green-400">✓ Todos los requisitos cumplidos</li>
                ) : (
                  validation.errors.map((err, i) => (
                    <li key={i} className="text-red-400">✗ {err}</li>
                  ))
                )}
                {!passwordsMatch && backupPassword.length > 0 && (
                  <li className="text-red-400">✗ Las contraseñas no coinciden</li>
                )}
              </ul>
            </div>
          </div>

          {error && (
            <div className="bg-red-900/50 border border-red-500 text-red-200 p-3 rounded-lg text-sm">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center space-x-2"
          >
            <Download size={16} />
            <span>
              {isProcessing
                ? 'Generando...'
                : isLockedOut
                  ? `Espera ${timeLeft}s`
                  : 'Generar y Descargar'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
