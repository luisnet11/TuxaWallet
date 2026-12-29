/**
 * ============================================================================
 *  TUXAWALLET — Adaptador EIP-1193 (window.tuxachain) — v4 (ApprovalModal v2)
 * ============================================================================
 *  CAMBIOS v4:
 *    - NUEVO: `eth_signTypedData_v4` (EIP-712) — GAP crítico de DApps modernas.
 *    - REWRITE: `_approve` → `_requestApproval(payload)` con payload estructurado
 *      que incluye originInfo, decoded, risks, tokenInfo, gasCheck, etc.
 *    - Cada método (connect/sign/send) construye payload rico para el modal.
 *    - `_sendTransaction`: gas check + token lookup + calldata decode.
 *    - `_signTypedData`: parseEip712 + chainId validation + Permit detect.
 *    - `_personalSign`: extrae texto legible + printable check.
 *    - Anti-phishing: parseOrigin en todos los modales (punycode/homoglyph/etc.).
 *    - Keep: _connected Map con TTL 30min, disconnect/disconnectAll,
 *      _watchStore, _read, injectTuxaProvider.
 * ============================================================================
 */

import {
  getAddress,
  hexToBigInt,
  hexToString,
  formatEther,
  isAddress,
  isHex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { useWalletStore } from '../store/useWalletStore.js';
import { useApprovalStore } from '../store/useApprovalStore.js';
import { useProviderPermissionsStore } from '../store/useProviderPermissionsStore.js';
import { createTuxaWalletClient, getTuxaPublicClient } from './viemClient.js';
import { deriveAccount } from '../vault/walletVault.js';
import {
  TUXACHAIN_CHAIN_ID_HEX,
  TUXACHAIN_CHAIN_ID,
} from './tuxachain.config.js';
import { TOKEN_MAP } from '../config/tokens.config.js';
import { parseOrigin } from './dappOrigin.service.js';
import { decodeTxData } from './calldataDecoder.service.js';
import { parseEip712 } from './eip712Parser.service.js';

const PERMISSION_TTL_MS = 30 * 60 * 1000; // 30 min

class ProviderRpcError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ProviderRpcError';
    this.code = code;
  }
}
const rpcError = (code, msg) => new ProviderRpcError(code, msg);
const E = {
  REJECTED: () => rpcError(4001, 'El usuario rechazó la solicitud.'),
  UNAUTHORIZED: (m = 'Origen o cuenta no autorizados.') => rpcError(4100, m),
  UNSUPPORTED: (m) => rpcError(4200, `Método no soportado: ${m}`),
  INVALID: (m) => rpcError(-32602, m),
};

const READ_METHODS = new Set([
  'eth_blockNumber', 'eth_getBalance', 'eth_call', 'eth_estimateGas', 'eth_gasPrice',
  'eth_getCode', 'eth_getStorageAt', 'eth_getTransactionCount', 'eth_getTransactionByHash',
  'eth_getTransactionReceipt', 'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_getLogs',
  'eth_maxPriorityFeePerGas', 'web3_clientVersion',
]);

const printable = (s) => /^[\x20-\x7E\n\r\t\u00A0-\uFFFF]*$/.test(s);

/**
 * Resuelve token info desde TOKEN_MAP o trackedTokens.
 * Retorna null para native (el caller puede usar getNativeInfo()).
 */
function getTokenInfo(tokenAddress, trackedTokens) {
  if (!tokenAddress) {
    return {
      address: null,
      symbol: 'ETH',
      name: 'Ethereum',
      decimals: 18,
      verified: true,
      isNative: true,
    };
  }

  const lower = tokenAddress.toLowerCase();

  // Buscar en TOKEN_MAP (oficiales + punteados del registry)
  const official = TOKEN_MAP[lower];
  if (official && official.symbol) {
    return {
      address: tokenAddress,
      symbol: official.symbol,
      name: official.name || official.symbol,
      decimals: official.decimals ?? 18,
      verified: true,
      isNative: false,
    };
  }

  // Buscar en trackedTokens (comunidad importados)
  const tracked = (trackedTokens || []).find(
    (t) => (t.address || '').toLowerCase() === lower
  );
  if (tracked) {
    return {
      address: tokenAddress,
      symbol: tracked.symbol || '???',
      name: tracked.name || 'Unknown',
      decimals: tracked.decimals ?? 18,
      verified: !!tracked.verified,
      isNative: false,
    };
  }

  // No encontrado
  return {
    address: tokenAddress,
    symbol: '???',
    name: 'Token desconocido',
    decimals: 18,
    verified: false,
    isNative: false,
  };
}

