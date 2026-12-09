import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ArrowDownLeft } from 'lucide-react';

export default function QuickActions() {
  const navigate = useNavigate();

  return (
    <div className="flex items-center justify-center gap-8 mt-6">
      
      {/* 1. BOTÓN PRINCIPAL (Destacado) - Recibir */}
      <button 
        onClick={() => navigate('/receive')} 
        className="group flex flex-col items-center gap-2 focus:outline-none"
      >
        <div className="w-14 h-14 rounded-2xl bg-white text-[#240A54] flex items-center justify-center shadow-[0_8px_16px_rgba(111,45,255,0.25)] transition-transform duration-150 group-active:scale-95">
          <ArrowDownLeft size={24} strokeWidth={2.2} />
        </div>
        <span className="text-[11px] font-medium text-white/90 tracking-wide">
          Recibir
        </span>
      </button>

      {/* 2. BOTÓN SECUNDARIO (Efecto Vidrio) - Enviar */}
      <button 
        onClick={() => navigate('/send')} 
        className="group flex flex-col items-center gap-2 focus:outline-none"
      >
        <div className="w-14 h-14 rounded-2xl bg-[#130D24]/50 backdrop-blur-md border border-white/15 text-white flex items-center justify-center shadow-[0_4px_12px_rgba(0,0,0,0.2)] transition-all duration-150 group-hover:bg-[#130D24]/70 group-active:scale-95">
          <ArrowUpRight size={24} strokeWidth={2.2} />
        </div>
        <span className="text-[11px] font-medium text-white/80 tracking-wide">
          Enviar
        </span>
      </button>

    </div>
  );
}
