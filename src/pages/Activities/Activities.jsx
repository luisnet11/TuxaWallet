import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  SlidersHorizontal,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { useWalletStore } from '../../store/useWalletStore.js';
import { useTransactionStore } from '../../store/useTransactionStore.js';
import { useAddressBookStore } from '../../store/useAddressBookStore.js';
import { fetchTransactionHistory } from '../../services/history.service.js';
import { resolveBubbleFromKind } from '../../config/dappKinds.config.js';
import TxIcon from '../../components/TxIcon.jsx';
import TransactionDetailModal from '../../components/TransactionDetailModal.jsx';
import FilterModal from '../../components/FilterModal.jsx';
import ConnectionBanner from '../../components/ConnectionBanner.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — Activities (v8 — incoming check: marcar como visto al abrir)
 * ============================================================================
 *  CAMBIOS v8 (Incoming Notifications):
 *    - NUEVO: al montar → setLastActivitiesViewAt(Date.now()) + markIncomingSeen().
 *      Motivo: al abrir Activities el usuario está viendo sus txs, así que:
 *        · Badge cyan 🔵 (incoming) → desaparece (markIncomingSeen)
 *        · Timestamp de última vista se actualiza → próximas visits no
 *          re-muestran badge para las mismas txs
 *    - NUEVO cleanup: al desmontar → setLastActivitiesViewAt(Date.now())
 *      actualizado. Motivo: si una tx llegó mientras el usuario estaba en
 *      Activities (y no la vio), no debe mostrar badge al volver a Dashboard.
 *    - Mantiene el clearRecentlyConfirmed() (badge verde).
 *
 *  CAMBIOS v7: clearRecentlyConfirmed al montar (badge verde).
 *  CAMBIOS v6: banner unificado + filtros nuevos (dapp/contract).
 * ============================================================================
 */

