import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import {
  Lock, Eye, EyeOff, Zap, Copy, Check,
  ChevronDown, Plus, WifiOff, RefreshCw
} from 'lucide-react';
import { useWalletStore } from '../../store/useWalletStore.js';
import { useBalances } from '../../hooks/useBalances.js';
import { useDelayedFlag } from '../../hooks/useDelayedFlag.js';
import useIncomingCheck from '../../hooks/useIncomingCheck.js';
import { fetchSponsoredGasStatus } from '../../services/gas.service.js';
import { fetchTokenPrices } from '../../services/token.service.js';
import { toUsdNumber, formatFiat } from '../../utils/formatBalance.js';
import { LEGACY_ETH_ERC20 } from '../../config/tokens.config.js';
import AccountAvatar from '../../components/AccountAvatar.jsx';

import QuickActions from '../../components/QuickActions.jsx';
import BottomNav from '../../components/BottomNav.jsx';
import FavoriteTokens from '../../components/FavoriteTokens.jsx';
import PendingTransactions from '../../components/PendingTransactions.jsx';
import ConnectionBanner from '../../components/ConnectionBanner.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — Dashboard (v9 — M3: total por address)
 * ============================================================================
 *  CAMBIOS v9 (M3 — precios por address, Opción A estricta):
 *    - CRÍTICO: `prices['ETH']?.price` → `prices['native']?.price`.
 *      Motivo: el shape del map de fetchTokenPrices cambió de symbol-keyed
 *      a address-keyed. 'native' es la key real para ETH nativo.
 *    - CRÍTICO: `prices[t.symbol]?.price` → `prices[t.address.toLowerCase()]?.price`.
 *      Motivo: mismo fix. Evita que el "Saldo Total" se infle con tokens
 *      spoofed (era el hallazgo más grave de M3: 100k USDC-falso inflaba
 *      el total a US$ 100,000+).
 *    - En Dashboard mantenemos `|| 0` (no `?? null`) porque el total usa
 *      `toUsdNumber(..., price)` que necesita un número. Un token sin
 *      precio contribuye 0 al total (correcto: no suma basura).
 *
 *  CAMBIOS v8: filtro hidden accounts.
 * ============================================================================
 */

