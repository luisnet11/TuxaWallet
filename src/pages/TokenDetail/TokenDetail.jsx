import { useState, useEffect, useMemo, Component } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { 
  ChevronLeft, Copy, Check, Star, ArrowUpRight, ArrowDownLeft, 
  RefreshCw, ExternalLink, ShieldCheck, AlertCircle
} from 'lucide-react';
import { useWalletStore } from '../../store/useWalletStore.js';
import { useBalances } from '../../hooks/useBalances.js';
import { fetchTokenStats, fetchTokenChart } from '../../services/token.service.js';
import { fetchTransactionHistory } from '../../services/history.service.js';
import { formatTokenAmount, formatUsd } from '../../utils/formatBalance.js';
import { TOKEN_MAP } from '../../config/tokens.config.js';
import { TUXACHAIN_EXPLORER_URL } from '../../services/tuxachain.config.js';
import TokenIcon from '../../components/TokenIcon.jsx';
import PriceChart from '../../components/PriceChart.jsx';
import TransactionIcon from '../../components/TransactionIcon.jsx';

// ERROR BOUNDARY PARA EL GRÁFICO
class ChartErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { hasError: false }; }
  static getDerivedStateFromError() { return { hasError: true }; }
  componentDidCatch(error, info) { console.error('Error en el gráfico:', error, info); }
  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-[200px] bg-gray-900 border border-white/5 rounded-xl flex items-center justify-center">
          <p className="text-gray-500 text-sm">No se pudo cargar el gráfico en este momento.</p>
        </div>
      );
    }
    return this.props.children;
  }
}

const TIMEFRAMES = ['1D', '1W', '1M'];
const TABS = ['Estadística', 'Detalles Token', 'Actividades'];

