import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  Star,
  EyeOff,
  AlertCircle,
  FileText,
  Image as ImageIcon,
  ChevronRight,
  Check,
  Upload,
} from 'lucide-react';
import { useWalletStore } from '../store/useWalletStore.js';
import { TOKEN_MAP } from '../config/tokens.config.js';
import { sanitizeSvg } from '../utils/svgSanitizer.js';
import TokenIcon from './TokenIcon.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — TokenActionModal (v2.2 — fix build definitivo)
 * ============================================================================
 *  Archivo:   src/components/TokenActionModal.jsx
 *  Proposito: Modal de acciones sobre un token (logo, favoritos, detalles,
 *             ocultar).
 *
 *  CAMBIOS v2.2 (fix build definitivo):
 *    - Eliminado el atributo accept del input file. Motivo: los gestores
 *      Android no reconocen la extension .svg como tipo MIME valido. Sin
 *      accept, el picker muestra todos los archivos y validamos en JS.
 *    - JSDoc reescrito: sin la secuencia de asterisco y barra que en v2.0
 *      cerraba el comentario antes de tiempo en esbuild.
 *
 *  CAMBIOS v2 (fix post-Tier1):
 *    - REEMPLAZADO el input URL del logo por input file .svg + sanitizer
 *      + preview. Mismo patron que ImportToken.jsx.
 *    - Validacion en JS (extension + tamano + sanitizer).
 *    - Si el token tiene logoURI legacy (URL https antigua), se muestra
 *      como "URL antigua (requiere subir SVG nuevo)". La CSP ya no permite
 *      URLs arbitrarias.
 *
 *  SE MANTIENE:
 *    - Regla !isOfficial: solo tokens de comunidad pueden editar logo.
 *    - Resto de filas: Favoritos, Ver Detalles, Ocultar Token.
 * ============================================================================
 */

const MAX_SVG_FILE_BYTES = 100 * 1024;

