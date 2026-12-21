import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Key, UploadCloud, ChevronRight, X } from 'lucide-react';

/**
 * ============================================================================
 *  TUXAWALLET — Welcome (v2 — limpieza de imports)
 * ============================================================================
 *  CAMBIOS v2 (fix auditoría):
 *    - ELIMINADO import `Shield` (no usado en el componente).
 * ============================================================================
 */

export default function Welcome() {
  const navigate = useNavigate();
  const [showModal, setShowModal] = useState(false);
  const [modalAction, setModalAction] = useState(''); // 'create' | 'import'

  const openModal = (action) => {
    setModalAction(action);
    setShowModal(true);
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#1a0b2e] to-[#0f0518] text-white flex flex-col items-center justify-center p-6 relative overflow-hidden">
      <div className="absolute top-[-10%] left-[-10%] w-64 h-64 bg-purple-600 rounded-full mix-blend-multiply filter blur-3xl opacity-20"></div>
      <div className="absolute bottom-[-10%] right-[-10%] w-64 h-64 bg-indigo-600 rounded-full mix-blend-multiply filter blur-3xl opacity-20"></div>

      <div className="w-full max-w-md flex flex-col items-center z-10">
        <div className="mb-8">
          <img
            src="/logo.png"
            alt="Tuxachain Logo"
            className="h-16 w-auto object-contain"
            onError={(e) => {
              e.target.style.display = 'none';
            }}
          />
        </div>

        <h1 className="text-3xl font-bold mb-2 text-center">
          Bienvenido a <span className="text-purple-400">TuxaWallet</span>
        </h1>
        <p className="text-gray-400 mb-10 text-center">
          Tu puerta de entrada a la red Tuxachain
        </p>

        <div className="w-full space-y-4">
          <button
            onClick={() => openModal('create')}
            className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-4 rounded-2xl transition-all shadow-[0_0_20px_rgba(147,51,234,0.3)]"
          >
            Crear una billetera nueva
          </button>

          <button
            onClick={() => openModal('import')}
            className="w-full bg-white/5 hover:bg-white/10 border border-white/10 text-white font-bold py-4 rounded-2xl transition-all"
          >
            Ya tengo una billetera
          </button>
        </div>

        <div className="mt-16 mb-8">
          <img
            src="/mascot.png"
            alt="Tuxachain Mascot"
            className="h-48 w-auto object-contain"
            onError={(e) => {
              e.target.style.display = 'none';
            }}
          />
        </div>
      </div>

      {/* MODAL (Bottom Sheet) */}
      {showModal && (
        <div
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex flex-col justify-end md:justify-center items-center z-50"
          onClick={() => setShowModal(false)}
        >
          <div
            className="bg-gray-900 w-full max-w-md mx-auto rounded-t-3xl md:rounded-3xl p-6 shadow-2xl border-t md:border border-white/10 animate-in slide-in-from-bottom md:zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-1.5 bg-gray-700 rounded-full mx-auto mb-6 md:hidden"></div>

            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-bold">
                {modalAction === 'create'
                  ? 'Crear una billetera'
                  : 'Importar una billetera'}
              </h2>
              <button
                onClick={() => setShowModal(false)}
                className="p-2 bg-gray-800 rounded-full text-gray-400 hover:text-white transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <p className="text-sm text-gray-400 mb-6">
              {modalAction === 'create'
                ? 'Genera una nueva frase semilla para proteger tu billetera.'
                : 'Elige cómo quieres recuperar el acceso a tu billetera.'}
            </p>

            <div className="space-y-3">
              <button
                onClick={() =>
                  navigate(
                    modalAction === 'create'
                      ? '/create-wallet'
                      : '/import-mnemonic'
                  )
                }
                className="w-full flex items-center justify-between p-4 rounded-xl bg-gray-950 border border-white/10 hover:bg-gray-800 transition-colors text-left"
              >
                <div className="flex items-center space-x-3">
                  <div className="p-2 bg-purple-500/20 rounded-lg text-purple-400">
                    <Key size={20} />
                  </div>
                  <div>
                    <p className="font-bold text-white text-sm">
                      Por frase secreta de recuperación
                    </p>
                    <p className="text-xs text-gray-400">
                      {modalAction === 'create'
                        ? 'Generar nueva frase.'
                        : 'Usa tus 12 o 24 palabras.'}
                    </p>
                  </div>
                </div>
                <ChevronRight size={16} className="text-gray-500" />
              </button>

              {modalAction === 'import' && (
                <button
                  onClick={() => navigate('/import-backup')}
                  className="w-full flex items-center justify-between p-4 rounded-xl bg-gray-950 border border-white/10 hover:bg-gray-800 transition-colors text-left"
                >
                  <div className="flex items-center space-x-3">
                    <div className="p-2 bg-blue-500/20 rounded-lg text-blue-400">
                      <UploadCloud size={20} />
                    </div>
                    <div>
                      <p className="font-bold text-white text-sm">
                        Archivo de Respaldo Local
                      </p>
                      <p className="text-xs text-gray-400">
                        Restaura contactos, tokens y semilla.
                      </p>
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-gray-500" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
