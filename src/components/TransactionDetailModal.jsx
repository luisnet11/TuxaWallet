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
import { useAddressBookStore } from '../store/useAddressBookStore.js';
import TokenIcon from './TokenIcon.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — Modal de Detalles de Transacción (v5 — signo `<` + counterparty)
 * ============================================================================
 *  Archivo:   src/components/TransactionDetailModal.jsx
 *  Propósito: Mostrar la tx normalizada con jerarquía clara:
 *
 *    1) CABECERA      → estado + monto principal del token movido (NO gas)
 *    2) RESUMEN       → tipo semántico + token + contrato + monto + De/Para
 *    3) COSTO DE RED  → gasUsed * gasPrice explícito
 *    4) DATOS TÉCNICOS→ bloque, confirmaciones, gas, nonce, hash (con copy)
 *    + BOTÓN inferior "Ver en el Explorador"
 *
 *  CAMBIOS v5 (pulido UX):
 *    - Signo del monto: usa helper `getAmountSign` (sin signo si es "0" o
 *      si empieza con "<"). Evita "-0 ETH" y "-<0.00000001 NEAR".
 *    - De/Para usan `counterpartyFrom`/`counterpartyTo` (fallback a
 *      tx.from/tx.to si es tx vieja en caché sin los campos nuevos).
 *      Esto arregla el bug semántico: en ERC-20 el destinatario real está
 *      en transfers[0].to, no en tx.to (que es el contrato del token).
 *
 *  CAMBIOS v4: sin signo cuando amount === "0".
 *  CAMBIOS v3: tipo semántico, fila Contrato, lookup libreta en De/Para.
 *
 *  CONFIRMACIONES:
 *    - getBlockNumber() al abrir el modal (caché global 30s).
 *
 *  SEGURIDAD:
 *    - Copy buttons usan navigator.clipboard.writeText con feedback visual.
 * ============================================================================
 */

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

/**
 * ← NUEVO: devuelve el signo correcto para el monto.
 *   - Sin signo si es "0" o si empieza con "<" (evita "-0" y "-<0.0000...").
 *   - "-" out / "+" in / "±" self.
 */
function getAmountSign(amount, direction) {
  if (!amount) return '';
  if (amount === '0') return '';
  if (amount.startsWith('<')) return '';
  if (direction === 'out') return '-';
  if (direction === 'in') return '+';
  if (direction === 'self') return '±';
  return '';
}

function getTypeLabel(tx) {
  switch (tx.type) {
    case 'token_send':    return 'Enviar Token (ERC-20)';
    case 'token_receive': return 'Recibir Token (ERC-20)';
    case 'send':          return 'Enviar (Nativo)';
    case 'receive':       return 'Recibir (Nativo)';
    case 'swap':          return 'Swap';
    case 'bridge':        return 'Bridge';
    case 'approve':       return 'Approve';
    case 'contract':      return 'Interacción con contrato';
    case 'nft':           return 'Transferencia NFT';
    case 'unknown':       return 'Interacción';
    default:              return 'Interacción';
  }
}

function findContactLabel(address, contacts) {
  if (!address || !Array.isArray(contacts)) return null;
  const lower = address.toLowerCase();
  const c = contacts.find((x) => (x.address || '').toLowerCase() === lower);
  return c?.label || null;
}

