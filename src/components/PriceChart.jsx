import { useEffect, useRef } from 'react';
import { createChart, LineSeries } from 'lightweight-charts';
import { AlertCircle, RefreshCw } from 'lucide-react';

export default function PriceChart({ data, isLoading, error, onRetry }) {
  const chartContainerRef = useRef(null);
  const chartRef = useRef(null);
  const seriesRef = useRef(null);

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    container.innerHTML = '';

    const chart = createChart(container, {
      width: container.clientWidth || 300,
      height: 200,
      layout: { background: { color: 'transparent' }, textColor: '#9CA3AF' },
      grid: {
        vertLines: { color: 'rgba(75, 85, 99, 0.2)' },
        horzLines: { color: 'rgba(75, 85, 99, 0.2)' },
      },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: true },
    });

    const series = chart.addSeries(LineSeries, {
      color: '#9333EA',
      lineWidth: 2,
    });

    chartRef.current = chart;
    seriesRef.current = series;

    // Si ya había data antes de montarse, aplicarla de inmediato
    if (Array.isArray(data) && data.length > 0) {
      series.setData(data);
      chart.timeScale().fitContent();
    }

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !entry.contentRect) return;
      const width = Math.floor(entry.contentRect.width);
      if (chartRef.current && width > 0) {
        chartRef.current.applyOptions({ width });
        chartRef.current.timeScale().fitContent();
      }
    });

    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      try {
        chart.remove();
      } catch (e) {
        console.warn('Error removing chart:', e);
      } finally {
        chartRef.current = null;
        seriesRef.current = null;
        container.innerHTML = '';
      }
    };
  }, []);

  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;

    try {
      if (Array.isArray(data) && data.length > 0) {
        series.setData(data);
        chart.timeScale().fitContent();
      } else {
        series.setData([]);
      }
    } catch (e) {
      console.error('Error updating chart data:', e);
    }
  }, [data]);

  const hasData = Array.isArray(data) && data.length > 0;

  return (
    <div className="relative w-full h-[200px]">
      {/* Contenedor imperativo SIEMPRE presente en el DOM */}
      <div
        ref={chartContainerRef}
        className={`w-full h-full transition-opacity duration-150 ${
          isLoading || !hasData || error ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      />

      {isLoading && (
        <div className="absolute inset-0 bg-gray-900/80 animate-pulse rounded-lg" />
      )}

      {!isLoading && error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gray-900/60 rounded-lg text-sm text-gray-300">
          <div className="flex items-center gap-1.5 text-red-400">
            <AlertCircle className="w-4 h-4" />
            <span>Error al cargar el gráfico</span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reintentar
            </button>
          )}
        </div>
      )}

      {!isLoading && !error && !hasData && (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-400">
          Sin datos
        </div>
      )}
    </div>
  );
          }
