import { generateSalt, deriveKey, encryptData, decryptData } from '../vault/crypto.service.js';

const AAD = 'tuxa-backup-v1';

/**
 * Empaqueta y cifra el estado completo de la billetera.
 */
export async function createBackupFile(data, password) {
  const salt = generateSalt();
  const key = await deriveKey(password, salt);
  
  // Empaquetamos todo en un solo string JSON
  const payloadString = JSON.stringify({
    vaultBlob: data.vaultBlob,
    trackedTokens: data.trackedTokens,
    favoriteTokens: data.favoriteTokens,
    hiddenTokens: data.hiddenTokens,
    fiatCurrency: data.fiatCurrency,
    addressBook: data.addressBook
  });

  // Ciframos el paquete completo con AES-GCM
  const encrypted = await encryptData(payloadString, key, AAD);

  return {
    version: 1,
    salt,
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext
  };
}

/**
 * Descifra y valida un archivo de respaldo.
 *
 * FIX: Se añade validación estructural del payload descifrado.
 * Sin esto, un respaldo criptográficamente válido pero estructuralmente
 * incompleto (versiones antiguas, JSON manipulado antes de re-cifrar, etc.)
 * llegaba a restoreBackup() y éste caía en fallback silencioso:
 *   vaultBlob: backupData.vaultBlob || state.vaultBlob
 * dejando state.vaultBlob = null sin lanzar error, mostrando "éxito"
 * al usuario y navegando a /unlock con store vacío → "No hay billetera".
 */
export async function restoreBackupFile(backupFile, password) {
  // ← NUEVO: Validación del sobre externo
  if (!backupFile || typeof backupFile !== 'object') {
    throw new Error('Archivo de respaldo inválido.');
  }
  if (backupFile.version !== 1) {
    throw new Error('Versión de respaldo no soportada.');
  }
  if (!backupFile.salt || !backupFile.iv || !backupFile.ciphertext) {
    throw new Error('El archivo de respaldo está incompleto o corrupto.');
  }

  // ← Descifrado (igual que antes)
  let payload;
  try {
    const key = await deriveKey(password, backupFile.salt);
    const decryptedString = await decryptData(
      backupFile.ciphertext,
      key,
      backupFile.iv,
      AAD
    );
    payload = JSON.parse(decryptedString);
  } catch (error) {
    throw new Error('Contraseña incorrecta o archivo de respaldo corrupto.');
  }

  // ← NUEVO: Validación estructural del payload descifrado
  if (!payload || typeof payload !== 'object') {
    throw new Error('Respaldo inválido: contenido no reconocible.');
  }
  if (
    !payload.vaultBlob ||
    typeof payload.vaultBlob !== 'object' ||
    !Array.isArray(payload.vaultBlob.accounts) ||
    payload.vaultBlob.accounts.length === 0
  ) {
    throw new Error('Respaldo inválido: no contiene cuentas de billetera.');
  }

  // ← NUEVO: Normalización con defaults seguros para arrays/strings
  return {
    vaultBlob: payload.vaultBlob,
    trackedTokens: Array.isArray(payload.trackedTokens) ? payload.trackedTokens : [],
    favoriteTokens: Array.isArray(payload.favoriteTokens) ? payload.favoriteTokens : [],
    hiddenTokens: Array.isArray(payload.hiddenTokens) ? payload.hiddenTokens : [],
    fiatCurrency: typeof payload.fiatCurrency === 'string' ? payload.fiatCurrency : 'usd',
    addressBook: Array.isArray(payload.addressBook) ? payload.addressBook : [],
  };
}
