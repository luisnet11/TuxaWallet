import {
  ArrowUpRight,
  ArrowDownLeft,
  ArrowRightLeft,
  Link2,
  ShieldCheck,
  FileCode,
  ArrowRight,
} from 'lucide-react';
import TokenIcon from './TokenIcon.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — TxIcon (avatar compuesto de fila de Actividades)
 * ============================================================================
 *  Archivo:   src/components/TxIcon.jsx
 *  Propósito: Mostrar el logo del token (40×40) con UNA burbuja (16×16) en
 *             la esquina inferior derecha indicando la dirección/tipo.
 *
 *  REGLA DE ORO DEL BRIEF: NUNCA dos burbujas simultáneas. Solo una.
 *
 *  CAMBIOS (pulido UX post-feedback):
 *    - iconSize: 60% → 75% del bubbleSize (más legible).
 *    - strokeWidth: 3 → 2.5 (trazo más limpio a 12px).
 *
 *  DISEÑO DUMB (presentacional):
 *    - No accede a stores ni hace fetch.
 *    - Recibe `logoURI` como prop (Activities hace el lookup en trackedTokens).
 * ============================================================================
 */

const BUBBLES = {
  out:      { Icon: ArrowUpRight,     bg: 'bg-red-500' },
  in:       { Icon: ArrowDownLeft,    bg: 'bg-green-500' },
  swap:     { Icon: ArrowRightLeft,   bg: 'bg-orange-500' },
  bridge:   { Icon: Link2,            bg: 'bg-blue-500' },
  approve:  { Icon: ShieldCheck,      bg: 'bg-yellow-500' },
  contract: { Icon: FileCode,         bg: 'bg-gray-600' },
  self:     { Icon: ArrowRight,       bg: 'bg-purple-500' },
};

export default function TxIcon({ tokenAddress, symbol, logoURI, bubble, size = 40 }) {
  const config = BUBBLES[bubble] || BUBBLES.contract;
  const { Icon, bg } = config;

  // Burbuja proporcional al tamaño principal (40 → 16)
  const bubbleSize = Math.max(14, Math.round(size * 0.4));
  // ← CAMBIO: 0.6 → 0.75 (12px con size=40). Flecha más legible.
  const iconSize = Math.round(bubbleSize * 0.75);

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      {/* Logo del token (o letra fallback) — manejado por TokenIcon */}
      <TokenIcon address={tokenAddress} symbol={symbol} logoURI={logoURI} size={size} />

      {/* Burbuja única (regla: NUNCA dos) */}
      <div
        className={`absolute bottom-0 right-0 ${bg} rounded-full flex items-center justify-center border-2 border-gray-950`}
        style={{ width: bubbleSize, height: bubbleSize }}
      >
        {/* ← CAMBIO: strokeWidth 3 → 2.5 */}
        <Icon size={iconSize} className="text-white" strokeWidth={2.5} />
      </div>
    </div>
  );
          }