export default function Dashboard() {
  const navigate = useNavigate();

  const {
    activeAccount, vaultBlob, lockWallet, trackedTokens,
    setActiveAccount, addNewAccount, isUnlocked, fiatCurrency
  } = useWalletStore(
    useShallow((s) => ({
      activeAccount: s.activeAccount, vaultBlob: s.vaultBlob, lockWallet: s.lockWallet,
      trackedTokens: s.trackedTokens, setActiveAccount: s.setActiveAccount,
      addNewAccount: s.addNewAccount, isUnlocked: s.isUnlocked, fiatCurrency: s.fiatCurrency
    }))
  );

  useIncomingCheck();

  const { entry, isInitialLoading, isRefreshing, refetch } = useBalances();
  const showSkeleton = useDelayedFlag(isInitialLoading, 200);

  const [prices, setPrices] = useState({});
  const [gasStatus, setGasStatus] = useState(null);
  const [hideBalance, setHideBalance] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef(null);

  const tokens = useMemo(
    () =>
      trackedTokens.filter(
        (t) => t.address.toLowerCase() !== LEGACY_ETH_ERC20
      ),
    [trackedTokens]
  );
  const tokenKey = tokens.map((t) => t.address.toLowerCase()).join(',');

  useEffect(() => {
    function handleClickOutside(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) setShowAccountMenu(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchTokenPrices(['native', ...tokens.map((t) => t.address)], fiatCurrency)
      .then((p) => { if (!cancelled) setPrices(p); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [tokenKey, fiatCurrency]);

  useEffect(() => {
    const address = activeAccount?.address;
    if (!address) return undefined;
    let cancelled = false;
    setGasStatus(null);

    fetchSponsoredGasStatus(address).then((g) => { if (!cancelled) setGasStatus(g); });
    return () => { cancelled = true; };
  }, [activeAccount?.address]);

  const { totalUsd, isPartial } = useMemo(() => {
    let total = 0;
    let partial = false;

    const nativeItem = entry?.native;
    // ← CAMBIO M3: `prices['ETH']` → `prices['native']` (nueva key del map)
    const nativePrice = prices['native']?.price || 0;
    if (nativeItem?.value !== null && nativeItem?.value !== undefined) {
      const usd = toUsdNumber(nativeItem.value, 18, nativePrice);
      if (usd !== null) total += usd;
      if (nativeItem.status !== 'ok') partial = true;
    } else {
      partial = true;
    }

    tokens.forEach((t) => {
      const item = entry?.tokens?.[t.address.toLowerCase()];
      if (item?.status === 'no-contract') return;
      if (!item || item.value === null) { partial = true; return; }
      if (item.status !== 'ok') partial = true;

      // ← CAMBIO M3: lookup por address (antes `prices[t.symbol]`).
      //   Spoofed/community → undefined → `|| 0` → 0 → no suma basura.
      const price = prices[t.address.toLowerCase()]?.price || 0;
      const usd = toUsdNumber(item.value, t.decimals, price);
      if (usd !== null) total += usd;
    });

    return { totalUsd: total, isPartial: partial };
  }, [entry, tokens, prices]);

  if (!isUnlocked) return null;
  const truncatedAddress = activeAccount?.address
    ? `${activeAccount.address.slice(0, 6)}...${activeAccount.address.slice(-4)}`
    : '';

  const handleCopyAddress = () => {
    if (activeAccount?.address) {
      navigator.clipboard.writeText(activeAccount.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const renderGasThermometer = () => {
    if (!gasStatus) return null;
    if (!gasStatus.success || gasStatus.data?.tier === 'Unlimited') {
      return (
        <div className="relative bg-black/20 border border-white/10 rounded-xl p-3 flex flex-col items-center justify-center h-full w-24">
          {!gasStatus.success && (
            <div className="absolute top-2 right-2 text-yellow-500">
              <WifiOff size={12} />
            </div>
          )}
          <Zap size={20} className="text-green-400 mb-1" />
          <span className="text-[10px] font-bold text-green-400 text-center">Gas Gratis</span>
          <div className="w-full bg-gray-700/50 h-1.5 rounded-full mt-2">
            <div className="bg-green-500 h-1.5 rounded-full" style={{ width: '100%' }}></div>
          </div>
        </div>
      );
    }
    const remaining = gasStatus.data.remainingFreeTransactions || 0;
    const percent = Math.min((remaining / 50) * 100, 100);
    return (
      <div className="bg-black/20 border border-white/10 rounded-xl p-3 flex flex-col items-center justify-center h-full w-24">
        <Zap size={20} className="text-yellow-400 mb-1" />
        <span className="text-[10px] font-bold text-white text-center">{remaining} tx</span>
        <div className="w-full bg-gray-700/50 h-1.5 rounded-full mt-2">
          <div className="bg-yellow-400 h-1.5 rounded-full" style={{ width: `${percent}%` }}></div>
        </div>
      </div>
    );
  };

  // ← NUEVO v8: filtro de cuentas ocultas
  const visibleAccounts = (vaultBlob?.accounts || []).filter((acc) => !acc.hidden);

  return (
    <div className="max-w-md mx-auto min-h-screen bg-gray-950 text-white flex flex-col relative pb-24">
      <header className="p-4 flex justify-between items-center bg-gray-950 z-20 relative">
        <div className="relative" ref={menuRef}>
          <button
            className="flex items-center space-x-3 p-1 rounded-lg hover:bg-white/5 transition-colors text-left"
            onClick={() => setShowAccountMenu(!showAccountMenu)}
          >
            <AccountAvatar address={activeAccount?.address} size={40} />
            <div>
              <p className="text-xs text-gray-400 flex items-center gap-1">
                Cuenta Activa <ChevronDown size={12} />
              </p>
              <div className="flex items-center space-x-2">
                <p className="text-sm font-mono">{truncatedAddress}</p>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={(e) => { e.stopPropagation(); handleCopyAddress(); }}
                  className="text-gray-400 hover:text-white cursor-pointer"
                >
                  {copied ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
                </div>
              </div>
            </div>
          </button>

          {showAccountMenu && (
            <div className="absolute top-full left-0 mt-2 w-64 bg-gray-900 border border-white/10 rounded-xl shadow-xl overflow-hidden z-50">
              <div className="max-h-48 overflow-y-auto p-2 space-y-1">
                {/* ← CAMBIO v8: filtro hidden */}
                {visibleAccounts.map((acc) => (
                  <button
                    key={acc.index}
                    onClick={() => { setActiveAccount(acc.index); setShowAccountMenu(false); }}
                    className={`w-full text-left flex items-center space-x-3 p-2 rounded-lg transition-colors ${
                      activeAccount?.index === acc.index
                        ? 'bg-purple-600/20 border border-purple-500/30'
                        : 'hover:bg-white/5'
                    }`}
                  >
                    <AccountAvatar address={acc.address} size={28} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium">{acc.name || `Cuenta ${acc.index}`}</p>
                      <p className="text-xs text-gray-400 truncate">{acc.address}</p>
                    </div>
                  </button>
                ))}
              </div>
              <div className="border-t border-white/10 p-2 flex flex-col space-y-1">
                <button
                  onClick={() => { addNewAccount(); setShowAccountMenu(false); }}
                  className="w-full flex items-center justify-center space-x-2 p-2 text-sm text-purple-400 hover:bg-white/5 rounded-lg"
                >
                  <Plus size={16} /><span>Crear cuenta</span>
                </button>
                <button
                  onClick={() => { navigate('/address-book'); setShowAccountMenu(false); }}
                  className="w-full flex items-center justify-center space-x-2 p-2 text-sm text-gray-300 hover:bg-white/5 rounded-lg"
                >
                  <span>📖 Libreta</span>
                </button>
              </div>
            </div>
          )}
        </div>
        <button
          onClick={() => { lockWallet(); navigate('/unlock'); }}
          className="p-2 bg-gray-900 rounded-lg hover:bg-red-500/20 hover:text-red-400 transition-colors"
        >
          <Lock size={20} />
        </button>
      </header>

      <main className="flex-1 px-4 overflow-y-auto">
        <ConnectionBanner />

        <div className="bg-gradient-to-br from-purple-800 to-indigo-900 rounded-3xl p-5 shadow-lg border border-purple-500/30">
          <div className="flex justify-between items-start mb-2">
            <div className="flex flex-col justify-center">
              <p className="text-purple-200 text-sm font-medium mb-1 flex items-center gap-2">
                Saldo Total
                <button
                  onClick={() => setHideBalance(!hideBalance)}
                  className="text-purple-300 hover:text-white"
                >
                  {hideBalance ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
                <button
                  onClick={refetch}
                  disabled={isRefreshing}
                  className="text-purple-300 hover:text-white ml-1"
                >
                  <RefreshCw size={16} className={isRefreshing ? 'animate-spin' : ''} />
                </button>
              </p>
              <div className="flex items-end space-x-2">
                <h2 className="text-4xl font-bold tracking-tight">
                  {hideBalance
                    ? '****'
                    : `${isPartial ? '~' : ''}${formatFiat(totalUsd, fiatCurrency)}`}
                </h2>
              </div>
            </div>

            <div>
              {showSkeleton ? (
                <div className="bg-black/20 animate-pulse h-full w-24 rounded-xl"></div>
              ) : (
                renderGasThermometer()
              )}
            </div>
          </div>

          <QuickActions />
        </div>

        <PendingTransactions />
        <FavoriteTokens />
      </main>

      <BottomNav />
    </div>
  );
}
