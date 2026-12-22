import { useEffect, useState } from 'react';
import { WifiOff, AlertTriangle, AlertCircle } from 'lucide-react';
import { useWalletStore } from '../store/useWalletStore.js';
import { useBalanceStore } from '../store/useBalanceStore.js';

/**
 * ============================================================================
 *  TUXAWALLET — ConnectionBanner (NUEVO — banner unificado)
 * ============================================================================
 *  Propósito: Indicador único para estados de conectividad / datos stale /
 *             degradados. Reemplaza al antiguo OfflineBanner y al banner
 *             inline de degraded en Activities.
 *
 *  LÓGICA POR PRIORIDAD (solo se muestra UNO a la vez):
 *    1. Offline + hay cache          → 🟡 amarillo "Mostrando últimos saldos"
 *    2. Offline + sin cache          → 🔴 rojo "No disponibles"
 *    3. Online + balance fetch error → 🟠 naranja "No se pudieron actualizar"
 *    4. Online + degraded prop       → 🟡 amarillo (mensaje configurable)
 *    5. Todo OK                      → null (no renderiza)
 *
 *  PROPS:
 *    · degraded (bool, default false) — viene de history.service en Activities
 *    · degradedMessage (string|null) — mensaje custom para estado degraded
 *
 *  USO:
 *    <ConnectionBanner />                        // Dashboard, Assets
 *    <ConnectionBanner degraded={degraded} />    // Activities
 *
 *  AUTO-GESTIÓN: lee navigator.onLine + eventos online/offline + estado del
 *  balance store. No requiere props obligatorias.
 * ============================================================================
 */

export default function ConnectionBanner({
  degraded = false,
  degradedMessage = null,
}) {
  const address = useWalletStore((s) => s.activeAccount?.address);
  const entry = useBalanceStore((s) =>
    address ? s.byAccount[address.toLowerCase()] : null
  );

  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const hasError = entry?.status === 'error';
  const hasCachedData = Boolean(entry?.fetchedAt && entry.fetchedAt > 0);

  // Prioridad de mensajes (ver JSDoc)
  let message = null;
  let Icon = null;
  let color = '';

  if (!isOnline && hasCachedData) {
    message = 'Sin conexión. Mostrando los últimos saldos conocidos.';
    Icon = WifiOff;
    color = 'bg-yellow-500/10 border-yellow-500/30 text-yellow-300';
  } else if (!isOnline && !hasCachedData) {
    message = 'Sin conexión. Los datos no están disponibles.';
    Icon = WifiOff;
    color = 'bg-red-500/10 border-red-500/30 text-red-300';
  } else if (isOnline && hasError) {
    message =
      'No se pudieron actualizar los saldos. Los datos pueden estar desactualizados.';
    Icon = AlertTriangle;
    color = 'bg-orange-500/10 border-orange-500/30 text-orange-300';
  } else if (degraded) {
    message =
      degradedMessage ||
      'Algunos datos podrían estar incompletos. Reintenta en unos segundos.';
    Icon = AlertCircle;
    color = 'bg-yellow-500/10 border-yellow-500/20 text-yellow-400';
  }

  if (!message) return null;

  return (
    <div
      className={`flex items-start gap-2 border p-2.5 rounded-xl text-xs mb-3 ${color}`}
      role="status"
    >
      <Icon size={14} className="shrink-0 mt-0.5" />
      <span className="leading-tight">{message}</span>
    </div>
  );
}
