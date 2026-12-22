import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronDown, Clipboard, BookUser, ArrowUpRight, AlertCircle, QrCode, AlertTriangle } from 'lucide-react';
import { isAddress } from 'viem';
import { useWalletStore } from '../../store/useWalletStore.js';
import { useAddressBookStore } from '../../store/useAddressBookStore.js';
import { useBalances } from '../../hooks/useBalances.js';
import { fetchTokenPrices } from '../../services/token.service.js';
import { formatTokenAmount } from '../../utils/formatBalance.js';
import AccountAvatar from '../../components/AccountAvatar.jsx';
import QrScannerModal from '../../components/QrScannerModal.jsx';
import ConfirmTxModal from '../../components/ConfirmTxModal.jsx';
import TxResultModal from '../../components/TxResultModal.jsx';
import TokenIcon from '../../components/TokenIcon.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — Send (v3 — preserva amount/fiat en navegación a Libreta/Assets)
 * ============================================================================
 *  CAMBIOS v3:
 *    - FIX: al navegar a Libreta o Assets y volver, se pierde la cantidad
 *      tecleada + el modo fiat. Ahora se preserva via URL params
 *      (amount, fiat) en ambos flujos.
 *    - useStates inicializados desde URL (evita flash de valores vacíos al
 *      remount tras volver de Libreta/Assets).
 *    - handleGoToBook / handleGoToAssets incluyen amount + fiat.
 * ============================================================================
 */

