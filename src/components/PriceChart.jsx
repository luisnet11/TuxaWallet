import { useEffect, useRef } from 'react';
import { createChart, LineSeries } from 'lightweight-charts';
import { AlertCircle, RefreshCw } from 'lucide-react';

export default function PriceChart({ data, isLoading, onRetry }) {
  const chartContainerRef = useRef(null);
  const chartRef = useRef(null);
  const seriesRef = useRef(null);

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    // LIMPIEZA CRÍTICA: Vaciar el contenedor antes de montar para evitar el error de pantalla negra
    container.innerHTML = '';

    const chart = createChart(container, {
      width: container.clientWidth,
      height: 200,
      layout: { background: { color: 'transparent' }, textColor: '#9CA3AF' },
      grid: { 
        vertLines: { color: 'rgba(255, 255, 255, 0.05)' }, 
        horzLines: { color: 'rgba(255, 255, 255, 0.05)' } 
      },
      crosshair: { mode: 0 },
      timeScale: { 
        borderColor: 'rgba(255, 255, 255, 0.1)', 
        timeVisible: true, 
        secondsVisible: false 
      },
      rightPriceScale: { borderColor: 'rgba(255, 255, 255, 0.1)' },
    });

    chartRef.current = chart;
    seriesRef.current = chart.addSeries(LineSeries, {
      color: '#9333EA',
      lineWidth: 2,
      priceLineVisible: false,
    });

    const handleResize = () => {
      if (chartContainerRef.current) {
        chart.applyOptions({ width: chartContainerRef.current.clientWidth });
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
        seriesRef.current = null;
      }
      // Doble limpieza de seguridad
      if (container) container.innerHTML = '';
    };
  }, []);

  useEffect(() => {
    if (seriesRef.current && data && data.length > 0) {
      try {
        seriesRef.current.setData(data);
        if (chartRef.current) chartRef.current.timeScale().fitContent();
      } catch (e) {
        console.error('Error al setear datos del gráfico:', e);
      }
    }
  }, [data]);

  if (isLoading) {
    return <div className="w-full h-[200px] bg-gray-900 animate-pulse rounded-xl"></div>;
  }

  if (!data || data.length === 0) {
    return (
      <div className="w-full h-[200px] bg-gray-900 border border-white/5 rounded-xl flex flex-col items-center justify-center space-y-2 p-4 text-center">
        <AlertCircle size={24} className="text-yellow-500" />
        <p className="text-gray-300 text-sm font-bold">Gráfico no disponible</p>
        <p className="text-gray-500 text-xs px-4">CoinGecko está limitando las peticiones. Intenta de nuevo en unos segundos.</p>
        {onRetry && (
          <button 
            onClick={onRetry} 
            className="mt-2 bg-purple-600/20 text-purple-400 px-4 py-1.5 rounded-lg text-xs font-bold hover:bg-purple-600/40 transition-colors flex items-center gap-1"
          >
            <RefreshCw size={12} /> Reintentar
          </button>
        )}
      </div>
    );
  }

  return <div ref={chartContainerRef} className="w-full" style={{ height: '200px' }} />;
}
