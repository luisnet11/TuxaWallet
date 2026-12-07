import { useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useWalletStore } from '../store/useWalletStore.js';

export default function useAutoLock(timeoutMinutes = 5) {
  const navigate = useNavigate();
  const location = useLocation();
  const isUnlocked = useWalletStore(state => state.isUnlocked);
  const lockWallet = useWalletStore(state => state.lockWallet);
  
  const timerRef = useRef(null);
  const hiddenTimeRef = useRef(null); // Guarda el timestamp cuando la app pasa a segundo plano

  useEffect(() => {
    if (!isUnlocked) return;

    const timeoutMs = timeoutMinutes * 60 * 1000;

    const handleLock = () => {
      sessionStorage.setItem('postUnlockRedirect', location.pathname + location.search);
      lockWallet();
      navigate('/unlock');
    };

    const resetTimer = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(handleLock, timeoutMs);
    };

    resetTimer();

    // 1. Eventos de actividad del usuario
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
    let lastReset = 0;
    const handleActivity = () => {
      const now = Date.now();
      if (now - lastReset > 1000) {
        lastReset = now;
        resetTimer();
      }
    };
    events.forEach(event => window.addEventListener(event, handleActivity));

    // 2. MANEJO DE SEGUNDO PLANO / BLOQUEO DE TELÉFONO (Page Visibility API)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        // El teléfono se bloqueó o la app pasó a segundo plano
        hiddenTimeRef.current = Date.now();
      } else if (document.visibilityState === 'visible') {
        // El usuario volvió a abrir la app
        if (hiddenTimeRef.current) {
          const timeAway = Date.now() - hiddenTimeRef.current;
          
          // Si el tiempo fuera de la app supera el límite, bloqueamos inmediatamente
          if (timeAway >= timeoutMs) {
            handleLock();
          } else {
            // Si no superó el límite, reiniciamos el temporizador
            resetTimer();
          }
          hiddenTimeRef.current = null; // Limpiamos la referencia
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Limpieza de eventos al desmontar
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      events.forEach(event => window.removeEventListener(event, handleActivity));
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isUnlocked, timeoutMinutes, lockWallet, navigate, location]);
}
