import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft, ChevronRight,
  Edit2, Check, Eye, Key, Globe, User, AlertTriangle, X, Download,
  Clock, ShieldCheck, Link2, Copy, Trash2, Plus,
} from 'lucide-react';
import { useWalletStore } from '../../store/useWalletStore.js';
import { useAddressBookStore } from '../../store/useAddressBookStore.js';
import { useProviderPermissionsStore } from '../../store/useProviderPermissionsStore.js';
import { createBackupFile } from '../../services/backup.service.js';
import { tuxaProvider } from '../../services/walletProvider.js';
import { findFiatByCode } from '../../config/fiats.config.js';
import FiatSelectorModal from '../../components/FiatSelectorModal.jsx';
import AccountAvatar from '../../components/AccountAvatar.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — Settings (v5 — rewrite matching mockup Gemini)
 * ============================================================================
 *  CAMBIOS v5 (Fase 2 accounts + mockup Gemini):
 *    - REDISEÑO visual: header con subtitle "Red Tuxachain • Activa"
 *    - Fiat: dropdown que abre FiatSelectorModal (antes radios apilados)
 *    - Cuentas: rename inline con FIX (e.stopPropagation en actions) +
 *      delete button + copy address + "+ Añadir" en header
 *    - Auto-lock: native <select> (antes radios)
 *    - Modo seguro: toggle + status "Activado"/"Desactivado"
 *    - DApps: empty state cuando no hay; lista cuando hay
 *    - Seed phrase: row sobria (no caja roja grande)
 *    - Filtra cuentas hidden en la lista
 * ============================================================================
 */

const MAX_SEED_ATTEMPTS = 3;
const SEED_LOCKOUT_MS = 5 * 60 * 1000;
const SEED_LOCKOUT_KEY = 'tuxa_seed_lockout_until';
const SEED_ATTEMPTS_KEY = 'tuxa_seed_failed_attempts';

const AUTO_LOCK_OPTIONS = [
  { value: 1, label: '1 minuto' },
  { value: 5, label: '5 minutos' },
  { value: 15, label: '15 minutos' },
  { value: 30, label: '30 minutos' },
  { value: null, label: 'Nunca' },
];

