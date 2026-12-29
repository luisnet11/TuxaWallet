import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Copy,
  Check,
} from 'lucide-react';
import AccountAvatar from './AccountAvatar.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — ApprovalTransactionBody (v2 — FIX C1)
 * ============================================================================
 *  CAMBIOS v2:
 *    - FIX C1 CRÍTICO: Ahora SIEMPRE muestra el valor en ETH cuando > 0,
 *      independientemente del método. Antes solo se mostraba si
 *      `method === 'native_transfer' || 'empty_call'`. Ocultaba ETH adjunto
 *      en tx con calldata (deposit, approve con value, unknown, etc.).
 *    - Los detalles del token (Token, Límite/Monto) solo se muestran si
 *      NO es native (evita duplicación).
 * ============================================================================
 */

function fmtAmountFromBigInt(amount, decimals) {
  try {
    const val = typeof amount === 'bigint' ? amount : BigInt(amount);
    if (val === 0n) return '0';
    const divisor = 10n ** BigInt(decimals);
    const whole = val / divisor;
    const rem = val % divisor;
    const fracStr = rem.toString().padStart(decimals, '0').slice(0, 6).replace(/0+$/, '');
    if (whole === 0n && fracStr === '') return '<0.000001';
    return fracStr === '' ? whole.toString() : `${whole}.${fracStr}`;
  } catch {
    return '?';
  }
}

