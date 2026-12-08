import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ArrowDownLeft } from 'lucide-react';

export default function QuickActions() {
  const navigate = useNavigate();

  return (
    <div className="grid grid-cols-2 gap-3 mt-6">
      <button 
        onClick={() => navigate('/send')} 
        className="bg-white/10 hover:bg-white/20 border border-white/10 rounded-2xl p-3 flex flex-col items-center justify-center transition-colors"
      >
        <div className="w-10 h-10 bg-purple-500/40 text-white rounded-full flex items-center justify-center mb-2">
          <ArrowUpRight size={20} />
        </div>
        <span className="text-sm font-medium text-white">Enviar</span>
      </button>
      
      <button 
        onClick={() => navigate('/receive')} 
        className="bg-white/10 hover:bg-white/20 border border-white/10 rounded-2xl p-3 flex flex-col items-center justify-center transition-colors"
      >
        <div className="w-10 h-10 bg-purple-500/40 text-white rounded-full flex items-center justify-center mb-2">
          <ArrowDownLeft size={20} />
        </div>
        <span className="text-sm font-medium text-white">Recibir</span>
      </button>
    </div>
  );
}