export default function Settings() {
  const navigate = useNavigate();
  const {
    vaultBlob, activeAccount, setActiveAccount, updateAccountName,
    fiatCurrency, setFiatCurrency,
    getMnemonicForBackup,
    autoLockMinutes, setAutoLockMinutes,
    requirePasswordOnSign, setRequirePasswordOnSign,
    addNewAccount, deleteAccount,
  } = useWalletStore();
  const { contacts } = useAddressBookStore();
  const connectedDapps = useProviderPermissionsStore((s) => s.connectedDapps);

  // UI state
  const [editingIndex, setEditingIndex] = useState(null);
  const [editName, setEditName] = useState('');
  const [showFiatModal, setShowFiatModal] = useState(false);
  const [copiedAddress, setCopiedAddress] = useState(null);

  // Seed modal state
  const [showSeedModal, setShowSeedModal] = useState(false);
  const [password, setPassword] = useState('');
  const [seedError, setSeedError] = useState('');
  const [revealedMnemonic, setRevealedMnemonic] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [seedFailedAttempts, setSeedFailedAttempts] = useState(0);
  const [seedLockoutUntil, setSeedLockoutUntil] = useState(0);
  const [seedTimeLeft, setSeedTimeLeft] = useState(0);

  // Seed lockout persistence + countdown
  useEffect(() => {
    const storedLockout = localStorage.getItem(SEED_LOCKOUT_KEY);
    const storedAttempts = localStorage.getItem(SEED_ATTEMPTS_KEY);
    if (storedLockout && Number(storedLockout) > Date.now()) {
      setSeedLockoutUntil(Number(storedLockout));
    }
    if (storedAttempts) {
      setSeedFailedAttempts(Number(storedAttempts));
    }
  }, []);

  useEffect(() => {
    if (seedLockoutUntil <= Date.now()) return;
    const interval = setInterval(() => {
      const remaining = Math.ceil((seedLockoutUntil - Date.now()) / 1000);
      if (remaining <= 0) {
        setSeedLockoutUntil(0);
        setSeedFailedAttempts(0);
        localStorage.removeItem(SEED_LOCKOUT_KEY);
        localStorage.removeItem(SEED_ATTEMPTS_KEY);
        clearInterval(interval);
      } else {
        setSeedTimeLeft(remaining);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [seedLockoutUntil]);

  const isSeedLockedOut = seedLockoutUntil > Date.now();

  // Account handlers
  const startEdit = (acc) => {
    setEditingIndex(acc.index);
    setEditName(acc.name || `Cuenta ${acc.index}`);
  };

  const saveEdit = (index) => {
    if (editName.trim()) {
      updateAccountName(index, editName.trim());
    }
    setEditingIndex(null);
    setEditName('');
  };

  const cancelEdit = () => {
    setEditingIndex(null);
    setEditName('');
  };

  const handleDelete = (index, name) => {
    const visible = (vaultBlob?.accounts || []).filter((a) => !a.hidden);
    if (visible.length <= 1) {
      alert('No puedes ocultar la última cuenta visible.');
      return;
    }
    const confirmed = window.confirm(
      `¿Ocultar "${name || `Cuenta ${index}`}"?\n\nLa cuenta se ocultará de la lista. No aparecerá en el menú de cuentas.\n\n¿Continuar?`
    );
    if (!confirmed) return;
    deleteAccount(index);
    setEditingIndex(null);
    setEditName('');
  };

  const handleCopyAddress = (address) => {
    if (!address) return;
    navigator.clipboard.writeText(address);
    setCopiedAddress(address);
    setTimeout(() => setCopiedAddress((a) => (a === address ? null : a)), 2000);
  };

  const handleAddAccount = () => {
    addNewAccount();
  };

  // Auto-lock handler
  const handleAutoLockChange = (value) => {
    if (value === null) {
      const confirmed = window.confirm(
        '⚠️ ADVERTENCIA\n\nCon "Nunca", la billetera NO se bloqueará automáticamente por inactividad.\n\nCualquier persona con acceso a tu dispositivo podrá ver y usar tus fondos.\n\n¿Estás seguro?'
      );
      if (!confirmed) return;
    }
    setAutoLockMinutes(value);
  };

  // Seed handlers
  const handleRevealSeed = async (e) => {
    e.preventDefault();
    setSeedError('');
    if (isSeedLockedOut) return;

    setIsVerifying(true);
    try {
      const mnemonic = await getMnemonicForBackup(password);
      setRevealedMnemonic(mnemonic);
      setPassword('');
      setSeedFailedAttempts(0);
      localStorage.removeItem(SEED_LOCKOUT_KEY);
      localStorage.removeItem(SEED_ATTEMPTS_KEY);
    } catch (err) {
      const newAttempts = seedFailedAttempts + 1;
      setSeedFailedAttempts(newAttempts);
      localStorage.setItem(SEED_ATTEMPTS_KEY, String(newAttempts));

      if (newAttempts >= MAX_SEED_ATTEMPTS) {
        const unlockTime = Date.now() + SEED_LOCKOUT_MS;
        setSeedLockoutUntil(unlockTime);
        setSeedTimeLeft(Math.floor(SEED_LOCKOUT_MS / 1000));
        localStorage.setItem(SEED_LOCKOUT_KEY, String(unlockTime));
        setSeedError('Demasiados intentos fallidos. Por seguridad, espera 5 minutos.');
      } else {
        setSeedError(
          `Contraseña incorrecta. ${MAX_SEED_ATTEMPTS - newAttempts} intento(s) restante(s).`
        );
      }
    } finally {
      setIsVerifying(false);
    }
  };

  const closeSeedModal = () => {
    setShowSeedModal(false);
    setRevealedMnemonic('');
    setPassword('');
    setSeedError('');
  };

  // Backup handler
  const handleExportBackup = async () => {
    const pwd = prompt('Crea una contraseña segura para cifrar el archivo de respaldo:');
    if (!pwd) return;

    try {
      const walletState = useWalletStore.getState();
      const bookState = useAddressBookStore.getState();

      const mnemonic = walletState.mnemonicSession;
      if (!mnemonic) {
        throw new Error('No se pudo acceder a la semilla. Vuelve a desbloquear la billetera.');
      }

      const dataToBackup = {
        trackedTokens: walletState.trackedTokens,
        favoriteTokens: walletState.favoriteTokens,
        hiddenTokens: walletState.hiddenTokens,
        fiatCurrency: walletState.fiatCurrency,
        addressBook: bookState.contacts,
      };

      const encryptedFile = await createBackupFile(dataToBackup, pwd, mnemonic);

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

      alert('¡Respaldo generado y descargado con éxito!');
    } catch (err) {
      alert('Error al generar el respaldo: ' + (err?.message || 'Desconocido'));
    }
  };

  // DApps handlers
  const handleDisconnectDapp = (origin) => {
    if (tuxaProvider) {
      tuxaProvider.disconnect(origin);
    }
  };

  const handleDisconnectAllDapps = () => {
    const confirmed = window.confirm(
      '¿Desconectar todas las DApps? Tendrán que volver a solicitar acceso.'
    );
    if (!confirmed) return;
    if (tuxaProvider) {
      tuxaProvider.disconnectAll();
    }
  };

  // Derived
  const visibleAccounts = (vaultBlob?.accounts || []).filter((a) => !a.hidden);
  const currentFiat = findFiatByCode(fiatCurrency) || {
    code: 'usd',
    name: 'Dólar Estadounidense',
  };
  const activeAutoLock = AUTO_LOCK_OPTIONS.find((o) => o.value === autoLockMinutes);
  
return (
  <div className="max-w-md mx-auto min-h-screen bg-gray-950 text-white flex flex-col relative pb-10">
    {/* Header */}
    <header className="p-4 flex items-center justify-between bg-gray-950 z-10 sticky top-0 border-b border-white/5">
      <button
        onClick={() => navigate('/dashboard')}
        className="p-2 bg-gray-900 rounded-lg hover:bg-gray-800 transition-colors"
      >
        <ChevronLeft size={20} />
      </button>
      <div className="flex flex-col items-center flex-1">
        <h1 className="text-lg font-bold">Ajustes</h1>
        <p className="text-[10px] text-gray-500 flex items-center gap-1">
          Red Tuxachain
          <span className="text-green-400">•</span>
          <span className="text-green-400">Activa</span>
        </p>
      </div>
      <div className="w-10"></div>
    </header>

    <main className="flex-1 px-4 py-6 overflow-y-auto space-y-6">
      {/* GENERAL */}
      <section>
        <div className="flex items-center space-x-2 mb-3">
          <Globe size={16} className="text-purple-400" />
          <h2 className="text-xs font-bold text-gray-400 uppercase tracking-wider">
            General
          </h2>
        </div>
        <div className="bg-gray-900 border border-white/5 rounded-2xl divide-y divide-white/5">
          {/* Moneda principal → abre FiatSelectorModal */}
          <button
            onClick={() => setShowFiatModal(true)}
            className="w-full flex items-center justify-between p-4 hover:bg-white/5 transition-colors text-left"
          >
            <div className="flex-1">
              <p className="text-sm font-medium text-white">Moneda principal</p>
              <p className="text-xs text-gray-400 mt-0.5">
                {currentFiat.code.toUpperCase()} - {currentFiat.name}
              </p>
            </div>
            <div className="flex items-center space-x-2 text-purple-400">
              <span className="text-xs font-medium">Cambiar</span>
              <ChevronRight size={16} className="text-gray-600" />
            </div>
          </button>
          {/* Red predeterminada (info) */}
          <div className="flex items-center justify-between p-4">
            <div>
              <p className="text-sm font-medium text-white">Red predeterminada</p>
              <p className="text-xs text-gray-400 mt-0.5">Tuxachain (Única)</p>
            </div>
            <span className="text-xs text-gray-500 bg-gray-800 px-2 py-1 rounded">
              Mainnet
            </span>
          </div>
        </div>
      </section>

      {/* MIS CUENTAS */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center space-x-2">
            <User size={16} className="text-purple-400" />
            <h2 className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              Mis Cuentas ({visibleAccounts.length})
            </h2>
          </div>
          <button
            onClick={handleAddAccount}
            className="flex items-center space-x-1 text-xs text-purple-400 hover:text-purple-300 bg-purple-600/10 px-2 py-1 rounded-full transition-colors"
          >
            <Plus size={12} />
            <span>Añadir</span>
          </button>
        </div>
        <div className="bg-gray-900 border border-white/5 rounded-2xl overflow-hidden">
          {visibleAccounts.map((acc, idx) => {
            const isEditing = editingIndex === acc.index;
            const isActive = activeAccount?.index === acc.index;
            return (
              <div
                key={acc.index}
                className={idx !== visibleAccounts.length - 1 ? 'border-b border-white/5' : ''}
              >
                {isEditing ? (
                  /* EDIT MODE */
                  <div className="p-4 space-y-3">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveEdit(acc.index);
                        if (e.key === 'Escape') cancelEdit();
                      }}
                      className="w-full bg-gray-950 border border-white/10 rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-purple-500"
                      autoFocus
                      placeholder="Nombre de la cuenta"
                    />
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] text-gray-500 font-mono truncate flex-1">
                        {acc.address}
                      </p>
                      <div className="flex space-x-1 ml-2 shrink-0">
                        <button
                          onClick={() => saveEdit(acc.index)}
                          className="p-2 bg-green-600/20 text-green-400 rounded-lg hover:bg-green-600/30"
                          title="Guardar"
                        >
                          <Check size={14} />
                        </button>
                        <button
                          onClick={() => handleDelete(acc.index, acc.name)}
                          className="p-2 bg-red-600/20 text-red-400 rounded-lg hover:bg-red-600/30"
                          title="Ocultar cuenta"
                        >
                          <Trash2 size={14} />
                        </button>
                        <button
                          onClick={cancelEdit}
                          className="p-2 bg-gray-800 text-gray-400 rounded-lg hover:bg-gray-700"
                          title="Cancelar"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* VIEW MODE */
                  <div className="flex items-center justify-between p-3">
                    <button
                      onClick={() => setActiveAccount(acc.index)}
                      disabled={isActive}
                      className="flex-1 flex items-center space-x-3 text-left min-w-0"
                    >
                      <AccountAvatar address={acc.address} size={36} />
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-sm text-white truncate">
                          {acc.name || `Cuenta ${acc.index}`}
                        </p>
                        <p className="text-xs text-gray-400 font-mono truncate">
                          {acc.address.slice(0, 6)}...{acc.address.slice(-4)}
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center space-x-1 shrink-0">
                      {isActive && (
                        <span className="text-[10px] bg-purple-600/20 text-purple-400 px-2 py-1 rounded-full font-bold mr-1">
                          Activa
                        </span>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopyAddress(acc.address);
                        }}
                        className="p-2 text-gray-400 hover:text-white bg-gray-800 rounded-lg"
                        title="Copiar dirección"
                      >
                        {copiedAddress === acc.address ? (
                          <Check size={14} className="text-green-400" />
                        ) : (
                          <Copy size={14} />
                        )}
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          startEdit(acc);
                        }}
                        className="p-2 text-gray-400 hover:text-white bg-gray-800 rounded-lg"
                        title="Editar nombre"
                      >
                        <Edit2 size={14} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* SEGURIDAD */}
      <section>
        <div className="flex items-center space-x-2 mb-3">
          <Key size={16} className="text-red-400" />
          <h2 className="text-xs font-bold text-gray-400 uppercase tracking-wider">
            Seguridad
          </h2>
        </div>
        <div className="bg-gray-900 border border-white/5 rounded-2xl divide-y divide-white/5">
          {/* Frase semilla — row sobria */}
          <div className="p-4">
            <div className="flex items-center justify-between mb-2">
              <div className="flex-1">
                <p className="text-sm font-medium text-white flex items-center gap-1.5">
                  <Key size={14} className="text-red-400" />
                  Frase Semilla de Respaldo
                </p>
                <p className="text-xs text-gray-400 mt-0.5">
                  Llave maestra de tu billetera
                </p>
              </div>
            </div>
            <button
              onClick={() => setShowSeedModal(true)}
              disabled={isSeedLockedOut}
              className="w-full bg-red-600/15 hover:bg-red-600/25 text-red-400 border border-red-500/30 font-bold py-2 rounded-lg transition-colors flex items-center justify-center space-x-2 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Eye size={14} />
              <span>
                {isSeedLockedOut ? `Bloqueado (${seedTimeLeft}s)` : 'Revelar Frase'}
              </span>
            </button>
          </div>

          {/* Auto-bloqueo — native select */}
          <div className="p-4 flex items-center justify-between">
            <div className="flex-1">
              <p className="text-sm font-medium text-white flex items-center gap-1.5">
                <Clock size={14} className="text-purple-400" />
                Auto-bloqueo
              </p>
              <p className="text-xs text-gray-400 mt-0.5">
                Tiempo de inactividad antes de bloquear
              </p>
            </div>
            <select
              value={autoLockMinutes === null ? 'never' : String(autoLockMinutes)}
              onChange={(e) => {
                const val = e.target.value;
                handleAutoLockChange(val === 'never' ? null : Number(val));
              }}
              className="bg-gray-950 border border-white/10 rounded-lg px-3 py-2 text-sm text-white outline-none focus:ring-1 focus:ring-purple-500 cursor-pointer shrink-0 ml-2"
            >
              {AUTO_LOCK_OPTIONS.map((opt) => (
                <option
                  key={String(opt.value)}
                  value={opt.value === null ? 'never' : String(opt.value)}
                >
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Modo seguro */}
          <div className="p-4">
            <button
              onClick={() => setRequirePasswordOnSign(!requirePasswordOnSign)}
              className="w-full flex items-center justify-between text-left"
            >
              <div className="flex-1">
                <p className="text-sm font-medium text-white flex items-center gap-1.5">
                  <ShieldCheck size={14} className="text-yellow-400" />
                  Modo seguro
                </p>
                <p className="text-xs text-gray-400 mt-0.5">
                  Confirmación al firmar
                </p>
              </div>
              <div className="flex items-center space-x-2 shrink-0">
                <span
                  className={`text-xs font-bold ${
                    requirePasswordOnSign ? 'text-yellow-400' : 'text-gray-500'
                  }`}
                >
                  {requirePasswordOnSign ? 'Activado' : 'Desactivado'}
                </span>
                <div
                  className={`w-12 h-6 rounded-full transition-colors flex items-center px-1 ${
                    requirePasswordOnSign ? 'bg-yellow-500' : 'bg-gray-700'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white transition-transform ${
                      requirePasswordOnSign ? 'translate-x-6' : ''
                    }`}
                  />
                </div>
              </div>
            </button>
            <p className="text-xs text-gray-500 mt-2 leading-relaxed">
              {requirePasswordOnSign
                ? 'Requiere contraseña en cada firma o envío.'
                : 'Las firmas usan el auto-bloqueo como referencia.'}
            </p>
          </div>
        </div>
      </section>
      
        {/* DAPPS CONECTADAS */}
        <section>
          <div className="flex items-center space-x-2 mb-3">
            <Link2 size={16} className="text-blue-400" />
            <h2 className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              DApps Conectadas
            </h2>
          </div>
          <div className="bg-gray-900 border border-white/5 rounded-2xl p-4">
            {connectedDapps.length === 0 ? (
              <>
                <p className="text-sm font-medium text-white">Sin DApps activas</p>
                <p className="text-xs text-gray-400 mt-1">
                  No hay DApps conectadas. Los permisos expiran automáticamente a los 30 min.
                </p>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  {connectedDapps.map((dapp) => (
                    <div
                      key={dapp.origin}
                      className="flex items-center justify-between p-3 bg-gray-950 rounded-xl"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-white truncate">
                          {dapp.origin}
                        </p>
                        <p className="text-[10px] text-gray-500">
                          Conectada desde{' '}
                          {new Date(dapp.connectedAt).toLocaleTimeString('es-ES', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                      <button
                        onClick={() => handleDisconnectDapp(dapp.origin)}
                        className="p-2 text-red-400 hover:bg-red-500/10 rounded-lg shrink-0"
                        aria-label="Desconectar"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  onClick={handleDisconnectAllDapps}
                  className="w-full mt-3 bg-red-600/20 hover:bg-red-600/30 text-red-400 font-bold py-2 rounded-lg text-xs transition-colors"
                >
                  Desconectar todas
                </button>
                <p className="text-[10px] text-gray-500 mt-3 leading-tight">
                  Los permisos expiran automáticamente a los 30 minutos.
                </p>
              </>
            )}
          </div>
        </section>

        {/* RESPALDO */}
        <section>
          <div className="flex items-center space-x-2 mb-3">
            <Download size={16} className="text-blue-400" />
            <h2 className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              Respaldo de Billetera
            </h2>
          </div>
          <div className="bg-gray-900 border border-white/5 rounded-2xl p-4">
            <p className="text-sm font-medium text-white">Respaldo Cifrado</p>
            <p className="text-xs text-gray-400 mt-1 mb-3">
              Incluye acceso a la billetera, contactos y tokens. Descarga un archivo cifrado.
            </p>
            <button
              onClick={handleExportBackup}
              className="w-full bg-blue-600/20 hover:bg-blue-600/30 text-blue-400 font-bold py-2.5 rounded-lg transition-colors flex items-center justify-center space-x-2 text-sm"
            >
              <Download size={16} />
              <span>Exportar Respaldo Cifrado</span>
            </button>
          </div>
        </section>
      </main>

      {/* Fiat Selector Modal */}
      <FiatSelectorModal
        isOpen={showFiatModal}
        onClose={() => setShowFiatModal(false)}
        currentFiat={fiatCurrency}
        onSelect={(code) => setFiatCurrency(code)}
      />

      {/* Seed Phrase Modal */}
      {showSeedModal && (
        <div className="fixed inset-0 bg-black/90 flex items-center justify-center p-4 z-50">
          <div className="bg-gray-900 border border-white/10 rounded-2xl w-full max-w-sm p-6 shadow-2xl">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-bold">Frase Semilla</h2>
              <button
                onClick={closeSeedModal}
                className="text-gray-400 hover:text-white"
              >
                <X size={20} />
              </button>
            </div>

            {!revealedMnemonic ? (
              <form onSubmit={handleRevealSeed} className="space-y-4">
                <div className="flex items-start space-x-2 bg-yellow-500/10 border border-yellow-500/20 p-3 rounded-lg">
                  <AlertTriangle size={16} className="text-yellow-500 shrink-0 mt-0.5" />
                  <p className="text-xs text-yellow-200">
                    Asegúrate de estar en un lugar privado. Cualquier persona que vea estas palabras podrá robar tus fondos.
                  </p>
                </div>
                <div>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      isSeedLockedOut
                        ? `Bloqueado (${seedTimeLeft}s)`
                        : 'Contraseña maestra'
                    }
                    disabled={isSeedLockedOut}
                    className="w-full bg-gray-950 border border-white/10 rounded-xl p-3 text-sm focus:ring-1 focus:ring-red-500 outline-none disabled:opacity-50"
                    autoFocus
                  />
                  {seedError && (
                    <p className="text-red-400 text-xs mt-1">{seedError}</p>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={!password || isVerifying || isSeedLockedOut}
                  className="w-full bg-red-600 hover:bg-red-500 text-white font-bold py-3 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isVerifying
                    ? 'Verificando...'
                    : isSeedLockedOut
                      ? `Espera ${seedTimeLeft}s`
                      : 'Verificar y Revelar'}
                </button>
              </form>
            ) : (
              <div>
                <div className="bg-gray-950 border border-red-500/30 rounded-xl p-4 mb-4">
                  <div className="grid grid-cols-3 gap-2">
                    {revealedMnemonic.split(' ').map((word, i) => (
                      <div
                        key={i}
                        className="bg-gray-800 p-1.5 rounded text-center text-xs font-mono"
                      >
                        <span className="text-gray-500 mr-1">{i + 1}.</span>
                        {word}
                      </div>
                    ))}
                  </div>
                </div>
                <button
                  onClick={closeSeedModal}
                  className="w-full bg-gray-800 hover:bg-gray-700 text-white font-bold py-3 rounded-xl transition-colors"
                >
                  Ocultar y Cerrar
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
