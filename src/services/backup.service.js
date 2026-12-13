import { generateSalt, deriveKey, encryptData, decryptData } from '../vault/crypto.service.js';

const AAD = 'tuxa-backup-v2'; // Versión 2: Ahora guardamos la semilla, no el vaultBlob

/**
 * Empaqueta y cifra el estado completo de la billetera.
 * AHORA recibe la semilla (mnemonic) para no requerir la clave vieja al importar.
 */
export async function createBackupFile(data, password, mnemonicSession) {
  if (!mnemonicSession) {
    throw new Error('Se requiere la semilla activa para exportar el respaldo.');
  }

  const salt = generateSalt();
  const key = await deriveKey(password, salt);
  
  // Empaquetamos todo en un solo string JSON (incluyendo la semilla directamente)
  const payloadString = JSON.stringify({
    mnemonic: mnemonicSession, // ← NUEVO: Guardamos la semilla
    trackedTokens: data.trackedTokens,
    favoriteTokens: data.favoriteTokens,
    hiddenTokens: data.hiddenTokens,
    fiatCurrency: data.fiatCurrency,
    addressBook: data.addressBook
  });

  const encrypted = await encryptData(payloadString, key, AAD);

  return {
    version: 2, // ← NUEVO: Versión 2
    salt,
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext
  };
}

/**
 * Descifra y valida un archivo de respaldo.
 */
export async function restoreBackupFile(backupFile, password) {
  if (!backupFile || typeof backupFile !== 'object') {
    throw new Error('Archivo de respaldo inválido.');
  }
  
  // Aceptamos versión 1 (antigua) o 2 (nueva)
  if (backupFile.version !== 1 && backupFile.version !== 2) {
    throw new Error('Versión de respaldo no soportada.');
  }
  if (!backupFile.salt || !backupFile.iv || !backupFile.ciphertext) {
    throw new Error('El archivo de respaldo está incompleto o corrupto.');
  }

  const aad = backupFile.version === 1 ? 'tuxa-backup-v1' : 'tuxa-backup-v2';

  let payload;
  try {
    const key = await deriveKey(password, backupFile.salt);
    const decryptedString = await decryptData(
      backupFile.ciphertext,
      key,
      backupFile.iv,
      aad
    );
    payload = JSON.parse(decryptedString);
  } catch (error) {
    throw new Error('Contraseña incorrecta o archivo de respaldo corrupto.');
  }

  if (!payload || typeof payload !== 'object') {
    throw new Error('Respaldo inválido: contenido no reconocible.');
  }

  return {
    mnemonic: payload.mnemonic || null, // ← NUEVO: Puede venir (v2)
    vaultBlob: payload.vaultBlob || null, // ← Antiguo (v1)
    trackedTokens: Array.isArray(payload.trackedTokens) ? payload.trackedTokens : [],
    favoriteTokens: Array.isArray(payload.favoriteTokens) ? payload.favoriteTokens : [],
    hiddenTokens: Array.isArray(payload.hiddenTokens) ? payload.hiddenTokens : [],
    fiatCurrency: typeof payload.fiatCurrency === 'string' ? payload.fiatCurrency : 'usd',
    addressBook: Array.isArray(payload.addressBook) ? payload.addressBook : [],
  };
                    }
