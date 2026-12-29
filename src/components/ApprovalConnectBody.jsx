import { Check, X as XIcon } from 'lucide-react';
import AccountAvatar from './AccountAvatar.jsx';

/**
 * Body del modal de aprobación para `kind: 'connect'`.
 * Muestra: cuenta activa + permisos CAN + permisos CANNOT.
 */
export default function ApprovalConnectBody({ pending }) {
  const { account, permissions } = pending;

  return (
    <>
      {/* Cuenta activa */}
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

      {/* Permisos CAN */}
      <div className="bg-gray-950 rounded-xl p-3 border border-white/5">
        <p className="text-xs font-bold text-gray-300 mb-2">Esta dApp podrá:</p>
        <ul className="space-y-1.5">
          {permissions.can.map((perm, i) => (
            <li key={i} className="flex items-start space-x-2 text-xs text-gray-300">
              <Check size={14} className="text-green-400 shrink-0 mt-0.5" />
              <span>{perm}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Permisos CANNOT */}
      <div className="bg-gray-950 rounded-xl p-3 border border-white/5">
        <p className="text-xs font-bold text-gray-300 mb-2">Esta dApp NO podrá:</p>
        <ul className="space-y-1.5">
          {permissions.cannot.map((perm, i) => (
            <li key={i} className="flex items-start space-x-2 text-xs text-gray-300">
              <XIcon size={14} className="text-yellow-400 shrink-0 mt-0.5" />
              <span>{perm}</span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
