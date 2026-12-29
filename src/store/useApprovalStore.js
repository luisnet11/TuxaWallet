/**
 * TUXAWALLET — Approval Queue Store (v3 — estructura flexible)
 * ----------------------------------------------------------------------------
 * Single-slot (no queue). Cada `pending` es un objeto con shape por `kind`:
 *
 *   kind: 'connect'  |  'sign'  |  'send'
 *
 * SHAPE POR KIND:
 *
 * CONNECT:
 *   {
 *     kind: 'connect',
 *     origin, originInfo,        // { url, hostname, warning, ... }
 *     account,                   // { address, name, index }
 *     permissions: { can: [...], cannot: [...] },
 *   }
 *
 * SIGN:
 *   {
 *     kind: 'sign',
 *     origin, originInfo, account,
 *     messageType: 'personal_sign' | 'eth_signTypedData_v4',
 *     readable,                 // { message } | { typedData: parsed }
 *     raw,                      // datos crudos para pestaña RAW
 *     risks: [...],             // warnings agregados
 *     dangerous: boolean,
 *   }
 *
 * SEND:
 *   {
 *     kind: 'send',
 *     origin, originInfo, account,
 *     to, value,                // address + wei string
 *     decoded,                  // de calldataDecoder.service (method, label, isUnlimited, ...)
 *     tokenInfo,                // { symbol, name, decimals, address, verified }
 *     gasCheck: { ok, balance, needed, gasPrice },
 *     risks: [...],
 *     dangerous: boolean,
 *   }
 *
 * La UI (ApprovalModal) consume `pending` y renderiza según `kind`.
 * El provider (walletProvider.js) construye el payload con todos los
 * campos antes de llamar `request()`.
 *
 * SETTLE: `settle(true)` → approve; `settle(false)` → reject.
 * RESOLVE: cada request retorna Promise<boolean> para el provider.
 *
 * SAFETY:
 *   - Single-slot: una nueva request rechaza la anterior automáticamente
 *     (evita fatiga de clickjacking).
 *   - `cancel()` helper para que el provider aborte sin settle si detecta
 *     condiciones (ej. wallet bloqueada).
 * ============================================================================
 */
import { create } from 'zustand';

export const useApprovalStore = create((set, get) => ({
  // { id, kind, origin, originInfo, account, ..., resolve }
  pending: null,

  /**
   * Encola una solicitud de aprobación. Retorna una Promise que resuelve
   * a `true` (aprobado) o `false` (rechazado).
   *
   * Si ya hay una pending, la anterior se rechaza automáticamente
   * (single-slot, evita fatiga de clickjacking).
   *
   * @param {object} payload - Estructura completa por `kind`.
   * @returns {Promise<boolean>}
   */
  request: (payload) =>
    new Promise((resolve) => {
      // Rechazar la anterior si existe (single-slot)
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
   * Llamado por ApprovalModal cuando el user pulsa Aprobar/Rechazar.
   *
   * @param {boolean} approved
   */
  settle: (approved) => {
    const p = get().pending;
    if (!p) return;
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
   * Cancela la pending sin aprobar (rechaza). Útil si el provider detecta
   * condiciones (ej. wallet bloqueada) y quiere abortar sin que el usuario
   * haya interactuado con el modal.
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
