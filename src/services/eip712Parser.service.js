/**
 * ============================================================================
 *  TUXAWALLET — EIP-712 Parser Service (NUEVO)
 * ============================================================================
 *  Propósito: Parsear `typedData` de `eth_signTypedData_v4` para extraer
 *             información legible (acción, mensaje, nonce, expiry, permit
 *             value ilimitado, etc.) antes de mostrar el modal de firma.
 *
 *  EIP-712 (Typed Structured Data Hashing and Signing):
 *    Estructura estándar:
 *      {
 *        types: { Mail: [...], Person: [...] },
 *        primaryType: 'Mail',
 *        domain: { name, version, chainId, verifyingContract },
 *        message: { from, to, contents, ... }
 *      }
 *
 *  HEURÍSTICAS DE DETECCIÓN:
 *    - Permit (EIP-2612)     → autoriza gasto vía firma (sin gas)
 *    - Order (Seaport/0x)    → orden de venta/intercambio
 *    - Login/Authentication  → firma de auth (SIWE, etc.)
 *    - Mail                  → mensaje genérico
 *
 *  CAMPOS EXTRAÍDOS:
 *    · action      — acción legible ("Iniciar sesión", "Autorizar gasto", etc.)
 *    · message     — texto del mensaje si existe (contents/text/statement/message)
 *    · nonce       — nonce/salt del mensaje
 *    · deadline    — timestamp de expiry (ISO string para display)
 *    · chainId     — del domain (debe coincidir con Tuxachain)
 *    · isUnlimited — true si Permit con maxUint256
 *    · warnings    — array de advertencias de seguridad
 *    · dangerous   — high risk flag
 *    · raw         — payload original para pestaña RAW
 *
 *  COMPATIBILIDAD:
 *    Acepta `typedData` como string JSON (formato que envían DApps vía
 *    eth_signTypedData_v4 params[1]) o como objeto ya parseado.
 * ============================================================================
 */

const MAX_UINT256 = 2n ** 256n - 1n;
const UNLIMITED_THRESHOLD = 10n ** 30n;

// Tipos conocidos → acción legible + metadata de riesgo
const KNOWN_PRIMARY_TYPES = {
  Permit: {
    action: 'Autorizar gasto (Permit EIP-2612)',
    dangerous: true,
    description: 'Autoriza a una DApp a gastar tokens vía firma (sin gas)',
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
  // Puede ser timestamp Unix segundos (deadline estándar) o milisegundos
  let ts = null;
  try {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return null;
    // Si es menor a 10^10, probablemente es segundos (epoch segundos)
    // Si es mayor, probablemente ya está en ms
    ts = n < 10000000000 ? n * 1000 : n;
    const date = new Date(ts);
    if (isNaN(date.getTime())) return null;
    // Si es muy antiguo (< 2020) o muy futuro (> 2100) → sospechoso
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

  // Detectar tipo conocido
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

  // Mensaje legible (heurística — diferentes DApps usan diferentes nombres)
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

  // Analizar Permit (si es EIP-2612)
  let permitValue = null;
  let isUnlimited = false;

  if (primaryType === 'Permit' && message.value !== undefined) {
    permitValue = String(message.value);
    try {
      const v = BigInt(message.value);
      if (v === MAX_UINT256 || v >= UNLIMITED_THRESHOLD) {
        isUnlimited = true;
        dangerous = true;
        warnings.push(
          'Permit con valor ILIMITADO (maxUint256) — la DApp podrá gastar todo tu saldo sin nueva autorización'
        );
      }
    } catch {
      // value no bigint-compatible
    }
    if (!isUnlimited) {
      warnings.push(
        'Aprobación por firma (EIP-2612) — autoriza gasto sin pagar gas'
      );
    }
  }

  // Extraer chainId del domain
  const chainId =
    domain.chainId !== undefined
      ? Number(domain.chainId)
      : null;

  // Extraer verifyingContract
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
    isUnlimited,
    warnings,
    domain: {
      name: domain.name || null,
      version: domain.version || null,
      chainId: domain.chainId !== undefined ? Number(domain.chainId) : null,
      verifyingContract: domain.verifyingContract || null,
    },
    raw: typedData,
  };
}
