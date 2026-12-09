import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ArrowDownLeft } from 'lucide-react';

export default function QuickActions() {
  const navigate = useNavigate();

  return (
    <div className="flex items-center justify-center gap-8 mt-6">
      
      {/* Acción Principal: Recibir (Destacada) */}
      <button 
        onClick={() => navigate('/receive')} 
        className="group flex flex-col items-center gap-2 focus:outline-none"
      >
        <div className="w-14 h-14 rounded-2xl bg-white text-[#1E1438] flex items-center justify-center shadow-lg shadow-black/25 transition-transform duration-150 group-active:scale-95">
          <ArrowDownLeft size={24} strokeWidth={2.5} />
        </div>
        <span className="text-xs font-semibold text-white/95 tracking-wide">
          Recibir
        </span>
      </button>

      {/* Acción Secundaria: Enviar (Estilo tecla con borde sutil) */}
      <button 
        onClick={() => navigate('/send')} 
        className="group flex flex-col items-center gap-2 focus:outline-none"
      >
        <div className="w-14 h-14 rounded-2xl bg-[#130D24]/60 backdrop-blur-md border border-white/15 text-white flex items-center justify-center shadow-inner transition-all duration-150 group-hover:border-white/30 group-active:scale-95">
          <ArrowUpRight size={24} strokeWidth={2.5} />
        </div>
        <span className="text-xs font-medium text-white/80 tracking-wide">
          Enviar
        </span>
      </button>

    </div>
  );
}
