/**
 * ============================================================================
 *  TUXAWALLET — DApp Kinds Meta (extensible)
 * ============================================================================
 *  Archivo:   src/config/dappKinds.config.js  (NUEVO)
 *  Propósito: Mapa centralizado de los "kinds" semánticos que puede usar
 *             una DApp en `dapp-registry.json`. Determina el ícono (bubble)
 *             y el color de la fila para cada tipo de acción.
 *
 *  CÓMO AÑADIR UN KIND NUEVO:
 *    1. En `tuxa-assets/dapp-registry.json` (sin código), añadir el kind
 *       al `methods` del contrato de la DApp. Ej:
 *         "0xa694fc3a": { "kind": "stake", "label": "Stake" }
 *    2. (Opcional) Aquí, añadir la entrada visual:
 *         stake: { bubble: 'stake' }
 *    3. (Opcional) En TxIcon.jsx, añadir el icono Lucide correspondiente
 *       al mapa BUBBLES con clave 'stake'.
 *
 *    Si no haces pasos 2-3, el kind se renderiza con el visual de `contract`
 *    (burbuja gris `{ }`) — sigue funcionando.
 *
 *  DISEÑO EXTENSIBLE:
 *    - `bubble` es la clave que consume TxIcon (mapea a un icono Lucide).
 *    - Un bubble desconocido en TxIcon cae a `contract` (fallback seguro).
 * ============================================================================
 */

export const DAPP_KIND_META = {
  // Núcleo (ya conocidos por el classifier + TxIcon):
  swap:     { bubble: 'swap' },
  approve:  { bubble: 'approve' },
  bridge:   { bubble: 'bridge' },
  contract: { bubble: 'contract' },

  // Extensiones futuras (descomentar cuando se necesiten):
  // stake:   { bubble: 'stake' },
  // claim:   { bubble: 'claim' },
  // mint:    { bubble: 'mint' },
  // vote:    { bubble: 'vote' },
  // wrap:    { bubble: 'wrap' },
  // burn:    { bubble: 'burn' },
};

/** Kind de fallback si no se reconoce el del registry. */
export const DEFAULT_DAPP_KIND = 'contract';

/**
 * Resuelve la burbuja visual de un dappKind (fallback a contract).
 * @param {string|null} kind
 * @returns {string} bubble key para TxIcon
 */
export function resolveBubbleFromKind(kind) {
  if (!kind) return 'contract';
  return DAPP_KIND_META[kind]?.bubble || 'contract';
}
