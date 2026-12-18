import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  Clipboard,
  AlertCircle,
  CheckCircle2,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { isAddress, formatUnits } from 'viem';
import { useWalletStore } from '../../store/useWalletStore.js';
import { getTuxaPublicClient, ERC20_ABI } from '../../services/viemClient.js';
import { sanitizeSvg } from '../../utils/svgSanitizer.js';
import TokenIcon from '../../components/TokenIcon.jsx';

/**
 * ============================================================================
 *  TUXAWALLET — Importar Token (v4 — main + community registry)
 * ============================================================================
 *  Archivo:   src/pages/ImportToken/ImportToken.jsx
 *  Propósito: Importar tokens oficiales (punteados del main repo + nativos
 *             Tuxachain del repo tuxa-assets) o personalizados por address.
 *
 *  CAMBIOS v4 (arquitectura unificada):
 *    - Fetch en paralelo de AMBOS repositorios (main + community).
 *    - Badges "Puenteado" (azul) vs "Nativo Tuxachain" (morado).
 *    - Listado único unificado con ambos.
 * ============================================================================
 */

const MAIN_TOKENLIST_URL =
  'https://raw.githubusercontent.com/luisnet11/TuxaWallet/main/tokenlist.json';
const COMMUNITY_TOKENLIST_URL =
  'https://raw.githubusercontent.com/luisnet11/tuxa-assets/main/tokenlist.json';
const COMMUNITY_TOKEN_BASE =
  'https://raw.githubusercontent.com/luisnet11/tuxa-assets/main/tokens';
const COMMUNITY_LOGO_BASE =
  'https://cdn.jsdelivr.net/gh/luisnet11/tuxa-assets@main/tokens';

const MAX_SVG_FILE_BYTES = 100 * 1024;