export default function TokenActionModal({ isOpen, onClose, token }) {
  const navigate = useNavigate();
  const {
    favoriteTokens,
    toggleFavoriteToken,
    toggleHideToken,
    updateTokenLogo,
    error,
    clearError,
  } = useWalletStore();

  const [isEditingLogo, setIsEditingLogo] = useState(false);
  const [tempLogoDataUri, setTempLogoDataUri] = useState(token?.logoURI || null);
  const [logoError, setLogoError] = useState('');
  const fileInputRef = useRef(null);

  if (!isOpen || !token) return null;

  const isFavorite = favoriteTokens.includes(token.address.toLowerCase());
  const isOfficial =
    token.address === 'native' || !!TOKEN_MAP[token.address.toLowerCase()];

  const currentLogoIsLegacy =
    token.logoURI &&
    typeof token.logoURI === 'string' &&
    !token.logoURI.startsWith('data:') &&
    !token.logoURI.includes('cdn.jsdelivr.net') &&
    !token.logoURI.includes('raw.githubusercontent.com');

  const handleToggleFavorite = () => {
    clearError();
    toggleFavoriteToken(token.address);
    if (useWalletStore.getState().error) return;
    onClose();
  };

  const handleHide = () => {
    toggleHideToken(token.address);
    onClose();
  };

  const handleLogoFileChange = async (e) => {
    setLogoError('');
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.svg') && file.type !== 'image/svg+xml') {
      setLogoError('Solo se admiten archivos .svg.');
      return;
    }
    if (file.size > MAX_SVG_FILE_BYTES) {
      setLogoError('El archivo excede 100 KB.');
      return;
    }

    try {
      const arrayBuffer = await file.arrayBuffer();
      const firstBytes = new Uint8Array(arrayBuffer.slice(0, 16));
      const svgText = new TextDecoder('utf-8').decode(arrayBuffer);

      const result = sanitizeSvg(svgText, firstBytes);
      if (!result.ok) {
        setLogoError(result.error);
        return;
      }
      setTempLogoDataUri(result.dataUri);
    } catch (err) {
      setLogoError('No se pudo leer el archivo. Intenta de nuevo.');
    }
  };

  const handleRemoveLogo = () => {
    setTempLogoDataUri(null);
    setLogoError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSaveLogo = () => {
    updateTokenLogo(token.address, tempLogoDataUri || null);
    setIsEditingLogo(false);
    setLogoError('');
  };

  const handleCancelEdit = () => {
    setTempLogoDataUri(token?.logoURI || null);
    setLogoError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    setIsEditingLogo(false);
  };

  const handleViewDetails = () => {
    navigate(`/token-detail?address=${token.address}`);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm flex flex-col justify-end md:justify-center items-center z-[80]"
      onClick={onClose}
    >
      <div
        className="bg-gray-900 w-full max-w-md mx-auto rounded-t-3xl md:rounded-3xl shadow-2xl border-t md:border border-white/10 relative overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-12 h-1.5 bg-gray-700 rounded-full mx-auto mt-4 md:hidden"></div>

        <div className="flex justify-between items-center p-4 border-b border-white/5">
          <div className="flex items-center space-x-3">
            <TokenIcon
              address={token.address}
              symbol={token.symbol}
              logoURI={token.logoURI}
              size={40}
            />
            <div>
              <h2 className="text-lg font-bold text-white leading-tight">
                {token.symbol}
              </h2>
              <p className="text-xs text-gray-400">{token.name}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 bg-gray-800 rounded-full text-gray-400 hover:text-white transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {error && (
          <div className="bg-red-500/10 border-b border-red-500/20 text-red-400 p-3 text-xs flex items-start gap-2">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-col">
          {!isOfficial && (
            <div className="border-b border-white/5">
              {!isEditingLogo ? (
                <button
                  onClick={() => {
                    setTempLogoDataUri(token.logoURI || null);
                    setIsEditingLogo(true);
                  }}
                  className="w-full flex items-center justify-between p-4 hover:bg-white/5 transition-colors text-left"
                >
                  <div className="flex items-center space-x-3">
                    <ImageIcon size={20} className="text-purple-400" />
                    <div>
                      <p className="font-medium text-white text-sm">
                        Logo Personalizado
                      </p>
                      <p className="text-xs text-gray-500 truncate max-w-[200px]">
                        {currentLogoIsLegacy
                          ? 'URL antigua (requiere subir SVG nuevo)'
                          : token.logoURI
                            ? 'Logo configurado'
                            : 'Sin logo configurado'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-1 text-xs text-purple-400 font-medium">
                    <span>Editar</span>
                    <ChevronRight size={16} />
                  </div>
                </button>
              ) : (
                <div className="p-4 bg-gray-950/50 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-gray-400">
                      Logo del Token (.svg, max. 100 KB)
                    </label>
                    <button
                      onClick={handleCancelEdit}
                      className="text-xs text-gray-500 hover:text-gray-300"
                    >
                      Cancelar
                    </button>
                  </div>

                  {currentLogoIsLegacy && !tempLogoDataUri && (
                    <div className="flex items-start space-x-2 bg-yellow-500/10 border border-yellow-500/20 p-2 rounded-lg">
                      <AlertCircle
                        size={14}
                        className="text-yellow-400 shrink-0 mt-0.5"
                      />
                      <p className="text-[11px] text-yellow-200">
                        Tu logo anterior era una URL externa y ya no se carga por seguridad. Sube un SVG nuevo.
                      </p>
                    </div>
                  )}

                  {!tempLogoDataUri ? (
                    <div className="bg-gray-900 border border-dashed border-gray-700 rounded-xl p-4 text-center">
                      <Upload size={20} className="mx-auto text-gray-500 mb-2" />
                      {/* Input SIN accept: el picker Android muestra todos los archivos. */}
                      <input
                        ref={fileInputRef}
                        type="file"
                        onChange={handleLogoFileChange}
                        className="block w-full text-xs text-gray-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-purple-600/20 file:text-purple-400 hover:file:bg-purple-600/40 cursor-pointer"
                      />
                    </div>
                  ) : (
                    <div className="bg-gray-900 border border-white/10 rounded-xl p-3 flex items-center justify-between">
                      <div className="flex items-center space-x-3">
                        <img
                          src={tempLogoDataUri}
                          alt="Logo preview"
                          className="w-10 h-10 rounded-full bg-gray-800 object-contain"
                        />
                        <p className="text-xs text-green-400">Listo para guardar</p>
                      </div>
                      <div className="flex space-x-1">
                        <button
                          onClick={handleSaveLogo}
                          className="bg-purple-600 hover:bg-purple-500 text-white p-2 rounded-lg transition-colors"
                          aria-label="Guardar"
                        >
                          <Check size={16} />
                        </button>
                        <button
                          onClick={handleRemoveLogo}
                          className="bg-gray-800 hover:bg-gray-700 text-gray-400 p-2 rounded-lg transition-colors"
                          aria-label="Quitar"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    </div>
                  )}

                  {logoError && (
                    <p className="text-xs text-red-400 flex items-center gap-1">
                      <AlertCircle size={12} /> {logoError}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          <button
            onClick={handleToggleFavorite}
            className="w-full flex items-center justify-between p-4 border-b border-white/5 hover:bg-white/5 transition-colors text-left"
          >
            <div className="flex items-center space-x-3">
              <Star
                size={20}
                className={isFavorite ? 'text-yellow-400' : 'text-gray-400'}
                fill={isFavorite ? 'currentColor' : 'none'}
              />
              <span className="font-medium text-white text-sm">
                {isFavorite ? 'Quitar de Favoritos' : 'Fijar en Dashboard'}
              </span>
            </div>
          </button>

          <button
            onClick={handleViewDetails}
            className="w-full flex items-center justify-between p-4 border-b border-white/5 hover:bg-white/5 transition-colors text-left"
          >
            <div className="flex items-center space-x-3">
              <FileText size={20} className="text-gray-400" />
              <span className="font-medium text-white text-sm">Ver Detalles</span>
            </div>
            <ChevronRight size={16} className="text-gray-500" />
          </button>

          <div className="pt-2 pb-2">
            <button
              onClick={handleHide}
              className="w-full flex items-center space-x-3 p-4 hover:bg-red-500/5 transition-colors text-left"
            >
              <EyeOff size={20} className="text-red-400 shrink-0" />
              <div>
                <p className="font-medium text-red-400 text-sm">Ocultar Token</p>
                <p className="text-xs text-gray-500 mt-0.5">
                  No se mostrara en tu lista principal (podras restaurarlo despues)
                </p>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
