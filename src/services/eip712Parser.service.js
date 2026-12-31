/**
 * ============================================================================
 *  TUXAWALLET — EIP-712 Parser Service (v2 — M8: Permit2 + spender)
 * ============================================================================
 *  CAMBIOS v2 (M8 — Permit2 + chainId validation, Opción A estricta):
 *    - NUEVO: detección de Permit2 (Uniswap): PermitSingle, PermitBatch,
 *      PermitTransferFrom, PermitBatchTransferFrom, PermitWitnessTransferFrom.
 *      Antes: primaryType desconocido → action = 'PermitSingle' (no legible),
 *      dangerous = false (botón NO rojo), sin detección de unlimited.
 *    - NUEVO: `extractEip2612Permit` y `extractPermit2` como funciones
 *      separadas. Retornan `permitValue`, `permitSpender`, `isUnlimited`,
 *      `permit2: { isBatch, spender, sigDeadline, details[] }`.
 *    - NUEVO: advertencia cuando falta `chainId` en domain. El provider
 *      rechazará (fix M8 en walletProvider), pero esta advertencia es
 *      defensa en profundidad (por si el parser se usa en otro flujo).
 *    - CAMBIO: normalización de chainId. Antes: `Number(domain.chainId)`
 *      podía devolver NaN. Ahora: si no es número finito → null.
 *
 *  CAMBIOS v1 (inicial):
 *    - Detección de Permit (EIP-2612), Order, Mail, Login, Authentication, Identity.
 *    - `isUnlimited` con MAX_UINT256 || UNLIMITED_THRESHOLD (10^30).
 * ============================================================================
 */

const MAX_UINT256 = 2n ** 256n - 1n;
const UNLIMITED_THRESHOLD = 10n ** 30n;

const PERMIT2_TYPES = [
  'PermitSingle',
  'PermitBatch',
  'PermitTransferFrom',
  'PermitBatchTransferFrom',
  'PermitWitnessTransferFrom',
];

// Tipos conocidos → acción legible + metadata de riesgo
const KNOWN_PRIMARY_TYPES = {
  Permit: {
    action: 'Autorizar gasto (Permit EIP-2612)',
    dangerous: true,
    description: 'Autoriza a una DApp a gastar tokens vía firma (sin gas)',
  },
  // ← NUEVO M8: Permit2 (Uniswap)
  PermitSingle: {
    action: 'Autorizar gasto (Permit2 single)',
    dangerous: true,
    description: 'Autoriza a una DApp a gastar tokens vía Permit2 (sin gas)',
  },
  PermitBatch: {
    action: 'Autorizar gasto múltiple (Permit2 batch)',
    dangerous: true,
    description: 'Autoriza a una DApp a gastar múltiples tokens vía Permit2',
  },
  PermitTransferFrom: {
    action: 'Transferencia con firma (Permit2)',
    dangerous: true,
    description: 'Autoriza una transferencia específica vía Permit2',
  },
  PermitBatchTransferFrom: {
    action: 'Transferencia múltiple con firma (Permit2)',
    dangerous: true,
    description: 'Autoriza múltiples transferencias vía Permit2',
  },
  PermitWitnessTransferFrom: {
    action: 'Transferencia con firma + testigo (Permit2)',
    dangerous: true,
    description: 'Autoriza transferencia con datos de testigo vía Permit2',
  },
  Order: {
    action: 'Orden de intercambio',
    dangerous: false,
    description: 'Firma de orden (típicamente para DEXs)',
  },
  Mail: {
    action: 'Firmar mensaje',
    dangerous: false,
    description: 'Firma de mensaje estructurado',
  },
  Login: {
    action: 'Iniciar sesión',
    dangerous: false,
    description: 'Firma de autenticación',
  },
  Authentication: {
    action: 'Autenticación',
    dangerous: false,
    description: 'Firma de autenticación',
  },
  Identity: {
    action: 'Identidad',
    dangerous: false,
    description: 'Firma de identidad',
  },
};

function safeJsonParse(input) {
  if (typeof input !== 'string') return input;
  try {
    return JSON.parse(input);
  } catch {
    return null;
  }
}