/**
 * Verifica si hay saldo suficiente para gas + value.
 * Fail-open: si no se puede consultar, retorna ok=true.
 */
async function checkGasFeasibility(account, valueWei, gasLimitHex, gasPriceHex) {
  try {
    const publicClient = getTuxaPublicClient();
    const balance = await publicClient.getBalance({ address: account.address });
    const gasPrice =
      gasPriceHex !== undefined
        ? hexToBigInt(gasPriceHex)
        : await publicClient.getGasPrice();

    let gasLimit = null;
    if (gasLimitHex !== undefined) {
      gasLimit = hexToBigInt(gasLimitHex);
    }

    const isSubsidized = gasPrice === 0n;

    if (isSubsidized) {
      return {
        ok: balance >= valueWei,
        balanceWei: balance.toString(),
        gasPriceWei: '0',
        gasLimit: gasLimit ? gasLimit.toString() : null,
        neededWei: valueWei.toString(),
        isSubsidized: true,
      };
    }

    if (gasLimit === null) {
      // Sin gas limit → no podemos estimar. Asumir OK (el gas se estimará al enviar).
      return {
        ok: balance >= valueWei,
        balanceWei: balance.toString(),
        gasPriceWei: gasPrice.toString(),
        gasLimit: null,
        neededWei: valueWei.toString(),
        isSubsidized: false,
      };
    }

    const gasCost = gasLimit * gasPrice;
    const needed = valueWei + gasCost;
    return {
      ok: balance >= needed,
      balanceWei: balance.toString(),
      gasPriceWei: gasPrice.toString(),
      gasLimit: gasLimit.toString(),
      neededWei: needed.toString(),
      isSubsidized: false,
    };
  } catch (err) {
    // Fail-open
    return {
      ok: true,
      balanceWei: '0',
      gasPriceWei: '0',
      gasLimit: null,
      neededWei: '0',
      isSubsidized: true,
      error: err?.message || 'Gas check failed',
    };
  }
}

class TuxaProvider {
  constructor() {
    this.isTuxaWallet = true;
    this._listeners = new Map();
    this._connected = new Map(); // Map<origin, connectedAt>
    this._watchStore();
  }

  /* ------------------------------ permisos ------------------------------ */
  isConnected(origin) {
    const connectedAt = this._connected.get(origin);
    if (!connectedAt) return false;
    if (Date.now() - connectedAt > PERMISSION_TTL_MS) {
      this._connected.delete(origin);
      this._emit('accountsChanged', []);
      this._notifyConnectedChange();
      return false;
    }
    return true;
  }

  _notifyConnectedChange() {
    const dapps = Array.from(this._connected.entries()).map(
      ([origin, connectedAt]) => ({ origin, connectedAt })
    );
    useProviderPermissionsStore.getState().setConnectedDapps(dapps);
  }

  disconnect(origin) {
    if (!this._connected.has(origin)) return;
    this._connected.delete(origin);
    this._emit('accountsChanged', []);
    this._notifyConnectedChange();
  }

