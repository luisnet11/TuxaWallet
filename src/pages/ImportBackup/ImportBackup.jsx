import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  AlertCircle,
  UploadCloud,
  CheckCircle2,
} from 'lucide-react';
import { useWalletStore } from '../../store/useWalletStore.js';
import { useAddressBookStore } from '../../store/useAddressBookStore.js';
import { validatePasswordStrength } from '../../vault/crypto.service.js';
import { restoreBackupFile } from '../../services/backup.service.js';
import PasswordInput from '../../components/PasswordInput.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — ImportBackup (v3 — FIX M4: restore accounts metadata)
 * ============================================================================
 *  CAMBIOS v3:
 *    - FIX M4: En handleStep2, llamar `restoreAccountsMetadata` justo después
 *      de `importExistingWallet`. Antes: solo se restauraba Cuenta 0. Ahora
 *      las cuentas adicionales (Cuenta 1, Cuenta 2, ...) se derivan desde el
 *      mnemonic + se aplican name/hidden del backup.
 * ============================================================================
 */

export default function ImportBackup() {
  const navigate = useNavigate();
  const { importExistingWallet, isLoading, vaultBlob } = useWalletStore();
  const { restoreContacts } = useAddressBookStore();

  const [step, setStep] = useState(1);
  const [backupFile, setBackupFile] = useState(null);
  const [backupPassword, setBackupPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [decryptedData, setDecryptedData] = useState(null);
  const [recoveredMnemonic, setRecoveredMnemonic] = useState(null);

  const [error, setError] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  const hadVaultOnMount = useRef(!!vaultBlob);
  useEffect(() => {
    if (hadVaultOnMount.current) {
      alert('Ya tienes una billetera creada en este dispositivo. Por seguridad, no puedes restaurar otra sin borrar la actual.');
      navigate('/welcome', { replace: true });
    }
  }, [navigate]);

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target.result);
        setBackupFile(parsed);
        setError('');
      } catch (err) {
        setError('El archivo no es un respaldo válido de TuxaWallet.');
      }
    };
    reader.readAsText(file);
  };

  // PASO 1: Descifrar el paquete (usando la clave de respaldo) y extraer la semilla
  const handleStep1 = async () => {
    if (!backupFile || !backupPassword) return;
    setIsProcessing(true);
    setError('');
    try {
      const data = await restoreBackupFile(backupFile, backupPassword);

      if (data.mnemonic) {
        setRecoveredMnemonic(data.mnemonic);
        setDecryptedData(data);
        setStep(2);
      } else if (data.vaultBlob) {
        throw new Error('Este es un archivo de respaldo antiguo. Por favor, expórtalo de nuevo desde la configuración de la billetera para usar el nuevo formato seguro.');
      } else {
        throw new Error('El archivo no contiene una billetera válida.');
      }
    } catch (err) {
      setError(err.message || 'Contraseña de respaldo incorrecta.');
    } finally {
      setIsProcessing(false);
    }
  };

  // PASO 2: Crear nueva llave local y guardar todo
  const handleStep2 = async () => {
    const validation = validatePasswordStrength(newPassword);
    if (!validation.valid) {
      setError('La nueva contraseña no cumple los requisitos.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Las contraseñas nuevas no coinciden.');
      return;
    }

    setIsProcessing(true);
    setError('');
    try {
      // 1. Importa la billetera con la nueva clave (crea el nuevo vaultBlob con solo cuenta 0)
      await importExistingWallet(recoveredMnemonic, newPassword);

      // 2. ← FIX M4: restaurar accounts metadata del backup (cuentas 1, 2, ...)
      // Deriva cada cuenta desde mnemonic (no confía en address del backup).
      // Aplica name + hidden. Elige firstVisible como activeAccount.
      useWalletStore.getState().restoreAccountsMetadata(decryptedData.accounts || []);

      // 3. Merge de tokens y contactos sin apagar la sesión
      const currentState = useWalletStore.getState();

      const mergedTokens = [...currentState.trackedTokens];
      if (decryptedData.trackedTokens) {
        decryptedData.trackedTokens.forEach((t) => {
          if (!mergedTokens.find((x) => x.address.toLowerCase() === t.address.toLowerCase())) {
            mergedTokens.push(t);
          }
        });
      }

      useWalletStore.setState({
        trackedTokens: mergedTokens,
        favoriteTokens: [...new Set([...currentState.favoriteTokens, ...(decryptedData.favoriteTokens || [])])],
        hiddenTokens: [...new Set([...currentState.hiddenTokens, ...(decryptedData.hiddenTokens || [])])],
        fiatCurrency: decryptedData.fiatCurrency || currentState.fiatCurrency,
      });

      if (decryptedData.addressBook) {
        restoreContacts(decryptedData.addressBook);
      }

      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message || 'Error al crear la nueva billetera.');
    } finally {
      setIsProcessing(false);
    }
  };
  
  return (
    <div className="min-h-screen bg-gray-950 text-white flex flex-col items-center p-6">
      <div className="w-full max-w-md">
        <div className="flex items-center space-x-4 mb-6">
          <button
            onClick={() => (step > 1 ? setStep(step - 1) : navigate('/welcome'))}
            className="p-2 bg-gray-900 rounded-lg hover:bg-gray-800 transition-colors flex-shrink-0"
          >
            <ChevronLeft size={20} />
          </button>
          <h1 className="text-2xl font-bold">Restaurar Respaldo</h1>
        </div>

        {error && (
          <div className="bg-red-900/50 border border-red-500 text-red-200 p-3 rounded-lg mb-4 text-sm flex items-center gap-2">
            <AlertCircle size={16} /> {error}
          </div>
        )}

        {/* PASO 1 */}
        {step === 1 && (
          <div className="space-y-4">
            <p className="text-gray-400 text-sm mb-2">
              Sube tu archivo .json e ingresa la contraseña que usaste al exportarlo.
            </p>

            <div className="bg-gray-900 border border-dashed border-gray-700 rounded-xl p-6 text-center">
              <UploadCloud size={32} className="mx-auto text-gray-500 mb-2" />
              <p className="text-sm text-gray-300 mb-2">Selecciona tu archivo .json</p>
              <input
                type="file"
                accept=".json"
                onChange={handleFileUpload}
                className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-purple-600/20 file:text-purple-400 hover:file:bg-purple-600/40 cursor-pointer"
              />
            </div>

            {backupFile && (
              <div className="bg-green-500/10 border border-green-500/20 text-green-400 p-3 rounded-lg text-sm flex items-center gap-2">
                <CheckCircle2 size={16} /> Archivo cargado. Ingresa la clave de respaldo.
              </div>
            )}

            <PasswordInput
              label="Contraseña del Respaldo"
              value={backupPassword}
              onChange={(e) => setBackupPassword(e.target.value)}
              placeholder="La clave que usaste al exportar"
              isValid={backupPassword.length > 0}
            />

            <button
              onClick={handleStep1}
              disabled={!backupFile || !backupPassword || isProcessing}
              className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-3 rounded-lg transition-colors disabled:opacity-50 mt-4"
            >
              {isProcessing ? 'Abriendo paquete...' : 'Siguiente'}
            </button>
          </div>
        )}

        {/* PASO 2 */}
        {step === 2 && (
          <div className="space-y-4">
            <p className="text-gray-400 text-sm mb-2">
              ¡Semilla recuperada! Ahora crea una <strong>nueva contraseña</strong> para proteger esta billetera en este dispositivo.
            </p>

            <PasswordInput
              label="Nueva Contraseña"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Nueva clave local"
              isValid={validatePasswordStrength(newPassword).valid}
            />
            <PasswordInput
              label="Confirmar Nueva Contraseña"
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              placeholder="Repite la nueva clave"
              isValid={newPassword === confirmNewPassword && newPassword.length > 0}
            />

            <button
              onClick={handleStep2}
              disabled={!newPassword || !confirmNewPassword || isProcessing}
              className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-3 rounded-lg transition-colors disabled:opacity-50 mt-4"
            >
              {isProcessing ? 'Restaurando...' : 'Restaurar y Entrar'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