function getDateGroup(isoString) {
  const date = new Date(isoString);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return 'Hoy';
  if (date.toDateString() === yesterday.toDateString()) return 'Ayer';

  return date.toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function getAmountSign(amount, direction) {
  if (!amount) return '';
  if (amount === '0') return '';
  if (amount.startsWith('<')) return '';
  if (direction === 'out') return '-';
  if (direction === 'in') return '+';
  if (direction === 'self') return '±';
  return '';
}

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

function getTitle(tx) {
  if (tx.dappName) return tx.dappAction || 'Interacción';

  const sym = tx.symbol || 'ETH';
  if (tx.type === 'swap') return 'Swap';
  if (tx.type === 'bridge') {
    const m = (tx.rawMethod || '').toLowerCase();
    if (m.includes('withdraw')) return 'Retiro a NEAR';
    if (m.includes('deposit')) return 'Depósito desde NEAR';
    return 'Bridge';
  }
  if (tx.type === 'approve') return `Aprobar ${sym}`;
  if (tx.type === 'contract' || tx.type === 'unknown') {
    return tx.method || 'Interacción';
  }
  if (tx.type === 'token_send' || tx.type === 'send') return `Enviar ${sym}`;
  if (tx.type === 'token_receive' || tx.type === 'receive') return `Recibir ${sym}`;
  if (tx.type === 'nft') return 'NFT';
  return tx.method || 'Interacción';
}

function getPill(tx) {
  if (tx.dappName) {
    return { label: tx.dappName, cls: 'bg-cyan-500/20 text-cyan-400' };
  }
  if (tx.category === 'swap') {
    return { label: 'Swap', cls: 'bg-orange-500/20 text-orange-400' };
  }
  if (tx.category === 'bridge') {
    return { label: 'Bridge', cls: 'bg-blue-500/20 text-blue-400' };
  }
  if (tx.type === 'approve') {
    return { label: 'Approve', cls: 'bg-yellow-500/20 text-yellow-400' };
  }
  if (tx.category === 'contract') {
    return { label: 'Contrato', cls: 'bg-gray-500/20 text-gray-400' };
  }
  const isNative = !tx.tokenAddress;
  return isNative
    ? { label: 'Nativo', cls: 'bg-gray-500/20 text-gray-300' }
    : { label: 'Token ERC-20', cls: 'bg-purple-500/20 text-purple-300' };
}

function getStatus(tx) {
  if (tx.status !== 'ok') return { label: 'Fallida', cls: 'text-red-400' };
  if (tx.confirmations === 0) return { label: 'Pendiente', cls: 'text-yellow-400' };
  return { label: 'Confirmada', cls: 'text-gray-400' };
}

function findContactLabel(address, contacts) {
  if (!address || !Array.isArray(contacts)) return null;
  const lower = address.toLowerCase();
  const c = contacts.find((x) => (x.address || '').toLowerCase() === lower);
  return c?.label || null;
}

export default function Activities() {
  const navigate = useNavigate();
  const { activeAccount } = useWalletStore();
  const { transactions: cachedTxs, addTransactions } = useTransactionStore();
  const { contacts } = useAddressBookStore();

  // ← CAMBIO v8: nuevos selectores
  const clearRecentlyConfirmed = useWalletStore((s) => s.clearRecentlyConfirmed);
  const markIncomingSeen = useWalletStore((s) => s.markIncomingSeen);
  const setLastActivitiesViewAt = useWalletStore((s) => s.setLastActivitiesViewAt);

  const trackedTokens = useWalletStore((s) => s.trackedTokens);

  const addressKey = activeAccount?.address?.toLowerCase();

  const [isLoading, setIsLoading] = useState(!cachedTxs[addressKey]?.length);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [nextPage, setNextPage] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [degraded, setDegraded] = useState(false);

  const [showFilterModal, setShowFilterModal] = useState(false);
  const [selectedTx, setSelectedTx] = useState(null);
  const [filters, setFilters] = useState({ type: 'all', status: 'all' });

  const displayTxs = cachedTxs[addressKey] || [];

  // ← CAMBIO v8: mount + unmount (limpiar badges + actualizar timestamp)
  useEffect(() => {
    clearRecentlyConfirmed();      // badge verde (confirmed outgoing)
    markIncomingSeen();            // badge cyan (incoming)
    return () => {
      // Al desmontar: actualizar timestamp de nuevo para no marcar como
      // "incoming no visto" txs que llegaron mientras el usuario estaba aquí
      setLastActivitiesViewAt(Date.now());
    };
  }, [clearRecentlyConfirmed, markIncomingSeen, setLastActivitiesViewAt]);

  const loadInitial = async (isRefresh = false) => {
    if (!addressKey) return;
    if (isRefresh) setIsRefreshing(true);
    else if (!displayTxs.length) setIsLoading(true);
    setErrorMsg(null);

    try {
      const result = await fetchTransactionHistory(addressKey);

      if (result.error) {
        setErrorMsg(result.error);
      } else {
        addTransactions(addressKey, result.data);
        setNextPage(result.nextPage);
      }
      setDegraded(!!result.degraded);
    } catch (e) {
      setErrorMsg('Error inesperado al conectar con el explorador.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    setNextPage(null);
    setErrorMsg(null);
    setDegraded(false);
    loadInitial(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addressKey]);

  const handleLoadMore = async () => {
    if (!nextPage || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const result = await fetchTransactionHistory(addressKey, nextPage);
      if (result.error) {
        setErrorMsg(result.error);
      } else {
        addTransactions(addressKey, result.data);
        setNextPage(result.nextPage);
      }
      if (result.degraded) setDegraded(true);
    } catch (e) {
      setErrorMsg('Error al cargar más transacciones.');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const groupedTransactions = useMemo(() => {
    const filtered = displayTxs.filter((tx) => {
      if (filters.status !== 'all' && tx.status !== filters.status) return false;
      if (filters.type === 'all') return true;

      const isDapp = Boolean(tx.dappName);
      const isP2P = tx.category === 'p2p';
      const isSwap = tx.type === 'swap' || tx.category === 'swap';
      const isBridge = tx.type === 'bridge' || tx.category === 'bridge';
      const isApprove = tx.type === 'approve';
      const isContract =
        (tx.type === 'contract' || tx.type === 'unknown') && !isDapp;

      if (filters.type === 'send') return isP2P && tx.direction === 'out';
      if (filters.type === 'receive') return isP2P && tx.direction === 'in';
      if (filters.type === 'swap') return isSwap;
      if (filters.type === 'bridge') return isBridge;
      if (filters.type === 'approve') return isApprove;
      if (filters.type === 'dapp') return isDapp;
      if (filters.type === 'contract') return isContract;
      return true;
    });

    const groups = {};
    filtered.forEach((tx) => {
      const group = getDateGroup(tx.timestamp);
      if (!groups[group]) groups[group] = [];
      groups[group].push(tx);
    });

    return groups;
  }, [displayTxs, filters]);

  if (!activeAccount) return null;

  const getCustomLogoURI = (tokenAddress) => {
    if (!tokenAddress) return null;
    const lower = tokenAddress.toLowerCase();
    const t = trackedTokens.find((x) => (x.address || '').toLowerCase() === lower);
    return t?.logoURI || null;
  };
 
  return (
    <div className="max-w-md mx-auto min-h-screen bg-gray-950 text-white flex flex-col relative pb-10">
      <header className="p-4 flex items-center justify-between bg-gray-950 z-20 sticky top-0 border-b border-white/5">
        <button
          onClick={() => navigate('/dashboard')}
          className="p-2 bg-gray-900 rounded-lg hover:bg-gray-800 transition-colors"
        >
          <ChevronLeft size={20} />
        </button>
        <h1 className="text-lg font-bold">Actividades</h1>

        <div className="flex items-center space-x-2">
          <button
            onClick={() => loadInitial(true)}
            disabled={isRefreshing}
            className="p-2 bg-gray-900 rounded-lg hover:bg-gray-800 transition-colors disabled:opacity-50"
          >
            <RefreshCw
              size={20}
              className={isRefreshing ? 'animate-spin text-purple-400' : ''}
            />
          </button>
          <button
            onClick={() => setShowFilterModal(true)}
            className="p-2 bg-gray-900 rounded-lg hover:bg-gray-800 transition-colors relative"
          >
            <SlidersHorizontal
              size={20}
              className={
                filters.type !== 'all' || filters.status !== 'all'
                  ? 'text-purple-400'
                  : ''
              }
            />
            {(filters.type !== 'all' || filters.status !== 'all') && (
              <span className="absolute top-1 right-1 w-2 h-2 bg-purple-500 rounded-full"></span>
            )}
          </button>
        </div>
      </header>

      <main className="flex-1 px-4 overflow-y-auto mt-4">
        <ConnectionBanner degraded={degraded} />

        {errorMsg && (
          <div className="bg-red-500/10 border border-red-500/20 text-red-400 p-3 rounded-xl text-xs flex items-center gap-2 mb-4">
            <AlertCircle size={16} className="shrink-0" />
            <div>
              <p className="font-bold">Problema de conexión</p>
              <p>{errorMsg}</p>
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="space-y-4">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-16 bg-gray-900 animate-pulse rounded-2xl"></div>
            ))}
          </div>
        ) : Object.keys(groupedTransactions).length === 0 ? (
          <div className="text-center py-10">
            <p className="text-gray-500 text-sm">No hay transacciones para mostrar.</p>
          </div>
        ) : (
          <div className="space-y-6">
            {Object.entries(groupedTransactions).map(([dateLabel, txs]) => (
              <div key={dateLabel}>
                <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3 ml-1">
                  {dateLabel}
                </h3>
                <div className="space-y-2">
                  {txs.map((tx, index) => {
                    const bubble = getBubble(tx);
                    const title = getTitle(tx);
                    const pill = getPill(tx);
                    const status = getStatus(tx);

                    let other;
                    if (tx.dappName) {
                      other = null;
                    } else {
                      other = tx.isSender
                        ? (tx.counterpartyTo || tx.to)
                        : (tx.counterpartyFrom || tx.from);
                    }
                    const contactLabel = other
                      ? findContactLabel(other, contacts)
                      : null;
                    const counterpartyDisplay = tx.dappName
                      ? tx.dappName
                      : contactLabel
                        ? contactLabel
                        : other
                          ? `${other.slice(0, 6)}...${other.slice(-4)}`
                          : 'Desconocido';

                    const customLogo = getCustomLogoURI(tx.tokenAddress);

                    const isSwap = tx.type === 'swap' && tx.transfers?.length >= 2;
                    const incoming = isSwap
                      ? tx.transfers.find((t) => t.direction === 'in')
                      : null;
                    const outgoing = isSwap
                      ? tx.transfers.find((t) => t.direction === 'out')
                      : null;

                    return (
                      <button
                        key={`${tx.hash}-${index}`}
                        onClick={() => setSelectedTx(tx)}
                        className="w-full bg-gray-900 hover:bg-gray-800 border border-white/5 rounded-2xl p-3 flex items-center justify-between transition-colors text-left"
                      >
                        <div className="flex items-center space-x-3 min-w-0 flex-1">
                          <TxIcon
                            tokenAddress={tx.tokenAddress}
                            symbol={tx.symbol}
                            logoURI={customLogo}
                            bubble={bubble}
                            dappLogoURI={tx.dappLogoURI}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center space-x-2">
                              <p className="font-bold text-sm truncate">{title}</p>
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 max-w-[110px] truncate ${pill.cls}`}
                              >
                                {pill.label}
                              </span>
                            </div>
                            <p className="text-xs text-gray-400 truncate">
                              {tx.isSender ? 'Para: ' : 'De: '}
                              {counterpartyDisplay}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0 ml-2">
                          {isSwap ? (
                            <>
                              {incoming && (
                                <p className="font-bold text-sm text-green-400 whitespace-nowrap">
                                  {getAmountSign(incoming.amount, 'in')}
                                  {incoming.amount} {incoming.symbol}
                                </p>
                              )}
                              {outgoing && (
                                <p className="font-bold text-xs text-white whitespace-nowrap">
                                  {getAmountSign(outgoing.amount, 'out')}
                                  {outgoing.amount} {outgoing.symbol}
                                </p>
                              )}
                            </>
                          ) : tx.type === 'approve' ? (
                            <p className="font-bold text-xs text-yellow-400 whitespace-nowrap">
                              Acceso permitido
                            </p>
                          ) : (
                            <p
                              className={`font-bold text-sm whitespace-nowrap ${
                                tx.direction === 'in'
                                  ? 'text-green-400'
                                  : tx.direction === 'self'
                                    ? 'text-purple-400'
                                    : 'text-white'
                              }`}
                            >
                              {getAmountSign(tx.amount, tx.direction)}
                              {tx.amount} {tx.symbol}
                            </p>
                          )}
                          <p className={`text-xs ${status.cls}`}>{status.label}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {nextPage && (
              <div className="pt-4 pb-8 flex justify-center">
                <button
                  onClick={handleLoadMore}
                  disabled={isLoadingMore}
                  className="bg-gray-900 hover:bg-gray-800 text-purple-400 border border-purple-500/20 px-6 py-3 rounded-xl font-bold text-sm transition-colors flex items-center space-x-2 disabled:opacity-50"
                >
                  {isLoadingMore ? <RefreshCw size={16} className="animate-spin" /> : null}
                  <span>{isLoadingMore ? 'Cargando...' : 'Cargar más'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      <FilterModal
        isOpen={showFilterModal}
        onClose={() => setShowFilterModal(false)}
        currentFilters={filters}
        onApply={(newFilters) => setFilters(newFilters)}
      />

      <TransactionDetailModal
        isOpen={!!selectedTx}
        onClose={() => setSelectedTx(null)}
        tx={selectedTx}
      />
    </div>
  );
} 
