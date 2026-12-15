/**
 * ============================================================================
 *  TUXAWALLET — Sanitizador de SVG para logos de comunidad
 * ============================================================================
 *  Archivo:   src/utils/svgSanitizer.js  (NUEVO)
 *  Propósito: Validar y sanitizar un SVG subido por el usuario antes de
 *             convertirlo a data URI para guardarlo en `logoURI` del store.
 *
 *  DEFENSA EN CAPAS:
 *    1) Validación de tamaño máximo (100 KB).
 *    2) Debe empezar con <svg (rechaza HTML/cualquier otra cosa).
 *    3) Regex contra patrones peligrosos:
 *       - <script>, <foreignObject>, <iframe>, <embed>, <object>
 *       - Manejadores on*= (onerror, onclick, onload, etc.)
 *       - URLs javascript:, data:text/html
 *       - xlink:href apuntando a orígenes externos o data malicioso
 *    4) Render posterior vía <img src="data:image/svg+xml;base64,...">: los
 *       navegadores modernos NO ejecutan scripts de SVG cargados vía <img>
 *       (el SVG se trata como imagen, contexto aislado). Es defensa doble.
 *
 *  NO usamos un parser XML completo (demasiado pesado para móvil). El
 *  threat model aquí es: rechazar SVGs maliciosos obvios. Si el SVG no
 *  matchea ningún patrón peligroso Y el navegador no ejecuta scripts en
 *  contexto <img>, el riesgo residual es insignificante.
 *
 *  RIESGO RESIDUAL ACEPTADO:
 *    - SVG con <style> con selectores raros → solo afecta el propio SVG,
 *      no la página (contexto <img> aislado).
 *    - SVG bomba de tamaño (Billion Laughs) → no aplica en <img> render
 *      (XML entities solo se procesan con parsers, no en <img>).
 * ============================================================================
 */

const MAX_SVG_SIZE_BYTES = 100 * 1024; // 100 KB

/**
 * Patrones peligrosos que invalidan el SVG.
 * Orden de evaluación: se rechaza si CUALQUIERA matchea.
 */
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
 * Sanitiza un SVG en formato texto.
 * @param {string} svgText - Contenido del archivo SVG.
 * @returns {{ ok: true, dataUri: string } | { ok: false, error: string }}
 */
export function sanitizeSvg(svgText) {
  if (typeof svgText !== 'string' || svgText.trim().length === 0) {
    return { ok: false, error: 'Archivo vacío o ilegible.' };
  }

  // 1) Tamaño máximo
  const bytes = new Blob([svgText]).size;
  if (bytes > MAX_SVG_SIZE_BYTES) {
    return { ok: false, error: 'El archivo excede 100 KB. Usa un SVG más ligero.' };
  }

  // 2) Debe empezar con <svg
  const trimmed = svgText.trim();
  if (!trimmed.toLowerCase().startsWith('<svg')) {
    return { ok: false, error: 'El archivo no es un SVG válido (debe empezar con <svg>).' };
  }

  // 3) Rechazar si matchea algún patrón peligroso
  for (const { re, reason } of DANGEROUS_PATTERNS) {
    if (re.test(svgText)) {
      return { ok: false, error: `SVG rechazado: ${reason}.` };
    }
  }

  // 4) Convertir a data URI base64
  try {
    const encoded = utf8ToBase64(svgText);
    return { ok: true, dataUri: `data:image/svg+xml;base64,${encoded}` };
  } catch {
    return { ok: false, error: 'No se pudo procesar el SVG (encoding).' };
  }
}

/**
 * Base64 UTF-8 safe (btoa falla con caracteres no-ASCII).
 * Usado en vez de btoa(svgText) directo para soportar SVGs con texto unicode.
 */
function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
   }
