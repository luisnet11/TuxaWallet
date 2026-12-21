/**
 * ============================================================================
 *  TUXAWALLET — Servicio de Gas Patrocinado (v2 — timeout 10s)
 * ============================================================================
 *  Archivo:   src/services/gas.service.js
 *  Propósito: Consultar el gas a través de un backend externo (Cloudflare).
 *
 *  CAMBIOS v2 (fix auditoría):
 *    - NUEVO: AbortController con timeout de 10s. Antes, si el worker
 *      colgaba, el fetch quedaba pendiente indefinidamente → Dashboard
 *      no mostraba el termómetro de gas (o quedaba en loading eterno).
 *    - Ahora: si excede 10s → aborta + retorna error controlado.
 * ============================================================================
 */

const API_BASE_URL = import.meta.env.VITE_GAS_API_URL;
const FETCH_TIMEOUT_MS = 10_000; // 10 segundos

export async function fetchSponsoredGasStatus(walletAddress) {
  if (!walletAddress) return { success: false, error: 'Sin dirección' };

  if (!API_BASE_URL) {
    console.warn(
      '[TuxaWallet] VITE_GAS_API_URL no está configurada. El gas patrocinado está desactivado.'
    );
    return {
      success: false,
      data: {
        walletAddress,
        isGasSponsored: false,
        remainingFreeTransactions: 0,
        tier: 'No configurado',
      },
      error: 'Backend externo no configurado',
    };
  }

  // ← NUEVO: AbortController para timeout
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(`${API_BASE_URL}?address=${walletAddress}`, {
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Error HTTP: ${response.status}`);
    }

    const result = await response.json();
    return result;
  } catch (error) {
    const isAbort = error?.name === 'AbortError';
    if (isAbort) {
      console.warn('[TuxaWallet] Gas service timeout (10s)');
    } else {
      console.error(
        '[TuxaWallet] Fallo al consultar gas patrocinado:',
        error?.message || 'unknown'
      );
    }

    return {
      success: false,
      data: {
        walletAddress,
        isGasSponsored: false,
        remainingFreeTransactions: 0,
        tier: isAbort ? 'Timeout de conexión' : 'Error de conexión',
      },
      error: isAbort ? 'Tiempo de espera agotado' : error?.message || 'Error desconocido',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
