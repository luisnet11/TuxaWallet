import { TOKEN_MAP } from '../config/tokens.config.js';

const JSDELIVR_BASE_URL = 'https://cdn.jsdelivr.net/gh/aurora-is-near/bridge-assets@master/tokens/';
const CACHE_PREFIX = 'tuxa_logo_v1_';
// URL oficial de TrustWallet para ETH, para salir del problema del logo faltante
const ETH_LOGO_URL = 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/info/logo.png';

/**
 * ============================================================================
 *  TUXAWALLET — Logo Service (v2 — preferir logoURI del registry)
 * ============================================================================
 *  Archivo:   src/services/logo.service.js
 *  Propósito: Resolver la URL del logo de un token.
 *
 *  CAMBIOS v2 (arquitectura unificada):
 *    - NUEVO orden de resolución:
 *        1. customLogoURI (data URI subido por el usuario)
 *        2. cache localStorage
 *        3. ETH nativo → TrustWallet URL
 *        4. TOKEN_MAP[addr].logoURI (URL completa del registry hidratado) ← NUEVO
 *        5. TOKEN_MAP[addr].logoFile (legacy bootstrap) → fetch Aurora CDN
 *    - Antes solo existía (5); ahora (4) toma prioridad para aprovechar el
 *      registry hidratado (evita fetch de SVG + conversión a data URI).
 *
 *  CSP:
 *    - Solo orígenes permitidos: cdn.jsdelivr.net, raw.githubusercontent.com.
 *      Validamos la URL antes de usarla como logoURI directa.
 * ============================================================================
 */

function svgToDataUri(svgText) {
  const bytes = new TextEncoder().encode(svgText);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

/**
 * Valida que una URL de logoURI apunte a un origen permitido por CSP.
 * Evita que un JSON manipulado inyecte URLs arbitrarias.
 */
function isAllowedLogoOrigin(url) {
  if (typeof url !== 'string') return false;
  return (
    url.includes('cdn.jsdelivr.net') ||
    url.includes('raw.githubusercontent.com')
  );
}

export async function getTokenLogo(address, symbol = '', customLogoURI = null) {
  // 1. Si el token ya trae un logoURI custom (data URI), lo usamos directo
  if (customLogoURI) return customLogoURI;

  const cleanKey = (address || '').toString().trim().toLowerCase();
  if (!cleanKey && !symbol) return null;

  const cacheKey = `${CACHE_PREFIX}${cleanKey || symbol.toLowerCase()}`;

  // 2. Cache localStorage
  try {
    const cachedLogo = localStorage.getItem(cacheKey);
    if (cachedLogo) return cachedLogo;
  } catch (_) {}

  // 3. ETH nativo → TrustWallet URL
  if (symbol.toUpperCase() === 'ETH') {
    return ETH_LOGO_URL;
  }

  // 4. Lookup TOKEN_MAP (ya hidratado o bootstrap)
  const tokenInfo =
    TOKEN_MAP[cleanKey] ||
    Object.values(TOKEN_MAP).find(
      (t) => symbol && t.symbol?.toLowerCase() === symbol.toLowerCase()
    );

  // 4a. ← NUEVO: si hay logoURI (URL completa del registry), usarla directo.
  //     Validamos origen permitido por CSP.
  if (tokenInfo?.logoURI && isAllowedLogoOrigin(tokenInfo.logoURI)) {
    try {
      localStorage.setItem(cacheKey, tokenInfo.logoURI);
    } catch (_) {}
    return tokenInfo.logoURI;
  }

  // 4b. Fallback legacy: logoFile + Aurora CDN (bootstrap sin hidratar)
  let logoFile =
    tokenInfo?.logoFile ||
    (symbol ? `${symbol.toLowerCase()}.svg` : null);

  if (!logoFile) return null;

  try {
    const response = await fetch(`${JSDELIVR_BASE_URL}${logoFile}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const svgText = await response.text();
    if (!svgText.includes('<svg')) throw new Error('No es SVG');

    const dataUri = svgToDataUri(svgText);
    try {
      localStorage.setItem(cacheKey, dataUri);
    } catch (_) {}
    return dataUri;
  } catch (error) {
    return null;
  }
    }