export default function Send() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { activeAccount, trackedTokens, sendNativeTransaction, sendERC20Token, estimateGasFee } = useWalletStore();
  const { contacts } = useAddressBookStore();
  const { entry } = useBalances();

  const allTokens = useMemo(
    () => [{ address: 'native', symbol: 'ETH', name: 'Ethereum', decimals: 18 }, ...trackedTokens],
    [trackedTokens]
  );

  // ← NUEVO v3: inicializar desde URL (evita flash al remount desde Libreta/Assets)
  const [recipient, setRecipient] = useState(() => searchParams.get('address') || '');
  const [amount, setAmount] = useState(() => searchParams.get('amount') || '');
  const [isFiatMode, setIsFiatMode] = useState(() => searchParams.get('fiat') === '1');
  const [selectedToken, setSelectedToken] = useState(() => {
    const tokenFromUrl = searchParams.get('token');
    if (!tokenFromUrl) return { address: 'native', symbol: 'ETH', name: 'Ethereum', decimals: 18 };
    const found = allTokens.find((t) => t.address.toLowerCase() === tokenFromUrl.toLowerCase());
    return found || { address: 'native', symbol: 'ETH', name: 'Ethereum', decimals: 18 };
  });

  const [prices, setPrices] = useState({});
  const [isLoading, setIsLoading] = useState(false);

  const [showQrModal, setShowQrModal] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showResultModal, setShowResultModal] = useState(false);

  const [gasEstimate, setGasEstimate] = useState({ feeEth: '0.0000', isFree: true });
  const [txResult, setTxResult] = useState(null);

  useEffect(() => {
    const addressFromBook = searchParams.get('address');
    if (addressFromBook !== null) setRecipient(addressFromBook);

    const tokenFromUrl = searchParams.get('token');
    if (tokenFromUrl) {
      const foundToken = allTokens.find((t) => t.address.toLowerCase() === tokenFromUrl.toLowerCase());
      if (foundToken) setSelectedToken(foundToken);
    }

    const amountFromUrl = searchParams.get('amount');
    if (amountFromUrl !== null) setAmount(amountFromUrl);

    const fiatFromUrl = searchParams.get('fiat');
    if (fiatFromUrl !== null) setIsFiatMode(fiatFromUrl === '1');

    const loadPrices = async () => {
      const tokenAddrs = ['native', ...trackedTokens.map((t) => t.address)];
      const fetchedPrices = await fetchTokenPrices(tokenAddrs, 'usd');
      setPrices(fetchedPrices);
    };
    loadPrices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    const calcGas = async () => {
      if (!amount || parseFloat(amount) <= 0 || !isAddress(recipient)) {
        setGasEstimate({ feeEth: '0.0000', isFree: true });
        return;
      }

      const currentPrice = prices[selectedToken.symbol]?.price || 1;
      const tokenAmount = isFiatMode ? parseFloat(amount) / currentPrice : parseFloat(amount);
      const gas = await estimateGasFee(selectedToken.address, recipient, tokenAmount);
      setGasEstimate(gas);
    };

    const timer = setTimeout(calcGas, 500);
    return () => clearTimeout(timer);
  }, [amount, recipient, selectedToken, isFiatMode, prices, estimateGasFee]);

  const currentItem =
    selectedToken.address === 'native'
      ? entry?.native
      : entry?.tokens?.[selectedToken.address.toLowerCase()];
  const balanceFormatted = formatTokenAmount(currentItem?.value, selectedToken.decimals);
  const availableBalance = currentItem?.value
    ? Number(currentItem.value) / Math.pow(10, selectedToken.decimals)
    : 0;
  const currentPrice = prices[selectedToken.symbol]?.price || 0;

  const tokenAmount = !amount
    ? 0
    : isFiatMode
      ? parseFloat(amount) / currentPrice
      : parseFloat(amount);
  const fiatAmount = !amount
    ? 0
    : isFiatMode
      ? parseFloat(amount)
      : parseFloat(amount) * currentPrice;

  const isValidAddress = isAddress(recipient);
  const isInsufficientFunds = tokenAmount > availableBalance + 0.000001;

  const isKnownRecipient = useMemo(() => {
    if (!isValidAddress) return false;
    const lower = recipient.toLowerCase();
    return (contacts || []).some((c) => (c.address || '').toLowerCase() === lower);
  }, [recipient, contacts, isValidAddress]);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      setRecipient(text);
    } catch (e) {
      alert('No se pudo leer el portapapeles');
    }
  };

  const handleMax = async () => {
    if (selectedToken.address === 'native') {
      const max = Math.max(0, availableBalance - 0.001);
      setAmount(isFiatMode ? (max * currentPrice).toFixed(2) : max.toString());
    } else {
      setAmount(
        isFiatMode
          ? (availableBalance * currentPrice).toFixed(2)
          : availableBalance.toString()
      );
    }
  };

  const handleFirstSendClick = () => {
    if (!isValidAddress || tokenAmount <= 0 || isInsufficientFunds) return;

    if (!isKnownRecipient) {
      const shortAddr = `${recipient.slice(0, 6)}...${recipient.slice(-4)}`;
      const confirmed = window.confirm(
        `⚠️ ATENCIÓN\n\nLa dirección ${shortAddr} NO está en tu libreta de contactos.\n\nVerifica con cuidado antes de continuar. ¿Deseas proceder?`
      );
      if (!confirmed) return;
    }

    setShowConfirmModal(true);
  };

  const executeSend = async () => {
    setShowConfirmModal(false);
    setIsLoading(true);
    try {
      let result;
      if (selectedToken.address === 'native') {
        result = await sendNativeTransaction(recipient, tokenAmount.toString(), false);
      } else {
        result = await sendERC20Token(selectedToken.address, recipient, tokenAmount.toString(), false);
      }

      setTxResult(result);
      setShowResultModal(true);
    } catch (err) {
      setTxResult({
        success: false,
        hash: 'Error de red',
        feeEth: '0',
        message: err.message,
      });
      setShowResultModal(true);
    } finally {
      setIsLoading(false);
    }
  };

  // ← CAMBIO v3: preservar amount + fiat en navegación a Libreta
  const handleGoToBook = () => {
    const params = new URLSearchParams();
    params.set('returnTo', 'send');
    params.set('token', selectedToken.address);
    if (recipient) params.set('address', recipient);
    if (amount) params.set('amount', amount);
    if (isFiatMode) params.set('fiat', '1');
    navigate(`/address-book?${params.toString()}`);
  };

  // ← CAMBIO v3: preservar amount + fiat en navegación a Assets
  const handleGoToAssets = () => {
    const params = new URLSearchParams();
    params.set('returnTo', 'send');
    if (recipient) params.set('address', recipient);
    if (amount) params.set('amount', amount);
    if (isFiatMode) params.set('fiat', '1');
    navigate(`/assets?${params.toString()}`);
  };

  return (
    <div className="max-w-md mx-auto min-h-screen bg-gray-950 text-white flex flex-col relative pb-24">
      <header className="p-4 flex items-center justify-between bg-gray-950 z-10">
        <button
          onClick={() => navigate(-1)}
          className="p-2 bg-gray-900 rounded-lg hover:bg-gray-800 transition-colors"
        >
          <ChevronLeft size={20} />
        </button>

        <div className="flex items-center space-x-2 bg-gray-900 px-4 py-2 rounded-xl">
          <TokenIcon
            address={selectedToken.address}
            symbol={selectedToken.symbol}
            logoURI={selectedToken.logoURI}
            size={24}
          />
          <span className="font-bold text-sm">{selectedToken.name}</span>
        </div>

        <div className="w-10"></div>
      </header>

      <main className="flex-1 px-4 overflow-y-auto flex flex-col">
        <div className="flex-1 flex flex-col items-center justify-center my-8 relative">
          <div className="flex items-center justify-center w-full relative">
            <div className="absolute left-0 flex flex-col space-y-2">
              <button
                onClick={handleMax}
                className="bg-gray-900 text-xs font-bold px-3 py-2 rounded-full border border-white/10 hover:bg-gray-800"
              >
                MAX
              </button>
              <button
                onClick={() => setIsFiatMode(!isFiatMode)}
                className={`text-xs font-bold px-3 py-2 rounded-full border transition-colors ${
                  isFiatMode
                    ? 'bg-purple-600 border-purple-500 text-white'
                    : 'bg-gray-900 border-white/10 text-gray-400'
                }`}
              >
                USD
              </button>
            </div>
            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className={`text-6xl font-bold bg-transparent text-center outline-none w-full max-w-[200px] placeholder-gray-700 ${
                isInsufficientFunds ? 'text-red-400' : 'text-white'
              }`}
              autoFocus
            />
          </div>
          <div className="text-center mt-2">
            <p className="text-gray-400 font-medium">
              {isFiatMode
                ? `~ ${tokenAmount.toFixed(4)} ${selectedToken.symbol}`
                : `~ $${fiatAmount.toFixed(2)} USD`}
            </p>
            {isInsufficientFunds && (
              <p className="text-red-400 text-xs font-bold mt-1 flex items-center justify-center gap-1">
                <AlertCircle size={12} /> Saldo insuficiente
              </p>
            )}
          </div>
        </div>

        <div className="bg-gray-900 rounded-3xl border border-white/5 overflow-hidden">
          <button
            onClick={handleGoToAssets}
            className="w-full flex items-center justify-between p-4 border-b border-white/5 hover:bg-white/5 transition-colors"
          >
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 bg-gray-800 rounded-full flex items-center justify-center">
                <TokenIcon
                  address={selectedToken.address}
                  symbol={selectedToken.symbol}
                  logoURI={selectedToken.logoURI}
                  size={40}
                />
              </div>

              <div className="text-left">
                <p className="font-bold text-sm">{selectedToken.symbol}</p>
                <p className="text-xs text-gray-400">Balance: {balanceFormatted}</p>
              </div>
            </div>
            <div className="flex items-center space-x-2">
              <span className="text-sm text-gray-400">${currentPrice.toFixed(2)}</span>
              <ChevronDown size={16} className="text-gray-500" />
            </div>
          </button>

          <div className="p-4">
            <div className="flex items-center space-x-3">
              {isValidAddress ? (
                <AccountAvatar address={recipient} size={40} />
              ) : (
                <div className="w-10 h-10 bg-gray-800 rounded-full flex items-center justify-center text-gray-500">
                  <ArrowUpRight size={20} />
                </div>
              )}
              <div className="flex-1">
                <input
                  type="text"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  placeholder="Dirección de destino (0x...)"
                  className="w-full bg-transparent outline-none text-sm font-mono placeholder-gray-500"
                />
              </div>
              <div className="flex space-x-1">
                <button
                  onClick={handlePaste}
                  className="p-2 text-gray-400 hover:text-white bg-gray-800 rounded-lg"
                >
                  <Clipboard size={16} />
                </button>
                <button
                  onClick={() => setShowQrModal(true)}
                  className="p-2 text-gray-400 hover:text-white bg-gray-800 rounded-lg"
                >
                  <QrCode size={16} />
                </button>
                <button
                  onClick={handleGoToBook}
                  className="p-2 text-gray-400 hover:text-white bg-gray-800 rounded-lg"
                >
                  <BookUser size={16} />
                </button>
              </div>
            </div>

            {isValidAddress && !isKnownRecipient && (
              <div className="mt-3 flex items-start space-x-2 bg-yellow-500/10 border border-yellow-500/20 p-2.5 rounded-lg">
                <AlertTriangle size={14} className="text-yellow-400 shrink-0 mt-0.5" />
                <p className="text-[11px] text-yellow-200 leading-tight">
                  Esta dirección no está en tu libreta. Verifícala antes de continuar.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-between items-center mt-6 px-2 text-xs">
          <span className="text-gray-500">Costo de red estimado:</span>
          <span className="font-bold text-gray-300">
            {gasEstimate.isFree ? 'Gratis' : `~ ${gasEstimate.feeEth} ETH`}
          </span>
        </div>

        <div className="mt-4 mb-4">
          <button
            onClick={handleFirstSendClick}
            disabled={!isValidAddress || tokenAmount <= 0 || isLoading || isInsufficientFunds}
            className={`w-full font-bold py-4 rounded-2xl transition-all ${
              isValidAddress && tokenAmount > 0 && !isLoading && !isInsufficientFunds
                ? 'bg-purple-600 hover:bg-purple-500 text-white shadow-[0_0_20px_rgba(147,51,234,0.3)]'
                : 'bg-gray-800 text-gray-500 cursor-not-allowed'
            }`}
          >
            {isLoading ? 'Procesando...' : 'Revisar Envío'}
          </button>
        </div>
      </main>

      <QrScannerModal
        isOpen={showQrModal}
        onClose={() => setShowQrModal(false)}
        onScan={(addr) => setRecipient(addr)}
      />

      <ConfirmTxModal
        isOpen={showConfirmModal}
        onClose={() => setShowConfirmModal(false)}
        token={selectedToken}
        amount={tokenAmount.toFixed(4)}
        recipient={recipient}
        gasFee={gasEstimate}
        onConfirm={executeSend}
      />

      <TxResultModal
        isOpen={showResultModal}
        onClose={() => {
          setShowResultModal(false);
          navigate('/dashboard');
        }}
        result={txResult}
        tokenSymbol={selectedToken.symbol}
        amount={tokenAmount.toFixed(4)}
        recipient={recipient}
      />
    </div>
  );
}