  disconnectAll() {
    if (this._connected.size === 0) return;
    this._connected.clear();
    this._emit('accountsChanged', []);
    this._notifyConnectedChange();
  }
    /* ------------------------------ eventos ------------------------------ */
  on(event, fn) {
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(fn);
    return this;
  }
  once(event, fn) {
    const w = (...a) => { this.removeListener(event, w); fn(...a); };
    return this.on(event, w);
  }
  removeListener(event, fn) {
    this._listeners.get(event)?.delete(fn);
    return this;
  }
  off(event, fn) {
    return this.removeListener(event, fn);
  }
  _emit(event, payload) {
    this._listeners.get(event)?.forEach((fn) => {
      try {
        fn(payload);
      } catch (e) {
        console.error('[TuxaWallet] Provider listener error:', e?.message || 'unknown');
      }
    });
  }
  _watchStore() {
    useWalletStore.subscribe((s, prev) => {
      if (prev.isUnlocked && !s.isUnlocked) {
        this._connected.clear();
        this._emit('accountsChanged', []);
        this._notifyConnectedChange();
      } else if (
        s.isUnlocked &&
        s.activeAccount?.address !== prev.activeAccount?.address &&
        this._connected.size
      ) {
        this._emit('accountsChanged', [s.activeAccount.address]);
      }
    });
  }

  /* ------------------------------ request ------------------------------ */
  async request(args) {
    if (!args || typeof args !== 'object' || typeof args.method !== 'string') {
      throw E.INVALID('request() requiere { method, params }.');
    }
    const { method, params } = args;
    const origin = window.location.origin;
    const store = useWalletStore.getState();

    switch (method) {
      case 'eth_chainId':
        return TUXACHAIN_CHAIN_ID_HEX;
      case 'net_version':
        return String(TUXACHAIN_CHAIN_ID);

      case 'eth_accounts':
        return store.isUnlocked && store.activeAccount && this.isConnected(origin)
          ? [store.activeAccount.address]
          : [];

      case 'eth_requestAccounts': {
        if (!store.isUnlocked || !store.activeAccount)
          throw E.UNAUTHORIZED('Billetera bloqueada.');
        if (!this.isConnected(origin)) {
          const originInfo = parseOrigin(origin);
          const risks = [];
          let dangerous = false;
          if (originInfo.warning) {
            risks.push(originInfo.warningMessage);
            dangerous = true;
          }
          await this._requestApproval({
            kind: 'connect',
            origin,
            originInfo,
            account: {
              address: store.activeAccount.address,
              name: store.activeAccount.name || `Cuenta ${store.activeAccount.index}`,
              index: store.activeAccount.index,
            },
            permissions: {
              can: [
                'Ver tu dirección de billetera',
                'Consultar saldo y actividad en Tuxachain',
                'Sugerir transacciones para firmar',
              ],
              cannot: [
                'Transferir fondos sin tu firma explícita',
                'Acceder a tu clave privada o semilla',
              ],
            },
            risks,
            dangerous,
          });
          this._connected.set(origin, Date.now());
          this._emit('connect', { chainId: TUXACHAIN_CHAIN_ID_HEX });
          this._notifyConnectedChange();
        }
        return [store.activeAccount.address];
      }

      case 'personal_sign':
        return this._personalSign(params, origin);

      case 'eth_signTypedData_v4':
        return this._signTypedData(params, origin);

      case 'eth_sendTransaction':
        return this._sendTransaction(params, origin);

      case 'wallet_switchEthereumChain': {
        const id = params?.[0]?.chainId;
        if (id !== undefined && Number(id) === TUXACHAIN_CHAIN_ID) return null;
        throw rpcError(4902, 'Red no reconocida: TuxaWallet solo opera en Tuxachain.');
      }
      case 'wallet_addEthereumChain': {
        const id = params?.[0]?.chainId;
        if (id !== undefined && Number(id) === TUXACHAIN_CHAIN_ID) return null;
        throw rpcError(4200, 'TuxaWallet no permite añadir otras redes.');
      }

      default:
        if (READ_METHODS.has(method)) return this._read(method, params);
        throw E.UNSUPPORTED(method);
    }
  }

  /* ------------------------------ internos ------------------------------ */
  async _requestApproval(payload) {
    const ok = await useApprovalStore.getState().request(payload);
    if (!ok) throw E.REJECTED();
  }

  _requireSession(origin, address) {
    const store = useWalletStore.getState();
    if (!store.isUnlocked || !store.mnemonicSession || !store.activeAccount)
      throw E.UNAUTHORIZED('Billetera bloqueada.');
    if (!this.isConnected(origin))
      throw E.UNAUTHORIZED('Conecta primero con eth_requestAccounts.');
    if (
      address !== undefined &&
      (!isAddress(address) ||
        address.toLowerCase() !== store.activeAccount.address.toLowerCase())
    ) {
      throw E.UNAUTHORIZED('La dirección no corresponde a la cuenta activa.');
    }
    return store;
  }