export default function ImportToken() {
  const navigate = useNavigate();
  const { addTrackedToken, trackedTokens, hiddenTokens } = useWalletStore();

  const [activeTab, setActiveTab] = useState('discover');

  const [discoverList, setDiscoverList] = useState([]);
  const [isFetchingList, setIsFetchingList] = useState(false);
  const [listError, setListError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const [customAddress, setCustomAddress] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [customTokenData, setCustomTokenData] = useState(null);
  const [customError, setCustomError] = useState('');

  const [customLogoDataUri, setCustomLogoDataUri] = useState(null);
  const [logoError, setLogoError] = useState('');
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (activeTab !== 'discover' || discoverList.length > 0) return;

    const fetchAll = async () => {
      setIsFetchingList(true);
      setListError('');

      try {
        const [mainRes, communityRes] = await Promise.allSettled([
          fetch(MAIN_TOKENLIST_URL, { cache: 'no-store' }).then((r) =>
            r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))
          ),
          fetch(COMMUNITY_TOKENLIST_URL, { cache: 'no-store' }).then((r) =>
            r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))
          ),
        ]);

        let mainTokens = [];
        if (mainRes.status === 'fulfilled') {
          const arr = Array.isArray(mainRes.value?.tokens)
            ? mainRes.value.tokens
            : [];
          mainTokens = arr
            .filter((t) => t?.address && t?.symbol)
            .map((t) => ({
              ...t,
              type: t.type || 'bridged',
              _source: 'bridged',
            }));
        } else {
          console.warn(
            '[TuxaWallet] Main tokenlist fetch failed:',
            mainRes.reason?.message
          );
        }

        let communityTokens = [];
        if (communityRes.status === 'fulfilled') {
          const entries = Array.isArray(communityRes.value?.tokens)
            ? communityRes.value.tokens
            : [];

          const metas = await Promise.all(
            entries.map(async (entry) => {
              if (!entry?.folder) return null;
              try {
                const tokenUrl = `${COMMUNITY_TOKEN_BASE}/${entry.folder}/token.json`;
                const r = await fetch(tokenUrl, { cache: 'no-store' });
                if (!r.ok) return null;
                const meta = await r.json();
                if (!meta?.address || !meta?.symbol) return null;
                return {
                  ...meta,
                  logoURI: `${COMMUNITY_LOGO_BASE}/${entry.folder}/logo.svg`,
                  type: meta.type || 'native',
                  _source: 'native',
                };
              } catch {
                return null;
              }
            })
          );
          communityTokens = metas.filter(Boolean);
        } else {
          console.warn(
            '[TuxaWallet] Community tokenlist fetch failed:',
            communityRes.reason?.message
          );
        }

        const merged = [...mainTokens, ...communityTokens];

        if (merged.length === 0) {
          setListError('Error de conexion con los repositorios de tokens.');
        } else {
          setDiscoverList(merged);
        }
      } catch (err) {
        setListError('Error de conexion con el repositorio de tokens.');
      } finally {
        setIsFetchingList(false);
      }
    };

    fetchAll();
  }, [activeTab, discoverList.length]);

  const filteredDiscover = useMemo(() => {
    const term = searchTerm.toLowerCase();
    return discoverList.filter((t) => {
      const name = String(t?.name ?? '').toLowerCase();
      const symbol = String(t?.symbol ?? '').toLowerCase();
      const address = String(t?.address ?? '').toLowerCase();
      return (
        name.includes(term) || symbol.includes(term) || address.includes(term)
      );
    });
  }, [discoverList, searchTerm]);

  const fetchCustomToken = async (addr) => {
    if (!isAddress(addr)) return;
    setIsLoading(true);
    setCustomError('');
    setCustomTokenData(null);

    try {
      const client = getTuxaPublicClient();
      const [name, symbol, decimals, totalSupply] = await Promise.all([
        client.readContract({ address: addr, abi: ERC20_ABI, functionName: 'name' }),
        client.readContract({ address: addr, abi: ERC20_ABI, functionName: 'symbol' }),
        client.readContract({ address: addr, abi: ERC20_ABI, functionName: 'decimals' }),
        client.readContract({ address: addr, abi: ERC20_ABI, functionName: 'totalSupply' }),
      ]);
      setCustomTokenData({
        address: addr,
        name,
        symbol,
        decimals,
        totalSupply: formatUnits(totalSupply, decimals),
      });
    } catch (err) {
      setCustomError('No se pudo leer el contrato. Verifica que sea un token ERC-20.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCustomAddressChange = (e) => {
    const val = e.target.value;
    setCustomAddress(val);
    setCustomTokenData(null);
    setCustomError('');
    if (isAddress(val)) fetchCustomToken(val);
  };

  const handleLogoFileChange = async (e) => {
    setLogoError('');
    setCustomLogoDataUri(null);

    const file = e.target.files?.[0];
    if (!file) return;

    if (
      !file.name.toLowerCase().endsWith('.svg') &&
      file.type !== 'image/svg+xml'
    ) {
      setLogoError('Solo se admiten archivos .svg.');
      return;
    }
    if (file.size > MAX_SVG_FILE_BYTES) {
      setLogoError('El archivo excede 100 KB. Usa un SVG mas ligero.');
      return;
    }

    try {
      const arrayBuffer = await file.arrayBuffer();
      const firstBytes = new Uint8Array(arrayBuffer.slice(0, 16));
      const svgText = new TextDecoder('utf-8').decode(arrayBuffer);

      const result = sanitizeSvg(svgText, firstBytes);
      if (!result.ok) {
        setLogoError(result.error);
        return;
      }
      setCustomLogoDataUri(result.dataUri);
    } catch (err) {
      setLogoError('No se pudo leer el archivo. Intenta de nuevo.');
    }
  };

  const handleRemoveLogo = () => {
    setCustomLogoDataUri(null);
    setLogoError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleImportDiscover = (token) => {
    try {
      addTrackedToken(token);
      navigate('/assets');
    } catch (err) {
      alert(err.message);
    }
  };

  const handleImportCustom = () => {
    if (!customTokenData) return;
    try {
      addTrackedToken({
        ...customTokenData,
        logoURI: customLogoDataUri || null,
      });
      navigate('/assets');
    } catch (err) {
      setCustomError(err.message);
    }
  };

  const getTokenStatus = (addr) => {
    const isTracked = trackedTokens.some(
      (t) => t.address.toLowerCase() === addr.toLowerCase()
    );
    const isHidden = hiddenTokens.includes(addr.toLowerCase());

    if (isHidden) return 'hidden';
    if (isTracked) return 'tracked';
    return 'untracked';
  };
  
  return (
    <div className="max-w-md mx-auto min-h-screen bg-gray-950 text-white flex flex-col relative">
      <header className="p-4 flex items-center space-x-3 bg-gray-950 z-10 sticky top-0">
        <button
          onClick={() => navigate(-1)}
          className="p-2 bg-gray-900 rounded-lg hover:bg-gray-800 transition-colors"
        >
          <ChevronLeft size={20} />
        </button>
        <h1 className="text-xl font-bold flex-1">Importar Token</h1>
      </header>

      <div className="flex px-4 border-b border-white/10">
        <button
          onClick={() => setActiveTab('discover')}
          className={`flex-1 py-3 text-sm font-bold border-b-2 transition-colors ${
            activeTab === 'discover'
              ? 'border-purple-500 text-purple-400'
              : 'border-transparent text-gray-500'
          }`}
        >
          Descubrir
        </button>
        <button
          onClick={() => setActiveTab('custom')}
          className={`flex-1 py-3 text-sm font-bold border-b-2 transition-colors ${
            activeTab === 'custom'
              ? 'border-purple-500 text-purple-400'
              : 'border-transparent text-gray-500'
          }`}
        >
          Personalizado
        </button>
      </div>

      <main className="flex-1 overflow-y-auto p-4">
        {activeTab === 'discover' && (
          <div className="space-y-4">
            <div className="relative">
              <Search
                size={18}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
              />
              <input
                type="text"
                placeholder="Buscar token..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full bg-gray-900 border border-white/10 rounded-xl py-3 pl-10 pr-4 text-sm focus:ring-1 focus:ring-purple-500 outline-none"
              />
            </div>

            {listError && (
              <div className="bg-red-500/10 border border-red-500/20 text-red-400 p-3 rounded-xl text-sm">
                {listError}
              </div>
            )}

            {isFetchingList ? (
              <div className="flex justify-center py-10">
                <div className="w-8 h-8 border-4 border-purple-500 border-t-transparent rounded-full animate-spin"></div>
              </div>
            ) : filteredDiscover.length === 0 ? (
              <div className="text-center py-10">
                <p className="text-gray-500 text-sm">
                  {searchTerm
                    ? 'Sin resultados para tu busqueda.'
                    : 'No hay tokens disponibles.'}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredDiscover.map((token) => {
                  const status = getTokenStatus(token.address);
                  const isBridged = token.type === 'bridged';
                  const isNativeTuxa = token.type === 'native';
                  return (
                    <div
                      key={token.address}
                      className="bg-gray-900 border border-white/5 rounded-2xl p-4 flex items-center justify-between"
                    >
                      <div className="flex items-center space-x-3">
                        <TokenIcon
                          address={token.address}
                          symbol={token.symbol}
                          logoURI={token.logoURI}
                          size={40}
                        />
                        <div>
                          <div className="flex items-center space-x-2 flex-wrap">
                            <p className="font-bold text-sm">{token.symbol}</p>
                            {isBridged && (
                              <span className="text-[9px] bg-blue-500/20 text-blue-400 px-1.5 py-0.5 rounded">
                                Puenteado
                              </span>
                            )}
                            {isNativeTuxa && (
                              <span className="text-[9px] bg-purple-500/20 text-purple-400 px-1.5 py-0.5 rounded">
                                Nativo Tuxachain
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-400">{token.name}</p>
                        </div>
                      </div>

                      {status === 'tracked' ? (
                        <button
                          disabled
                          className="px-4 py-2 rounded-xl text-xs font-bold bg-gray-800 text-gray-500 cursor-not-allowed shrink-0"
                        >
                          Importado
                        </button>
                      ) : status === 'hidden' ? (
                        <button
                          onClick={() => handleImportDiscover(token)}
                          className="px-4 py-2 rounded-xl text-xs font-bold bg-yellow-500/20 text-yellow-400 hover:bg-yellow-500/30 transition-colors flex items-center space-x-1 shrink-0"
                        >
                          Mostrar
                        </button>
                      ) : (
                        <button
                          onClick={() => handleImportDiscover(token)}
                          className="px-4 py-2 rounded-xl text-xs font-bold bg-purple-600/20 text-purple-400 hover:bg-purple-600/40 transition-colors shrink-0"
                        >
                          Importar
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'custom' && (
          <div className="space-y-6">
            <p className="text-sm text-gray-400">
              Pega la direccion del contrato (ERC-20) para importar un token de forma manual.
            </p>

            {customError && (
              <div className="bg-red-500/10 border border-red-500/20 text-red-400 p-3 rounded-xl text-xs flex items-center gap-2">
                <AlertCircle size={16} /> {customError}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="text-xs text-gray-400 mb-1 block">
                  Direccion del Contrato
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={customAddress}
                    onChange={handleCustomAddressChange}
                    placeholder="0x..."
                    className="w-full bg-gray-900 border border-white/10 rounded-xl p-4 pr-12 text-sm font-mono focus:ring-1 focus:ring-purple-500 outline-none"
                  />
                  <button
                    onClick={async () => {
                      const text = await navigator.clipboard.readText();
                      setCustomAddress(text);
                      if (isAddress(text)) fetchCustomToken(text);
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-gray-400 hover:text-white bg-gray-800 rounded-lg"
                  >
                    <Clipboard size={18} />
                  </button>
                </div>
              </div>

              {isLoading && (
                <div className="text-center text-purple-400 text-sm animate-pulse">
                  Buscando datos del token...
                </div>
              )}

              {customTokenData && !isLoading && (
                <>
                  <div className="bg-gray-900 border border-white/10 rounded-2xl p-5">
                    <div className="flex items-center space-x-4 mb-4">
                      <TokenIcon
                        address={customTokenData.address}
                        symbol={customTokenData.symbol}
                        logoURI={customLogoDataUri}
                        size={48}
                      />
                      <div>
                        <h3 className="font-bold text-lg">
                          {customTokenData.name}
                        </h3>
                        <p className="text-sm text-gray-400">
                          {customTokenData.symbol}
                        </p>
                      </div>
                    </div>
                    <div className="space-y-2 text-sm border-t border-white/5 pt-4">
                      <div className="flex justify-between">
                        <span className="text-gray-500">Decimales</span>
                        <span className="font-mono">
                          {customTokenData.decimals}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-500">Suministro Total</span>
                        <span className="font-mono">
                          {parseFloat(customTokenData.totalSupply).toLocaleString(
                            'es-ES',
                            { maximumFractionDigits: 2 }
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs text-gray-400 mb-1 block">
                      Logo del Token (Opcional - archivo .svg)
                    </label>

                    {!customLogoDataUri ? (
                      <div className="bg-gray-900 border border-dashed border-gray-700 rounded-xl p-4 text-center">
                        <Upload
                          size={24}
                          className="mx-auto text-gray-500 mb-2"
                        />
                        <p className="text-xs text-gray-400 mb-2">
                          Sube un logo en formato .svg (max. 100 KB)
                        </p>
                        <input
                          ref={fileInputRef}
                          type="file"
                          onChange={handleLogoFileChange}
                          className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-purple-600/20 file:text-purple-400 hover:file:bg-purple-600/40 cursor-pointer"
                        />
                      </div>
                    ) : (
                      <div className="bg-gray-900 border border-white/10 rounded-xl p-4 flex items-center justify-between">
                        <div className="flex items-center space-x-3">
                          <img
                            src={customLogoDataUri}
                            alt="Logo"
                            className="w-12 h-12 rounded-full bg-gray-800 object-contain"
                          />
                          <p className="text-xs text-green-400">
                            Logo cargado correctamente
                          </p>
                        </div>
                        <button
                          onClick={handleRemoveLogo}
                          className="p-2 text-gray-400 hover:text-red-400 bg-gray-800 rounded-lg"
                          aria-label="Quitar logo"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    )}

                    {logoError && (
                      <p className="text-xs text-red-400 mt-1 flex items-center gap-1">
                        <AlertCircle size={12} /> {logoError}
                      </p>
                    )}
                  </div>

                  <div className="flex items-start space-x-3 bg-red-500/10 border border-red-500/20 p-3 rounded-xl">
                    <AlertCircle
                      size={20}
                      className="text-red-400 shrink-0 mt-0.5"
                    />
                    <p className="text-xs text-red-200">
                      Asegurate de confiar en el emisor. Cualquiera puede crear un token con el mismo nombre.
                    </p>
                  </div>

                  <button
                    onClick={handleImportCustom}
                    className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-4 rounded-xl transition-all flex items-center justify-center space-x-2"
                  >
                    <CheckCircle2 size={20} />
                    <span>Importar Token</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
