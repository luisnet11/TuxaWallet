/**
 * ============================================================================
 *  TUXAWALLET — Configuración de Tokens (JSON-only + LEGACY_ETH_ERC20)
 * ============================================================================
 *  Archivo:   src/config/tokens.config.js
 *
 *  CAMBIOS v2 (fix auditoría):
 *    - NUEVO: export LEGACY_ETH_ERC20. Constante usada en 3 lugares para
 *      filtrar un token legacy que se añadió por bug en versiones antiguas.
 *      Antes estaba hardcoded en useBalances.js, Dashboard.jsx y Assets.jsx.
 * ============================================================================
 */

// ← NUEVO: token legacy que algunos usuarios pueden tener en trackedTokens
// por bugs de versiones antiguas. Se filtra en UI y balances.
export const LEGACY_ETH_ERC20 = '0x5a524251df27a25ac6b9964a93e1c23ad692688d';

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
