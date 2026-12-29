/**
 * ============================================================================
 *  TUXAWALLET — DApp Origin Service (NUEVO)
 * ============================================================================
 *  Propósito: Parsear y validar el `origin` de las DApps antes de mostrar
 *             cualquier modal de aprobación (connect / sign / send).
 *
 *  SEGURIDAD — Checks implementados:
 *    1. Punycode: dominios `xn--*` → homoglifos ofuscados (phishing común)
 *    2. Homoglifos: caracteres Cyrillic/Greek que se ven como Latin
 *    3. IDN no-ASCII: dominios con caracteres fuera de ASCII → idem
 *    4. IP directa: si el hostname es una IP (poco común en DApps legítimas)
 *    5. Origen inválido: no parseable como URL
 *
 *  RETURN SHAPE:
 *    {
 *      url: string (original),
 *      hostname: string (extraído),
 *      displayHostname: string (con normalización),
 *      warning: boolean,
 *      warningType: 'punycode'|'homoglyph'|'idn'|'ip'|'invalid'|null,
 *      warningMessage: string|null,
 *      homoglyphs?: [{ char, latin }],
 *    }
 * ============================================================================
 */

const PUNYCODE_PREFIX = 'xn--';

// Cyrillic / Greek lookalikes for Latin letters (subset — más comunes)
const HOMOGLYPH_MAP = {
  // Cyrillic lowercase
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'х': 'x',
  'у': 'y', 'і': 'i', 'ј': 'j', 'ѕ': 's', 'ԁ': 'd', 'ɡ': 'g',
  'һ': 'h', 'ԛ': 'q', 'ԝ': 'w',
  // Cyrillic uppercase
  'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H',
  'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X', 'У': 'Y',
  'І': 'I', 'Ј': 'J', 'Ѕ': 'S',
  // Greek lookalikes
  'α': 'a', 'ε': 'e', 'ι': 'i', 'ο': 'o', 'ρ': 'p', 'ν': 'v',
  'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I',
  'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T',
  'Υ': 'Y', 'Χ': 'X',
};

function hasNonAscii(str) {
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) > 0x7F) return true;
  }
  return false;
}

function detectHomoglyphs(hostname) {
  const found = [];
  for (const ch of hostname) {
    const latin = HOMOGLYPH_MAP[ch];
    if (latin) found.push({ char: ch, latin });
  }
  return found;
}

function isIpAddress(hostname) {
  // IPv4
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true;
  // IPv6 (simplificado — contiene ':')
  if (hostname.includes(':')) return true;
  return false;
}

export function parseOrigin(origin) {
  // Invalid
  if (!origin || typeof origin !== 'string') {
    return {
      url: null,
      hostname: null,
      displayHostname: 'Desconocido',
      warning: true,
      warningType: 'invalid',
      warningMessage: 'Origen inválido o desconocido',
    };
  }

  let url;
  try {
    url = new URL(origin);
  } catch {
    return {
      url: origin,
      hostname: origin,
      displayHostname: origin,
      warning: true,
      warningType: 'invalid',
      warningMessage: 'Origen no es una URL válida',
    };
  }

  const hostname = url.hostname;

  // 1. Punycode
  if (hostname.toLowerCase().includes(PUNYCODE_PREFIX)) {
    return {
      url: origin,
      hostname,
      displayHostname: hostname,
      warning: true,
      warningType: 'punycode',
      warningMessage: 'Dominio con Punycode (posible phishing por homoglifos)',
    };
  }

  // 2. Homoglyphs
  const homoglyphs = detectHomoglyphs(hostname);
  if (homoglyphs.length > 0) {
    return {
      url: origin,
      hostname,
      displayHostname: hostname,
      warning: true,
      warningType: 'homoglyph',
      warningMessage: `Dominio contiene ${homoglyphs.length} carácter(es) que imitan letras Latinas`,
      homoglyphs,
    };
  }

  // 3. Non-ASCII (IDN)
  if (hasNonAscii(hostname)) {
    return {
      url: origin,
      hostname,
      displayHostname: hostname,
      warning: true,
      warningType: 'idn',
      warningMessage: 'Dominio con caracteres no-ASCII (posible phishing)',
    };
  }

  // 4. IP address
  if (isIpAddress(hostname)) {
    return {
      url: origin,
      hostname,
      displayHostname: hostname,
      warning: true,
      warningType: 'ip',
      warningMessage: 'Acceso por dirección IP (poco común en DApps legítimas)',
    };
  }

  // 5. OK
  return {
    url: origin,
    hostname,
    displayHostname: hostname,
    warning: false,
    warningType: null,
    warningMessage: null,
  };
}

/**
 * Short hostname for display (strip www. prefix if present).
 */
export function getDisplayHostname(hostname) {
  if (!hostname) return 'Desconocido';
  return hostname.startsWith('www.') ? hostname.slice(4) : hostname;
}
