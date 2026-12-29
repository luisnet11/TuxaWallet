/**
 * ============================================================================
 *  TUXAWALLET — Calldata Decoder Service (NUEVO)
 * ============================================================================
 *  Propósito: Decodificar `data` de una tx para mostrar en el modal de
 *             aprobación información legible en vez de bytes hex.
 *
 *  FUNCIONALIDAD:
 *    - Detecta tx nativa (value > 0, data vacío)
 *    - Detecta selector (primeros 4 bytes)
 *    - Decodifica métodos ERC-20 / ERC-721 / WETH comunes con viem
 *    - Marca "isUnlimited" si approve con maxUint256 o ≥ UNLIMITED_THRESHOLD
 *    - Marca "isOpaque" si selector desconocido (alto riesgo)
 *    - Genera warnings legibles para el UI
 *
 *  MÉTODOS SOPORTADOS:
 *    - approve(address,uint256)              [ERC-20]
 *    - transfer(address,uint256)             [ERC-20]
 *    - transferFrom(address,address,uint256)
 *    - increaseAllowance(address,uint256)
 *    - decreaseAllowance(address,uint256)
 *    - setApprovalForAll(address,bool)       [ERC-721]
 *    - deposit() / withdraw(uint256)         [WETH]
 *    - permit(...)                           [EIP-2612 — riesgo silencioso]
 *
 *  RETURN SHAPE:
 *    {
 *      method: string,
 *      label: string,
 *      args: array | null,
 *      decoded: { functionName, args } | null,
 *      isUnlimited: boolean,
 *      isOpaque: boolean,
 *      dangerLevel: 'low' | 'medium' | 'high',
 *      warnings: string[],
 *      selector: string | null,
 *    }
 *
 *  NOTA DE FORMATO:
 *    El caller (ApprovalModal) debe formatear `args` con decimals conocidos
 *    del token (via TOKEN_MAP / trackedTokens) para mostrar "X USDT" en vez
 *    de "1000000000000000000". El decoder es currency-agnostic.
 * ============================================================================
 */

import { decodeFunctionData, parseAbi } from 'viem';

const MAX_UINT256 = 2n ** 256n - 1n;
// Threshold — valores ≥ 1e30 son efectivamente ilimitados para casi cualquier token
const UNLIMITED_THRESHOLD = 10n ** 30n;

const COMMON_ABI = parseAbi([
  'function approve(address spender, uint256 amount)',
  'function transfer(address to, uint256 amount)',
  'function transferFrom(address from, address to, uint256 amount)',
  'function increaseAllowance(address spender, uint256 addedValue)',
  'function decreaseAllowance(address spender, uint256 subtractedValue)',
  'function setApprovalForAll(address operator, bool approved)',
  'function deposit()',
  'function withdraw(uint256 amount)',
  'function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)',
]);

const SELECTOR_META = {
  '0x095ea7b3': { name: 'approve', dangerLevel: 'medium' },
  '0xa9059cbb': { name: 'transfer', dangerLevel: 'low' },
  '0x23b872dd': { name: 'transferFrom', dangerLevel: 'medium' },
  '0x39509351': { name: 'increaseAllowance', dangerLevel: 'medium' },
  '0xa457c2d7': { name: 'decreaseAllowance', dangerLevel: 'low' },
  '0xa22cb465': { name: 'setApprovalForAll', dangerLevel: 'high' },
  '0xd0e30db0': { name: 'deposit', dangerLevel: 'low' },
  '0x2e1a7d4d': { name: 'withdraw', dangerLevel: 'low' },
  '0xd505accf': { name: 'permit', dangerLevel: 'high' },
};

function getHumanLabel(fnName) {
  const labels = {
    approve: 'Aprobar gasto de token',
    transfer: 'Transferir token',
    transferFrom: 'Transferir token (en nombre de)',
    increaseAllowance: 'Incrementar autorización de gasto',
    decreaseAllowance: 'Reducir autorización de gasto',
    setApprovalForAll: 'Aprobar gestión de colección NFT',
    deposit: 'Depositar (wrap)',
    withdraw: 'Retirar (unwrap)',
    permit: 'Aprobar vía firma (EIP-2612)',
    native_transfer: 'Envío nativo',
    empty_call: 'Llamada sin datos',
    unknown: 'Calldata opaco',
  };
  return labels[fnName] || fnName;
}

