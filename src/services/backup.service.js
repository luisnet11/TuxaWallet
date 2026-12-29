/**
 * ============================================================================
 *  TUXAWALLET — Backup Service (v2.1 — preserva accounts metadata)
 * ============================================================================
 *  Archivo:   src/services/backup.service.js
 *
 *  CAMBIOS v2.1 (fix M4):
 *    - NUEVO: campo `accounts` en el payload. Antes el backup guardaba solo
 *      mnemonic + tokens + contactos. Al restaurar, importExistingWallet
 *      solo derivaba cuenta 0 → cuentas adicionales (1, 2, ...) se perdían.
 *    - Estructura: `accounts: [{ index, address, name, hidden? }, ...]`
 *      (vaultBlob.accounts completo).
 *    - Backward-compat: backups viejos (sin `accounts`) siguen funcionando.
 *      `accounts` se trata como [] → solo cuenta 0 restaurada.
 *    - La restauración de las cuentas en el store se hace vía
 *      `restoreAccountsMetadata()` (nuevo método en useWalletStore.js),
 *      invocado desde ImportBackup.jsx.
 * ============================================================================
 */

import {
  generateSalt,
  deriveKey,
  encryptData,
  decryptData,
} from '../vault/crypto.service.js';

const AAD = 'tuxa-backup-v2';

/**
 * Empaqueta y cifra el estado completo de la billetera.
 *
 * @param {object} data - { accounts, trackedTokens, favoriteTokens, hiddenTokens, fiatCurrency, addressBook }
 * @param {string} password - Contraseña del respaldo (distinta de la master)
 * @param {string} mnemonicSession - Semilla activa (24 palabras)
 */
export async function createBackupFile(data, password, mnemonicSession) {
  if (!mnemonicSession) {
    throw new Error('Se requiere la semilla activa para exportar el respaldo.');
  }

  const salt = generateSalt();
  const key = await deriveKey(password, salt);

  const payloadString = JSON.stringify({
    mnemonic: mnemonicSession,
    // ← NEW v2.1: metadata de cuentas (index, address, name, hidden)
    accounts: Array.isArray(data.accounts) ? data.accounts : [],
    trackedTokens: data.trackedTokens,
    favoriteTokens: data.favoriteTokens,
    hiddenTokens: data.hiddenTokens,
    fiatCurrency: data.fiatCurrency,
    addressBook: data.addressBook,
  });

  const encrypted = await encryptData(payloadString, key, AAD);

  return {
    version: 2,
    salt,
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
  };
}

/**
 * Descifra y valida un archivo de respaldo.
 *
 * @param {object} backupFile - Contenido del archivo .json descargado
 * @param {string} password - Contraseña del respaldo
 * @returns {{
 *   mnemonic: string|null,
 *   accounts: Array,
 *   vaultBlob: object|null,
 *   trackedTokens: Array,
 *   favoriteTokens: Array,
 *   hiddenTokens: Array,
 *   fiatCurrency: string,
 *   addressBook: Array,
 * }}
 */
export async function restoreBackupFile(backupFile, password) {
  if (!backupFile || typeof backupFile !== 'object') {
    throw new Error('Archivo de respaldo inválido.');
  }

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

  // ← NEW v2.1: sanitizar accounts (filtrar entries sin index válido)
  const rawAccounts = Array.isArray(payload.accounts) ? payload.accounts : [];
  const cleanAccounts = rawAccounts.filter((acc) => {
    if (!acc || typeof acc !== 'object') return false;
    const idx = Number(acc.index);
    return Number.isFinite(idx) && idx >= 0;
  });
 
  return {
    mnemonic: payload.mnemonic || null,
    // ← NEW v2.1: accounts metadata para restore
    accounts: cleanAccounts,
    vaultBlob: payload.vaultBlob || null, // legacy v1 (no usado en v2)
    trackedTokens: Array.isArray(payload.trackedTokens) ? payload.trackedTokens : [],
    favoriteTokens: Array.isArray(payload.favoriteTokens) ? payload.favoriteTokens : [],
    hiddenTokens: Array.isArray(payload.hiddenTokens) ? payload.hiddenTokens : [],
    fiatCurrency: typeof payload.fiatCurrency === 'string' ? payload.fiatCurrency : 'usd',
    addressBook: Array.isArray(payload.addressBook) ? payload.addressBook : [],
  };
} 
