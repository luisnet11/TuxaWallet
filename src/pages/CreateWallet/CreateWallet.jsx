import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWalletStore } from '../../store/useWalletStore.js';
import { validatePasswordStrength } from '../../vault/crypto.service.js';
import { ChevronLeft, ShieldCheck, ArrowLeft, CheckCircle2, AlertCircle } from 'lucide-react';
import PasswordInput from '../../components/PasswordInput.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — CreateWallet (v2 — backup verification)
 * ============================================================================
 *  CAMBIOS v2 (Tier 2 — Item 7):
 *    - NUEVO paso de verificación tras mostrar la semilla: 3 palabras
 *      aleatorias deben ser re-escritas por el usuario. Reduce el riesgo
 *      de "perdí mi semilla" (causa #1 de pérdida de fondos).
 *    - El usuario puede volver a "Ver semilla" si no recuerda las palabras.
 *    - El checkbox "He guardado" ya no confirma directamente; lleva al
 *      paso de verificación.
 *
 *  FLUJO:
 *    1. Formulario contraseña → handleCreate → genera wallet + semilla.
 *    2. Muestra 24 palabras + checkbox "He guardado".
 *    3. Click "Verificar y Continuar" → paso de verificación (3 palabras).
 *    4. Escribe las 3 palabras → si OK → confirmWallet + Dashboard.
 *    5. Puede volver a ver la semilla si falla o no recuerda.
 * ============================================================================
 */

export default function CreateWallet() {
  const navigate = useNavigate();
  const { createWallet, confirmWallet, isLoading, error, clearError, vaultBlob } = useWalletStore();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mnemonic, setMnemonic] = useState(null);
  const [hasSaved, setHasSaved] = useState(false);
  const [localError, setLocalError] = useState('');

  // ← NUEVO Tier 2: estados de verificación
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyIndices, setVerifyIndices] = useState([]); // ej. [3, 14, 21]
  const [verifyAnswers, setVerifyAnswers] = useState({}); // { [idx]: string }
  const [verifyError, setVerifyError] = useState('');

  const hadVaultOnMount = useRef(!!vaultBlob);
  useEffect(() => {
    if (hadVaultOnMount.current) {
      alert('Ya tienes una billetera creada en este dispositivo. Por seguridad, no puedes crear otra sin borrar la actual.');
      navigate('/welcome', { replace: true });
    }
  }, [navigate]);

  const validation = validatePasswordStrength(password);
  const passwordsMatch = password === confirmPassword && password.length > 0;
  const isFormValid = validation.valid && passwordsMatch;

  const handleCreate = async () => {
    setLocalError('');
    clearError();
    if (!isFormValid) return;
    
    try {
      const mnemonicGenerated = await createWallet(password);
      setMnemonic(mnemonicGenerated);
    } catch (err) {
      console.error(err);
    }
  };

  // ← NUEVO Tier 2: iniciar verificación (3 palabras aleatorias)
  const handleStartVerification = () => {
    if (!hasSaved || !mnemonic) return;
    const words = mnemonic.split(' ');
    const indices = [];
    while (indices.length < 3) {
      const r = Math.floor(Math.random() * words.length);
      if (!indices.includes(r)) indices.push(r);
    }
    indices.sort((a, b) => a - b);
    setVerifyIndices(indices);
    setVerifyAnswers({});
    setVerifyError('');
    setIsVerifying(true);
  };

  // ← NUEVO Tier 2: validar palabras
  const handleSubmitVerification = () => {
    const words = mnemonic.split(' ');
    const allMatch = verifyIndices.every((idx) => {
      const answer = (verifyAnswers[idx] || '').trim().toLowerCase();
      return answer === words[idx].toLowerCase();
    });

    if (!allMatch) {
      setVerifyError('Alguna palabra no coincide. Revisa tu frase semilla.');
      return;
    }

    // Verificación OK → confirmar wallet
    confirmWallet();
    // Higiene de memoria
    setMnemonic(null);
    setPassword('');
    setConfirmPassword('');
    navigate('/dashboard', { replace: true });
  };

  const handleBackToSeed = () => {
    setIsVerifying(false);
    setVerifyAnswers({});
    setVerifyError('');
  };

  const handleAnswerChange = (idx, value) => {
    setVerifyAnswers((prev) => ({ ...prev, [idx]: value }));
    if (verifyError) setVerifyError('');
  };

  // --- PASO 1: FORMULARIO DE CONTRASEÑA ---
  if (!mnemonic) {
    return (
      <div className="min-h-screen bg-gray-950 text-white flex flex-col items-center p-6">
        <div className="w-full max-w-md">
          <div className="flex items-center space-x-4 mb-6">
            <button 
              onClick={() => navigate('/welcome')} 
              className="p-2 bg-gray-900 rounded-lg hover:bg-gray-800 transition-colors flex-shrink-0"
            >
              <ChevronLeft size={20} />
            </button>
            <h1 className="text-2xl font-bold">Crear Billetera</h1>
          </div>
          
          <p className="text-gray-400 mb-8 text-sm">
            Crea una contraseña para cifrar tu billetera en este dispositivo. La necesitarás cada vez que la desbloquees.
          </p>

          {(error || localError) && (
            <div className="bg-red-900/50 border border-red-500 text-red-200 p-3 rounded-lg mb-4 text-sm">
              {localError || error}
            </div>
          )}

          <PasswordInput 
            label="Contraseña" 
            value={password} 
            onChange={(e) => setPassword(e.target.value)} 
            placeholder="Mínimo 12 caracteres"
            isValid={validation.valid}
          />
          <PasswordInput 
            label="Confirmar Contraseña" 
            value={confirmPassword} 
            onChange={(e) => setConfirmPassword(e.target.value)} 
            placeholder="Repite la contraseña"
            isValid={passwordsMatch}
          />

          <div className="bg-gray-900/50 border border-gray-800 p-4 rounded-lg mb-6">
            <p className="text-xs text-gray-400 mb-2 font-semibold">Requisitos de la contraseña:</p>
            <ul className="text-xs space-y-1">
              {validation.errors.length === 0 ? (
                <li className="text-green-400">✓ Todos los requisitos cumplidos</li>
              ) : (
                validation.errors.map((err, i) => (
                  <li key={i} className="text-red-400">✗ {err}</li>
                ))
              )}
              {!passwordsMatch && password.length > 0 && (
                <li className="text-red-400">✗ Las contraseñas no coinciden</li>
              )}
            </ul>
          </div>

          <button
            onClick={handleCreate}
            disabled={!isFormValid || isLoading}
            className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-3 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isLoading ? 'Creando billetera...' : 'Crear Billetera'}
          </button>
        </div>
      </div>
    );
  }

  // --- PASO 3: VERIFICACIÓN DE 3 PALABRAS ---
  if (isVerifying) {
    return (
      <div className="min-h-screen bg-gray-950 text-white flex flex-col items-center p-6">
        <div className="w-full max-w-md">
          <div className="flex items-center space-x-3 mb-6">
            <ShieldCheck size={24} className="text-green-400" />
            <h1 className="text-2xl font-bold">Verifica tu frase</h1>
          </div>

          <p className="text-gray-400 mb-6 text-sm">
            Para confirmar que guardaste bien tu frase semilla, escribe las siguientes 3 palabras:
          </p>

          <div className="space-y-4 mb-6">
            {verifyIndices.map((idx) => (
              <div key={idx}>
                <label className="text-xs text-gray-400 mb-1 block">
                  Palabra #{idx + 1}
                </label>
                <input
                  type="text"
                  value={verifyAnswers[idx] || ''}
                  onChange={(e) => handleAnswerChange(idx, e.target.value)}
                  placeholder="Escribe la palabra..."
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck="false"
                  className="w-full bg-gray-900 border border-white/10 rounded-xl p-4 text-sm font-mono focus:ring-1 focus:ring-purple-500 outline-none"
                />
              </div>
            ))}
          </div>

          {verifyError && (
            <div className="flex items-start space-x-2 bg-red-900/50 border border-red-500 text-red-200 p-3 rounded-lg mb-4 text-sm">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <span>{verifyError}</span>
            </div>
          )}

          <button
            onClick={handleSubmitVerification}
            disabled={verifyIndices.some((idx) => !(verifyAnswers[idx] || '').trim())}
            className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-4 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center space-x-2 mb-3"
          >
            <CheckCircle2 size={20} />
            <span>Verificar y Continuar</span>
          </button>

          <button
            onClick={handleBackToSeed}
            className="w-full bg-gray-900 hover:bg-gray-800 text-gray-300 font-bold py-3 rounded-xl transition-colors flex items-center justify-center space-x-2 text-sm"
          >
            <ArrowLeft size={16} />
            <span>Ver semilla de nuevo</span>
          </button>
        </div>
      </div>
    );
  }

  // --- PASO 2: MOSTRAR SEMILLA ---
  return (
    <div className="min-h-screen bg-gray-950 text-white flex flex-col items-center p-6">
      <div className="w-full max-w-md">
        <h1 className="text-2xl font-bold mb-2 text-center text-yellow-400">⚠️ Guarda tu frase secreta</h1>
        <p className="text-gray-400 mb-6 text-sm text-center">
          Anota estas 24 palabras en un lugar seguro. Es la única forma de recuperar tu billetera.
        </p>

        <div className="bg-purple-950/40 border border-purple-800/50 rounded-xl p-3 mb-6 grid grid-cols-3 gap-2">
          {mnemonic.split(' ').map((word, i) => (
            <div key={i} className="bg-purple-900/50 p-2 rounded flex items-center justify-center">
              <span className="text-purple-400 text-xs mr-1 font-mono">{i + 1}.</span>
              <span className="text-white text-xs font-medium break-all">{word}</span>
            </div>
          ))}
        </div>

        <label className="flex items-center space-x-3 mb-6 cursor-pointer p-4 bg-gray-900 rounded-lg border border-gray-800 hover:border-purple-500 transition-colors">
          <input
            type="checkbox"
            checked={hasSaved}
            onChange={(e) => setHasSaved(e.target.checked)}
            className="w-5 h-5 accent-purple-600 rounded"
          />
          <span className="text-sm">He guardado mis 24 palabras en un lugar seguro</span>
        </label>

        <button
          onClick={handleStartVerification}
          disabled={!hasSaved}
          className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-3 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Verificar y Continuar
        </button>
      </div>
    </div>
  );
}
