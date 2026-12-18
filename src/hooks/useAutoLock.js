import { useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useWalletStore } from '../store/useWalletStore.js';

/**
 * ============================================================================
 *  TUXAWALLET — useAutoLock (v3 — lee autoLockMinutes del store)
 * ============================================================================
 *  CAMBIOS v3 (Tier 2):
 *    - Lee `autoLockMinutes` del store (en vez de recibir parámetro).
 *    - Si autoLockMinutes es null/0 → NO arma timer ni handlers (auto-lock
 *      desactivado). El usuario debe bloquear manualmente.
 *    - Reacciona a cambios de autoLockMinutes en runtime: si el usuario
 *      cambia de 5 min a null, los handlers se desarman; si lo vuelve a
 *      activar, se arman de nuevo.
 *
 *  USO: llamar sin argumentos desde App.jsx.
 * ============================================================================
 */

export default function useAutoLock() {
  const navigate = useNavigate();
  const location = useLocation();
  const isUnlocked = useWalletStore((state) => state.isUnlocked);
  const lockWallet = useWalletStore((state) => state.lockWallet);
  const autoLockMinutes = useWalletStore((state) => state.autoLockMinutes);

  const timerRef = useRef(null);
  const hiddenTimeRef = useRef(null);

  useEffect(() => {
    if (!isUnlocked) return;
    // ← NUEVO: auto-lock deshabilitado (null o 0) → no armamos nada
    if (autoLockMinutes === null || autoLockMinutes === 0) return;

    const timeoutMs = autoLockMinutes * 60 * 1000;

    const handleLock = () => {
      sessionStorage.setItem(
        'postUnlockRedirect',
        location.pathname + location.search
      );
      lockWallet();
      navigate('/unlock');
    };

    const resetTimer = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(handleLock, timeoutMs);
    };

    resetTimer();

    // 1) Activity events
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
    let lastReset = 0;
    const handleActivity = () => {
      const now = Date.now();
      if (now - lastReset > 1000) {
        lastReset = now;
        resetTimer();
      }
    };
    events.forEach((event) => window.addEventListener(event, handleActivity));

    // 2) Visibility change
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenTimeRef.current = Date.now();
      } else if (document.visibilityState === 'visible') {
        if (hiddenTimeRef.current) {
          const timeAway = Date.now() - hiddenTimeRef.current;
          if (timeAway >= timeoutMs) {
            handleLock();
          } else {
            resetTimer();
          }
          hiddenTimeRef.current = null;
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // 3) pagehide (iOS Safari + bfcache)
    const handlePageHide = () => {
      if (!hiddenTimeRef.current) {
        hiddenTimeRef.current = Date.now();
      }
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      events.forEach((event) =>
        window.removeEventListener(event, handleActivity)
      );
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [isUnlocked, autoLockMinutes, lockWallet, navigate, location]);
}
