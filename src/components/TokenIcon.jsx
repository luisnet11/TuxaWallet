import { useState, useEffect } from 'react';
import { getTokenLogo } from '../services/logo.service.js';
import { isNativeToken } from '../utils/tokenHelpers.js';
import { TOKEN_MAP } from '../config/tokens.config.js'; // <-- IMPORTAMOS TOKEN_MAP

export default function TokenIcon({ address, symbol, logoURI, size = 40 }) {
  const [logoUrl, setLogoUrl] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const native = isNativeToken(address, symbol);
  const lookupAddress = native ? 'native' : address;
  const lookupSymbol = native ? 'ETH' : symbol;

  // Verificamos si es oficial
  const isOfficial = native || (address && !!TOKEN_MAP[address.toLowerCase()]);
  
  // Si es oficial, forzamos logoURI a null para que use el servicio de logos de la red
  const finalLogoURI = isOfficial ? null : logoURI;

  useEffect(() => {
    let isMounted = true;
    const loadLogo = async () => {
      setIsLoading(true);
      try {
        const url = await getTokenLogo(lookupAddress, lookupSymbol, finalLogoURI);
        if (isMounted) setLogoUrl(url || null);
      } catch (_) {
        if (isMounted) setLogoUrl(null);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };
    loadLogo();
    return () => { isMounted = false; };
  }, [lookupAddress, lookupSymbol, finalLogoURI]);

  if (isLoading) return <div className="bg-gray-800 animate-pulse rounded-full shrink-0" style={{ width: size, height: size }} />;
  if (logoUrl) return <img src={logoUrl} alt={lookupSymbol || 'Token'} className="rounded-full object-contain bg-gray-800 p-1 shrink-0" style={{ width: size, height: size }} />;

  return (
    <div className="bg-gray-800 rounded-full flex items-center justify-center font-bold text-purple-400 shrink-0" style={{ width: size, height: size }}>
      <span style={{ fontSize: size * 0.4 }}>{lookupSymbol?.[0] || '?'}</span>
    </div>
  );
}
