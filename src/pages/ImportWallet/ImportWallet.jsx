import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, Clipboard, AlertCircle, UploadCloud } from 'lucide-react';
import { isAddress } from 'viem';
import { useWalletStore } from '../../store/useWalletStore.js';
import { useAddressBookStore } from '../../store/useAddressBookStore.js';
import { validatePasswordStrength } from '../../vault/crypto.service.js';
import { restoreBackupFile } from '../../services/backup.service.js';
import PasswordInput from '../../components/PasswordInput.jsx';

export default function ImportWallet() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  
  const { importExistingWallet, restoreBackup, isLoading, error, clearError, vaultBlob } = useWalletStore();
  const { restoreContacts } = useAddressBookStore();

  // ← NUEVO: Detectar si venimos desde el modal con una pestaña preseleccionada.
  // Si el usuario eligió "Archivo de Respaldo" en Welcome, la URL trae ?tab=backup
  // y NO tiene sentido mostrarle un selector con la pestaña "Frase Semilla" otra vez.
  const tabFromUrl = searchParams.get('tab'); // 'backup' | 'mnemonic' | null
  const showTabs = !tabFromUrl;                // solo mostramos tabs si NO viene del modal
  const [activeTab, setActiveTab] = useState(tabFromUrl || 'mnemonic');

  // Estados Mnemonic
  const [mnemonic, setMnemonic] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState('');

  // Estados Backup
  const [backupFile, setBackupFile] = useState(null);
  const [backupPassword, setBackupPassword] = useState('');
  const [backupError, setBackupError] = useState('');
  const [isRestoring, setIsRestoring] = useState(false);

  // ← FIX CRÍTICO: Guard de entrada con useRef.
  // BUG ANTERIOR: useEffect con [vaultBlob] reaccionaba al cambio de vaultBlob
  // DURANTE el flujo de restore. Al hacer restoreBackup(...), vaultBlob pasaba
  // de null → objeto, el effect disparaba y mostraba "Ya tienes una billetera",
  // interrumpiendo la restauración (reproducido en incógnito por el Director).
  // SOLUCIÓN: congelar el valor inicial al montar con useRef y evaluar UNA vez.
  const hadVaultOnMount = useRef(!!vaultBlob);
  useEffect(() => {
    if (hadVaultOnMount.current) {
      alert('Ya tienes una billetera creada en este dispositivo. Por seguridad, no puedes crear otra sin borrar la actual.');
      navigate('/welcome', { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const validation = validatePasswordStrength(password);
  const passwordsMatch = password === confirmPassword && password.length > 0;
  const words = mnemonic.trim().split(/\s+/).filter(w => w.length > 0);
  const isValidWordCount = words.length === 12 || words.length === 24;
  const isFormValid = validation.valid && passwordsMatch && isValidWordCount;

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      setMnemonic(text);
    } catch (err) {
      setLocalError('No se pudo acceder al portapapeles. Pega manualmente.');
    }
  };

  const handleImport = async () => {
    setLocalError('');
    clearError();
    if (!isFormValid) return;
    try {
      await importExistingWallet(mnemonic, password);
      navigate('/dashboard', { replace: true }); // ← FIX: replace evita "Atrás" al flujo
    } catch (err) {}
  };

  // --- LÓGICA DE RESPALDO ---
  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target.result);
        setBackupFile(parsed);
        setBackupError('');
      } catch (err) {
        setBackupError('El archivo no es un respaldo válido de TuxaWallet.');
      }
    };
    reader.readAsText(file);
  };

  const handleRestore = async () => {
    if (!backupFile || !backupPassword) return;
    setIsRestoring(true);
    setBackupError('');
    
    try {
      // 1. Descifrar + validar estructura (backup.service.js hace la defensa principal)
      const decryptedData = await restoreBackupFile(backupFile, backupPassword);
      
      // 2. ← NUEVO: Validación redundante (defensa en profundidad)
      if (!decryptedData.vaultBlob || typeof decryptedData.vaultBlob !== 'object') {
        throw new Error('El respaldo no contiene una billetera válida.');
      }
      
      // 3. Restaurar en stores (cada uno hace un único set atómico)
      restoreBackup(decryptedData);
      if (Array.isArray(decryptedData.addressBook) && decryptedData.addressBook.length > 0) {
        restoreContacts(decryptedData.addressBook);
      }
      
      // 4. ← FIX: replace: true evita que "Atrás" reentre al flujo de import
      alert('Respaldo restaurado con éxito. Por favor, ingresa tu contraseña maestra.');
      navigate('/unlock', { replace: true });
    } catch (err) {
      setBackupError(err.message || 'No se pudo restaurar el respaldo.');
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-950 text-white flex flex-col items-center p-6">
      <div className="w-full max-w-md">
        <button onClick={() => navigate('/welcome')} className="text-gray-400 hover:text-purple-400 mb-6 transition-colors">← Atrás</button>
        <h1 className="text-3xl font-bold mb-2">Importar billetera</h1>
        {/* ← NUEVO: subtítulo adaptado según contexto (con o sin tabs) */}
        <p className="text-gray-400 mb-6 text-sm">
          {showTabs
            ? 'Recupera tu acceso usando tu frase secreta o un archivo de respaldo.'
            : (activeTab === 'backup'
                ? 'Restaura tu billetera desde un archivo de respaldo local.'
                : 'Recupera tu billetera usando tus 12 o 24 palabras.')}
        </p>

        {/* ← NUEVO: TABS condicionales. Solo si NO viene desde el modal. */}
        {showTabs && (
          <div className="flex px-1 border-b border-white/10 mb-6">
            <button 
              onClick={() => setActiveTab('mnemonic')} 
              className={`flex-1 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'mnemonic' ? 'border-purple-500 text-purple-400' : 'border-transparent text-gray-500'}`}
            >
              Frase Semilla
            </button>
            <button 
              onClick={() => setActiveTab('backup')} 
              className={`flex-1 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'backup' ? 'border-purple-500 text-purple-400' : 'border-transparent text-gray-500'}`}
            >
              Archivo de Respaldo
            </button>
          </div>
        )}

        {(error || localError) && activeTab === 'mnemonic' && (
          <div className="bg-red-900/50 border border-red-500 text-red-200 p-3 rounded-lg mb-4 text-sm">{localError || error}</div>
        )}

        {/* PESTAÑA 1: FRASE SEMILLA */}
        {activeTab === 'mnemonic' && (
          <>
            <div className="mb-4">
              <div className="flex justify-between items-end mb-2">
                <label className="block text-sm font-medium text-gray-300">Frase secreta</label>
                <button onClick={handlePaste} className="text-xs text-purple-400 hover:text-purple-300 font-semibold">Pegar del portapapeles</button>
              </div>
              <textarea
                value={mnemonic}
                onChange={(e) => setMnemonic(e.target.value)}
                placeholder="Ingresa tus 12 o 24 palabras separadas por espacios..."
                rows={3}
                className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500 text-white placeholder-gray-500 resize-none font-mono text-sm"
              />
              <p className={`text-xs mt-1 ${isValidWordCount ? 'text-green-400' : 'text-gray-500'}`}>
                {words.length} palabras detectadas (se requieren 12 o 24).
              </p>
            </div>

            <PasswordInput label="Nueva Contraseña" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Contraseña para cifrar en este dispositivo" isValid={validation.valid} />
            <PasswordInput label="Confirmar Contraseña" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Repite la contraseña" isValid={passwordsMatch} />

            <div className="bg-gray-900/50 border border-gray-800 p-4 rounded-lg mb-6 mt-2">
              <p className="text-xs text-gray-400 mb-2 font-semibold">Requisitos de la contraseña:</p>
              <ul className="text-xs space-y-1">
                {validation.errors.length === 0 ? <li className="text-green-400">✓ Todos los requisitos cumplidos</li> : validation.errors.map((err, i) => <li key={i} className="text-red-400">✗ {err}</li>)}
                {!passwordsMatch && password.length > 0 && <li className="text-red-400">✗ Las contraseñas no coinciden</li>}
              </ul>
            </div>

            <button onClick={handleImport} disabled={!isFormValid || isLoading} className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-3 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
              {isLoading ? 'Importando billetera...' : 'Importar Billetera'}
            </button>
          </>
        )}

        {/* PESTAÑA 2: ARCHIVO DE RESPALDO */}
        {activeTab === 'backup' && (
          <div className="space-y-4">
            {backupError && <div className="bg-red-900/50 border border-red-500 text-red-200 p-3 rounded-lg text-sm flex items-center gap-2"><AlertCircle size={16}/> {backupError}</div>}

            <div className="bg-gray-900 border border-dashed border-gray-700 rounded-xl p-6 text-center">
              <UploadCloud size={32} className="mx-auto text-gray-500 mb-2" />
              <p className="text-sm text-gray-300 mb-2">Selecciona tu archivo .json de respaldo</p>
              <input type="file" accept=".json" onChange={handleFileUpload} className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-purple-600/20 file:text-purple-400 hover:file:bg-purple-600/40 cursor-pointer" />
            </div>

            {backupFile && (
              <div className="bg-green-500/10 border border-green-500/20 text-green-400 p-3 rounded-lg text-sm flex items-center gap-2">
                <AlertCircle size={16}/> Archivo cargado correctamente. Ingresa la contraseña del respaldo.
              </div>
            )}

            <PasswordInput label="Contraseña del Respaldo" value={backupPassword} onChange={(e) => setBackupPassword(e.target.value)} placeholder="La contraseña que usaste al exportar" isValid={backupPassword.length > 0} />

            <button onClick={handleRestore} disabled={!backupFile || !backupPassword || isRestoring} className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-3 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed mt-4">
              {isRestoring ? 'Descifrando respaldo...' : 'Restaurar Billetera'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
                     }
