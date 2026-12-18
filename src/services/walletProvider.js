/**
 * ============================================================================
 *  TUXAWALLET — Adaptador EIP-1193 (window.tuxachain) — v3
 * ============================================================================
 *  CAMBIOS v3 (Tier 2 — Items 9, 10a, 10b):
 *    - Item 10a: _connected pasa de Set a Map<origin, connectedAt>.
 *      Nuevo método isConnected(origin) con TTL de 30 minutos.
 *      Todos los checks de permisos usan isConnected() (auto-expira).
 *    - Item 10b: Nuevos métodos disconnect(origin), disconnectAll().
 *      Sincroniza con useProviderPermissionsStore para que Settings
 *      muestre las DApps conectadas en tiempo real.
 *    - Item 9: _approve recibe `kind` ('connect'|'sign'|'send') para que
 *      ApprovalModal decida si pedir contraseña en modo paranoico.
 * ============================================================================
 */
import { getAddress, hexToBigInt, hexToString, formatEther, isAddress, isHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { useWalletStore } from '../store/useWalletStore.js';
import { useApprovalStore } from '../store/useApprovalStore.js';
import { useProviderPermissionsStore } from '../store/useProviderPermissionsStore.js';
import { createTuxaWalletClient, getTuxaPublicClient } from './viemClient.js';
import { deriveAccount } from '../vault/walletVault.js';
import { TUXACHAIN_CHAIN_ID_HEX, TUXACHAIN_CHAIN_ID } from './tuxachain.config.js';

const PERMISSION_TTL_MS = 30 * 60 * 1000; // 30 min

class ProviderRpcError extends Error {
  constructor(code, message) { super(message); this.name = 'ProviderRpcError'; this.code = code; }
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

const short = (s, n = 400) => (String(s).length > n ? `${String(s).slice(0, n)}…` : String(s));
const printable = (s) => /^[\x20-\x7E\n\r\t\u00A0-\uFFFF]*$/.test(s);

class TuxaProvider {
  constructor() {
    this.isTuxaWallet = true;
    this._listeners = new Map();
    this._connected = new Map(); // Map<origin, connectedAt>
    this._watchStore();
  }

  /* ------------------------------ permisos ------------------------------ */
  /** Verifica si el origen tiene permiso vigente (auto-expira por TTL). */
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

  /** Sincroniza estado de DApps conectadas con el store de UI. */
  _notifyConnectedChange() {
    const dapps = Array.from(this._connected.entries()).map(([origin, connectedAt]) => ({
      origin,
      connectedAt,
    }));
    useProviderPermissionsStore.getState().setConnectedDapps(dapps);
  }

  /** Revoca permiso de una DApp individual. */
  disconnect(origin) {
    if (!this._connected.has(origin)) return;
    this._connected.delete(origin);
    this._emit('accountsChanged', []);
    this._notifyConnectedChange();
  }

  /** Revoca permisos de todas las DApps. */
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
  once(event, fn) { const w = (...a) => { this.removeListener(event, w); fn(...a); }; return this.on(event, w); }
  removeListener(event, fn) { this._listeners.get(event)?.delete(fn); return this; }
  off(event, fn) { return this.removeListener(event, fn); }
  _emit(event, payload) {
    this._listeners.get(event)?.forEach((fn) => {
      try { fn(payload); } catch (e) {
        console.error('[TuxaWallet] Provider listener error:', e?.message || 'unknown');
      }
    });
  }
  _watchStore() {
    useWalletStore.subscribe((s, prev) => {
      if (prev.isUnlocked && !s.isUnlocked) {
        this._connected.clear();
        this._emit('accountsChanged', []);
        this._notifyConnectedChange(); // ← NUEVO: sincronizar UI al bloquear
      } else if (s.isUnlocked && s.activeAccount?.address !== prev.activeAccount?.address && this._connected.size) {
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
      case 'eth_chainId': return TUXACHAIN_CHAIN_ID_HEX;
      case 'net_version': return String(TUXACHAIN_CHAIN_ID);

      case 'eth_accounts':
        // ← CAMBIO: usa isConnected (con TTL)
        return store.isUnlocked && store.activeAccount && this.isConnected(origin)
          ? [store.activeAccount.address] : [];

      case 'eth_requestAccounts': {
        if (!store.isUnlocked || !store.activeAccount) throw E.UNAUTHORIZED('Billetera bloqueada.');
        if (!this.isConnected(origin)) {
          await this._approve('Conectar con TuxaWallet', origin, [
            ['Cuenta', store.activeAccount.address],
            ['Red', 'Tuxachain'],
          ], 'connect');
          this._connected.set(origin, Date.now());
          this._emit('connect', { chainId: TUXACHAIN_CHAIN_ID_HEX });
          this._notifyConnectedChange();
        }
        return [store.activeAccount.address];
      }

      case 'personal_sign': return this._personalSign(params, origin);
      case 'eth_sendTransaction': return this._sendTransaction(params, origin);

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
  async _approve(title, origin, lines, kind = 'connect') {
    const ok = await useApprovalStore.getState().request({
      title,
      origin,
      lines: lines.map(([k, v]) => [k, short(v)]),
      kind,
    });
    if (!ok) throw E.REJECTED();
  }

  _requireSession(origin, address) {
    const store = useWalletStore.getState();
    if (!store.isUnlocked || !store.mnemonicSession || !store.activeAccount)
      throw E.UNAUTHORIZED('Billetera bloqueada.');
    // ← CAMBIO: usa isConnected (con TTL)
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

    let text;
    try { text = hexToString(message); } catch { text = null; }
    await this._approve('Firmar mensaje', origin, [
      ['Cuenta', store.activeAccount.address],
      ['Mensaje', text && printable(text) ? text : `(binario) ${message}`],
    ], 'sign'); // ← kind='sign'

    const { privateKey } = deriveAccount(store.mnemonicSession, store.activeAccount.index);
    return privateKeyToAccount(privateKey).signMessage({ message: { raw: message } });
  }

  async _sendTransaction(params, origin) {
    const tx = Array.isArray(params) ? params[0] : null;
    if (!tx || typeof tx !== 'object') throw E.INVALID('Falta el objeto de transacción.');
    const store = this._requireSession(origin, tx.from);

    if (!isAddress(tx.to)) throw E.INVALID('Destino inválido (no se admite creación de contratos).');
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
    const prepared = {
      to: getAddress(tx.to),
      value,
      data,
      type: 'legacy',
      gas: qty(tx.gas, 'gas'),
      gasPrice: qty(tx.gasPrice, 'gasPrice'),
    };

    await this._approve('Enviar transacción', origin, [
      ['De', store.activeAccount.address],
      ['Para', prepared.to],
      ['Valor', `${formatEther(value)} ETH`],
      ['Datos', data === '0x' ? '—' : `${data.slice(0, 10)} (${(data.length - 2) / 2} bytes)`],
      ['Red', 'Tuxachain'],
    ], 'send'); // ← kind='send'

    const { privateKey } = deriveAccount(store.mnemonicSession, store.activeAccount.index);
    const walletClient = createTuxaWalletClient(privateKeyToAccount(privateKey));
    return walletClient.sendTransaction(prepared);
  }

  async _read(method, params) {
    try {
      return await getTuxaPublicClient().request({ method, params: params ?? [] });
    } catch (err) {
      throw rpcError(err?.code ?? -32603, err?.shortMessage || err?.message || 'Error de RPC');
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
