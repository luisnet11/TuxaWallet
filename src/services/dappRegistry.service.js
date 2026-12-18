/**
 * ============================================================================
 *  TUXAWALLET — DApp Registry Hydration Service
 * ============================================================================
 *  Archivo:   src/services/dappRegistry.service.js  (NUEVO)
 *  Propósito: Fetch + cache en memoria del registro de DApps conocidas
 *             (`tuxa-assets/dapp-registry.json`). Expone `resolveDapp(addr)`
 *             para lookup síncrono desde el classifier.
 *
 *  COMPORTAMIENTO:
 *    - hydrateDappRegistry(): fire-and-forget desde App.jsx (mount).
 *    - resolveDapp(addr): síncrono. Lee del Map en memoria. Retorna
 *      metadata DApp o null si no hay match.
 *    - Idempotente: hydrated flag module-scoped.
 *    - Fallback: si fetch falla → Map vacío. Los classifiers devuelven
 *      null en dapp* fields → comportamiento sin DApp (safe).
 *
 *  RACE CONDITION ACEPTABLE:
 *    El classifier es síncrono y se ejecuta cuando se fetchean txs. Si el
 *    usuario va directo a /activities antes de que hydrate termine (~500ms
 *    para índice vacío), las primeras txs pueden clasificarse sin DApp
 *    metadata. Refresh manual ("Actualizar") las re-clasifica. Trade-off
 *    aceptado por mantener classifier síncrono.
 *
 *  SEGURIDAD:
 *    - Solo fetch a raw.githubusercontent.com (permitido por CSP).
 *    - Validación de campos (address, name) antes de guardar en Map.
 *    - No evalúa ningún campo del JSON.
 * ============================================================================
 */

const DAPP_REGISTRY_URL =
  'https://raw.githubusercontent.com/luisnet11/tuxa-assets/main/dapp-registry.json';

// Map<address_lowercase, dappMetadata>
const dappMap = new Map();
let hydrated = false;
let hydrationPromise = null;

/**
 * Fetch + populate del Map. Idempotente.
 * @returns {Promise<void>}
 */
export function hydrateDappRegistry() {
  if (hydrated) return Promise.resolve();
  if (hydrationPromise) return hydrationPromise;

  hydrationPromise = (async () => {
    try {
      const res = await fetch(DAPP_REGISTRY_URL, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      const dapps = Array.isArray(data?.dapps) ? data.dapps : [];

      dappMap.clear();
      dapps.forEach((d) => {
        const addr = String(d?.address || '').toLowerCase();
        const name = String(d?.name || '').trim();
        if (!addr || !name) return;
        dappMap.set(addr, {
          address: d.address,
          name,
          category: d.category || null,
          logoURI: d.logoURI || null,
          methods:
            d.methods && typeof d.methods === 'object' ? d.methods : {},
        });
      });

      hydrated = true;
    } catch (err) {
      console.warn('[TuxaWallet] DApp registry fetch failed:', err?.message);
      // hydrated=false → próxima llamada reintenta (al reabrir la app)
    } finally {
      hydrationPromise = null;
    }
  })();

  return hydrationPromise;
}

/**
 * Lookup síncrono de una DApp por dirección.
 * @param {string} address
 * @returns {object|null} metadata o null
 */
export function resolveDapp(address) {
  if (!address) return null;
  return dappMap.get(address.toLowerCase()) || null;
}

/**
 * ¿Se hidrató al menos una vez con éxito?
 * @returns {boolean}
 */
export function isDappRegistryHydrated() {
  return hydrated;
}
