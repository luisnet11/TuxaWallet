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

    // Aseguramos que el contenedor esté limpio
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

    // RESIZE OBSERVER: Detecta cuando el contenedor cambia de tamaño
    const resizeObserver = new ResizeObserver((entries) => {
      if (entries.length === 0 || !entries[0].contentRect) return;
      const { width } = entries[0].contentRect;
      if (chartRef.current && width > 0) {
        chartRef.current.applyOptions({ width });
      }
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      // Limpieza profunda con try/catch para evitar colapsos
      try {
        if (chartRef.current) {
          chartRef.current.remove();
        }
      } catch (e) {
        console.warn('Error al remover el gráfico:', e);
      } finally {
        chartRef.current = null;
        seriesRef.current = null;
        if (container) container.innerHTML = '';
      }
    };
  }, []);

  useEffect(() => {
    if (seriesRef.current && data && data.length > 0) {
      try {
        seriesRef.current.setData(data);
        if (chartRef.current) chartRef.current.timeScale().fitContent();
      } catch (e) {
        console.error('Error al setear datos:', e);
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