export function decodeTxData({ data, value, to = null, chainId = null }) {
  const dataLower = (data || '0x').toLowerCase();

  // Detect native value
  let hasValue = false;
  if (value !== undefined && value !== null && value !== '0' && value !== 0) {
    try {
      hasValue = BigInt(value) > 0n;
    } catch {
      hasValue = false;
    }
  }

  // Native transfer: value > 0, no data
  if ((!dataLower || dataLower === '0x') && hasValue) {
    return {
      method: 'native_transfer',
      label: getHumanLabel('native_transfer'),
      args: null,
      decoded: null,
      isUnlimited: false,
      isOpaque: false,
      dangerLevel: 'low',
      warnings: [],
      selector: null,
    };
  }

  // Call with no data
  if (!dataLower || dataLower === '0x') {
    return {
      method: 'empty_call',
      label: getHumanLabel('empty_call'),
      args: null,
      decoded: null,
      isUnlimited: false,
      isOpaque: false,
      dangerLevel: 'low',
      warnings: [],
      selector: null,
    };
  }

  const selector = dataLower.slice(0, 10);
  const known = SELECTOR_META[selector];

  // Unknown selector → opaque calldata (high risk)
  if (!known) {
    return {
      method: 'unknown',
      label: getHumanLabel('unknown'),
      args: null,
      decoded: null,
      isUnlimited: false,
      isOpaque: true,
      dangerLevel: 'high',
      warnings: ['Calldata no decodificable — método desconocido, alto riesgo'],
      selector,
    };
  }

  // Decode with known ABI
  try {
    const decoded = decodeFunctionData({
      abi: COMMON_ABI,
      data: dataLower,
    });

    const fnName = decoded.functionName;
    const args = decoded.args;
    const warnings = [];
    let isUnlimited = false;

    // Special: approve / increaseAllowance unlimited detection
    if (fnName === 'approve' || fnName === 'increaseAllowance') {
      const amount = args?.[1];
      if (amount !== undefined) {
        try {
          const amtBig = typeof amount === 'bigint' ? amount : BigInt(amount);
          if (amtBig === MAX_UINT256 || amtBig >= UNLIMITED_THRESHOLD) {
            isUnlimited = true;
            warnings.push(
              fnName === 'approve'
                ? 'Aprobación ILIMITADA (maxUint256) — esta DApp podrá gastar todo tu saldo sin nueva autorización'
                : 'Incremento ILIMITADO de autorización — la DApp podrá gastar todo tu saldo'
            );
          }
        } catch {
          /* noop */
        }
      }
    }

    // Special: setApprovalForAll
    if (fnName === 'setApprovalForAll') {
      if (args?.[1] === true) {
        warnings.push(
          'Autoriza a esta DApp a gestionar TODOS tus tokens de la colección NFT'
        );
      }
    }

    // Special: permit (EIP-2612 — silent approval via signature)
    if (fnName === 'permit') {
      const permitValue = args?.[2];
      if (permitValue !== undefined) {
        try {
          const valBig =
            typeof permitValue === 'bigint' ? permitValue : BigInt(permitValue);
          if (valBig === MAX_UINT256 || valBig >= UNLIMITED_THRESHOLD) {
            isUnlimited = true;
          }
        } catch {
          /* noop */
        }
      }
      warnings.push(
        'Aprobación por firma (EIP-2612) — revisa el monto antes de confirmar'
      );
    }

    return {
      method: fnName,
      label: getHumanLabel(fnName),
      args,
      decoded: { functionName: fnName, args },
      isUnlimited,
      isOpaque: false,
      dangerLevel: isUnlimited ? 'high' : known.dangerLevel,
      warnings,
      selector,
    };
  } catch (err) {
    // Known selector but decode failed (malformed calldata)
    return {
      method: known.name,
      label: getHumanLabel(known.name),
      args: null,
      decoded: null,
      isUnlimited: false,
      isOpaque: false,
      dangerLevel: known.dangerLevel,
      warnings: ['No se pudo decodificar el calldata del método conocido'],
      selector,
      decodeError: err?.message || 'decode failed',
    };
  }
}
