import { useLayoutEffect, useRef } from 'react';
import { createChart, LineSeries } from 'lightweight-charts';

export default function PriceChart({ data, isLoading }) {
  const chartContainerRef = useRef(null);
  const chartRef = useRef(null);
  const seriesRef = useRef(null);

  useLayoutEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    // Aseguramos que el contenedor tenga altura
    container.style.height = '200px';

    const chart = createChart(container, {
      width: container.clientWidth,
      height: 200,
      layout: { background: { color: 'transparent' }, textColor: '#9CA3AF' },
      grid: { vertLines: { color: 'rgba(255, 255, 255, 0.05)' }, horzLines: { color: 'rgba(255, 255, 255, 0.05)' } },
      crosshair: { mode: 0 },
      timeScale: { borderColor: 'rgba(255, 255, 255, 0.1)', timeVisible: true, secondsVisible: false },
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
    };
  }, []);

  useLayoutEffect(() => {
    if (seriesRef.current && data?.length > 0) {
      try {
        seriesRef.current.setData(data);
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
      <div className="w-full h-[200px] bg-gray-900 border border-white/5 rounded-xl flex flex-col items-center justify-center">
        <p className="text-gray-500 text-sm">No hay datos históricos disponibles.</p>
        <p className="text-xs text-gray-600 mt-1">Puede ser por límite de CoinGecko o falta de datos.</p>
      </div>
    );
  }

  return <div ref={chartContainerRef} className="w-full" style={{ height: '200px' }} />;
}
