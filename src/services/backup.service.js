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
 */
export async function restoreBackupFile(backupFile, password) {
  if (backupFile.version !== 1) {
    throw new Error('Versión de respaldo no soportada.');
  }

  try {
    const key = await deriveKey(password, backupFile.salt);
    const decryptedString = await decryptData(
      backupFile.ciphertext,
      key,
      backupFile.iv,
      AAD
    );

    return JSON.parse(decryptedString);
  } catch (error) {
    throw new Error('Contraseña incorrecta o archivo de respaldo corrupto.');
  }
}
