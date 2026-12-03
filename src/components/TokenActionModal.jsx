import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  X, Star, EyeOff, AlertCircle, FileText, 
  Image as ImageIcon, ChevronRight, Check 
} from 'lucide-react';
import { useWalletStore } from '../store/useWalletStore.js';
import { TOKEN_MAP } from '../config/tokens.config.js';
import TokenIcon from './TokenIcon.jsx';

export default function TokenActionModal({ isOpen, onClose, token }) {
  const navigate = useNavigate();
  const { 
    favoriteTokens, toggleFavoriteToken, toggleHideToken, 
    updateTokenLogo, error, clearError 
  } = useWalletStore();

  const [isEditingLogo, setIsEditingLogo] = useState(false);
  const [tempLogoUrl, setTempLogoUrl] = useState(token?.logoURI || '');

  if (!isOpen || !token) return null;

  const isFavorite = favoriteTokens.includes(token.address.toLowerCase());
  // Verificamos si es un token oficial (Nativo o mapeado en TOKEN_MAP)
  const isOfficial = token.address === 'native' || !!TOKEN_MAP[token.address.toLowerCase()];

  const handleToggleFavorite = () => {
    clearError();
    toggleFavoriteToken(token.address);
    if (useWalletStore.getState().error) return; // Si hay error de límite, no cerramos
    onClose();
  };

  const handleHide = () => {
    toggleHideToken(token.address);
    onClose();
  };

  const handleSaveLogo = () => {
    updateTokenLogo(token.address, tempLogoUrl);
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
        className="bg-gray-900 w-full max-w-md mx-auto rounded-t-3xl md:rounded-3xl shadow-2xl border-t md:border border-white/10 relative animate-in slide-in-from-bottom md:zoom-in-95 duration-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-12 h-1.5 bg-gray-700 rounded-full mx-auto mt-4 md:hidden"></div>

        {/* HEADER COMPACTO */}
        <div className="flex justify-between items-center p-4 border-b border-white/5">
          <div className="flex items-center space-x-3">
            <TokenIcon address={token.address} symbol={token.symbol} logoURI={token.logoURI} size={40} />
            <div>
              <h2 className="text-lg font-bold text-white leading-tight">{token.symbol}</h2>
              <p className="text-xs text-gray-400">{token.name}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 bg-gray-800 rounded-full text-gray-400 hover:text-white transition-colors">
            <X size={20}/>
          </button>
        </div>

        {/* MENSAJE DE ERROR (Por límite de favoritos) */}
        {error && (
          <div className="bg-red-500/10 border-b border-red-500/20 text-red-400 p-3 text-xs flex items-start gap-2">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* LISTA UNIFICADA DE ACCIONES */}
        <div className="flex flex-col">
          
          {/* FILA 1: EDITAR LOGO (Solo para tokens no oficiales) */}
          {!isOfficial && (
            <div className="border-b border-white/5">
              {!isEditingLogo ? (
                <button 
                  onClick={() => setIsEditingLogo(true)} 
                  className="w-full flex items-center justify-between p-4 hover:bg-white/5 transition-colors text-left"
                >
                  <div className="flex items-center space-x-3">
                    <ImageIcon size={20} className="text-purple-400" />
                    <div>
                      <p className="font-medium text-white text-sm">Logo Personalizado</p>
                      <p className="text-xs text-gray-500 truncate max-w-[200px]">
                        {token.logoURI ? 'Logo configurado' : 'Sin logo configurado'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-1 text-xs text-purple-400 font-medium">
                    <span>Editar</span>
                    <ChevronRight size={16} />
                  </div>
                </button>
              ) : (
                <div className="p-4 bg-gray-950/50">
                  <label className="text-xs text-gray-400 mb-2 block">URL del Logo (IPFS o HTTP)</label>
                  <div className="flex space-x-2">
                    <input 
                      type="text" 
                      value={tempLogoUrl} 
                      onChange={(e) => setTempLogoUrl(e.target.value)} 
                      placeholder="https://... o ipfs://..."
                      className="flex-1 bg-gray-900 border border-white/10 rounded-lg p-2 text-xs text-white focus:ring-1 focus:ring-purple-500 outline-none"
                    />
                    <button 
                      onClick={handleSaveLogo}
                      className="bg-purple-600 hover:bg-purple-500 text-white p-2 rounded-lg transition-colors"
                    >
                      <Check size={16} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* FILA 2: FAVORITOS */}
          <button 
            onClick={handleToggleFavorite} 
            className="w-full flex items-center justify-between p-4 border-b border-white/5 hover:bg-white/5 transition-colors text-left"
          >
            <div className="flex items-center space-x-3">
              <Star size={20} className={isFavorite ? "text-yellow-400" : "text-gray-400"} fill={isFavorite ? "currentColor" : "none"} />
              <span className="font-medium text-white text-sm">
                {isFavorite ? 'Quitar de Favoritos' : 'Fijar en Dashboard'}
              </span>
            </div>
          </button>

          {/* FILA 3: VER DETALLES */}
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

          {/* SEPARADOR Y ACCIÓN DE OCULTAR */}
          <div className="pt-2 pb-2">
            <button 
              onClick={handleHide} 
              className="w-full flex items-center space-x-3 p-4 hover:bg-red-500/5 transition-colors text-left"
            >
              <EyeOff size={20} className="text-red-400 shrink-0" />
              <div>
                <p className="font-medium text-red-400 text-sm">Ocultar Token</p>
                <p className="text-xs text-gray-500 mt-0.5">
                  No se mostrará en tu lista principal (podrás restaurarlo después)
                </p>
              </div>
            </button>
          </div>

        </div>
      </div>
    </div>
  );
}