function truncate(addr) {
  if (!addr) return '—';
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export default function ApprovalTransactionBody({ pending }) {
  const {
    account,
    to,
    value,
    valueEth,
    decoded,
    tokenInfo,
    gasCheck,
    risks = [],
  } = pending;

  const [showDetails, setShowDetails] = useState(false);
  const [copied, setCopied] = useState(null);

  const handleCopy = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied((k) => (k === key ? null : k)), 1500);
  };

  // ← FIX C1: hasValue check (safe BigInt comparison)
  let hasValue = false;
  try {
    hasValue = value && value !== '0' && BigInt(value) > 0n;
  } catch {
    hasValue = false;
  }

  // Extraer amount/symbol/decimals según método
  let displayAmount = null;
  const isUnlimited = decoded?.isUnlimited || false;

  if (
    decoded?.method === 'approve' ||
    decoded?.method === 'transfer' ||
    decoded?.method === 'increaseAllowance' ||
    decoded?.method === 'decreaseAllowance'
  ) {
    displayAmount = decoded.args?.[1];
  } else if (
    decoded?.method === 'transferFrom' ||
    decoded?.method === 'permit'
  ) {
    displayAmount = decoded.args?.[2];
  } else if (decoded?.method === 'withdraw') {
    displayAmount = decoded.args?.[0];
  }

  const formattedAmount =
    displayAmount !== null && displayAmount !== undefined
      ? isUnlimited
        ? 'Ilimitado (maxUint256)'
        : fmtAmountFromBigInt(displayAmount, tokenInfo?.decimals ?? 18)
      : null;

  const isNative =
    decoded?.method === 'native_transfer' || decoded?.method === 'empty_call';

  const spender =
    decoded?.method === 'approve' ||
    decoded?.method === 'increaseAllowance' ||
    decoded?.method === 'decreaseAllowance'
      ? decoded.args?.[0]
      : null;

  const operator =
    decoded?.method === 'setApprovalForAll' ? decoded.args?.[0] : null;
  const nftApproved =
    decoded?.method === 'setApprovalForAll' ? decoded.args?.[1] : null;
  const transferTo =
    decoded?.method === 'transfer' ? decoded.args?.[0] : null;
  const transferFromFrom =
    decoded?.method === 'transferFrom' ? decoded.args?.[0] : null;
  const transferFromTo =
    decoded?.method === 'transferFrom' ? decoded.args?.[1] : null;

  const addrRow = (label, addr, copyKey) => (
    <div className="flex justify-between items-start">
      <span className="text-gray-500">{label}</span>
      <div className="flex items-center space-x-1">
        <span className="font-mono text-gray-300 text-[10px]">{truncate(addr)}</span>
        <button
          onClick={() => handleCopy(addr, copyKey)}
          className="p-1 text-gray-500 hover:text-purple-400"
        >
          {copied === copyKey ? (
            <Check size={10} className="text-green-400" />
          ) : (
            <Copy size={10} />
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Cuenta */}
      <div className="bg-gray-950 rounded-xl p-3 border border-white/5 flex items-center space-x-3">
        <AccountAvatar address={account.address} size={32} />
        <div className="flex-1 min-w-0">
          <p className="text-xs text-gray-500">Cuenta activa</p>
          <p className="text-sm font-medium text-white truncate">{account.name}</p>
          <p className="text-[10px] text-gray-400 font-mono truncate">
            {account.address.slice(0, 6)}...{account.address.slice(-4)}
          </p>
        </div>
      </div>

      {/* CRITICAL: unlimited approval */}
      {isUnlimited && (
        <div className="bg-red-500/15 border-2 border-red-500/40 p-3 rounded-xl">
          <div className="flex items-start space-x-2">
            <ShieldAlert size={18} className="text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-bold text-red-300 mb-1">
                ¡Aprobación ILIMITADA detectada!
              </p>
              <p className="text-[11px] text-red-200 leading-relaxed">
                Esta dApp podrá gastar todo tu saldo de{' '}
                {tokenInfo?.symbol || 'este token'} sin pedir nueva autorización.
                Se recomienda cancelar y volver a la DApp para especificar un
                monto exacto.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* CRITICAL: opaque calldata */}
      {decoded?.isOpaque && (
        <div className="bg-red-500/15 border-2 border-red-500/40 p-3 rounded-xl">
          <div className="flex items-start space-x-2">
            <ShieldAlert size={18} className="text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-bold text-red-300 mb-1">
                Calldata opaco (Alto riesgo)
              </p>
              <p className="text-[11px] text-red-200 leading-relaxed">
                No se pudo decodificar esta transacción. Solo continúa si confías
                plenamente en la DApp.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Resumen */}
      <div className="bg-gray-950 rounded-xl p-3 border border-white/5 space-y-2 text-xs">
        <div className="flex justify-between items-start">
          <span className="text-gray-500">Acción</span>
          <span className="text-right font-bold text-white">
            {decoded?.label || 'Interacción'}
          </span>
        </div>

        {/* ← FIX C1: SIEMPRE mostrar valor en ETH cuando > 0 */}
        {hasValue && (
          <div className="flex justify-between items-start">
            <span className="text-gray-500">{isNative ? 'Monto' : 'Envías'}</span>
            <span className="text-right font-mono text-white">
              {valueEth || '?'} ETH
            </span>
          </div>
        )}

        {/* ← Detalles de token: solo cuando NO es native */}
        {!isNative && (
          <>
            <div className="flex justify-between items-start">
              <span className="text-gray-500">Token</span>
              <span className="text-right text-white font-mono">
                {tokenInfo?.symbol || '???'} ({tokenInfo?.name || 'Unknown'})
                {!tokenInfo?.verified && (
                  <span className="block text-[10px] text-yellow-400 mt-0.5">
                    ⚠ No verificado
                  </span>
                )}
              </span>
            </div>
            {formattedAmount && (
              <div className="flex justify-between items-start">
                <span className="text-gray-500">
                  {decoded?.method === 'approve' ||
                  decoded?.method === 'increaseAllowance'
                    ? 'Límite de gasto'
                    : 'Monto'}
                </span>
                <span
                  className={`text-right font-bold ${
                    isUnlimited ? 'text-red-400' : 'text-white'
                  }`}
                >
                  {formattedAmount}
                </span>
              </div>
            )}
          </>
        )}

        {spender && addrRow('Spender', spender, 'spender')}
        {operator && addrRow('Operator', operator, 'operator')}
        {nftApproved !== null && (
          <div className="flex justify-between items-center">
            <span className="text-gray-500">Aprobado</span>
            <span
              className={
                nftApproved
                  ? 'text-red-400 font-bold'
                  : 'text-green-400 font-bold'
              }
            >
              {nftApproved ? 'Sí (todos tus NFTs)' : 'No'}
            </span>
          </div>
        )}
        {transferTo && addrRow('Para', transferTo, 'transferTo')}
        {transferFromFrom && addrRow('De', transferFromFrom, 'transferFromFrom')}
        {transferFromTo && addrRow('Para', transferFromTo, 'transferFromTo')}
        {addrRow('Contrato destino', to, 'to')}
      </div>

      {/* Gas */}
      <div className="bg-gray-950 rounded-xl p-3 border border-white/5 space-y-2 text-xs">
        <div className="flex justify-between items-center">
          <span className="text-gray-500">Costo de red estimado</span>
          <span className="text-right font-medium text-gray-200">
            {gasCheck?.isSubsidized ? 'Gratis (Subsidiado)' : 'Estimado al enviar'}
          </span>
        </div>
        <div className="flex items-center space-x-1.5 text-[11px]">
          {gasCheck?.ok ? (
            <>
              <CheckCircle2 size={12} className="text-green-400 shrink-0" />
              <span className="text-green-400">Saldo suficiente (Gas OK)</span>
            </>
          ) : (
            <>
              <XCircle size={12} className="text-red-400 shrink-0" />
              <span className="text-red-400">Saldo insuficiente para gas</span>
            </>
          )}
        </div>
      </div>

      {/* Warnings */}
      {risks.length > 0 && (
        <div className="bg-yellow-500/10 border border-yellow-500/20 p-3 rounded-xl space-y-1">
          {risks.map((risk, i) => (
            <div
              key={i}
              className="flex items-start space-x-2 text-xs text-yellow-200"
            >
              <AlertTriangle size={12} className="shrink-0 mt-0.5" />
              <span>{risk}</span>
            </div>
          ))}
        </div>
      )}

      {/* Detalles técnicos colapsable */}
      <button
        onClick={() => setShowDetails(!showDetails)}
        className="w-full flex items-center justify-between p-3 bg-gray-950 rounded-xl border border-white/5 text-xs text-gray-400 hover:bg-gray-900 transition-colors"
      >
        <span>Detalles técnicos (Calldata)</span>
        {showDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>

      {showDetails && (
        <div className="bg-gray-950 rounded-xl p-3 border border-white/5 text-[10px] font-mono text-gray-300 space-y-2">
          <div>
            <p className="text-gray-500 mb-1">Selector</p>
            <p>{decoded?.selector || '—'}</p>
          </div>
          <div>
            <p className="text-gray-500 mb-1">Método</p>
            <p>{decoded?.method || '—'}</p>
          </div>
          {decoded?.args && (
            <div>
              <p className="text-gray-500 mb-1">Args (JSON)</p>
              <pre className="whitespace-pre-wrap break-all max-h-32 overflow-y-auto">
                {JSON.stringify(
                  decoded.args.map((a) =>
                    typeof a === 'bigint' ? a.toString() : a
                  ),
                  null,
                  2
                )}
              </pre>
            </div>
          )}
        </div>
      )}
    </>
  );
}
