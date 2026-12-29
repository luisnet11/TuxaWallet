import { useState, useMemo } from 'react';
import { X, Search, Check } from 'lucide-react';
import { FIAT_CURRENCIES } from '../config/fiats.config.js';

/**
 * ============================================================================
 *  TUXAWALLET — FiatSelectorModal (NUEVO)
 * ============================================================================
 *  Propósito: Modal con buscador para elegir la moneda fiat del usuario.
 *             Reemplaza las radios apiladas de Settings (Gemini sugerencia).
 *
 *  PROPS:
 *    · isOpen: boolean
 *    · onClose: () => void
 *    · currentFiat: string (código actual, ej. 'usd')
 *    · onSelect: (code: string) => void
 *
 *  UX:
 *    · Input de búsqueda arriba (filtra por código o nombre)
 *    · Lista scrolleable de monedas
 *    · Click en una moneda → onSelect + onClose
 *    · Moneda actual marcada con check verde
 *    · Búsqueda es case-insensitive + ignora espacios
 *    · Si búsqueda vacía → muestra todas
 *    · Si búsqueda sin resultados → mensaje "Sin resultados"
 *
 *  PERFORMANCE:
 *    · useMemo para filtrado (no recalcula en cada render)
 *    · ~50 monedas = filtrado instantáneo (<1ms)
 *    · Sin debounce (no necesario con lista local)
 * ============================================================================
 */

export default function FiatSelectorModal({
  isOpen,
  onClose,
  currentFiat = 'usd',
  onSelect,
}) {
  const [searchTerm, setSearchTerm] = useState('');

  // Filtrado local (sin debounce necesario, lista pequeña)
  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return FIAT_CURRENCIES;
    return FIAT_CURRENCIES.filter(
      (f) =>
        f.code.includes(term) || f.name.toLowerCase().includes(term)
    );
  }, [searchTerm]);

  if (!isOpen) return null;

  const handleSelect = (code) => {
    onSelect?.(code);
    setSearchTerm('');
    onClose();
  };

  const handleClose = () => {
    setSearchTerm('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm flex flex-col justify-end md:justify-center items-center z-[80]"
      onClick={handleClose}
    >
      <div
        className="bg-gray-900 w-full max-w-md mx-auto rounded-t-3xl md:rounded-3xl shadow-2xl border-t md:border border-white/10 relative animate-in slide-in-from-bottom md:zoom-in-95 duration-200 flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-12 h-1.5 bg-gray-700 rounded-full mx-auto mt-4 md:hidden"></div>

        {/* Header */}
        <div className="flex justify-between items-center p-4 border-b border-white/5">
          <h2 className="text-xl font-bold">Moneda para mostrar saldos</h2>
          <button
            onClick={handleClose}
            className="p-2 bg-gray-800 rounded-full text-gray-400 hover:text-white transition-colors"
            aria-label="Cerrar"
          >
            <X size={20} />
          </button>
        </div>

        {/* Search input */}
        <div className="p-4 border-b border-white/5">
          <div className="relative">
            <Search
              size={18}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar moneda (ej. EUR, Peso, Real...)"
              autoFocus
              className="w-full bg-gray-950 border border-white/10 rounded-xl py-3 pl-10 pr-4 text-sm focus:ring-1 focus:ring-purple-500 outline-none"
            />
          </div>
        </div>

        {/* Lista scrolleable */}
        <div className="flex-1 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="text-center py-10">
              <p className="text-gray-500 text-sm">
                No hay monedas para "{searchTerm}".
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {filtered.map((fiat) => {
                const isSelected = fiat.code === currentFiat.toLowerCase();
                return (
                  <button
                    key={fiat.code}
                    onClick={() => handleSelect(fiat.code)}
                    className={`w-full flex items-center justify-between p-3 rounded-xl transition-colors text-left ${
                      isSelected
                        ? 'bg-purple-600/20 border border-purple-500/30 text-white'
                        : 'bg-gray-950 text-gray-300 hover:bg-gray-800 border border-transparent'
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm uppercase">
                        {fiat.code}
                      </p>
                      <p className="text-xs text-gray-400 truncate">
                        {fiat.name}
                      </p>
                    </div>
                    {isSelected && (
                      <Check size={18} className="text-purple-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
