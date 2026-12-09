import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ArrowDownLeft } from 'lucide-react';

export default function QuickActions() {
  const navigate = useNavigate();

  return (
    <div className="grid grid-cols-2 gap-4 mt-6">
      <button 
        onClick={() => navigate('/send')} 
        className="bg-purple-600/40 hover:bg-purple-600/60 border-2 border-purple-400/50 rounded-2xl p-4 flex flex-col items-center justify-center transition-all duration-150 active:scale-95"
      >
        <div className="w-10 h-10 bg-white/10 text-white rounded-full flex items-center justify-center mb-2 shadow-sm">
          <ArrowUpRight size={22} strokeWidth={2.5} />
        </div>
        <span className="text-sm font-semibold text-white tracking-wide">Enviar</span>
      </button>
      
      <button 
        onClick={() => navigate('/receive')} 
        className="bg-purple-600/40 hover:bg-purple-600/60 border-2 border-purple-400/50 rounded-2xl p-4 flex flex-col items-center justify-center transition-all duration-150 active:scale-95"
      >
        <div className="w-10 h-10 bg-white/10 text-white rounded-full flex items-center justify-center mb-2 shadow-sm">
          <ArrowDownLeft size={22} strokeWidth={2.5} />
        </div>
        <span className="text-sm font-semibold text-white tracking-wide">Recibir</span>
      </button>
    </div>
  );
}
