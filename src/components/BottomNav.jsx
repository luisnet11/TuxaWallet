import { useNavigate, useLocation } from 'react-router-dom';
import { Home, Wallet, Activity, Settings } from 'lucide-react';
import { useWalletStore } from '../store/useWalletStore.js';

/**
 * ============================================================================
 *  TUXAWALLET — BottomNav (v2 — badge en Activities)
 * ============================================================================
 *  CAMBIOS v2:
 *    - NUEVO: badge (punto de color) en ícono Actividades.
 *      · 🟡 Amarillo: hay pendingTransactions activas
 *      · 🟢 Verde: hay recentlyConfirmedTxs sin ver
 *      · (nada): todo al día
 *    - Prioridad: pendientes (amarillo) > confirmadas (verde).
 *    - Se limpia automáticamente al abrir Activities (clearRecentlyConfirmed).
 * ============================================================================
 */

export default function BottomNav() {
  const navigate = useNavigate();
  const location = useLocation();

  const pendingTransactions = useWalletStore((s) => s.pendingTransactions);
  const recentlyConfirmedTxs = useWalletStore((s) => s.recentlyConfirmedTxs);

  const hasPending = pendingTransactions.length > 0;
  const hasRecentlyConfirmed = recentlyConfirmedTxs.length > 0;

  const navItems = [
    { id: 'home', icon: Home, label: 'Inicio', path: '/dashboard' },
    { id: 'wallet', icon: Wallet, label: 'Cartera', path: '/assets' },
    { id: 'activities', icon: Activity, label: 'Actividades', path: '/activities' },
    { id: 'settings', icon: Settings, label: 'Ajustes', path: '/settings' },
  ];

  return (
    <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md bg-gray-950 border-t border-white/10 p-3 flex justify-around items-center z-50">
      {navItems.map((item) => {
        const isActive = location.pathname === item.path;
        const Icon = item.icon;

        // Badge solo en Actividades
        const showBadge =
          item.id === 'activities' && (hasPending || hasRecentlyConfirmed);
        const badgeColor = hasPending ? 'bg-yellow-400' : 'bg-green-400';

        return (
          <button
            key={item.id}
            onClick={() => navigate(item.path)}
            className={`relative flex flex-col items-center space-y-1 transition-colors ${
              isActive ? 'text-purple-400' : 'text-gray-500 hover:text-white'
            }`}
          >
            <div className="relative">
              <Icon size={22} />
              {showBadge && (
                <span
                  className={`absolute -top-0.5 -right-1 w-2.5 h-2.5 rounded-full ${badgeColor} border-2 border-gray-950`}
                />
              )}
            </div>
            <span className="text-[10px] font-medium">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
