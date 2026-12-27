import { useNavigate, useLocation } from 'react-router-dom';
import { Home, Wallet, Activity, Settings } from 'lucide-react';
import { useWalletStore } from '../store/useWalletStore.js';

/**
 * ============================================================================
 *  TUXAWALLET — BottomNav (v4 — badge cyan para incoming)
 * ============================================================================
 *  CAMBIOS v4:
 *    - NUEVO: badge cyan (🔵) cuando `hasUnseenIncoming === true`
 *      (txs recibidas no vistas por el usuario en la cuenta activa).
 *    - PRIORIDAD:
 *        1. 🔵 Cyan — incoming no visto (más urgente/emocionante)
 *        2. 🟢 Verde — confirmed outgoing no visto
 *        3. (nada) — todo al día
 *    - Cyan se limpia al abrir Activities (markIncomingSeen → hasUnseenIncoming=false).
 *    - Verde se limpia al abrir Activities (clearRecentlyConfirmed).
 * ============================================================================
 */

export default function BottomNav() {
  const navigate = useNavigate();
  const location = useLocation();

  const hasUnseenIncoming = useWalletStore((s) => s.hasUnseenIncoming);
  const recentlyConfirmedTxs = useWalletStore((s) => s.recentlyConfirmedTxs);
  const hasRecentlyConfirmed = recentlyConfirmedTxs.length > 0;

  // ← CAMBIO: badge según prioridad
  // Cyan (incoming) > Verde (confirmed outgoing)
  const badgeColor = hasUnseenIncoming
    ? 'bg-cyan-400'
    : hasRecentlyConfirmed
      ? 'bg-green-400'
      : null;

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

        // Badge solo en Activities cuando hay algo relevante
        const showBadge = item.id === 'activities' && badgeColor !== null;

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
