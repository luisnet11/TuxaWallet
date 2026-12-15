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
 *  Archivo:   src/components/TxIcon.jsx  (NUEVO)
 *  Propósito: Mostrar el logo del token (40×40) con UNA burbuja (16×16) en
 *             la esquina inferior derecha indicando la dirección/tipo.
 *
 *  REGLA DE ORO DEL BRIEF: NUNCA dos burbujas simultáneas. Solo una.
 *
 *  DISEÑO DUMB (presentacional):
 *    - No accede a stores ni hace fetch.
 *    - Recibe `logoURI` como prop (Activities hace el lookup en trackedTokens).
 *    - Delega el render del logo a <TokenIcon> (que ya maneja CDN oficial,
 *      fallback letra, skeleton, etc.).
 *
 *  PROPS:
 *    - tokenAddress : '0x...' del token (o null para nativo ETH)
 *    - symbol       : 'USDC', 'ETH', etc. (fallback inicial)
 *    - logoURI      : URL custom (solo para tokens de comunidad importados)
 *    - bubble       : 'out'|'in'|'swap'|'bridge'|'approve'|'contract'|'self'
 *    - size         : tamaño del círculo principal (default 40)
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
  const iconSize = Math.round(bubbleSize * 0.6);

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      {/* Logo del token (o letra fallback) — manejado por TokenIcon */}
      <TokenIcon address={tokenAddress} symbol={symbol} logoURI={logoURI} size={size} />

      {/* Burbuja única (regla: NUNCA dos) */}
      <div
        className={`absolute bottom-0 right-0 ${bg} rounded-full flex items-center justify-center border-2 border-gray-950`}
        style={{ width: bubbleSize, height: bubbleSize }}
      >
        <Icon size={iconSize} className="text-white" strokeWidth={3} />
      </div>
    </div>
  );
        }
