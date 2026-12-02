import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Star, EyeOff, AlertCircle, FileText, Edit2, Check } from 'lucide-react';
import { useWalletStore } from '../store/useWalletStore.js';
import { TOKEN_MAP } from '../config/tokens.config.js';
import TokenIcon from './TokenIcon.jsx';

export default function TokenActionModal({ isOpen, onClose, token }) {
  const navigate = useNavigate();
  const { favoriteTokens, toggleFavoriteToken, toggleHideToken, updateTokenLogo, error, clearError } = useWalletStore();

  const [isEditingLogo, setIsEditingLogo] = useState(false);
  const [newLogoUrl, setNewLogoUrl] = useState(token?.logoURI || '');

  if (!isOpen || !token) return null;

  const isFavorite = favoriteTokens.includes(token.address.toLowerCase());
  const isOfficial = token.address === 'native' || !!TOKEN_MAP[token.address.toLowerCase()];

  const handleToggleFavorite = () => {
    clearError();
    toggleFavoriteToken(token.address);
    const currentError = useWalletStore.getState().error;
    if (currentError) return;
    onClose();
  };

  const handleHide = () => {
    toggleHideToken(token.address);
    onClose();
  };

  const handleSaveLogo = () => {
    updateTokenLogo(token.address, newLogoUrl);
    setIsEditingLogo(false);
  };

  const handleViewDetails = () => {
    navigate(`/token-detail?address=${token.address}`);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex flex-col justify-end md:justify-center items-center z-[80]" onClick={onClose}>
      <div className="bg-gray-900 w-full max-w-md mx-auto rounded-t-3xl md:rounded-3xl p-6 shadow-2xl border-t md:border border-white/10 relative animate-in slide-in-from-bottom md:zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
        <div className="w-12 h-1.5 bg-gray-700 rounded-full mx-auto mb-6 md:hidden"></div>

        <div className="flex justify-between items-center mb-6">
          <div className="flex items-center space-x-3">
            <TokenIcon address={token.address} symbol={token.symbol} logoURI={token.logoURI} size={32} />
            <h2 className="text-xl font-bold">{token.symbol}</h2>
          </div>
          <button onClick={onClose} className="p-2 bg-gray-800 rounded-full text-gray-400 hover:text-white transition-colors"><X size={20}/></button>
        </div>

        {error && <div className="bg-red-500/10 border border-red-500/20 text-red-400 p-3 rounded-xl text-xs mb-4 flex items-start gap-2"><AlertCircle size={16} className="shrink-0 mt-0.5" /><span>{error}</span></div>}

        {/* EDITOR DE LOGO (Solo para tokens no oficiales) */}
        {!isOfficial && (
          <div className="mb-4 bg-gray-950 border border-white/5 rounded-xl p-3">
            <div className="flex justify-between items-center mb-2">
              <span className="text-xs font-bold text-gray-400">Logo Personalizado</span>
              {!isEditingLogo ? (
                <button onClick={() => setIsEditingLogo(true)} className="text-xs text-purple-400 flex items-center gap-1"><Edit2 size={12}/> Editar</button>
              ) : (
                <button onClick={handleSaveLogo} className="text-xs text-green-400 flex items-center gap-1"><Check size={12}/> Guardar</button>
              )}
            </div>
            {isEditingLogo ? (
              <input 
                type="text" 
                value={newLogoUrl} 
                onChange={(e) => setNewLogoUrl(e.target.value)} 
                placeholder="https://... o ipfs://..."
                className="w-full bg-gray-900 border border-white/10 rounded-lg p-2 text-xs text-white focus:ring-1 focus:ring-purple-500 outline-none"
              />
            ) : (
              <p className="text-xs text-gray-500 truncate">{token.logoURI || 'Sin logo configurado'}</p>
            )}
          </div>
        )}

        <div className="space-y-3">
          <button onClick={handleToggleFavorite} className="w-full flex items-center space-x-3 p-4 rounded-xl bg-gray-950 hover:bg-gray-800 border border-white/5 transition-colors text-left">
            <Star size={20} className={isFavorite ? "text-yellow-400" : "text-gray-400"} fill={isFavorite ? "currentColor" : "none"} />
            <span className="font-medium text-white">{isFavorite ? 'Quitar de Favoritos' : 'Fijar en Dashboard'}</span>
          </button>

          <button onClick={handleViewDetails} className="w-full flex items-center space-x-3 p-4 rounded-xl bg-gray-950 hover:bg-gray-800 border border-white/5 transition-colors text-left">
            <FileText size={20} className="text-purple-400" />
            <span className="font-medium text-white">Ver Detalles</span>
          </button>

          <button onClick={handleHide} className="w-full flex items-center space-x-3 p-4 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 transition-colors text-left">
            <EyeOff size={20} className="text-red-400" />
            <div>
              <span className="block font-medium text-red-400">Ocultar Token</span>
              <span className="text-xs text-red-300/70">Desaparecerá de la lista.</span>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
