/**
 * TUXAWALLET — Cola de aprobaciones del provider (window.tuxachain).
 * Una sola solicitud activa; una nueva rechaza la anterior.
 * Se rechaza todo al bloquear.
 *
 * CAMBIOS v2 (Tier 2 — Item 9):
 *   - NUEVO campo `kind` en pending: 'connect' | 'sign' | 'send'.
 *     ApprovalModal lo usa para decidir si pedir contraseña (solo sign/send
 *     cuando requirePasswordOnSign está activo).
 */
import { create } from 'zustand';

export const useApprovalStore = create((set, get) => ({
  // { id, title, origin, lines, kind, resolve }
  pending: null,

  request: ({ title, origin, lines, kind = 'connect' }) =>
    new Promise((resolve) => {
      get().pending?.resolve(false);
      set({
        pending: {
          id: crypto.randomUUID(),
          title,
          origin,
          lines,
          kind,
          resolve,
        },
      });
    }),

  settle: (approved) => {
    const p = get().pending;
    if (!p) return;
    set({ pending: null });
    p.resolve(Boolean(approved));
  },
}));
