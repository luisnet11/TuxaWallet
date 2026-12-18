/**
 * ============================================================================
 *  TUXAWALLET — Configuración de Tokens (JSON-only architecture)
 * ============================================================================
 *  Archivo:   src/config/tokens.config.js
 *
 *  ARQUITECTURA:
 *    - Fuente de verdad ÚNICA: los dos JSONs remotos
 *        · Punteados: https://raw.githubusercontent.com/luisnet11/TuxaWallet/main/tokenlist.json
 *        · Nativos Tuxachain: https://raw.githubusercontent.com/luisnet11/tuxa-assets/main/tokenlist.json
 *    - La hidratación la hace `src/services/tokenRegistry.service.js` al
 *      montar la app (llamada desde App.jsx). Al terminar, TOKEN_MAP se
 *      reconstruye completo desde los JSONs.
 *
 *  QUÉ SE MANTIENE HARDCODED (por diseño):
 *    - `native` (ETH): es el gas token de la cadena, no es un ERC-20, no
 *      aparece en los JSONs. Necesita coingeckoId='ethereum' para precio.
 *    - `DEFAULT_TOKENS`: feature de inicialización — los 4 tokens que se
 *      añaden a `trackedTokens` de un usuario nuevo. NO es registry lookup.
 *
 *  REGLA PARA EL MANTENEDOR:
 *    Para añadir un punteado → editar SOLO tokenlist.json (main repo).
 *    Para añadir un nativo Tuxachain → crear carpeta en tuxa-assets.
 *    NO editar este archivo.
 * ============================================================================
 */

// Solo native en bootstrap. El resto se hidrata desde JSON al arrancar.
export const TOKEN_MAP = {
  'native': {
    coingeckoId: 'ethereum',
    symbol: 'ETH',
    name: 'Ethereum',
    decimals: 18,
    isStable: false,
  },
};

// Feature de inicialización: tokens que se asignan a `trackedTokens` cuando
// un usuario crea o importa una billetera nueva. No es registry lookup.
export const DEFAULT_TOKENS = [
  { address: '0x8bec47865ade3b172a928df8f990bc7f2a3b9f79', symbol: 'AURORA', name: 'Aurora', decimals: 18 },
  { address: '0xc42c30ac6cc15fac9bd938618bcaa1a1fae8501d', symbol: 'wNEAR', name: 'Wrapped NEAR', decimals: 24 },
  { address: '0x368ebb46aca6b8d0787c96b2b20bd3cc3f2c45f7', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  { address: '0x80da25da4d783e57d2fcda0436873a193a4beccf', symbol: 'USDT', name: 'Tether', decimals: 6 },
];
