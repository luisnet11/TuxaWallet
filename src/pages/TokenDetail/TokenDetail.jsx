import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';

export default function TokenDetail() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const address = searchParams.get('address');

  return (
    <div className="max-w-md mx-auto min-h-screen bg-gray-950 text-white flex flex-col relative">
      <header className="p-4 flex items-center space-x-3 bg-gray-950 z-10 sticky top-0 border-b border-white/5">
        <button onClick={() => navigate(-1)} className="p-2 bg-gray-900 rounded-lg hover:bg-gray-800 transition-colors">
          <ChevronLeft size={20} />
        </button>
        <h1 className="text-xl font-bold">Detalles del Token</h1>
      </header>
      <main className="flex-1 p-6 flex flex-col items-center justify-center text-center">
        <p className="text-gray-400">Vista de detalles para el contrato:</p>
        <p className="font-mono text-purple-400 mt-2 break-all">{address}</p>
        <p className="text-sm text-gray-500 mt-8">(Próximamente: Gráficos, estadísticas de mercado, etc.)</p>
      </main>
    </div>
  );
}
