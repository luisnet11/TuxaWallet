import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  Edit2,
  Check,
  Eye,
  Key,
  Globe,
  User,
  AlertTriangle,
  X,
  Download,
  Clock,
  ShieldCheck,
  Link2,
} from 'lucide-react';
import { useWalletStore } from '../../store/useWalletStore.js';
import { useAddressBookStore } from '../../store/useAddressBookStore.js';
import { useProviderPermissionsStore } from '../../store/useProviderPermissionsStore.js';
import { createBackupFile } from '../../services/backup.service.js';
import { tuxaProvider } from '../../services/walletProvider.js';
import AccountAvatar from '../../components/AccountAvatar.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — Settings (v4 — paranoid mode + DApps conectadas)
 * ============================================================================
 *  CAMBIOS v4 (Tier 2 — Items 9 + 10b):
 *    - NUEVA sección "Confirmación al Firmar" (toggle requirePasswordOnSign).
 *    - NUEVA sección "DApps Conectadas" (lista + desconectar individual/todas).
 *
 *  CAMBIOS v3 (Tier 2 — Item 8): Auto-bloqueo configurable.
 *  CAMBIOS v2 (Tier 1): rate limiting en Reveal Seed.
 * ============================================================================
 */

const MAX_SEED_ATTEMPTS = 3;
const SEED_LOCKOUT_MS = 5 * 60 * 1000;
const SEED_LOCKOUT_KEY = 'tuxa_seed_lockout_until';
const SEED_ATTEMPTS_KEY = 'tuxa_seed_failed_attempts';

const AUTO_LOCK_OPTIONS = [
  { value: 1, label: '1 minuto' },
  { value: 5, label: '5 minutos (recomendado)' },
  { value: 15, label: '15 minutos' },
  { value: 30, label: '30 minutos' },
  { value: null, label: 'Nunca (no recomendado)' },
];

