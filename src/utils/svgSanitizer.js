/**
 * ============================================================================
 *  TUXAWALLET — Sanitizador de SVG para logos de comunidad (v2)
 * ============================================================================
 *  Archivo:   src/utils/svgSanitizer.js
 *  Propósito: Validar y sanitizar un SVG subido por el usuario antes de
 *             convertirlo a data URI para guardarlo en `logoURI` del store.
 *
 *  CAMBIOS v2 (fix rechazo de SVG de Illustrator + detección de binarios):
 *    - Búsqueda de `<svg` en CUALQUIER PARTE del texto (antes exigía
 *      `startsWith('<svg')`). Esto acepta SVGs de Illustrator, Inkscape,
 *      Figma que empiezan con `<?xml version="1.0"?>` y comentarios.
 *    - DETECCIÓN DE BINARIOS vía primeros bytes (magic numbers):
 *      · PNG  (\x89PNG)      → mensaje claro
 *      · JPEG (\xFF\xD8\xFF) → mensaje claro
 *      · GIF  (GIF8)         → mensaje claro
 *      · WebP (RIFF....WEBP) → mensaje claro
 *      · BMP  (BM)           → mensaje claro
 *      · PDF  (%PDF)         → mensaje claro
 *      Motivo: usuarios que renombran PNG → .svg. El picker no filtra por
 *      contenido, así que alguien puede intentar subir una foto como "logo".
 *
 *  DEFENSA EN CAPAS (heredadas de v1):
 *    1) Tamaño máx. 100 KB.
 *    2) Patrones peligrosos: <script>, <foreignObject>, <iframe>, <embed>,
 *       <object>, on*= handlers, javascript:, data:text/html, xlink:href
 *       externo o malicioso.
 *    3) Render posterior vía <img src="data:image/svg+xml;base64,...">:
 *       los navegadores modernos NO ejecutan scripts de SVG en contexto <img>.
 * ============================================================================
 */

const MAX_SVG_SIZE_BYTES = 100 * 1024; // 100 KB

const DANGEROUS_PATTERNS = [
  { re: /<script[\s>]/i,             reason: 'Contiene etiqueta <script>' },
  { re: /<foreignObject[\s>]/i,      reason: 'Contiene <foreignObject>' },
  { re: /<iframe[\s>]/i,             reason: 'Contiene <iframe>' },
  { re: /<embed[\s>]/i,              reason: 'Contiene <embed>' },
  { re: /<object[\s>]/i,             reason: 'Contiene <object>' },
  { re: /\son\w+\s*=/i,              reason: 'Contiene manejadores de eventos (on*=)' },
  { re: /javascript:/i,              reason: 'Contiene protocolo javascript:' },
  { re: /data:text\/html/i,          reason: 'Contiene data:text/html' },
  { re: /xlink:href\s*=\s*["']\s*(?:https?:|javascript:|data:)/i, reason: 'Contiene xlink:href externo o malicioso' },
];

/**
 * Detecta si los primeros bytes corresponden a un formato binario conocido.
 * @param {Uint8Array} bytes - primeros N bytes del archivo (mínimo 16).
 * @returns {string|null} - 'PNG' | 'JPEG' | 'GIF' | 'WebP' | 'BMP' | 'PDF' | null
 */
function detectBinaryType(bytes) {
  if (!bytes || bytes.length < 4) return null;

  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) {
    return 'PNG';
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
    return 'JPEG';
  }
  // GIF: 47 49 46 38 ("GIF8")
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'GIF';
  }
  // WebP: 52 49 46 46 ("RIFF") ... 57 45 42 50 ("WEBP" en offset 8)
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes.length >= 12 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'WebP';
  }
  // BMP: 42 4D ("BM")
  if (bytes[0] === 0x42 && bytes[1] === 0x4D) {
    return 'BMP';
  }
  // PDF: 25 50 44 46 ("%PDF")
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return 'PDF';
  }

  return null;
}

/**
 * Sanitiza un SVG en formato texto.
 * @param {string} svgText - Contenido del archivo SVG.
 * @param {Uint8Array|null} firstBytes - Primeros bytes del archivo (opcional,
 *   para detección de binarios). Si se omite, se salta esta detección.
 * @returns {{ ok: true, dataUri: string } | { ok: false, error: string }}
 */
export function sanitizeSvg(svgText, firstBytes = null) {
  if (typeof svgText !== 'string' || svgText.trim().length === 0) {
    return { ok: false, error: 'Archivo vacío o ilegible.' };
  }

  // 1) Detección de binarios (si nos pasaron los primeros bytes)
  if (firstBytes) {
    const binType = detectBinaryType(firstBytes);
    if (binType) {
      return {
        ok: false,
        error: `El archivo es un ${binType}, no un SVG. Renombrar la extensión no lo convierte.`,
      };
    }
  }

  // 2) Tamaño máximo
  const bytes = new Blob([svgText]).size;
  if (bytes > MAX_SVG_SIZE_BYTES) {
    return { ok: false, error: 'El archivo excede 100 KB. Usa un SVG más ligero.' };
  }

  // 3) Debe contener <svg en cualquier parte (acepta <?xml ?>, comentarios, etc.)
  //    Usamos regex flexible: <svg seguido de espacio o > (evita matches dentro de texto).
  if (!/<svg[\s>]/i.test(svgText)) {
    return {
      ok: false,
      error: 'El archivo no contiene una etiqueta <svg>. ¿Es realmente un SVG?',
    };
  }

  // 4) Rechazar si matchea algún patrón peligroso
  for (const { re, reason } of DANGEROUS_PATTERNS) {
    if (re.test(svgText)) {
      return { ok: false, error: `SVG rechazado: ${reason}.` };
    }
  }

  // 5) Convertir a data URI base64
  try {
    const encoded = utf8ToBase64(svgText);
    return { ok: true, dataUri: `data:image/svg+xml;base64,${encoded}` };
  } catch {
    return { ok: false, error: 'No se pudo procesar el SVG (encoding).' };
  }
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