function formatDeadline(value) {
  if (value === null || value === undefined) return null;
  let ts = null;
  try {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return null;
    ts = n < 10000000000 ? n * 1000 : n;
    const date = new Date(ts);
    if (isNaN(date.getTime())) return null;
    const year = date.getFullYear();
    if (year < 2020 || year > 2100) return null;
    return {
      iso: date.toISOString(),
      timestamp: ts,
      expired: date.getTime() < Date.now(),
    };
  } catch {
    return null;
  }
}

/**
 * ← NUEVO M8: parsea chainId de domain.
 * Retorna number finito o null. NaN / undefined / null / strings no parseables → null.
 * Necesario porque el provider exige chainId numérico (rechaza null).
 */
function parseChainId(domain) {
  const raw = domain?.chainId;
  if (raw === undefined || raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * ← NUEVO M8: extrae datos de Permit clásico (EIP-2612).
 * Retorna { permitValue, permitSpender, isUnlimited, dangerous, warnings[] }.
 */
function extractEip2612Permit(message) {
  const result = {
    permitValue: null,
    permitSpender: null,
    isUnlimited: false,
    dangerous: false,
    warnings: [],
  };

  if (message.spender !== undefined && message.spender !== null) {
    result.permitSpender = String(message.spender);
  } else {
    result.warnings.push('Permit sin spender — datos incompletos, considera rechazar');
    result.dangerous = true;
  }

  if (message.value !== undefined && message.value !== null) {
    result.permitValue = String(message.value);
    try {
      const v = BigInt(message.value);
      if (v === MAX_UINT256 || v >= UNLIMITED_THRESHOLD) {
        result.isUnlimited = true;
        result.dangerous = true;
        result.warnings.push(
          'Permit con valor ILIMITADO (maxUint256) — la DApp podrá gastar todo tu saldo sin nueva autorización'
        );
      }
    } catch {
      // value no bigint-compatible
    }
    if (!result.isUnlimited) {
      result.warnings.push(
        'Aprobación por firma (EIP-2612) — autoriza gasto sin pagar gas'
      );
    }
  } else {
    result.warnings.push('Permit sin value — datos incompletos');
    result.dangerous = true;
  }

  return result;
}

/**
 * ← NUEVO M8: extrae datos de Permit2 (Uniswap).
 * Soporta dos shapes:
 *   Shape A (PermitSingle/PermitBatch): message = { details, spender, sigDeadline }
 *   Shape B (PermitTransferFrom/Batch/Witness): message = { permitted, spender, nonce, deadline, [witness] }
 *
 * `details` / `permitted` pueden ser:
 *   - objeto (variante Single / single transfer)
 *   - array (variante Batch / batch transfer)
 */
function extractPermit2(primaryType, message) {
  const isBatch = primaryType === 'PermitBatch' || primaryType === 'PermitBatchTransferFrom';

  // Extraer array de "detalles" (single → 1 elemento)
  let detailsArray = [];
  if (message.details !== undefined) {
    detailsArray = isBatch
      ? Array.isArray(message.details) ? message.details : []
      : message.details && typeof message.details === 'object' ? [message.details] : [];
  } else if (message.permitted !== undefined) {
    detailsArray = isBatch
      ? Array.isArray(message.permitted) ? message.permitted : []
      : message.permitted && typeof message.permitted === 'object' ? [message.permitted] : [];
  }

  const details = [];
  let anyUnlimited = false;

  for (const d of detailsArray) {
    if (!d || typeof d !== 'object') continue;
    const amount = d.amount !== undefined && d.amount !== null ? String(d.amount) : null;
    let isUnlim = false;
    if (amount) {
      try {
        const v = BigInt(amount);
        if (v === MAX_UINT256 || v >= UNLIMITED_THRESHOLD) {
          isUnlim = true;
          anyUnlimited = true;
        }
      } catch {
        // amount no bigint-compatible
      }
    }
    details.push({
      token: d.token || null,
      amount,
      isUnlimited: isUnlim,
      expiration: d.expiration !== undefined ? formatDeadline(d.expiration) : null,
      nonce: d.nonce !== undefined && d.nonce !== null ? String(d.nonce) : null,
    });
  }

  const sigDeadline =
    formatDeadline(message.sigDeadline) || formatDeadline(message.deadline);

  const permit2 = {
    isBatch,
    spender: message.spender ? String(message.spender) : null,
    sigDeadline: sigDeadline || null,
    details,
  };

  const warnings = [];
  let dangerous = false;

  if (!permit2.spender) {
    warnings.push('Permit2 sin spender — datos incompletos, considera rechazar');
    dangerous = true;
  }
  if (details.length === 0) {
    warnings.push('Permit2 sin detalles de tokens — datos incompletos');
    dangerous = true;
  }
  if (anyUnlimited) {
    dangerous = true;
    warnings.push(
      'Permit2 con valor ILIMITADO — la DApp podrá gastar todo tu saldo sin nueva autorización'
    );
  } else if (details.length > 0) {
    warnings.push('Aprobación Permit2 — autoriza gasto vía firma (sin gas)');
  }

  return {
    permit2,
    isUnlimited: anyUnlimited,
    dangerous,
    warnings,
  };
}

export function parseEip712(typedDataInput) {
  const typedData = safeJsonParse(typedDataInput);

  if (!typedData || typeof typedData !== 'object') {
    return {
      valid: false,
      error: 'Typed data inválido o no parseable',
    };
  }

  const { types, primaryType, domain, message } = typedData;

  if (!primaryType || !domain || !message) {
    return {
      valid: false,
      error: 'Faltan campos requeridos (primaryType, domain o message)',
    };
  }

  const known = KNOWN_PRIMARY_TYPES[primaryType];
  const action = known?.action || primaryType;
  const description = known?.description || 'Firma de datos estructurados';
  let dangerous = known?.dangerous || false;

  const warnings = [];

  // Extraer campos comunes
  const nonce =
    message.nonce !== undefined
      ? message.nonce
      : message.salt !== undefined
        ? message.salt
        : null;

  const deadlineRaw =
    message.deadline !== undefined
      ? message.deadline
      : message.expiry !== undefined
        ? message.expiry
        : message.validUntil !== undefined
          ? message.validUntil
          : message.expiration !== undefined
            ? message.expiration
            : null;

  const deadline = formatDeadline(deadlineRaw);
  if (deadline?.expired) {
    warnings.push('Este mensaje ya expiró — considera rechazar');
  }

  const messageText =
    message.message !== undefined
      ? message.message
      : message.contents !== undefined
        ? message.contents
        : message.statement !== undefined
          ? message.statement
          : message.text !== undefined
            ? message.text
            : message.description !== undefined
              ? message.description
              : null;

  // ← NUEVO M8: parsear Permit (EIP-2612) y Permit2 con extractores dedicados
  let permitValue = null;
  let permitSpender = null;
  let permit2 = null;
  let isUnlimited = false;

  if (primaryType === 'Permit') {
    const extracted = extractEip2612Permit(message);
    permitValue = extracted.permitValue;
    permitSpender = extracted.permitSpender;
    isUnlimited = extracted.isUnlimited;
    if (extracted.dangerous) dangerous = true;
    warnings.push(...extracted.warnings);
  }

  if (PERMIT2_TYPES.includes(primaryType)) {
    const extracted = extractPermit2(primaryType, message);
    permit2 = extracted.permit2;
    isUnlimited = isUnlimited || extracted.isUnlimited;
    if (extracted.dangerous) dangerous = true;
    warnings.push(...extracted.warnings);
  }

  // ← NUEVO M8: chainId normalizado (NaN → null)
  const chainId = parseChainId(domain);
  if (chainId === null) {
    warnings.push(
      'El typed data no incluye chainId válido — TuxaWallet rechazará esta firma por seguridad'
    );
  }

  const verifyingContract = domain.verifyingContract || null;

  return {
    valid: true,
    primaryType,
    action,
    description,
    dangerous,
    message: messageText,
    nonce: nonce !== null ? String(nonce) : null,
    deadline: deadline || null,
    chainId,
    verifyingContract,
    permitValue,
    permitSpender,
    permit2,
    isUnlimited,
    warnings,
    domain: {
      name: domain.name || null,
      version: domain.version || null,
      chainId,
      verifyingContract: domain.verifyingContract || null,
    },
    raw: typedData,
  };
}
