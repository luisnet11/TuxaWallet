import { useState, useEffect, useMemo, Component } from 'react';
import { useNavigate, useSearchParams, Navigate } from 'react-router-dom';
import {
  ChevronLeft, Copy, Check, Star, ArrowUpRight, ArrowDownLeft,
  RefreshCw, ExternalLink, ShieldCheck, AlertCircle
} from 'lucide-react';
import { useWalletStore } from '../../store/useWalletStore.js';
import { useAddressBookStore } from '../../store/useAddressBookStore.js';
import { useBalances } from '../../hooks/useBalances.js';
import { fetchTokenStats, fetchTokenChart } from '../../services/token.service.js';
import { fetchTransactionHistory } from '../../services/history.service.js';
import { formatTokenAmount, formatFiat, formatFiatCompact } from '../../utils/formatBalance.js';
import { TOKEN_MAP } from '../../config/tokens.config.js';
import { TUXACHAIN_EXPLORER_URL } from '../../services/tuxachain.config.js';
import { resolveBubbleFromKind } from '../../config/dappKinds.config.js';
import TokenIcon from '../../components/TokenIcon.jsx';
import PriceChart from '../../components/PriceChart.jsx';
import TxIcon from '../../components/TxIcon.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — TokenDetail (v4 — M3: stats/chart por address)
 * ============================================================================
 *  Archivo:   src/pages/TokenDetail/index.jsx
 *
 *  CAMBIOS v4 (M3 — precios por address, Opción A estricta):
 *    - CRÍTICO: fetchTokenStats(tokenInfo.symbol, ...) y
 *      fetchTokenChart(tokenInfo.symbol, ...) → ahora reciben address
 *      directo. Motivo: mismo bug de colisión de symbol que ya arreglamos
 *      en fetchTokenPrices. Un token spoofed (symbol: USDC, address random)
 *      mostraba chart + stats del USDC legítimo.
 *    - Dep array del useEffect: quita tokenInfo.symbol, mantiene address.
 *    - Guard: quita !tokenInfo.symbol — ya no es necesario porque fetch
 *      por address hace su propio lookup en TOKEN_MAP (spoofed → undefined
 *      → null → UI --).
 *
 *  CAMBIOS v3: formatFiat + fiatCurrency en stats/chart.
 * ============================================================================
 */

class PageErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { hasError: false }; }
  static getDerivedStateFromError() { return { hasError: true }; }
  componentDidCatch(error, info) {
    console.error('Error crítico en TokenDetail:', error?.message || error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-md mx-auto min-h-screen bg-gray-950 text-white flex flex-col items-center justify-center p-6">
          <AlertCircle size={48} className="text-red-500 mb-4" />
          <h2 className="text-xl font-bold mb-2">Algo salió mal</h2>
          <p className="text-gray-400 text-sm mb-6 text-center">
            Hubo un error al cargar los detalles de este token.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="bg-purple-600 text-white px-6 py-3 rounded-xl font-bold"
          >
            Recargar Página
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const TABS = ['Estadística', 'Detalles Token', 'Actividades'];

function getBubble(tx) {
  if (tx.dappKind) return resolveBubbleFromKind(tx.dappKind);
  if (tx.type === 'swap' || tx.category === 'swap') return 'swap';
  if (tx.type === 'bridge' || tx.category === 'bridge') return 'bridge';
  if (tx.type === 'approve') return 'approve';
  if (tx.type === 'contract' || tx.type === 'unknown') return 'contract';
  if (tx.direction === 'self') return 'self';
  if (tx.direction === 'out') return 'out';
  if (tx.direction === 'in') return 'in';
  return tx.isSender ? 'out' : 'in';
}

function getTxTitle(tx) {
  if (tx.dappName) return tx.dappAction || 'Interacción';
  return tx.method || 'Interacción';
}

function TokenDetailContent() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const address = searchParams.get('address');

  const {
    activeAccount,
    trackedTokens,
    favoriteTokens,
    toggleFavoriteToken,
    fiatCurrency,
  } = useWalletStore();
  const { contacts } = useAddressBookStore();
  const { entry } = useBalances();

  const [activeTab, setActiveTab] = useState('Estadística');

  const [stats, setStats] = useState(null);
  const [chartData, setChartData] = useState(null);
  const [isLoadingStats, setIsLoadingStats] = useState(false);
  const [isLoadingChart, setIsLoadingChart] = useState(false);
  const [apiError, setApiError] = useState(false);
  const [copied, setCopied] = useState(false);

  const [retryCount, setRetryCount] = useState(0);

  const [activities, setActivities] = useState([]);
  const [isLoadingActivities, setIsLoadingActivities] = useState(false);
  const [hasFetchedActivities, setHasFetchedActivities] = useState(false);

  const tokenInfo = useMemo(() => {
    if (address === 'native')
      return { address: 'native', symbol: 'ETH', name: 'Ethereum', decimals: 18 };
    return (
      trackedTokens.find((t) => t.address.toLowerCase() === address?.toLowerCase()) || {
        address,
        symbol: '',
        name: '',
      }
    );
  }, [address, trackedTokens]);

  const isOfficial = address === 'native' || !!TOKEN_MAP[address?.toLowerCase()];
  const isFavorite = favoriteTokens.includes(address?.toLowerCase());

  const currentItem =
    address === 'native' ? entry?.native : entry?.tokens?.[address?.toLowerCase()];
  const balanceFormatted = formatTokenAmount(currentItem?.value, tokenInfo.decimals);

  // ← CAMBIO M3: fetch por address (antes por symbol).
  //   - Guardo solo `address` como dep (antes también `tokenInfo.symbol`).
  //   - Quito guard `!tokenInfo.symbol` — fetch por address resuelve por
  //     TOKEN_MAP; spoofed → null → UI `--`.
  useEffect(() => {
    if (!address || activeTab !== 'Estadística') return;

    let cancelled = false;

    const loadData = async () => {
      setIsLoadingStats(true);
      setIsLoadingChart(true);
      setApiError(false);

      try {
        // ← CAMBIO M3: address como primer arg (antes tokenInfo.symbol)
        const statsRes = await fetchTokenStats(address, fiatCurrency);
        if (!cancelled) setStats(statsRes);

        const chartRes = await fetchTokenChart(address, fiatCurrency);
        if (!cancelled) setChartData(chartRes || []);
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
  }, [address, activeTab, retryCount, fiatCurrency]);

  const handleRetryChart = () => {
    setRetryCount((prev) => prev + 1);
  };

  useEffect(() => {
    if (
      activeTab === 'Actividades' &&
      !hasFetchedActivities &&
      activeAccount &&
      address
    ) {
      setIsLoadingActivities(true);
      fetchTransactionHistory(activeAccount.address).then((res) => {
        const filtered = res.data.filter(
          (tx) =>
            tx.to?.toLowerCase() === address?.toLowerCase() ||
            tx.from?.toLowerCase() === address?.toLowerCase() ||
            tx.tokenAddress?.toLowerCase() === address?.toLowerCase() ||
            tx.symbol === tokenInfo.symbol
        );
        setActivities(filtered.slice(0, 10));
        setIsLoadingActivities(false);
        setHasFetchedActivities(true);
      });
    }
  }, [activeTab, address, activeAccount, hasFetchedActivities, tokenInfo.symbol]);

  const handleCopy = () => {
    if (!address) return;
    navigator.clipboard.writeText(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!address) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="max-w-md mx-auto min-h-screen bg-gray-950 text-white flex flex-col relative pb-24">
      <header className="p-4 flex items-center justify-between bg-gray-950 z-10 sticky top-0 border-b border-white/5">
        <button
          onClick={() => navigate('/dashboard')}
          className="p-2 bg-gray-900 rounded-lg hover:bg-gray-800 transition-colors"
        >
          <ChevronLeft size={20} />
        </button>
        <div className="flex items-center space-x-2">
          <TokenIcon
            address={tokenInfo.address}
            symbol={tokenInfo.symbol}
            logoURI={tokenInfo.logoURI}
            size={28}
          />
          <h1 className="text-lg font-bold">{tokenInfo.symbol || '...'}</h1>
          {isOfficial && <ShieldCheck size={16} className="text-blue-400" />}
        </div>
        <button
          onClick={() => toggleFavoriteToken(address)}
          className={`p-2 rounded-lg transition-colors ${
            isFavorite
              ? 'text-yellow-400 bg-yellow-400/10'
              : 'text-gray-400 bg-gray-900 hover:bg-gray-800'
          }`}
        >
          <Star size={20} fill={isFavorite ? 'currentColor' : 'none'} />
        </button>
      </header>

      <main className="flex-1 overflow-y-auto">
        <div className="px-4 py-6">
          <div className="flex justify-between items-start mb-4">
            <div>
              <p className="text-3xl font-bold">
                {stats ? formatFiat(stats.price, fiatCurrency) : '--'}
              </p>
              <p className="text-sm text-gray-400">{tokenInfo.name}</p>
            </div>
            {stats && (
              <div
                className={`px-3 py-1 rounded-full text-sm font-bold ${
                  stats.change24h >= 0
                    ? 'bg-green-500/20 text-green-400'
                    : 'bg-red-500/20 text-red-400'
                }`}
              >
                {stats.change24h >= 0 ? '+' : ''}
                {stats.change24h?.toFixed(2)}%
              </div>
            )}
          </div>

          {activeTab === 'Estadística' && (
            <PriceChart
              key={`chart-${retryCount}-${fiatCurrency}`}
              data={chartData}
              isLoading={isLoadingChart}
              error={apiError}
              onRetry={handleRetryChart}
            />
          )}
        </div>
                <div className="flex px-4 border-b border-white/10 mb-4">
          {TABS.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 py-3 text-sm font-bold border-b-2 transition-colors ${
                activeTab === tab
                  ? 'border-purple-500 text-purple-400'
                  : 'border-transparent text-gray-500'
              }`}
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
                  <p className="text-gray-400 text-sm font-bold">
                    Límite de CoinGecko alcanzado
                  </p>
                  <p className="text-gray-500 text-xs px-4 mt-1">
                    Espera un minuto y vuelve a intentarlo.
                  </p>
                </div>
              ) : isLoadingStats ? (
                <div className="h-32 bg-gray-900 animate-pulse rounded-xl"></div>
              ) : !stats ? (
                <div className="text-center py-8 text-gray-500 text-sm">
                  No hay datos de mercado externos para este token.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-gray-900 p-3 rounded-xl border border-white/5">
                    <p className="text-xs text-gray-500 mb-1">Rango 24h (Mín/Máx)</p>
                    <p className="text-sm font-bold text-white">
                      {formatFiat(stats.low24h, fiatCurrency)} / {formatFiat(stats.high24h, fiatCurrency)}
                    </p>
                  </div>
                  <div className="bg-gray-900 p-3 rounded-xl border border-white/5">
                    <p className="text-xs text-gray-500 mb-1">Volumen Global 24h</p>
                    <p className="text-sm font-bold text-white">
                      {formatFiatCompact(stats.volume, fiatCurrency)}
                    </p>
                  </div>
                  <div className="bg-gray-900 p-3 rounded-xl border border-white/5">
                    <p className="text-xs text-gray-500 mb-1">Capitalización</p>
                    <p className="text-sm font-bold text-white">
                      {formatFiatCompact(stats.marketCap, fiatCurrency)}
                    </p>
                  </div>
                  <div className="bg-gray-900 p-3 rounded-xl border border-white/5">
                    <p className="text-xs text-gray-500 mb-1">Saldo en Wallet</p>
                    <p className="text-sm font-bold text-white">
                      {balanceFormatted} {tokenInfo.symbol}
                    </p>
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
                    <span className="font-mono text-gray-300">
                      {address === 'native'
                        ? 'Token Nativo'
                        : `${address.slice(0, 8)}...${address.slice(-6)}`}
                    </span>
                    {address !== 'native' && (
                      <button
                        onClick={handleCopy}
                        className="p-1 bg-gray-800 rounded text-gray-400 hover:text-white"
                      >
                        {copied ? (
                          <Check size={14} className="text-green-400" />
                        ) : (
                          <Copy size={14} />
                        )}
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Estándar</span>
                  <span className="text-gray-300">
                    {address === 'native' ? 'Nativo' : 'ERC-20'}
                  </span>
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
                [1, 2, 3].map((i) => (
                  <div key={i} className="h-16 bg-gray-900 animate-pulse rounded-xl"></div>
                ))
              ) : activities.length === 0 ? (
                <div className="text-center py-8 text-gray-500 text-sm">
                  No hay transacciones relacionadas con este token.
                </div>
              ) : (
                activities.map((tx, index) => {
                  const bubble = getBubble(tx);
                  const title = getTxTitle(tx);
                  const customLogo = null;
                  const other = tx.isSender
                    ? (tx.counterpartyTo || tx.to)
                    : (tx.counterpartyFrom || tx.from);
                  const contactLabel = other
                    ? (contacts || []).find(
                        (c) => (c.address || '').toLowerCase() === other.toLowerCase()
                      )?.label
                    : null;
                  const counterparty = tx.dappName
                    ? tx.dappName
                    : contactLabel
                      ? contactLabel
                      : other
                        ? `${other.slice(0, 6)}...${other.slice(-4)}`
                        : 'Desconocido';

                  return (
                    <div
                      key={`${tx.hash}-${index}`}
                      className="bg-gray-900 border border-white/5 rounded-xl p-3 flex items-center justify-between"
                    >
                      <div className="flex items-center space-x-3">
                        <TxIcon
                          tokenAddress={tx.tokenAddress}
                          symbol={tx.symbol}
                          logoURI={customLogo}
                          bubble={bubble}
                          dappLogoURI={tx.dappLogoURI}
                          size={40}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center space-x-2">
                            <p className="font-bold text-sm truncate">{title}</p>
                            {tx.dappName && (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-400 shrink-0 max-w-[80px] truncate">
                                {tx.dappName}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-400 truncate">
                            {tx.isSender ? 'Para: ' : 'De: '}
                            {counterparty}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0 ml-2">
                        <p
                          className={`font-bold text-sm whitespace-nowrap ${
                            tx.isSender ? 'text-white' : 'text-green-400'
                          }`}
                        >
                          {tx.isSender ? '-' : '+'}
                          {tx.amount} {tx.symbol}
                        </p>
                        <p className="text-xs text-gray-400">
                          {tx.status === 'ok' ? 'Confirmada' : 'Fallida'}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </main>

      <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md bg-gray-950 border-t border-white/10 p-4 flex justify-around items-center z-50">
        <button
          onClick={() => navigate(`/send?token=${address}`)}
          className="flex flex-col items-center space-y-1 text-gray-400 hover:text-white transition-colors"
        >
          <div className="w-10 h-10 bg-purple-500/20 text-purple-400 rounded-full flex items-center justify-center">
            <ArrowUpRight size={20} />
          </div>
          <span className="text-[10px] font-medium">Enviar</span>
        </button>
        <button
          onClick={() => navigate(`/receive?token=${address}`)}
          className="flex flex-col items-center space-y-1 text-gray-400 hover:text-white transition-colors"
        >
          <div className="w-10 h-10 bg-purple-500/20 text-purple-400 rounded-full flex items-center justify-center">
            <ArrowDownLeft size={20} />
          </div>
          <span className="text-[10px] font-medium">Recibir</span>
        </button>
        <button
          onClick={() => alert('Swap próximamente')}
          className="flex flex-col items-center space-y-1 text-gray-600 opacity-50 cursor-not-allowed"
        >
          <div className="w-10 h-10 bg-gray-800 rounded-full flex items-center justify-center">
            <RefreshCw size={20} />
          </div>
          <span className="text-[10px] font-medium">Swap</span>
        </button>
      </nav>
    </div>
  );
}

export default function TokenDetail() {
  return (
    <PageErrorBoundary>
      <TokenDetailContent />
    </PageErrorBoundary>
  );
}
