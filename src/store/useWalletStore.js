import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { parseEther, parseUnits, isAddress, encodeFunctionData, formatEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  createNewWallet,
  importWalletFromMnemonic,
  unlockWallet,
  addAccountToWallet,
  deriveAccount,
} from '../vault/walletVault.js';
import { getTuxaPublicClient, createTuxaWalletClient, ERC20_ABI } from '../services/viemClient.js';
import { DEFAULT_TOKENS, TOKEN_MAP } from '../config/tokens.config.js';
import { isNativeToken } from '../utils/tokenHelpers.js';

export const useWalletStore = create(
  persist(
    (set, get) => ({
      vaultBlob: null,
      isUnlocked: false,
      mnemonicSession: null,
      activeAccount: null,
      isLoading: false,
      error: null,
      trackedTokens: [],
      pendingWallet: null,
      fiatCurrency: 'usd',

      favoriteTokens: [],
      hiddenTokens: [],
      pendingTransactions: [],

      recentlyConfirmedTxs: [],

      lastActivitiesViewAtByAccount: {},

      hasUnseenIncoming: false,

      autoLockMinutes: 5,
      requirePasswordOnSign: false,

      setFiatCurrency: (currency) => set({ fiatCurrency: currency }),
      clearError: () => set({ error: null }),
      setAutoLockMinutes: (minutes) => set({ autoLockMinutes: minutes }),
      setRequirePasswordOnSign: (value) =>
        set({ requirePasswordOnSign: !!value }),

      setLastActivitiesViewAt: (ts) => {
        const addr = get().activeAccount?.address?.toLowerCase();
        if (!addr) return;
        set((s) => ({
          lastActivitiesViewAtByAccount: {
            ...s.lastActivitiesViewAtByAccount,
            [addr]: ts,
          },
        }));
      },

      markIncomingSeen: () => set({ hasUnseenIncoming: false }),
      markIncomingReceived: () => set({ hasUnseenIncoming: true }),

      restoreBackup: (backupData) => {
        const state = get();

        const mergedTokens = [...state.trackedTokens];
        if (backupData.trackedTokens) {
          backupData.trackedTokens.forEach((t) => {
            if (!mergedTokens.find((x) => x.address.toLowerCase() === t.address.toLowerCase())) {
              mergedTokens.push(t);
            }
          });
        }

        const mergedFavs = [...new Set([...state.favoriteTokens, ...(backupData.favoriteTokens || [])])];
        const mergedHidden = [...new Set([...state.hiddenTokens, ...(backupData.hiddenTokens || [])])];

        const restoredAccounts = backupData.vaultBlob?.accounts || [];
        const newTimestamps = { ...state.lastActivitiesViewAtByAccount };
        restoredAccounts.forEach((acc) => {
          if (acc.address) {
            newTimestamps[acc.address.toLowerCase()] = Date.now();
          }
        });

        set({
          vaultBlob: backupData.vaultBlob || state.vaultBlob,
          trackedTokens: mergedTokens,
          favoriteTokens: mergedFavs,
          hiddenTokens: mergedHidden,
          fiatCurrency: backupData.fiatCurrency || state.fiatCurrency,
          isUnlocked: false,
          activeAccount: null,
          mnemonicSession: null,
          lastActivitiesViewAtByAccount: newTimestamps,
        });
      },

      toggleFavoriteToken: (address) => {
        const lower = address.toLowerCase();
        set((state) => {
          const isFav = state.favoriteTokens.includes(lower);
          if (!isFav && state.favoriteTokens.length >= 6) {
            return { error: 'Límite alcanzado: Solo puedes fijar un máximo de 6 tokens favoritos.' };
          }
          return {
            favoriteTokens: isFav
              ? state.favoriteTokens.filter((a) => a !== lower)
              : [...state.favoriteTokens, lower],
            error: null,
          };
        });
      },

      toggleHideToken: (address) => {
        const lower = address.toLowerCase();
        set((state) => {
          const isHidden = state.hiddenTokens.includes(lower);
          return {
            hiddenTokens: isHidden
              ? state.hiddenTokens.filter((a) => a !== lower)
              : [...state.hiddenTokens, lower],
            error: null,
          };
        });
      },

      addPendingTransaction: (tx) => {
        const accountAddress = get().activeAccount?.address?.toLowerCase() || null;
        set((state) => ({
          pendingTransactions: [
            ...state.pendingTransactions,
            {
              ...tx,
              timestamp: Date.now(),
              sentAt: Date.now(),
              isComplex: tx.isComplex ?? false,
              accountAddress,
            },
          ],
        }));
      },

      removePendingTransaction: (hash) => {
        set((state) => ({
          pendingTransactions: state.pendingTransactions.filter((tx) => tx.hash !== hash),
        }));
      },

      addRecentlyConfirmed: (tx) => {
        const accountAddress =
          (tx.accountAddress && String(tx.accountAddress).toLowerCase()) ||
          get().activeAccount?.address?.toLowerCase() ||
          null;
        set((state) => ({
          recentlyConfirmedTxs: [
            ...state.recentlyConfirmedTxs,
            { ...tx, confirmedAt: Date.now(), bannerDismissed: false, accountAddress },
          ],
        }));
      },

      clearRecentlyConfirmed: () => {
        const activeAddr = get().activeAccount?.address?.toLowerCase();
        if (!activeAddr) {
          set({ recentlyConfirmedTxs: [] });
          return;
        }
        set((state) => ({
          recentlyConfirmedTxs: state.recentlyConfirmedTxs.filter(
            (tx) => (tx.accountAddress || '').toLowerCase() !== activeAddr
          ),
        }));
      },

      dismissBanner: (hash) => {
        set((state) => ({
          recentlyConfirmedTxs: state.recentlyConfirmedTxs.map((tx) =>
            tx.hash === hash ? { ...tx, bannerDismissed: true } : tx
          ),
        }));
      },

      createWallet: async (password) => {
        set({ isLoading: true, error: null });
        try {
          const { vaultBlob, mnemonic } = await createNewWallet(password, 24);
          const accountsWithNames = vaultBlob.accounts.map((acc, i) => ({ ...acc, name: `Cuenta ${i}` }));
          const updatedBlob = { ...vaultBlob, accounts: accountsWithNames };
          set({ pendingWallet: updatedBlob, mnemonicSession: mnemonic, isLoading: false });
          return mnemonic;
        } catch (err) {
          set({ isLoading: false, error: err.message });
          throw err;
        }
      },

      confirmWallet: () => {
        const { pendingWallet, mnemonicSession } = get();
        if (pendingWallet && mnemonicSession) {
          const firstAddress = pendingWallet.accounts[0]?.address?.toLowerCase();
          const newTimestamps = firstAddress
            ? { ...get().lastActivitiesViewAtByAccount, [firstAddress]: Date.now() }
            : get().lastActivitiesViewAtByAccount;
          set({
            vaultBlob: pendingWallet,
            pendingWallet: null,
            isUnlocked: true,
            activeAccount: pendingWallet.accounts[0],
            trackedTokens: DEFAULT_TOKENS,
            lastActivitiesViewAtByAccount: newTimestamps,
          });
        }
      },

      importExistingWallet: async (mnemonic, password) => {
        set({ isLoading: true, error: null });
        try {
          const { vaultBlob, mnemonic: cleanMnemonic } = await importWalletFromMnemonic(mnemonic, password);
          const accountsWithNames = vaultBlob.accounts.map((acc, i) => ({ ...acc, name: `Cuenta ${i}` }));
          const updatedBlob = { ...vaultBlob, accounts: accountsWithNames };
          const firstAddress = updatedBlob.accounts[0]?.address?.toLowerCase();
          const newTimestamps = firstAddress
            ? { ...get().lastActivitiesViewAtByAccount, [firstAddress]: Date.now() }
            : get().lastActivitiesViewAtByAccount;
          set({
            vaultBlob: updatedBlob,
            isUnlocked: true,
            mnemonicSession: cleanMnemonic,
            activeAccount: updatedBlob.accounts[0],
            trackedTokens: DEFAULT_TOKENS,
            isLoading: false,
            lastActivitiesViewAtByAccount: newTimestamps,
          });
        } catch (err) {
          set({ isLoading: false, error: err.message });
          throw err;
        }
      },

      unlockExistingWallet: async (password) => {
        const { vaultBlob, trackedTokens } = get();
        if (!vaultBlob) throw new Error('No hay billetera.');
        set({ isLoading: true, error: null });
        try {
          const { mnemonic } = await unlockWallet(vaultBlob, password);
          const accountsWithNames = vaultBlob.accounts.map((acc, i) => ({
            ...acc,
            name: acc.name || `Cuenta ${i}`,
          }));
          const updatedBlob = { ...vaultBlob, accounts: accountsWithNames };
          const firstVisible = updatedBlob.accounts.find((a) => !a.hidden) || updatedBlob.accounts[0];
          set({
            vaultBlob: updatedBlob,
            isUnlocked: true,
            mnemonicSession: mnemonic,
            activeAccount: firstVisible,
            isLoading: false,
            trackedTokens: trackedTokens && trackedTokens.length > 0 ? trackedTokens : DEFAULT_TOKENS,
          });
          get().syncOfficialTokens();
        } catch (err) {
          set({ isLoading: false, error: 'Contraseña incorrecta o datos corruptos.' });
          throw err;
        }
      },

      lockWallet: () =>
        set({ isUnlocked: false, mnemonicSession: null, activeAccount: null, error: null }),

      resetWallet: () =>
        set({
          vaultBlob: null,
          isUnlocked: false,
          mnemonicSession: null,
          activeAccount: null,
          trackedTokens: [],
          pendingWallet: null,
          fiatCurrency: 'usd',
          favoriteTokens: [],
          hiddenTokens: [],
          pendingTransactions: [],
          recentlyConfirmedTxs: [],
          lastActivitiesViewAtByAccount: {},
          hasUnseenIncoming: false,
          error: null,
        }),

      addNewAccount: (customName = null) => {
        const { vaultBlob, mnemonicSession, isLoading, isUnlocked } = get();
        if (isLoading) return;
        if (!isUnlocked || !mnemonicSession) {
          set({ error: 'Billetera bloqueada.' });
          return;
        }
        set({ isLoading: true, error: null });
        try {
          const nextIndex = vaultBlob.accounts.length;
          const updatedBlob = addAccountToWallet(vaultBlob, mnemonicSession, nextIndex);
          const newAccounts = updatedBlob.accounts.map((acc, i) => ({
            ...acc,
            name: acc.name || `Cuenta ${i}`,
          }));
          if (customName && customName.trim()) {
            const idx = newAccounts.findIndex((a) => a.index === nextIndex);
            if (idx >= 0) {
              newAccounts[idx] = { ...newAccounts[idx], name: customName.trim() };
            }
          }
          const newAccountAddress = newAccounts.find((a) => a.index === nextIndex)?.address?.toLowerCase();
          const newTimestamps = newAccountAddress
            ? { ...get().lastActivitiesViewAtByAccount, [newAccountAddress]: Date.now() }
            : get().lastActivitiesViewAtByAccount;
          set({
            vaultBlob: { ...updatedBlob, accounts: newAccounts },
            activeAccount: newAccounts.find((a) => a.index === nextIndex),
            isLoading: false,
            lastActivitiesViewAtByAccount: newTimestamps,
          });
        } catch (err) {
          set({ isLoading: false, error: err.message });
        }
      },

      setActiveAccount: (accountIndex) => {
        const { vaultBlob } = get();
        const account = vaultBlob.accounts.find((a) => a.index === accountIndex);
        if (account && !account.hidden) {
          set({ activeAccount: account, error: null });
        }
      },

      updateAccountName: (accountIndex, newName) => {
        const { vaultBlob, activeAccount } = get();
        if (!vaultBlob) return;
        const updatedAccounts = vaultBlob.accounts.map((acc) =>
          acc.index === accountIndex ? { ...acc, name: newName } : acc
        );
        set({
          vaultBlob: { ...vaultBlob, accounts: updatedAccounts },
          activeAccount:
            activeAccount?.index === accountIndex
              ? { ...activeAccount, name: newName }
              : activeAccount,
        });
      },

      deleteAccount: (accountIndex) => {
        const { vaultBlob, activeAccount } = get();
        if (!vaultBlob) return;

        const visibleAccounts = vaultBlob.accounts.filter((a) => !a.hidden);
        if (visibleAccounts.length <= 1) {
          set({ error: 'No puedes eliminar la última cuenta visible.' });
          return;
        }

        const targetAccount = vaultBlob.accounts.find((a) => a.index === accountIndex);
        if (!targetAccount || targetAccount.hidden) return;

        const updatedAccounts = vaultBlob.accounts.map((acc) =>
          acc.index === accountIndex ? { ...acc, hidden: true } : acc
        );

        let newActiveAccount = activeAccount;
        if (activeAccount?.index === accountIndex) {
          const remainingVisible = updatedAccounts.filter(
            (a) => !a.hidden && a.index !== accountIndex
          );
          newActiveAccount = remainingVisible[0] || null;
        }

        set({
          vaultBlob: { ...vaultBlob, accounts: updatedAccounts },
          activeAccount: newActiveAccount,
          error: null,
        });
      },

      restoreAccount: (accountIndex) => {
        const { vaultBlob } = get();
        if (!vaultBlob) return;
        const updatedAccounts = vaultBlob.accounts.map((acc) =>
          acc.index === accountIndex ? { ...acc, hidden: false } : acc
        );
        set({
          vaultBlob: { ...vaultBlob, accounts: updatedAccounts },
          error: null,
        });
      },

      /**
       * ← NUEVO (fix M4): Restaura la metadata de cuentas desde un backup.
       *
       * USO: llamado por ImportBackup.jsx JUSTO DESPUÉS de importExistingWallet.
       *
       * LÓGICA:
       *   - importExistingWallet crea vaultBlob con SOLO cuenta 0 (derivación
       *     estándar del HD path m/44'/60'/0'/0/0).
       *   - Este método itera `backupAccounts` (del payload del backup) y:
       *       · Para index 0: aplica name/hidden del backup (ya existe).
       *       · Para index > 0: deriva desde mnemonic + push con name/hidden.
       *
       * SEGURIDAD:
       *   - NO confiamos en `address` del backup para index > 0. Derivamos desde
       *     el mnemonic activo. Si hubiera manipulación del backup para inyectar
       *     una dirección ajena, la derivación produce el address real (no el
       *     inyectado) → no hay superficie de ataque.
       *   - Solo tomamos `name` y `hidden` del backup (metadata no sensible).
       *   - Si derivación falla (ej. mnemonic corrupto), skip silencioso.
       *   - Reordena por index ascendente.
       *   - Si cuenta 0 estaba oculta en el backup, elige la primera visible
       *     como activeAccount.
       *
       * BACKWARD-COMPAT:
       *   - Si `backupAccounts` es [] (backup v1 antiguo sin accounts field) →
       *     no-op. Comportamiento actual (solo cuenta 0) se mantiene.
       */
      restoreAccountsMetadata: (backupAccounts) => {
        const { vaultBlob, mnemonicSession } = get();
        if (!vaultBlob || !mnemonicSession) return;
        if (!Array.isArray(backupAccounts) || backupAccounts.length === 0) return;

        const existing = Array.isArray(vaultBlob.accounts) ? vaultBlob.accounts : [];
        const existingByIndex = new Map(existing.map((a) => [a.index, a]));
        const newAccounts = [...existing];
        let changed = false;

        for (const backupAcc of backupAccounts) {
          const idx = Number(backupAcc?.index);
          if (!Number.isFinite(idx) || idx < 0) continue;

          const cleanName =
            typeof backupAcc?.name === 'string' && backupAcc.name.trim()
              ? backupAcc.name.trim()
              : null;
          const hidden = !!backupAcc?.hidden;

          // Case A: index ya existe (típicamente index 0 recién creado por
          // importExistingWallet). Aplicar solo metadata (name, hidden).
          if (existingByIndex.has(idx)) {
            const target = newAccounts.find((a) => a.index === idx);
            if (target) {
              let mutated = false;
              if (cleanName && target.name !== cleanName) {
                target.name = cleanName;
                mutated = true;
              }
              if (hidden !== !!target.hidden) {
                target.hidden = hidden;
                mutated = true;
              }
              if (mutated) changed = true;
            }
            continue;
          }

          // Case B: index > 0 no existe. Derivar desde mnemonic (NO confiar
          // en address del backup).
          try {
            const derived = deriveAccount(mnemonicSession, idx);
            newAccounts.push({
              index: derived.index,
              address: derived.address,
              name: cleanName || `Cuenta ${idx}`,
              ...(hidden ? { hidden: true } : {}),
            });
            changed = true;
          } catch (e) {
            console.warn(
              '[TuxaWallet] Failed to restore account at index',
              idx,
              e?.message
            );
          }
        }

        if (!changed) return;

        // Sort ascending por index
        newAccounts.sort((a, b) => a.index - b.index);

        // Determine activeAccount: first visible (por si cuenta 0 oculta)
        const firstVisible = newAccounts.find((a) => !a.hidden) || newAccounts[0];

        set({
          vaultBlob: { ...vaultBlob, accounts: newAccounts },
          activeAccount: firstVisible,
        });
      },
      
      getMnemonicForBackup: async (password) => {
        const { vaultBlob } = get();
        if (!vaultBlob) throw new Error('No hay billetera.');
        try {
          const { mnemonic } = await unlockWallet(vaultBlob, password);
          return mnemonic;
        } catch (err) {
          throw new Error('Contraseña incorrecta.');
        }
      },

      addTrackedToken: (tokenData) => {
        const { trackedTokens, hiddenTokens } = get();
        if (hiddenTokens.includes(tokenData.address.toLowerCase())) {
          set({
            hiddenTokens: hiddenTokens.filter((a) => a !== tokenData.address.toLowerCase()),
          });
        }
        if (
          trackedTokens.find(
            (t) => t.address.toLowerCase() === tokenData.address.toLowerCase()
          )
        ) {
          return;
        }
        const isOfficial = !!TOKEN_MAP[tokenData.address.toLowerCase()];
        const newToken = {
          ...tokenData,
          verified: isOfficial,
          logoURI: isOfficial ? null : tokenData.logoURI || null,
        };
        set({ trackedTokens: [...trackedTokens, newToken], error: null });
        return newToken;
      },

      syncOfficialTokens: () => {
        const { trackedTokens } = get();
        let changed = false;
        const updatedTokens = trackedTokens.map((t) => {
          const isNowOfficial = !!TOKEN_MAP[t.address.toLowerCase()];
          if (isNowOfficial) {
            if (!t.verified || t.logoURI) {
              changed = true;
              return { ...t, verified: true, logoURI: null };
            }
          }
          return t;
        });
        if (changed) set({ trackedTokens: updatedTokens });
      },

      updateTokenLogo: (address, newLogoURI) => {
        set((state) => ({
          trackedTokens: state.trackedTokens.map((t) =>
            t.address.toLowerCase() === address.toLowerCase()
              ? { ...t, logoURI: newLogoURI.trim() || null }
              : t
          ),
        }));
      },

      estimateGasFee: async (tokenAddress, toAddress, amount) => {
        try {
          const { activeAccount, mnemonicSession, trackedTokens } = get();
          if (!activeAccount || !mnemonicSession) return { feeEth: '0', isFree: true };

          const publicClient = getTuxaPublicClient();
          const { privateKey } = deriveAccount(mnemonicSession, activeAccount.index);
          const account = privateKeyToAccount(privateKey);

          let txParams = { account, to: toAddress, type: 'legacy' };
          if (isNativeToken(tokenAddress)) {
            txParams.value = parseEther(amount.toString());
          } else {
            const token = trackedTokens.find((t) => t.address === tokenAddress);
            if (!token) return { feeEth: '0', isFree: true };
            const parsedAmount = parseUnits(amount.toString(), token.decimals);
            txParams.to = tokenAddress;
            txParams.data = encodeFunctionData({
              abi: ERC20_ABI,
              functionName: 'transfer',
              args: [toAddress, parsedAmount],
            });
          }

          const gasLimit = await publicClient.estimateGas(txParams);
          const gasPrice = await publicClient.getGasPrice();
          const feeWei = gasLimit * gasPrice;
          const feeEth = formatEther(feeWei);

          if (Number(feeEth) < 0.00001 || gasPrice === 0n)
            return { feeEth: '0.0000', isFree: true };
          return { feeEth: Number(feeEth).toFixed(6), isFree: false };
        } catch (error) {
          return { feeEth: '0.0000', isFree: true };
        }
      },

      sendNativeTransaction: async (toAddress, amountEther, dryRun = false) => {
        const { isUnlocked, mnemonicSession, activeAccount, isLoading } = get();
        if (isLoading) return;
        if (!isUnlocked || !mnemonicSession) {
          set({ error: 'Billetera bloqueada.' });
          return;
        }
        if (!isAddress(toAddress)) {
          set({ error: 'Dirección inválida.' });
          throw new Error('Dirección inválida.');
        }

        set({ isLoading: true, error: null });
        try {
          const { privateKey } = deriveAccount(mnemonicSession, activeAccount.index);
          const account = privateKeyToAccount(privateKey);
          const walletClient = createTuxaWalletClient(account);
          const publicClient = getTuxaPublicClient();

          const baseTx = {
            to: toAddress,
            value: parseEther(amountEther),
            type: 'legacy',
          };
          const preparedTx = await publicClient.prepareTransactionRequest({
            ...baseTx,
            account,
            chain: walletClient.chain,
          });

          if (dryRun) {
            const signedTx = await walletClient.signTransaction(preparedTx);
            set({ isLoading: false });
            return { success: true, hash: signedTx, message: '✅ Firma exitosa.' };
          }

          const hash = await walletClient.sendTransaction(preparedTx);

          get().addPendingTransaction({
            hash,
            type: 'send',
            amount: amountEther,
            symbol: 'ETH',
            to: toAddress,
            isComplex: false,
          });

          set({ isLoading: false });
          return {
            success: true,
            hash,
            status: 'pending',
          };
        } catch (err) {
          set({
            isLoading: false,
            error: err.shortMessage || err.message || 'Error al enviar transacción.',
          });
          throw err;
        }
      },

      sendERC20Token: async (tokenAddress, toAddress, amount, dryRun = false) => {
        const { isUnlocked, mnemonicSession, activeAccount, trackedTokens } = get();
        if (!isUnlocked || !mnemonicSession) throw new Error('Billetera bloqueada.');
        if (!isAddress(toAddress)) {
          set({ error: 'Dirección inválida.' });
          throw new Error('Dirección inválida.');
        }

        const token = trackedTokens.find((t) => t.address === tokenAddress);
        if (!token) throw new Error('Token no encontrado.');

        set({ isLoading: true, error: null });
        try {
          const { privateKey } = deriveAccount(mnemonicSession, activeAccount.index);
          const account = privateKeyToAccount(privateKey);
          const walletClient = createTuxaWalletClient(account);
          const publicClient = getTuxaPublicClient();

          const parsedAmount = parseUnits(amount, token.decimals);
          const data = encodeFunctionData({
            abi: ERC20_ABI,
            functionName: 'transfer',
            args: [toAddress, parsedAmount],
          });
          const preparedTx = await publicClient.prepareTransactionRequest({
            to: tokenAddress,
            data,
            account,
            type: 'legacy',
          });

          if (dryRun) {
            const signedTx = await walletClient.signTransaction(preparedTx);
            set({ isLoading: false });
            return { success: true, hash: signedTx, message: '✅ Firma ERC-20 exitosa.' };
          }

          const hash = await walletClient.sendTransaction(preparedTx);

          get().addPendingTransaction({
            hash,
            type: 'send',
            amount: amount,
            symbol: token.symbol,
            to: toAddress,
            tokenAddress: tokenAddress,
            isComplex: false,
          });

          set({ isLoading: false });
          return {
            success: true,
            hash,
            status: 'pending',
          };
        } catch (err) {
          set({
            isLoading: false,
            error: err.shortMessage || err.message || 'Error al enviar token.',
          });
          throw err;
        }
      },
    }),
    {
      name: 'tuxawallet-storage',
      storage: createJSONStorage(() => localStorage),
      version: 1,
      migrate: (persistedState, version) => {
        if (version === 0 && persistedState.trackedTokens) {
          persistedState.trackedTokens = persistedState.trackedTokens.filter(
            (t) => t.address.toLowerCase() !== '0x5a524251df27a25ac6b9964a93e1c23ad692688d'
          );
        }
        return persistedState;
      },
      partialize: (state) => ({
        vaultBlob: state.vaultBlob,
        trackedTokens: state.trackedTokens,
        fiatCurrency: state.fiatCurrency,
        favoriteTokens: state.favoriteTokens,
        hiddenTokens: state.hiddenTokens,
        pendingTransactions: state.pendingTransactions,
        autoLockMinutes: state.autoLockMinutes,
        requirePasswordOnSign: state.requirePasswordOnSign,
        lastActivitiesViewAtByAccount: state.lastActivitiesViewAtByAccount,
      }),
    }
  )
);
