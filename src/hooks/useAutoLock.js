import { useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useWalletStore } from '../store/useWalletStore.js';

/**
 * ============================================================================
 *  TUXAWALLET — useAutoLock (v2 — + pagehide para iOS/mobile)
 * ============================================================================
 *  CAMBIOS v2 (Tier 1 — seguridad):
 *    - AÑADIDO evento `pagehide`. Motivo: iOS Safari (especialmente PWA)
 *      tiene comportamientos que `visibilitychange` no cubre en todos los
 *      casos (apps en background, bfcache). `pagehide` cierra el gap.
 *    - Sigue escuchando: activity events + visibilitychange (ya presentes).
 *
 *  Comportamiento: cuando el usuario deja la app por más del timeout,
 *  al volver → lock inmediato. Si vuelve antes → reset del timer.
 * ============================================================================
 */

export default function useAutoLock(timeoutMinutes = 5) {
  const navigate = useNavigate();
  const location = useLocation();
  const isUnlocked = useWalletStore((state) => state.isUnlocked);
  const lockWallet = useWalletStore((state) => state.lockWallet);

  const timerRef = useRef(null);
  const hiddenTimeRef = useRef(null);

  useEffect(() => {
    if (!isUnlocked) return;

    const timeoutMs = timeoutMinutes * 60 * 1000;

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

    // 2) Visibility change (tab switch, minimize, mobile background)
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

    // ← NUEVO v2: pagehide (iOS Safari + bfcache)
    // Cuando el navegador va a "congelar" o descargar la página (pagehide),
    // guardamos el timestamp. Al volver (pageshow implícito vía re-render),
    // el visibilitychange manejará el reset/lock. `pagehide` refuerza el
    // timestamp para casos donde visibilitychange no dispare primero.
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
  }, [isUnlocked, timeoutMinutes, lockWallet, navigate, location]);
          }