  async _personalSign(params, origin) {
    const [message, address] = Array.isArray(params) ? params : [];
    if (!isHex(message))
      throw E.INVALID('personal_sign requiere el mensaje en hexadecimal (0x…).');
    const store = this._requireSession(origin, address);

    let text = null;
    let isBinary = false;
    try {
      text = hexToString(message);
      if (!printable(text)) {
        isBinary = true;
        text = null;
      }
    } catch {
      isBinary = true;
    }

    const originInfo = parseOrigin(origin);
    const risks = [];
    let dangerous = false;
    if (originInfo.warning) {
      risks.push(originInfo.warningMessage);
      dangerous = true;
    }

    await this._requestApproval({
      kind: 'sign',
      origin,
      originInfo,
      account: {
        address: store.activeAccount.address,
        name: store.activeAccount.name || `Cuenta ${store.activeAccount.index}`,
        index: store.activeAccount.index,
      },
      messageType: 'personal_sign',
      readable: {
        message: text,
        isBinary,
      },
      raw: {
        message,
      },
      risks,
      dangerous,
    });

    const { privateKey } = deriveAccount(
      store.mnemonicSession,
      store.activeAccount.index
    );
    return privateKeyToAccount(privateKey).signMessage({
      message: { raw: message },
    });
  }

  async _signTypedData(params, origin) {
    const [address, typedDataInput] = Array.isArray(params) ? params : [];
    const store = this._requireSession(origin, address);

    // Parse & validate
    const parsed = parseEip712(typedDataInput);
    if (!parsed.valid) {
      throw E.INVALID(parsed.error || 'Typed data inválido');
    }

    // ChainId lock — critical security check
    if (parsed.chainId !== null && parsed.chainId !== TUXACHAIN_CHAIN_ID) {
      throw rpcError(
        4901,
        `ChainId del typed data (${parsed.chainId}) no coincide con Tuxachain (${TUXACHAIN_CHAIN_ID})`
      );
    }

    const originInfo = parseOrigin(origin);
    const risks = [...parsed.warnings];
    let dangerous = parsed.dangerous;
    if (originInfo.warning) {
      risks.push(originInfo.warningMessage);
      dangerous = true;
    }

    await this._requestApproval({
      kind: 'sign',
      origin,
      originInfo,
      account: {
        address: store.activeAccount.address,
        name: store.activeAccount.name || `Cuenta ${store.activeAccount.index}`,
        index: store.activeAccount.index,
      },
      messageType: 'eth_signTypedData_v4',
      readable: {
        primaryType: parsed.primaryType,
        action: parsed.action,
        description: parsed.description,
        message: parsed.message,
        nonce: parsed.nonce,
        deadline: parsed.deadline,
        permitValue: parsed.permitValue,
        isUnlimited: parsed.isUnlimited,
        domain: parsed.domain,
      },
      raw: {
        typedData: parsed.raw,
      },
      risks,
      dangerous,
    });

    const { privateKey } = deriveAccount(
      store.mnemonicSession,
      store.activeAccount.index
    );
    const account = privateKeyToAccount(privateKey);

    // viem requiere que `types` NO incluya EIP712Domain
    const typedDataForSign =
      typeof typedDataInput === 'string'
        ? JSON.parse(typedDataInput)
        : typedDataInput;
    const sanitizedTypes = { ...typedDataForSign.types };
    delete sanitizedTypes.EIP712Domain;

    return account.signTypedData({
      domain: typedDataForSign.domain,
      types: sanitizedTypes,
      primaryType: typedDataForSign.primaryType,
      message: typedDataForSign.message,
    });
  }

