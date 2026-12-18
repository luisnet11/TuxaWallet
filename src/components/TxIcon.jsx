import { useState } from 'react';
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
 *  TUXAWALLET — TxIcon (v2 — soporta dappLogoURI)
 * ============================================================================
 *  CAMBIOS v2 (Etapa 2):
 *    - NUEVO prop `dappLogoURI`. Si está presente, el avatar principal muestra
 *      ese logo (imagen de jsDelivr) en vez del token. Fallback a `{ }` si
 *      la imagen falla.
 *    - Nueva burbuja tipo 'stake'/'claim' etc. están listas para añadirse
 *      (comentadas) cuando existan los primeros DApps con esos kinds.
 *
 *  REGLA: NUNCA dos burbujas. Solo una.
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
  // Extensiones futuras (Etapa 2+ — añadir cuando se necesiten):
  // stake: { Icon: Lock,     bg: 'bg-green-500' },
  // claim: { Icon: Sparkles, bg: 'bg-teal-500' },
  // mint:  { Icon: Hammer,   bg: 'bg-pink-500' },
};

export default function TxIcon({
  tokenAddress,
  symbol,
  logoURI,
  bubble,
  dappLogoURI = null,
  size = 40,
}) {
  const config = BUBBLES[bubble] || BUBBLES.contract;
  const { Icon, bg } = config;

  const bubbleSize = Math.max(14, Math.round(size * 0.4));
  const iconSize = Math.round(bubbleSize * 0.75);

  // ← NUEVO: si dappLogoURI existe, intentar mostrarlo como avatar principal.
  // Si falla la carga → fallback al TokenIcon normal.
  const [dappLogoFailed, setDappLogoFailed] = useState(false);
  const showDappLogo = Boolean(dappLogoURI && !dappLogoFailed);

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      {showDappLogo ? (
        <img
          src={dappLogoURI}
          alt={symbol || 'DApp'}
          onError={() => setDappLogoFailed(true)}
          className="rounded-full object-contain bg-gray-800 p-1 shrink-0"
          style={{ width: size, height: size }}
        />
      ) : (
        <TokenIcon
          address={tokenAddress}
          symbol={symbol}
          logoURI={logoURI}
          size={size}
        />
      )}

      <div
        className={`absolute bottom-0 right-0 ${bg} rounded-full flex items-center justify-center border-2 border-gray-950`}
        style={{ width: bubbleSize, height: bubbleSize }}
      >
        <Icon size={iconSize} className="text-white" strokeWidth={2.5} />
      </div>
    </div>
  );
}