export default function TokenDetail() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const address = searchParams.get('address');
  
  const { activeAccount, trackedTokens, favoriteTokens, toggleFavoriteToken } = useWalletStore();
  const { entry } = useBalances();

  const [activeTab, setActiveTab] = useState('Estadística');
  const [timeframe, setTimeframe] = useState('1D');
  
  const [stats, setStats] = useState(null);
  const [chartData, setChartData] = useState(null);
  const [isLoadingStats, setIsLoadingStats] = useState(false);
  const [isLoadingChart, setIsLoadingChart] = useState(false);
  const [apiError, setApiError] = useState(false);
  const [copied, setCopied] = useState(false);
  
  const [activities, setActivities] = useState([]);
  const [isLoadingActivities, setIsLoadingActivities] = useState(false);

  const tokenInfo = useMemo(() => {
    if (address === 'native') return { address: 'native', symbol: 'ETH', name: 'Ethereum', decimals: 18 };
    return trackedTokens.find(t => t.address.toLowerCase() === address?.toLowerCase()) || { address, symbol: '', name: '' };
  }, [address, trackedTokens]);

  const isOfficial = address === 'native' || !!TOKEN_MAP[address?.toLowerCase()];
  const isFavorite = favoriteTokens.includes(address?.toLowerCase());

  const currentItem = address === 'native' ? entry?.native : entry?.tokens?.[address?.toLowerCase()];
  const balanceFormatted = formatTokenAmount(currentItem?.value, tokenInfo.decimals);

  // Lazy Loading: Solo cargamos datos si estamos en la pestaña Estadística
  useEffect(() => {
    if (!address || !tokenInfo.symbol || activeTab !== 'Estadística') return;
    
    let cancelled = false;
    
    const loadData = async () => {
      setIsLoadingStats(true);
      setIsLoadingChart(true);
      setApiError(false);

      try {
        const [statsRes, chartRes] = await Promise.all([
          fetchTokenStats(tokenInfo.symbol),
          fetchTokenChart(tokenInfo.symbol, timeframe)
        ]);
        
        if (!cancelled) {
          setStats(statsRes);
          setChartData(chartRes || []);
          if (!statsRes && !chartRes?.length) setApiError(true);
        }
      } catch (e) {
        if (!cancelled) setApiError(true);
      } finally {
        if (!cancelled) {
          setIsLoadingStats(false);
          setIsLoadingChart(false);
        }
      }
    };

    loadData();
    return () => { cancelled = true; };
  }, [tokenInfo.symbol, timeframe, address, activeTab]);

  useEffect(() => {
    if (activeTab === 'Actividades' && activities.length === 0 && activeAccount && address) {
      setIsLoadingActivities(true);
      fetchTransactionHistory(activeAccount.address).then(res => {
        const filtered = res.data.filter(tx => 
          (tx.to?.toLowerCase() === address?.toLowerCase()) || 
          (tx.from?.toLowerCase() === address?.toLowerCase()) ||
          tx.symbol === tokenInfo.symbol
        );
        setActivities(filtered.slice(0, 10));
        setIsLoadingActivities(false);
      });
    }
  }, [activeTab, address, activeAccount, activities.length, tokenInfo.symbol]);

  const handleCopy = () => {
    if (!address) return;
    navigator.clipboard.writeText(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!address) return null;

  return (
    <div className="max-w-md mx-auto min-h-screen bg-gray-950 text-white flex flex-col relative pb-24">
      
      <header className="p-4 flex items-center justify-between bg-gray-950 z-10 sticky top-0 border-b border-white/5">
        <button onClick={() => navigate(-1)} className="p-2 bg-gray-900 rounded-lg hover:bg-gray-800 transition-colors">
          <ChevronLeft size={20} />
        </button>
        <div className="flex items-center space-x-2">
          <TokenIcon address={tokenInfo.address} symbol={tokenInfo.symbol} logoURI={tokenInfo.logoURI} size={28} />
          <h1 className="text-lg font-bold">{tokenInfo.symbol || '...'}</h1>
          {isOfficial && <ShieldCheck size={16} className="text-blue-400" />}
        </div>
        <button 
          onClick={() => toggleFavoriteToken(address)}
          className={`p-2 rounded-lg transition-colors ${isFavorite ? 'text-yellow-400 bg-yellow-400/10' : 'text-gray-400 bg-gray-900 hover:bg-gray-800'}`}
        >
          <Star size={20} fill={isFavorite ? "currentColor" : "none"} />
        </button>
      </header>

      <main className="flex-1 overflow-y-auto">
        
        <div className="px-4 py-6">
          <div className="flex justify-between items-start mb-4">
            <div>
              <p className="text-3xl font-bold">{stats ? formatUsd(stats.price) : '--'}</p>
              <p className="text-sm text-gray-400">{tokenInfo.name}</p>
            </div>
            {stats && (
              <div className={`px-3 py-1 rounded-full text-sm font-bold ${stats.change24h >= 0 ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'}`}>
                {stats.change24h >= 0 ? '+' : ''}{stats.change24h?.toFixed(2)}%
              </div>
            )}
          </div>

          {activeTab === 'Estadística' ? (
            <ChartErrorBoundary>
              <PriceChart data={chartData} isLoading={isLoadingChart} />
            </ChartErrorBoundary>
          ) : (
            <div className="w-full h-[200px] bg-gray-900 border border-white/5 rounded-xl flex items-center justify-center">
              <p className="text-gray-500 text-sm">Cambia a la pestaña Estadística para ver el gráfico.</p>
            </div>
          )}

          {activeTab === 'Estadística' && (
            <div className="flex justify-center space-x-2 mt-4">
              {TIMEFRAMES.map(tf => (
                <button
                  key={tf}
                  onClick={() => setTimeframe(tf)}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition-colors ${timeframe === tf ? 'bg-purple-600 text-white' : 'bg-gray-900 text-gray-400 hover:bg-gray-800'}`}
                >
                  {tf}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex px-4 border-b border-white/10 mb-4">
          {TABS.map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === tab ? 'border-purple-500 text-purple-400' : 'border-transparent text-gray-500'}`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="px-4 pb-6">
          
          {activeTab === 'Estadística' && (
            <div className="space-y-4">
              {apiError ? (
                <div className="text-center py-8 bg-gray-900 rounded-xl border border-white/5">
                  <AlertCircle size={32} className="text-yellow-500 mx-auto mb-2" />
                  <p className="text-gray-400 text-sm font-bold">Límite de CoinGecko alcanzado</p>
                  <p className="text-gray-500 text-xs px-4 mt-1">Por favor, espera 1 minuto y vuelve a intentarlo.</p>
                </div>
              ) : isLoadingStats ? (
                <div className="h-32 bg-gray-900 animate-pulse rounded-xl"></div>
              ) : !stats ? (
                <div className="text-center py-8 text-gray-500 text-sm">No hay datos de mercado externos para este token.</div>
              ) : (
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-gray-900 p-3 rounded-xl border border-white/5">
                    <p className="text-xs text-gray-500 mb-1">Rango 24h (Mín/Máx)</p>
                    <p className="text-sm font-bold text-white">{formatUsd(stats.low24h)} / {formatUsd(stats.high24h)}</p>
                  </div>
                  <div className="bg-gray-900 p-3 rounded-xl border border-white/5">
                    <p className="text-xs text-gray-500 mb-1">Volumen Global 24h</p>
                    <p className="text-sm font-bold text-white">${(stats.volume / 1e6).toFixed(2)}M</p>
                  </div>
                  <div className="bg-gray-900 p-3 rounded-xl border border-white/5">
                    <p className="text-xs text-gray-500 mb-1">Capitalización</p>
                    <p className="text-sm font-bold text-white">${(stats.marketCap / 1e9).toFixed(2)}B</p>
                  </div>
                  <div className="bg-gray-900 p-3 rounded-xl border border-white/5">
                    <p className="text-xs text-gray-500 mb-1">Saldo en Wallet</p>
                    <p className="text-sm font-bold text-white">{balanceFormatted} {tokenInfo.symbol}</p>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'Detalles Token' && (
            <div className="space-y-4">
              <div className="bg-gray-900 p-4 rounded-xl border border-white/5 space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-500">Contrato</span>
                  <div className="flex items-center space-x-2">
                    <span className="font-mono text-gray-300">{address === 'native' ? 'Token Nativo' : `${address.slice(0, 8)}...${address.slice(-6)}`}</span>
                    {address !== 'native' && (
                      <button onClick={handleCopy} className="p-1 bg-gray-800 rounded text-gray-400 hover:text-white">
                        {copied ? <Check size={14} className="text-green-400"/> : <Copy size={14} />}
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Estándar</span>
                  <span className="text-gray-300">{address === 'native' ? 'Nativo' : 'ERC-20'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Decimales</span>
                  <span className="font-mono text-gray-300">{tokenInfo.decimals}</span>
                </div>
              </div>

              {address !== 'native' && (
                <a 
                  href={`${TUXACHAIN_EXPLORER_URL}/address/${address}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-center space-x-2 bg-purple-600/20 text-purple-400 py-3 rounded-xl font-bold text-sm hover:bg-purple-600/30 transition-colors"
                >
                  <ExternalLink size={16} />
                  <span>Ver en el Explorador</span>
                </a>
              )}
            </div>
          )}

          {activeTab === 'Actividades' && (
            <div className="space-y-3">
              {isLoadingActivities ? (
                [1, 2, 3].map(i => <div key={i} className="h-16 bg-gray-900 animate-pulse rounded-xl"></div>)
              ) : activities.length === 0 ? (
                <div className="text-center py-8 text-gray-500 text-sm">No hay transacciones relacionadas con este token.</div>
              ) : (
                activities.map((tx, index) => (
                  <div key={index} className="bg-gray-900 border border-white/5 rounded-xl p-3 flex items-center justify-between">
                    <div className="flex items-center space-x-3">
                      <TransactionIcon type={tx.type} />
                      <div>
                        <p className="font-bold text-sm capitalize">{tx.method}</p>
                        <p className="text-xs text-gray-400">{tx.isSender ? 'Para: ' : 'De: '}{tx.isSender ? tx.to?.slice(0,6) : tx.from?.slice(0,6)}...</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className={`font-bold text-sm ${tx.isSender ? 'text-white' : 'text-green-400'}`}>{tx.isSender ? '-' : '+'}{tx.amount} {tx.symbol}</p>
                      <p className="text-xs text-gray-400">{tx.status === 'ok' ? 'Confirmada' : 'Fallida'}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

        </div>
      </main>

      <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md bg-gray-950 border-t border-white/10 p-4 flex justify-around items-center z-50">
        <button onClick={() => navigate(`/send?token=${address}`)} className="flex flex-col items-center space-y-1 text-gray-400 hover:text-white transition-colors">
          <div className="w-10 h-10 bg-purple-500/20 text-purple-400 rounded-full flex items-center justify-center"><ArrowUpRight size={20} /></div>
          <span className="text-[10px] font-medium">Enviar</span>
        </button>
        <button onClick={() => navigate(`/receive?token=${address}`)} className="flex flex-col items-center space-y-1 text-gray-400 hover:text-white transition-colors">
          <div className="w-10 h-10 bg-purple-500/20 text-purple-400 rounded-full flex items-center justify-center"><ArrowDownLeft size={20} /></div>
          <span className="text-[10px] font-medium">Recibir</span>
        </button>
        <button onClick={() => alert('Swap próximamente')} className="flex flex-col items-center space-y-1 text-gray-600 opacity-50 cursor-not-allowed">
          <div className="w-10 h-10 bg-gray-800 rounded-full flex items-center justify-center"><RefreshCw size={20} /></div>
          <span className="text-[10px] font-medium">Swap</span>
        </button>
      </nav>

    </div>
  );
        }