export default function Settings() {
  const navigate = useNavigate();
  const {
    vaultBlob,
    activeAccount,
    setActiveAccount,
    updateAccountName,
    fiatCurrency,
    setFiatCurrency,
    getMnemonicForBackup,
    autoLockMinutes,
    setAutoLockMinutes,
    requirePasswordOnSign,
    setRequirePasswordOnSign,
  } = useWalletStore();
  const { contacts } = useAddressBookStore();
  const connectedDapps = useProviderPermissionsStore((s) => s.connectedDapps);

  const [editingIndex, setEditingIndex] = useState(null);
  const [editName, setEditName] = useState('');
  const [fiat, setFiat] = useState(fiatCurrency);

  const [showSeedModal, setShowSeedModal] = useState(false);
  const [password, setPassword] = useState('');
  const [seedError, setSeedError] = useState('');
  const [revealedMnemonic, setRevealedMnemonic] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);

  const [seedFailedAttempts, setSeedFailedAttempts] = useState(0);
  const [seedLockoutUntil, setSeedLockoutUntil] = useState(0);
  const [seedTimeLeft, setSeedTimeLeft] = useState(0);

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

  const handleSaveName = (index) => {
    if (editName.trim()) {
      updateAccountName(index, editName.trim());
    }
    setEditingIndex(null);
  };

  const handleChangeFiat = (currency) => {
    setFiat(currency);
    setFiatCurrency(currency);
  };

  const handleAutoLockChange = (value) => {
    if (value === null) {
      const confirmed = window.confirm(
        '⚠️ ADVERTENCIA\n\nCon "Nunca", la billetera NO se bloqueará automáticamente por inactividad.\n\nCualquier persona con acceso a tu dispositivo podrá ver y usar tus fondos.\n\n¿Estás seguro?'
      );
      if (!confirmed) return;
    }
    setAutoLockMinutes(value);
  };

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

  // ← NUEVO Tier 2 — Item 10b: handlers de DApps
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

  const FIAT_OPTIONS = [
    { id: 'usd', label: 'USD - Dólar Estadounidense' },
    { id: 'eur', label: 'EUR - Euro' },
    { id: 'ves', label: 'VES - Bolívar Venezolano' },
  ];
 
  return (
    <div className="max-w-md mx-auto min-h-screen bg-gray-950 text-white flex flex-col relative pb-10">
      <header className="p-4 flex items-center space-x-3 bg-gray-950 z-10 sticky top-0 border-b border-white/5">
        <button
          onClick={() => navigate('/dashboard')}
          className="p-2 bg-gray-900 rounded-lg hover:bg-gray-800 transition-colors"
        >
          <ChevronLeft size={20} />
        </button>
        <h1 className="text-xl font-bold">Ajustes</h1>
      </header>

      <main className="flex-1 px-4 py-6 overflow-y-auto">
        {/* SECCIÓN 1: GENERAL */}
        <section className="mb-8">
          <div className="flex items-center space-x-2 mb-4">
            <Globe size={18} className="text-purple-400" />
            <h2 className="text-sm font-bold text-gray-300 uppercase tracking-wider">
              General
            </h2>
          </div>
          <div className="bg-gray-900 border border-white/5 rounded-2xl p-4">
            <p className="text-sm text-gray-400 mb-3">Moneda para mostrar saldos</p>
            <div className="space-y-2">
              {FIAT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => handleChangeFiat(opt.id)}
                  className={`w-full flex items-center justify-between p-3 rounded-xl transition-colors ${
                    fiat === opt.id
                      ? 'bg-purple-600/20 border border-purple-500/30 text-white'
                      : 'bg-gray-950 text-gray-400 hover:bg-gray-800'
                  }`}
                >
                  <span>{opt.label}</span>
                  {fiat === opt.id && (
                    <Check size={16} className="text-purple-400" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* SECCIÓN 2: MIS CUENTAS */}
        <section className="mb-8">
          <div className="flex items-center space-x-2 mb-4">
            <User size={18} className="text-purple-400" />
            <h2 className="text-sm font-bold text-gray-300 uppercase tracking-wider">
              Mis Cuentas
            </h2>
          </div>
          <div className="space-y-2">
            {vaultBlob?.accounts.map((acc) => (
              <div
                key={acc.index}
                className={`bg-gray-900 border rounded-2xl p-4 flex items-center justify-between transition-colors ${
                  activeAccount?.index === acc.index
                    ? 'border-purple-500/50'
                    : 'border-white/5'
                }`}
              >
                <div
                  className="flex items-center space-x-3 flex-1"
                  onClick={() => setActiveAccount(acc.index)}
                >
                  <AccountAvatar address={acc.address} size={36} />
                  <div className="flex-1">
                    {editingIndex === acc.index ? (
                      <div className="flex items-center space-x-2">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="bg-gray-950 border border-white/10 rounded px-2 py-1 text-sm w-full outline-none"
                          autoFocus
                        />
                        <button
                          onClick={() => handleSaveName(acc.index)}
                          className="text-green-400"
                        >
                          <Check size={16} />
                        </button>
                      </div>
                    ) : (
                      <p className="font-bold text-sm">
                        {acc.name || `Cuenta ${acc.index}`}
                      </p>
                    )}
                    <p className="text-xs text-gray-400 font-mono">
                      {acc.address.slice(0, 8)}...{acc.address.slice(-6)}
                    </p>
                  </div>
                </div>

                {activeAccount?.index === acc.index && (
                  <span className="text-[10px] bg-purple-600/20 text-purple-400 px-2 py-1 rounded-full font-bold">
                    Activa
                  </span>
                )}
                <button
                  onClick={() => {
                    setEditingIndex(acc.index);
                    setEditName(acc.name || `Cuenta ${acc.index}`);
                  }}
                  className="p-2 ml-2 text-gray-400 hover:text-white bg-gray-800 rounded-lg"
                >
                  <Edit2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* SECCIÓN 3: SEGURIDAD */}
        <section className="mb-8">
          <div className="flex items-center space-x-2 mb-4">
            <Key size={18} className="text-red-400" />
            <h2 className="text-sm font-bold text-gray-300 uppercase tracking-wider">
              Seguridad
            </h2>
          </div>
          <div className="bg-red-500/10 border border-red-500/20 rounded-2xl p-4">
            <h3 className="font-bold text-red-400 mb-1">Frase Semilla</h3>
            <p className="text-xs text-gray-400 mb-3">
              La frase semilla es la llave maestra de tu billetera. Nunca la compartas con nadie.
            </p>
            <button
              onClick={() => setShowSeedModal(true)}
              disabled={isSeedLockedOut}
              className="w-full bg-red-600/20 hover:bg-red-600/30 text-red-300 font-bold py-3 rounded-xl transition-colors flex items-center justify-center space-x-2 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Eye size={18} />
              <span>
                {isSeedLockedOut
                  ? `Bloqueado (${seedTimeLeft}s)`
                  : 'Revelar Frase Semilla'}
              </span>
            </button>
          </div>
        </section>

        {/* SECCIÓN 4: AUTO-BLOQUEO */}
        <section className="mb-8">
          <div className="flex items-center space-x-2 mb-4">
            <Clock size={18} className="text-purple-400" />
            <h2 className="text-sm font-bold text-gray-300 uppercase tracking-wider">
              Auto-bloqueo
            </h2>
          </div>
          <div className="bg-gray-900 border border-white/5 rounded-2xl p-4">
            <p className="text-xs text-gray-400 mb-3">
              Tiempo de inactividad antes de bloquear la billetera automáticamente.
            </p>
            <div className="space-y-2">
              {AUTO_LOCK_OPTIONS.map((opt) => (
                <button
                  key={String(opt.value)}
                  onClick={() => handleAutoLockChange(opt.value)}
                  className={`w-full flex items-center justify-between p-3 rounded-xl transition-colors ${
                    autoLockMinutes === opt.value
                      ? 'bg-purple-600/20 border border-purple-500/30 text-white'
                      : 'bg-gray-950 text-gray-400 hover:bg-gray-800'
                  }`}
                >
                  <span className="text-sm">{opt.label}</span>
                  {autoLockMinutes === opt.value && (
                    <Check size={16} className="text-purple-400" />
                  )}
                </button>
              ))}
            </div>
            {autoLockMinutes === null && (
              <div className="mt-3 flex items-start space-x-2 bg-yellow-500/10 border border-yellow-500/20 p-2 rounded-lg">
                <AlertTriangle size={14} className="text-yellow-400 shrink-0 mt-0.5" />
                <p className="text-[11px] text-yellow-200">
                  Auto-bloqueo desactivado. La billetera solo se bloqueará manualmente.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* SECCIÓN 5: CONFIRMACIÓN AL FIRMAR (NEW Tier 2) */}
        <section className="mb-8">
          <div className="flex items-center space-x-2 mb-4">
            <ShieldCheck size={18} className="text-yellow-400" />
            <h2 className="text-sm font-bold text-gray-300 uppercase tracking-wider">
              Confirmación al Firmar
            </h2>
          </div>
          <div className="bg-gray-900 border border-white/5 rounded-2xl p-4">
            <button
              onClick={() => setRequirePasswordOnSign(!requirePasswordOnSign)}
              className={`w-full flex items-center justify-between p-3 rounded-xl transition-colors ${
                requirePasswordOnSign
                  ? 'bg-yellow-600/20 border border-yellow-500/30 text-white'
                  : 'bg-gray-950 text-gray-400 hover:bg-gray-800'
              }`}
            >
              <div className="text-left flex-1">
                <p className="text-sm font-medium">Modo seguro</p>
                <p className="text-xs text-gray-500 mt-0.5">
                  Requiere contraseña en cada firma o envío
                </p>
              </div>
              <div
                className={`w-12 h-6 rounded-full transition-colors flex items-center px-1 shrink-0 ${
                  requirePasswordOnSign ? 'bg-yellow-500' : 'bg-gray-700'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white transition-transform ${
                    requirePasswordOnSign ? 'translate-x-6' : ''
                  }`}
                />
              </div>
            </button>
            {requirePasswordOnSign && (
              <div className="mt-3 flex items-start space-x-2 bg-yellow-500/10 border border-yellow-500/20 p-2 rounded-lg">
                <AlertTriangle size={14} className="text-yellow-400 shrink-0 mt-0.5" />
                <p className="text-[11px] text-yellow-200">
                  Cada firma o envío requerirá tu contraseña maestra.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* SECCIÓN 6: DAPPS CONECTADAS (NEW Tier 2) */}
        <section className="mb-8">
          <div className="flex items-center space-x-2 mb-4">
            <Link2 size={18} className="text-blue-400" />
            <h2 className="text-sm font-bold text-gray-300 uppercase tracking-wider">
              DApps Conectadas
            </h2>
          </div>
          <div className="bg-gray-900 border border-white/5 rounded-2xl p-4">
            {connectedDapps.length === 0 ? (
              <p className="text-xs text-gray-500 text-center py-4">
                No hay DApps conectadas.
              </p>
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
              </>
            )}
            <p className="text-[10px] text-gray-500 mt-3 leading-tight">
              Los permisos expiran automáticamente a los 30 minutos de conectados.
            </p>
          </div>
        </section>

        {/* SECCIÓN 7: RESPALDO */}
        <section className="mb-8">
          <div className="flex items-center space-x-2 mb-4">
            <Download size={18} className="text-blue-400" />
            <h2 className="text-sm font-bold text-gray-300 uppercase tracking-wider">
              Respaldo de Billetera
            </h2>
          </div>
          <div className="bg-gray-900 border border-white/5 rounded-2xl p-4">
            <p className="text-xs text-gray-400 mb-3">
              Descarga un archivo cifrado con tu frase semilla, contactos y tokens. Podrás usarlo para restaurar tu billetera en otro dispositivo.
            </p>
            <button
              onClick={handleExportBackup}
              className="w-full bg-blue-600/20 hover:bg-blue-600/30 text-blue-400 font-bold py-3 rounded-xl transition-colors flex items-center justify-center space-x-2"
            >
              <Download size={18} />
              <span>Exportar Respaldo Cifrado</span>
            </button>
          </div>
        </section>
      </main>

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
