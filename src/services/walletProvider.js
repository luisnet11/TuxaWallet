/**
 * ============================================================================
 *  TUXAWALLET — Adaptador EIP-1193 (window.tuxachain) — v7 (M8.5: locked → modal)
 * ============================================================================
 *  CAMBIOS v7 (M8.5 — Inquiry 1: wallet bloqueada notifica DApps):
 *    - CAMBIO FILOSOFÍA: el lock NO impide que el usuario vea la solicitud.
 *      El password es el gate real (ApprovalModal pide unlock). Antes:
 *      _requireSession rechazaba con 4100 cuando locked → DApp nunca notificada.
 *    - _watchStore: al lockear NO limpia _connected (la conexión TTL 30min
 *      se preserva). Solo emit accountsChanged([]) + cancel() (C3 intacto).
 *    - _requireSession RELAJADO: valida vaultBlob + isConnected + address en
 *      vault. Permite locked. Retorna { store, account } (account del vault).
 *    - NEW _requireUnlockedSession(origin, accountIndex) ESTRICTO: valida
 *      isUnlocked + mnemonicSession + account en vault. Post-modal (C3 fix).
 *    - NEW _resolveVaultAccount(address?): resuelve address → {address, name,
 *      index} desde vaultBlob.accounts. Soporta address de cualquier cuenta
 *      visible (no solo activeAccount) → firma con su index.
 *    - eth_requestAccounts: acepta locked → modal (con password via ApprovalModal).
 *      Caso "ya conectada pero locked" → modal con flag reconnect (título
 *      "Desbloquear billetera").
 *    - Post-modal: deriva privateKey con preSession.account.index (correcto
 *      aunque activeAccount cambie tras unlock).
 *    - C3 (auto-lock durante modal) y C4 (structuredClone EIP-712) intactos.
 *
 *  CAMBIOS v6 (M8): chainId OBLIGATORIO + permitSpender/permit2 en readable.
 *  CAMBIOS v5 (Bloque 2): C3 + C4 fixes.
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

const PERMISSION_TTL_MS = 30 * 60 * 1000;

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

  return {
    address: tokenAddress,
    symbol: '???',
    name: 'Token desconocido',
    decimals: 18,
    verified: false,
    isNative: false,
  };
}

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
    // ⚠️ Deuda técnica (fix M6 en Bloque B): hoy retorna ok:true en error.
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
    this._connected = new Map();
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
        // ← CAMBIO M8.5: NO limpiar _connected al lockear.
        // Motivo: la DApp sigue "conectada" (TTL 30min) — si el user está
        // locked y la DApp pide sign, debe aparecer modal con password, no
        // rechazo "Conecta primero...". Estándar MetaMask.
        // La notificación a la DApp sigue: emit accountsChanged([]) para que
        // sepa que la cuenta quedó inaccesible. Y cancel() (C3 fix) sigue
        // activo: si había un modal abierto cuando auto-lock disparó, se
        // rechaza la solicitud pendiente.
        this._emit('accountsChanged', []);
        useApprovalStore.getState().cancel();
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
        // Estándar MetaMask: [] cuando locked (la DApp debe llamar eth_requestAccounts).
        return store.isUnlocked && store.activeAccount && this.isConnected(origin)
          ? [store.activeAccount.address]
          : [];

      case 'eth_requestAccounts': {
        // ← CAMBIO M8.5: acepta locked. Solo vaultBlob es prerequisito.
        if (!store.vaultBlob) {
          throw E.UNAUTHORIZED('Billetera no configurada.');
        }

        const alreadyConnected = this.isConnected(origin);
        const needsModal = !store.isUnlocked || !alreadyConnected;

        if (needsModal) {
          // Resolver cuenta target para display (activeAccount si unlocked, sino firstVisible)
          const targetAccount = this._resolveVaultAccount(undefined);
          if (!targetAccount) {
            throw E.UNAUTHORIZED('No hay cuentas visibles en la billetera.');
          }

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
              address: targetAccount.address,
              name: targetAccount.name,
              index: targetAccount.index,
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
            // ← NEW M8.5: para copy diferencial del modal
            // (alreadyConnected && locked → "Desbloquear billetera" vs "Conectar")
            reconnect: alreadyConnected,
          });
          // ApprovalModal pide password si !isUnlocked → unlockExistingWallet
          // setea isUnlocked + activeAccount + mnemonicSession en store.
        }

        // Post-modal (o ya unlocked+connected): verificar estado
        const storeAfter = useWalletStore.getState();
        if (!storeAfter.isUnlocked || !storeAfter.activeAccount) {
          throw E.UNAUTHORIZED('No se pudo desbloquear la billetera.');
        }

        if (!this._connected.has(origin)) {
          this._connected.set(origin, Date.now());
          this._emit('connect', { chainId: TUXACHAIN_CHAIN_ID_HEX });
          this._notifyConnectedChange();
        }

        return [storeAfter.activeAccount.address];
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

  /**
   * ← NEW M8.5: resuelve una address a su cuenta del vault.
   *
   * Casos:
   *   - address = undefined → activeAccount si unlocked; sino firstVisible
   *   - address con match visible en vault → retorna esa cuenta
   *   - address hidden o no encontrada → null (caller lanza UNAUTHORIZED)
   *   - address malformada → null
   *
   * Retorna { address, name, index } o null.
   */
  _resolveVaultAccount(address) {
    const store = useWalletStore.getState();
    const vault = Array.isArray(store.vaultBlob?.accounts)
      ? store.vaultBlob.accounts
      : [];
    if (vault.length === 0) return null;

    const makeAccount = (a) => ({
      address: a.address,
      name: a.name || `Cuenta ${a.index}`,
      index: a.index,
    });

    if (!address) {
      if (store.isUnlocked && store.activeAccount) {
        const found = vault.find(
          (a) => a.address.toLowerCase() === store.activeAccount.address.toLowerCase()
        );
        if (found) return makeAccount(found);
      }
      const first = vault.find((a) => !a.hidden) || vault[0];
      return first ? makeAccount(first) : null;
    }

    if (!isAddress(address)) return null;
    const found = vault.find(
      (a) =>
        a.address.toLowerCase() === address.toLowerCase() &&
        !a.hidden
    );
    return found ? makeAccount(found) : null;
  }

  /**
   * ← CAMBIO M8.5: _requireSession RELAJADO.
   *
   * Antes: exigía isUnlocked + mnemonicSession + activeAccount (rechazo 4100
   * si locked). Ahora: solo valida vaultBlob + isConnected + address en vault.
   * Permite que el modal se muestre aún locked (el password es el gate real).
   *
   * Retorna { store, account: { address, name, index } } (account del vault).
   */
  _requireSession(origin, address) {
    const store = useWalletStore.getState();
    if (!store.vaultBlob) {
      throw E.UNAUTHORIZED('Billetera no configurada.');
    }
    if (!this.isConnected(origin)) {
      throw E.UNAUTHORIZED('Conecta primero con eth_requestAccounts.');
    }
    const account = this._resolveVaultAccount(address);
    if (!account) {
      throw E.UNAUTHORIZED(
        'La dirección no corresponde a una cuenta visible de la billetera.'
      );
    }
    return { store, account };
  }

  /**
   * ← NEW M8.5: _requireUnlockedSession ESTRICTO (post-modal).
   *
   * Defensa en profundidad + C3 fix. Si wallet lockeó durante el modal,
   * _watchStore.cancel() cierra el modal con reject antes de llegar aquí.
   * Si unlock sucedió en modal (ApprovalModal.handleApprove → unlockExistingWallet),
   * esta verificación pasa.
   *
   * Recibe accountIndex del preSession (para mantener la firma con la address
   * original aunque activeAccount cambie tras unlock).
   */
  _requireUnlockedSession(origin, accountIndex) {
    const store = useWalletStore.getState();
    if (!store.isUnlocked || !store.mnemonicSession) {
      throw E.UNAUTHORIZED('Billetera bloqueada. Desbloquea para firmar.');
    }
    if (!this.isConnected(origin)) {
      throw E.UNAUTHORIZED('Conecta primero con eth_requestAccounts.');
    }
    const vault = Array.isArray(store.vaultBlob?.accounts)
      ? store.vaultBlob.accounts
      : [];
    const acc = vault.find((a) => a.index === accountIndex && !a.hidden);
    if (!acc) {
      throw E.UNAUTHORIZED('Cuenta no disponible para firmar.');
    }
    return {
      store,
      account: {
        address: acc.address,
        name: acc.name || `Cuenta ${acc.index}`,
        index: acc.index,
      },
    };
  }

  async _requestApproval(payload) {
    const ok = await useApprovalStore.getState().request(payload);
    if (!ok) throw E.REJECTED();
  }

  async _personalSign(params, origin) {
    const [message, address] = Array.isArray(params) ? params : [];
    if (!isHex(message))
      throw E.INVALID('personal_sign requiere el mensaje en hexadecimal (0x…).');

    // ← CAMBIO M8.5: _requireSession relajado → permite locked
    const preSession = this._requireSession(origin, address);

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
      // ← CAMBIO M8.5: account viene del vault (resuelto por address)
      account: preSession.account,
      messageType: 'personal_sign',
      readable: { message: text, isBinary },
      raw: { message },
      risks,
      dangerous,
    });

    // ← CAMBIO M8.5: _requireUnlockedSession (estricto, post-modal C3)
    const postSession = this._requireUnlockedSession(
      origin,
      preSession.account.index
    );

    // ← CAMBIO M8.5: derivar con preSession.account.index (address pedida),
    // NO con activeAccount.index (que pudo cambiar tras unlock).
    const { privateKey } = deriveAccount(
      postSession.store.mnemonicSession,
      preSession.account.index
    );
    return privateKeyToAccount(privateKey).signMessage({
      message: { raw: message },
    });
  }

  async _signTypedData(params, origin) {
    const [address, typedDataInput] = Array.isArray(params) ? params : [];

    // ← CAMBIO M8.5: _requireSession relajado → permite locked
    const preSession = this._requireSession(origin, address);

    // ← FIX C4: snapshot profundo ANTES de parsear
    let parsedInput;
    try {
      parsedInput =
        typeof typedDataInput === 'string'
          ? JSON.parse(typedDataInput)
          : typedDataInput;
    } catch {
      throw E.INVALID('Typed data no es JSON válido.');
    }

    let snapshot;
    try {
      snapshot = structuredClone(parsedInput);
    } catch {
      throw E.INVALID('Typed data contiene valores no clonables.');
    }

    const parsed = parseEip712(snapshot);
    if (!parsed.valid) {
      throw E.INVALID(parsed.error || 'Typed data inválido');
    }

    // ← FIX M8: chainId OBLIGATORIO (mantenido de v6)
    if (!Number.isFinite(parsed.chainId)) {
      throw rpcError(
        4901,
        'Typed data sin chainId válido en domain. TuxaWallet requiere chainId numérico en todas las firmas EIP-712 por seguridad.'
      );
    }
    if (parsed.chainId !== TUXACHAIN_CHAIN_ID) {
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
      // ← CAMBIO M8.5: account viene del vault
      account: preSession.account,
      messageType: 'eth_signTypedData_v4',
      readable: {
        primaryType: parsed.primaryType,
        action: parsed.action,
        description: parsed.description,
        message: parsed.message,
        nonce: parsed.nonce,
        deadline: parsed.deadline,
        permitValue: parsed.permitValue,
        permitSpender: parsed.permitSpender,
        permit2: parsed.permit2,
        isUnlimited: parsed.isUnlimited,
        domain: parsed.domain,
      },
      raw: { typedData: snapshot },
      risks,
      dangerous,
    });

    // ← CAMBIO M8.5: _requireUnlockedSession (estricto, post-modal C3)
    const postSession = this._requireUnlockedSession(
      origin,
      preSession.account.index
    );

    const { privateKey } = deriveAccount(
      postSession.store.mnemonicSession,
      preSession.account.index
    );
    const account = privateKeyToAccount(privateKey);

    const sanitizedTypes = { ...snapshot.types };
    delete sanitizedTypes.EIP712Domain;

    return account.signTypedData({
      domain: snapshot.domain,
      types: sanitizedTypes,
      primaryType: snapshot.primaryType,
      message: snapshot.message,
    });
  }

  async _sendTransaction(params, origin) {
    const tx = Array.isArray(params) ? params[0] : null;
    if (!tx || typeof tx !== 'object')
      throw E.INVALID('Falta el objeto de transacción.');

    // ← CAMBIO M8.5: _requireSession relajado → permite locked
    const preSession = this._requireSession(origin, tx.from);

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

    const originInfo = parseOrigin(origin);
    const decoded = decodeTxData({
      data,
      value,
      to: tx.to,
      chainId: TUXACHAIN_CHAIN_ID,
    });

    const storeBefore = preSession.store;
    let tokenInfo;
    if (
      decoded.method === 'native_transfer' ||
      decoded.method === 'empty_call'
    ) {
      tokenInfo = getTokenInfo(null, storeBefore.trackedTokens);
    } else if (
      decoded.method === 'approve' ||
      decoded.method === 'transfer' ||
      decoded.method === 'transferFrom' ||
      decoded.method === 'increaseAllowance' ||
      decoded.method === 'decreaseAllowance' ||
      decoded.method === 'permit'
    ) {
      tokenInfo = getTokenInfo(tx.to, storeBefore.trackedTokens);
    } else {
      tokenInfo = getTokenInfo(null, storeBefore.trackedTokens);
    }

    const gasCheck = await checkGasFeasibility(
      preSession.account,
      value,
      tx.gas,
      tx.gasPrice
    );

    const risks = [...decoded.warnings];
    let dangerous = decoded.dangerous || decoded.dangerLevel === 'high';
    if (originInfo.warning) {
      risks.push(originInfo.warningMessage);
      dangerous = true;
    }
    if (decoded.isOpaque) dangerous = true;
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
      // ← CAMBIO M8.5: account viene del vault
      account: preSession.account,
      to: prepared.to,
      value: value.toString(),
      valueEth: formatEther(value),
      decoded,
      tokenInfo,
      gasCheck,
      risks,
      dangerous,
    });

    // ← CAMBIO M8.5: _requireUnlockedSession (estricto, post-modal C3)
    const postSession = this._requireUnlockedSession(
      origin,
      preSession.account.index
    );

    const { privateKey } = deriveAccount(
      postSession.store.mnemonicSession,
      preSession.account.index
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
