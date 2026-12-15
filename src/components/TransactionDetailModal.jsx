import { useEffect, useState } from 'react';
import {
  X,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Clock,
  Copy,
  Check,
} from 'lucide-react';
import { formatEther } from 'viem';
import { TUXACHAIN_EXPLORER_URL } from '../services/tuxachain.config.js';
import { getTuxaPublicClient } from '../services/viemClient.js';
import TokenIcon from './TokenIcon.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — Modal de Detalles de Transacción (v2 — 4 bloques)
 * ============================================================================
 *  Archivo:   src/components/TransactionDetailModal.jsx
 *  Propósito: Mostrar la tx normalizada con jerarquía clara:
 *
 *    1) CABECERA      → estado + monto principal del token movido (NO gas)
 *    2) RESUMEN       → tipo + token + monto exacto + from/to (con copy)
 *    3) COSTO DE RED  → gasUsed * gasPrice explícito (separado del monto)
 *    4) DATOS TÉCNICOS→ bloque, confirmaciones, gas, nonce, hash (con copy)
 *    + BOTÓN inferior "Ver en el Explorador"
 *
 *  CONFIRMACIONES:
 *    - Al abrir el modal llamamos getBlockNumber() una vez (cache 30s global)
 *      para calcular `confirmaciones = currentBlock - tx.blockNumber`.
 *    - Si tx.blockNumber es null o no hay red, mostramos "—".
 *
 *  SEGURIDAD:
 *    - Copy buttons usan navigator.clipboard.writeText con feedback visual.
 *    - Todo texto en español.
 * ============================================================================
 */

// Cache global de número de bloque (30s). Evita N llamadas al abrir varios modales.
const blockNumCache = { value: null, ts: 0 };
const BLOCK_CACHE_TTL = 30_000;

async function getCachedBlockNumber() {
  const now = Date.now();
  if (blockNumCache.value !== null && now - blockNumCache.ts < BLOCK_CACHE_TTL) {
    return blockNumCache.value;
  }
  try {
    const client = getTuxaPublicClient();
    const num = await client.getBlockNumber();
    blockNumCache.value = Number(num);
    blockNumCache.ts = now;
    return blockNumCache.value;
  } catch {
    return null;
  }
}

const truncate = (addr) =>
  addr ? `${addr.slice(0, 6)}...${addr.slice(-4)}` : 'Desconocido';

const gweiFromWei = (weiStr) => {
  try {
    const n = Number(weiStr) / 1e9;
    if (!Number.isFinite(n)) return '0';
    if (n === 0) return '0';
    if (n < 0.01) return n.toExponential(2);
    return n.toFixed(2);
  } catch {
    return '0';
  }
};