  async _sendTransaction(params, origin) {
    const tx = Array.isArray(params) ? params[0] : null;
    if (!tx || typeof tx !== 'object')
      throw E.INVALID('Falta el objeto de transacción.');
    const store = this._requireSession(origin, tx.from);

    if (!isAddress(tx.to))
      throw E.INVALID('Destino inválido (no se admite creación de contratos).');
    if (tx.chainId !== undefined && Number(tx.chainId) !== TUXACHAIN_CHAIN_ID) {
      throw rpcError(4901, 'La transacción apunta a otra red.');
    }

    const qty = (v, name) => {
      if (v === undefined) return undefined;
      if (!isHex(v)) throw E.INVALID(`${name} debe ser un hex (0x…).`);
      return hexToBigInt(v);
    };
    const data = tx.data ?? tx.input ?? '0x';
    if (!isHex(data)) throw E.INVALID('data debe ser un hex (0x…).');

    const value = qty(tx.value, 'value') ?? 0n;
    const gas = qty(tx.gas, 'gas');
    const gasPrice = qty(tx.gasPrice, 'gasPrice');

    const prepared = {
      to: getAddress(tx.to),
      value,
      data,
      type: 'legacy',
      gas,
      gasPrice,
    };

    // Origin info + calldata decode + token info
    const originInfo = parseOrigin(origin);
    const decoded = decodeTxData({
      data,
      value,
      to: tx.to,
      chainId: TUXACHAIN_CHAIN_ID,
    });

    // Token info: si method es native → ETH; si es token method → lookup por tx.to
    let tokenInfo;
    if (
      decoded.method === 'native_transfer' ||
      decoded.method === 'empty_call'
    ) {
      tokenInfo = getTokenInfo(null, store.trackedTokens);
    } else if (
      decoded.method === 'approve' ||
      decoded.method === 'transfer' ||
      decoded.method === 'transferFrom' ||
      decoded.method === 'increaseAllowance' ||
      decoded.method === 'decreaseAllowance' ||
      decoded.method === 'permit'
    ) {
      tokenInfo = getTokenInfo(tx.to, store.trackedTokens);
    } else {
      tokenInfo = getTokenInfo(null, store.trackedTokens);
    }

    // Gas check (before showing modal)
    const gasCheck = await checkGasFeasibility(
      store.activeAccount,
      value,
      tx.gas,
      tx.gasPrice
    );

    // Build risks array
    const risks = [...decoded.warnings];
    let dangerous = decoded.dangerous || decoded.dangerLevel === 'high';
    if (originInfo.warning) {
      risks.push(originInfo.warningMessage);
      dangerous = true;
    }
    if (decoded.isOpaque) {
      dangerous = true;
    }
    if (!tokenInfo.verified && tokenInfo.address) {
      risks.push('Contrato de token no verificado en TuxaWallet');
    }
    if (!gasCheck.ok) {
      risks.push('Saldo insuficiente para gas + value');
      dangerous = true;
    }

    await this._requestApproval({
      kind: 'send',
      origin,
      originInfo,
      account: {
        address: store.activeAccount.address,
        name: store.activeAccount.name || `Cuenta ${store.activeAccount.index}`,
        index: store.activeAccount.index,
      },
      to: prepared.to,
      value: value.toString(),
      valueEth: formatEther(value),
      decoded,
      tokenInfo,
      gasCheck,
      risks,
      dangerous,
    });

    const { privateKey } = deriveAccount(
      store.mnemonicSession,
      store.activeAccount.index
    );
    const walletClient = createTuxaWalletClient(
      privateKeyToAccount(privateKey)
    );
    return walletClient.sendTransaction(prepared);
  }

  async _read(method, params) {
    try {
      return await getTuxaPublicClient().request({
        method,
        params: params ?? [],
      });
    } catch (err) {
      throw rpcError(
        err?.code ?? -32603,
        err?.shortMessage || err?.message || 'Error de RPC'
      );
    }
  }
}

export const tuxaProvider = new TuxaProvider();

export function injectTuxaProvider() {
  if (typeof window === 'undefined') return;
  try {
    Object.defineProperty(window, 'tuxachain', {
      value: tuxaProvider,
      writable: false,
      configurable: import.meta.env.DEV,
      enumerable: true,
    });
  } catch {
    /* ya inyectado (HMR) */
  }
}
