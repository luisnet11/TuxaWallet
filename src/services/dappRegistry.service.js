/**
 * ============================================================================
 *  TUXAWALLET — DApp Registry Hydration Service (v2 — folder-based)
 * ============================================================================
 *  Archivo:   src/services/dappRegistry.service.js
 *
 *  CAMBIOS v2 (arquitectura consistente con community tokens):
 *    - dapp-registry.json ahora es ÍNDICE con { folder, address, name }.
 *    - Para cada entry, fetch de `dapps/<folder>/dapp.json` (metadata completa).
 *    - logoURI construido desde folder: `${DAPP_LOGO_BASE}/${folder}/logo.svg`.
 *    - Mismo patrón N+1 que tokenRegistry.service.js (community tokens).
 *
 *  VENTAJAS:
 *    - PRs comunitarios fáciles (carpeta aislada, sin conflictos de merge).
 *    - Metadata localizada por DApp (methods viven en su dapp.json).
 *
 *  COMPORTAMIENTO:
 *    - hydrateDappRegistry(): fire-and-forget desde App.jsx (mount).
 *    - resolveDapp(addr): síncrono. Map en memoria.
 *    - Idempotente (hydrated flag).
 *    - Fallback: si fetch de índice falla → Map vacío. Si un dapp.json
 *      individual falla → esa DApp se omite (las demás siguen).
 *
 *  SEGURIDAD:
 *    - Solo fetch a raw.githubusercontent.com y cdn.jsdelivr.net (CSP).
 *    - Validación de address/name antes de guardar en Map.
 *    - No evalúa ningún campo del JSON.
 * ============================================================================
 */

const DAPP_REGISTRY_URL =
  'https://raw.githubusercontent.com/luisnet11/tuxa-assets/main/dapp-registry.json';
const DAPP_META_BASE =
  'https://raw.githubusercontent.com/luisnet11/tuxa-assets/main/dapps';
const DAPP_LOGO_BASE =
  'https://cdn.jsdelivr.net/gh/luisnet11/tuxa-assets@main/dapps';

// Map<address_lowercase, dappMetadata>
const dappMap = new Map();
let hydrated = false;
let hydrationPromise = null;

async function fetchJson(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export function hydrateDappRegistry() {
  if (hydrated) return Promise.resolve();
  if (hydrationPromise) return hydrationPromise;

  hydrationPromise = (async () => {
    try {
      // 1) Fetch del índice
      const index = await fetchJson(DAPP_REGISTRY_URL);
      const entries = Array.isArray(index?.dapps) ? index.dapps : [];

      if (entries.length === 0) {
        dappMap.clear();
        hydrated = true;
        return;
      }

      // 2) Fetch paralelo de cada dapp.json (patrón N+1, igual que community tokens)
      const metas = await Promise.all(
        entries.map(async (entry) => {
          if (!entry?.folder) return null;
          try {
            const metaUrl = `${DAPP_META_BASE}/${entry.folder}/dapp.json`;
            const meta = await fetchJson(metaUrl);
            if (!meta?.address || !meta?.name) return null;
            return {
              address: meta.address,
              name: meta.name,
              category: meta.category || null,
              methods:
                meta.methods && typeof meta.methods === 'object'
                  ? meta.methods
                  : {},
              // logoURI construido desde el folder (no se incluye en dapp.json)
              logoURI: `${DAPP_LOGO_BASE}/${entry.folder}/logo.svg`,
            };
          } catch (e) {
            console.warn(
              '[TuxaWallet] DApp meta fetch failed:',
              entry.folder,
              e?.message
            );
            return null;
          }
        })
      );

      // 3) Construir Map final
      dappMap.clear();
      metas.filter(Boolean).forEach((d) => {
        const addr = String(d.address).toLowerCase();
        if (addr) dappMap.set(addr, d);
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

export function resolveDapp(address) {
  if (!address) return null;
  return dappMap.get(address.toLowerCase()) || null;
}

export function isDappRegistryHydrated() {
  return hydrated;
}