export default function TransactionDetailModal({ isOpen, onClose, tx }) {
  const [copied, setCopied] = useState(null);
  const [currentBlock, setCurrentBlock] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    let mounted = true;
    getCachedBlockNumber().then((bn) => {
      if (mounted) setCurrentBlock(bn);
    });
    return () => {
      mounted = false;
    };
  }, [isOpen]);

  if (!isOpen || !tx) return null;

  const isSuccess = tx.status === 'ok';
  // Confirmaciones reales: si tenemos currentBlock y blockNumber
  const realConfirmations =
    tx.blockNumber !== null && currentBlock !== null
      ? Math.max(0, currentBlock - Number(tx.blockNumber))
      : tx.confirmations !== null && tx.confirmations !== undefined
        ? tx.confirmations
        : null;
  const isPending =
    tx.status === 'ok' && realConfirmations !== null && realConfirmations <= 0;

  const statusLabel = !isSuccess
    ? 'Fallida'
    : isPending
      ? 'Pendiente'
      : 'Confirmada';

  const statusColor = !isSuccess
    ? 'text-red-400'
    : isPending
      ? 'text-yellow-400'
      : 'text-green-400';

  const StatusIcon = !isSuccess ? XCircle : isPending ? Clock : CheckCircle2;

  // Monto principal (token movido, NUNCA gas)
  // Para swap: mostramos 2 líneas
  const isSwap = tx.type === 'swap' && Array.isArray(tx.transfers) && tx.transfers.length >= 2;

  // Costo de red
  const gasUsed = BigInt(tx.gasUsed || '0');
  const gasPrice = BigInt(tx.gasPrice || '0');
  const totalGasWei = gasUsed * gasPrice;
  let totalGasEth = '0';
  try {
    totalGasEth = formatEther(totalGasWei);
  } catch {
    totalGasEth = '0';
  }
  const gasPriceZero = gasPrice === 0n;
  const totalGasDisplay = gasPriceZero
    ? '0 (red subsidiada)'
    : Number(totalGasEth) < 0.000001
      ? '<0.000001 ETH'
      : `${Number(totalGasEth).toFixed(6)} ETH`;

  const copy = (text, key) => {
    if (!text) return;
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(key);
        setTimeout(() => setCopied((k) => (k === key ? null : k)), 1500);
      })
      .catch(() => {});
  };

  const CopyBtn = ({ text, id }) => (
    <button
      type="button"
      onClick={() => copy(text, id)}
      className="p-1 text-gray-500 hover:text-purple-400 transition-colors"
      aria-label="Copiar"
    >
      {copied === id ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
    </button>
  );

  // Determinar logo/symbol para el bloque Resumen
  const tokenSymbol = tx.symbol || 'ETH';
  const tokenAddress = tx.tokenAddress || null;
  const tokenDecimals = tx.decimals ?? 18;

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm flex flex-col justify-end md:justify-center items-center z-[80]"
      onClick={onClose}
    >
      <div
        className="bg-gray-900 w-full max-w-md mx-auto rounded-t-3xl md:rounded-3xl p-6 shadow-2xl border-t md:border border-white/10 relative max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-12 h-1.5 bg-gray-700 rounded-full mx-auto mb-6 md:hidden"></div>

        {/* HEADER */}
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-bold">Detalles</h2>
          <button
            onClick={onClose}
            className="p-2 bg-gray-800 rounded-full text-gray-400 hover:text-white transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* ─────────────────────────────────────────────────────────── */}
        {/* BLOQUE 1 — CABECERA: estado + monto principal (NO gas)    */}
        {/* ─────────────────────────────────────────────────────────── */}
        <div className="text-center mb-6">
          <div className="flex justify-center mb-3">
            <StatusIcon size={44} className={statusColor} />
          </div>

          {isSwap ? (
            <div className="space-y-1">
              {tx.transfers
                .filter((t) => t.direction === 'in')
                .slice(0, 1)
                .map((t, i) => (
                  <p key={`in-${i}`} className="text-2xl font-bold text-green-400">
                    +{t.amount} {t.symbol}
                  </p>
                ))}
              {tx.transfers
                .filter((t) => t.direction === 'out')
                .slice(0, 1)
                .map((t, i) => (
                  <p key={`out-${i}`} className="text-lg font-bold text-white">
                    -{t.amount} {t.symbol}
                  </p>
                ))}
            </div>
          ) : tx.type === 'approve' ? (
            <p className="text-2xl font-bold text-yellow-400">Acceso permitido</p>
          ) : (
            <p className="text-3xl font-bold">
              {tx.direction === 'out' ? '-' : tx.direction === 'in' ? '+' : '±'}
              {tx.amount} {tokenSymbol}
            </p>
          )}

          <p className={`text-sm font-bold mt-1 ${statusColor}`}>{statusLabel}</p>
        </div>

        {/* ─────────────────────────────────────────────────────────── */}
        {/* BLOQUE 2 — RESUMEN                                        */}
        {/* ─────────────────────────────────────────────────────────── */}
        <div className="bg-gray-950 rounded-2xl p-4 border border-white/5 space-y-3 mb-4 text-sm">
          <p className="text-gray-400 font-bold uppercase tracking-wider text-xs">
            Resumen
          </p>

          {/* Tipo */}
          <div className="flex justify-between items-center">
            <span className="text-gray-500">Tipo</span>
            <span className="font-bold text-gray-200 capitalize">
              {tx.method || tx.type}
            </span>
          </div>

          {/* Token (logo + name + symbol) */}
          {tokenAddress !== null || tokenSymbol === 'ETH' ? (
            <div className="flex justify-between items-center">
              <span className="text-gray-500">Token</span>
              <div className="flex items-center space-x-2">
                <TokenIcon
                  address={tokenAddress}
                  symbol={tokenSymbol}
                  logoURI={null}
                  size={20}
                />
                <span className="font-mono text-gray-200">{tokenSymbol}</span>
              </div>
            </div>
          ) : null}

          {/* Monto exacto (redondeado) */}
          {!isSwap && tx.type !== 'approve' && (
            <div className="flex justify-between items-center">
              <span className="text-gray-500">Monto</span>
              <span className="font-mono text-gray-200">
                {tx.amount} {tokenSymbol}
              </span>
            </div>
          )}

          {/* De */}
          <div className="flex justify-between items-center">
            <span className="text-gray-500">De</span>
            <div className="flex items-center space-x-1">
              <span className="font-mono text-gray-300">
                {tx.isSender ? 'Tú' : truncate(tx.from)}
              </span>
              {!tx.isSender && tx.from && <CopyBtn text={tx.from} id="from" />}
            </div>
          </div>

          {/* Para */}
          <div className="flex justify-between items-center">
            <span className="text-gray-500">Para</span>
            <div className="flex items-center space-x-1">
              <span className="font-mono text-gray-300">
                {tx.isSender ? truncate(tx.to) : 'Tú'}
              </span>
              {tx.isSender && tx.to && <CopyBtn text={tx.to} id="to" />}
            </div>
          </div>
        </div>

        {/* ─────────────────────────────────────────────────────────── */}
        {/* BLOQUE 3 — COSTO DE RED (separado visualmente del monto)  */}
        {/* ─────────────────────────────────────────────────────────── */}
        <div className="bg-gray-950 rounded-2xl p-4 border border-white/5 space-y-3 mb-4 text-sm">
          <p className="text-gray-400 font-bold uppercase tracking-wider text-xs">
            Costo de Red
          </p>
          <div className="flex justify-between items-center">
            <span className="text-gray-500">Gas pagado</span>
            <span className="font-mono text-gray-200">{totalGasDisplay}</span>
          </div>
          <div className="flex justify-between items-center text-xs">
            <span className="text-gray-500">
              {gasUsed.toString()} × {gweiFromWei(tx.gasPrice)} gwei
            </span>
            {gasPriceZero && (
              <span className="text-xs text-purple-400">Subsidiado</span>
            )}
          </div>
        </div>

        {/* ─────────────────────────────────────────────────────────── */}
        {/* BLOQUE 4 — DATOS TÉCNICOS                                 */}
        {/* ─────────────────────────────────────────────────────────── */}
        <div className="bg-gray-950 rounded-2xl p-4 border border-white/5 space-y-2.5 mb-6 text-xs">
          <p className="text-gray-400 font-bold uppercase tracking-wider">
            Datos Técnicos
          </p>
          <div className="flex justify-between">
            <span className="text-gray-500">Bloque</span>
            <span className="font-mono text-gray-300">
              {tx.blockNumber ?? '—'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Confirmaciones</span>
            <span className="font-mono text-gray-300">
              {realConfirmations === null ? '—' : realConfirmations}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Gas Usado</span>
            <span className="font-mono text-gray-300">
              {gasUsed.toString()}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Precio de Gas</span>
            <span className="font-mono text-gray-300">
              {gweiFromWei(tx.gasPrice)} gwei
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Nonce</span>
            <span className="font-mono text-gray-300">
              {tx.nonce ?? '—'}
            </span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-gray-500">Hash</span>
            <div className="flex items-center space-x-1">
              <span className="font-mono text-gray-300">{truncate(tx.hash)}</span>
              <CopyBtn text={tx.hash} id="hash" />
            </div>
          </div>
        </div>

        {/* BOTÓN AL EXPLORADOR */}
        <a
          href={`${TUXACHAIN_EXPLORER_URL}/tx/${tx.hash}`}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-4 rounded-xl transition-colors flex items-center justify-center space-x-2 shadow-[0_0_20px_rgba(147,51,234,0.3)]"
        >
          <span>Ver en el Explorador</span>
          <ExternalLink size={18} />
        </a>
      </div>
    </div>
  );
    }