export default function TransactionDetailModal({ isOpen, onClose, tx }) {
  const [copied, setCopied] = useState(null);
  const [currentBlock, setCurrentBlock] = useState(null);

  const { contacts } = useAddressBookStore();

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

  const isSwap =
    tx.type === 'swap' && Array.isArray(tx.transfers) && tx.transfers.length >= 2;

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
      {copied === id ? (
        <Check size={14} className="text-green-400" />
      ) : (
        <Copy size={14} />
      )}
    </button>
  );

  const tokenSymbol = tx.symbol || 'ETH';
  const tokenAddress = tx.tokenAddress || null;

  // ← CAMBIO v5: usar counterparty real (fallback a tx.from/tx.to para caché vieja)
  const displayFrom = tx.counterpartyFrom || tx.from;
  const displayTo = tx.counterpartyTo || tx.to;

  const fromIsUser = tx.isSender;
  const toIsUser = !tx.isSender;
  const fromContact = findContactLabel(displayFrom, contacts);
  const toContact = findContactLabel(displayTo, contacts);
  const showFromCopy = !fromIsUser && !!displayFrom;
  const showToCopy = !toIsUser && !!displayTo;

  const amountRaw = tx.amount ?? '0';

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

        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-bold">Detalles</h2>
          <button
            onClick={onClose}
            className="p-2 bg-gray-800 rounded-full text-gray-400 hover:text-white transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* BLOQUE 1 — CABECERA */}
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
                    {/* ← FIX: signo condicional (evita "+<0.0000...") */}
                    {getAmountSign(t.amount, 'in')}
                    {t.amount} {t.symbol}
                  </p>
                ))}
              {tx.transfers
                .filter((t) => t.direction === 'out')
                .slice(0, 1)
                .map((t, i) => (
                  <p key={`out-${i}`} className="text-lg font-bold text-white">
                    {getAmountSign(t.amount, 'out')}
                    {t.amount} {t.symbol}
                  </p>
                ))}
            </div>
          ) : tx.type === 'approve' ? (
            <p className="text-2xl font-bold text-yellow-400">Acceso permitido</p>
          ) : (
            /* ← FIX v5: helper getAmountSign (sin signo si "0" o "<") */
            <p className="text-3xl font-bold">
              {getAmountSign(amountRaw, tx.direction)}
              {amountRaw} {tokenSymbol}
            </p>
          )}

          <p className={`text-sm font-bold mt-1 ${statusColor}`}>{statusLabel}</p>
        </div>

        {/* BLOQUE 2 — RESUMEN */}
        <div className="bg-gray-950 rounded-2xl p-4 border border-white/5 space-y-3 mb-4 text-sm">
          <p className="text-gray-400 font-bold uppercase tracking-wider text-xs">
            Resumen
          </p>

          <div className="flex justify-between items-center">
            <span className="text-gray-500">Tipo</span>
            <span className="font-bold text-gray-200">{getTypeLabel(tx)}</span>
          </div>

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

          {!isSwap && tx.type !== 'approve' && (
            <div className="flex justify-between items-center">
              <span className="text-gray-500">Monto</span>
              <span className="font-mono text-gray-200">
                {amountRaw} {tokenSymbol}
              </span>
            </div>
          )}

          {tokenAddress && (
            <div className="flex justify-between items-center">
              <span className="text-gray-500">Contrato</span>
              <div className="flex items-center space-x-1">
                <span className="font-mono text-gray-300 text-xs">
                  {truncate(tokenAddress)}
                </span>
                <CopyBtn text={tokenAddress} id="contract" />
              </div>
            </div>
          )}

          {/* ← CAMBIO v5: usar displayFrom (counterpartyFrom || tx.from) */}
          <div className="flex justify-between items-start">
            <span className="text-gray-500 mt-0.5">De</span>
            <div className="flex items-start space-x-1 text-right">
              <div>
                <p className="font-medium text-gray-200">
                  {fromIsUser ? 'Tú' : fromContact || truncate(displayFrom)}
                </p>
                {!fromIsUser && fromContact && displayFrom && (
                  <p className="text-[10px] font-mono text-gray-500 mt-0.5">
                    {truncate(displayFrom)}
                  </p>
                )}
              </div>
              {showFromCopy && <CopyBtn text={displayFrom} id="from" />}
            </div>
          </div>

          {/* ← CAMBIO v5: usar displayTo (counterpartyTo || tx.to) */}
          <div className="flex justify-between items-start">
            <span className="text-gray-500 mt-0.5">Para</span>
            <div className="flex items-start space-x-1 text-right">
              <div>
                <p className="font-medium text-gray-200">
                  {toIsUser ? 'Tú' : toContact || truncate(displayTo)}
                </p>
                {!toIsUser && toContact && displayTo && (
                  <p className="text-[10px] font-mono text-gray-500 mt-0.5">
                    {truncate(displayTo)}
                  </p>
                )}
              </div>
              {showToCopy && <CopyBtn text={displayTo} id="to" />}
            </div>
          </div>
        </div>

        {/* BLOQUE 3 — COSTO DE RED */}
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

        {/* BLOQUE 4 — DATOS TÉCNICOS */}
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
              <span className="font-mono text-gray-300">
                {truncate(tx.hash)}
              </span>
              <CopyBtn text={tx.hash} id="hash" />
            </div>
          </div>
        </div>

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
