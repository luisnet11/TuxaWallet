import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import AccountAvatar from './AccountAvatar.jsx';

/**
 * Body del modal de aprobación para `kind: 'sign'`.
 * - personal_sign → muestra mensaje (o binario)
 * - eth_signTypedData_v4 → tabs Legible / RAW
 */
export default function ApprovalSignBody({ pending }) {
  const { account, messageType, readable, raw, risks = [] } = pending;
  const [tab, setTab] = useState('legible');

  const isTypedData = messageType === 'eth_signTypedData_v4';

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

      {/* Tabs solo para EIP-712 */}
      {isTypedData && (
        <div className="flex bg-gray-950 rounded-xl border border-white/5 p-1">
          <button
            onClick={() => setTab('legible')}
            className={`flex-1 py-2 rounded-lg text-xs font-bold transition-colors ${
              tab === 'legible' ? 'bg-purple-600/20 text-purple-400' : 'text-gray-500'
            }`}
          >
            Legible
          </button>
          <button
            onClick={() => setTab('raw')}
            className={`flex-1 py-2 rounded-lg text-xs font-bold transition-colors ${
              tab === 'raw' ? 'bg-purple-600/20 text-purple-400' : 'text-gray-500'
            }`}
          >
            RAW
          </button>
        </div>
      )}

      {/* Tab Legible — EIP-712 */}
      {tab === 'legible' && isTypedData && (
        <div className="bg-gray-950 rounded-xl p-3 border border-white/5 space-y-2 text-xs">
          <div className="flex justify-between items-start">
            <span className="text-gray-500">Acción</span>
            <span className="text-right font-medium text-white">{readable.action}</span>
          </div>
          {readable.message && (
            <div className="flex justify-between items-start">
              <span className="text-gray-500">Mensaje</span>
              <span className="text-right text-gray-300 break-words max-w-[60%]">
                {readable.message}
              </span>
            </div>
          )}
          {readable.nonce && (
            <div className="flex justify-between items-center">
              <span className="text-gray-500">Nonce</span>
              <span className="font-mono text-gray-300">{readable.nonce}</span>
            </div>
          )}
          {readable.deadline && (
            <div className="flex justify-between items-start">
              <span className="text-gray-500">Expira</span>
              <span className="text-right text-gray-300">
                {new Date(readable.deadline.iso).toLocaleString('es-ES', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                {readable.deadline.expired && (
                  <span className="block text-red-400">Expirado</span>
                )}
              </span>
            </div>
          )}
          {readable.permitValue && (
            <div className="flex justify-between items-start">
              <span className="text-gray-500">Valor Permit</span>
              <span
                className={`text-right font-mono break-all ${
                  readable.isUnlimited ? 'text-red-400 font-bold' : 'text-gray-300'
                }`}
              >
                {readable.isUnlimited
                  ? 'Ilimitado (maxUint256)'
                  : readable.permitValue}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Tab Legible — personal_sign */}
      {tab === 'legible' && !isTypedData && (
        <div className="bg-gray-950 rounded-xl p-3 border border-white/5">
          <p className="text-xs text-gray-500 mb-2">Mensaje</p>
          {readable.message ? (
            <p className="text-xs text-gray-200 whitespace-pre-wrap break-words">
              {readable.message}
            </p>
          ) : (
            <p className="text-xs text-gray-500 italic">
              (Mensaje binario — no es texto legible)
            </p>
          )}
        </div>
      )}

      {/* Tab RAW */}
      {tab === 'raw' && (
        <div className="bg-gray-950 rounded-xl p-3 border border-white/5">
          <p className="text-xs text-gray-500 mb-2">RAW</p>
          <pre className="text-[10px] text-gray-300 font-mono whitespace-pre-wrap break-all max-h-40 overflow-y-auto">
            {JSON.stringify(raw, null, 2)}
          </pre>
        </div>
      )}

      {/* Warnings */}
      {risks.length > 0 && (
        <div className="bg-yellow-500/10 border border-yellow-500/20 p-3 rounded-xl space-y-1">
          {risks.map((risk, i) => (
            <div key={i} className="flex items-start space-x-2 text-xs text-yellow-200">
              <AlertTriangle size={12} className="shrink-0 mt-0.5" />
              <span>{risk}</span>
            </div>
          ))}
        </div>
      )}

      {/* Info footer */}
      <div className="bg-gray-950/50 border border-white/5 rounded-xl p-2.5 text-[11px] text-gray-500 text-center">
        Esta acción no cuesta gas ni mueve fondos.
      </div>
    </>
  );
}
