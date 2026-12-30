/**
 * TUXAWALLET — Approval Queue Store (v4 — FIX C2: settle con id)
 * ----------------------------------------------------------------------------
 * Single-slot con verificación de id.
 *
 * CAMBIOS v4:
 *   - FIX C2: `settle(approved, id)` requiere el `id` de la request que se
 *     está resolviendo. Si el id no coincide con `pending.id` actual → no-op
 *     (con warn). Motivo: race condition donde durante la verificación de
 *     password llegaba una request B y el `settle(true)` aprobaba B (nunca
 *     visto por el usuario).
 *   - `cancel()` sin cambios (no requiere id — se usa al bloquear wallet).
 *   - `request()` sin cambios (single-slot, rechaza anterior automáticamente).
 *
 * BACKWARD-COMPAT:
 *   - Ninguna. `settle(id)` era solo llamado por ApprovalModal.jsx, que
 *     actualizamos simultáneamente en este bloque.
 * ============================================================================
 */
import { create } from 'zustand';

export const useApprovalStore = create((set, get) => ({
  // { id, kind, origin, ..., resolve }
  pending: null,

  /**
   * Encola una solicitud de aprobación. Retorna Promise<boolean>.
   * Single-slot: si hay pending previa → se rechaza automáticamente.
   */
  request: (payload) =>
    new Promise((resolve) => {
      const prev = get().pending;
      if (prev?.resolve) {
        try {
          prev.resolve(false);
        } catch {
          /* noop */
        }
      }

      set({
        pending: {
          id: crypto.randomUUID(),
          ...payload,
          resolve,
        },
      });
    }),

  /**
   * Resuelve la pending actual con `approved`.
   *
   * ← FIX C2: `id` es REQUERIDO. Si no coincide con pending.id actual →
   *   no-op con warn (protege contra race condition: click en A pero
   *   pending ya cambió a B durante verificación async).
   *
   * @param {boolean} approved
   * @param {string} id - ID de la request que el usuario aprobó/rechazó
   */
  settle: (approved, id) => {
    const p = get().pending;
    if (!p) return;

    if (id === undefined || p.id !== id) {
      // Defensa: caller pasó sin id o con id obsoleto. No-op para evitar
      // aprobar una request que el usuario nunca vio.
      console.warn(
        '[TuxaWallet] settle() called with mismatched id — no-op',
        { expected: p.id, received: id }
      );
      return;
    }

    set({ pending: null });
    if (typeof p.resolve === 'function') {
      try {
        p.resolve(Boolean(approved));
      } catch {
        /* noop */
      }
    }
  },

  /**
   * Cancela la pending (rechaza). Usado por walletProvider al bloquear.
   * No requiere id (se usa internamente con el pending actual).
   */
  cancel: () => {
    const p = get().pending;
    if (!p) return;
    set({ pending: null });
    if (typeof p.resolve === 'function') {
      try {
        p.resolve(false);
      } catch {
        /* noop */
      }
    }
  },
}));
