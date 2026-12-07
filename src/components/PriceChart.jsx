import { useEffect, useRef } from 'react';
import { createChart, LineSeries } from 'lightweight-charts';

export default function PriceChart({ data, isLoading }) {
  const chartContainerRef = useRef(null);
  const chartRef = useRef(null);
  const seriesRef = useRef(null);

  useEffect(() => {
    if (!chartContainerRef.current) return;

    // Crear el gráfico
    const chart = createChart(chartContainerRef.current, {
      width: chartContainerRef.current.clientWidth,
      height: 200,
      layout: {
        background: { color: 'transparent' },
        textColor: '#9CA3AF',
      },
      grid: {
        vertLines: { color: 'rgba(255, 255, 255, 0.05)' },
        horzLines: { color: 'rgba(255, 255, 255, 0.05)' },
      },
      crosshair: {
        mode: 0, // Normal
      },
      timeScale: {
        borderColor: 'rgba(255, 255, 255, 0.1)',
        timeVisible: true,
        secondsVisible: false,
      },
      rightPriceScale: {
        borderColor: 'rgba(255, 255, 255, 0.1)',
      },
    });

    chartRef.current = chart;

    // v5 usa addSeries con el tipo LineSeries
    const series = chart.addSeries(LineSeries, {
      color: '#9333EA', // Morado vibrante
      lineWidth: 2,
      priceLineVisible: false,
    });
    seriesRef.current = series;

    // Ajustar tamaño al redimensionar
    const handleResize = () => {
      if (chartContainerRef.current) {
        chart.applyOptions({ width: chartContainerRef.current.clientWidth });
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  // Actualizar datos cuando cambian
  useEffect(() => {
    if (seriesRef.current && data) {
      seriesRef.current.setData(data);
    }
  }, [data]);

  if (isLoading) {
    return <div className="w-full h-[200px] bg-gray-900 animate-pulse rounded-xl"></div>;
  }

  if (!data || data.length === 0) {
    return (
      <div className="w-full h-[200px] bg-gray-900 border border-white/5 rounded-xl flex items-center justify-center">
        <p className="text-gray-500 text-sm">No hay datos históricos disponibles.</p>
      </div>
    );
  }

  return (
    <div className="w-full relative">
      <div ref={chartContainerRef} className="w-full" />
    </div>
  );
        }
