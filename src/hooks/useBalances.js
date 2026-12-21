import { useEffect, useMemo } from 'react';
import { useWalletStore } from '../store/useWalletStore.js';
import { useBalanceStore } from '../store/useBalanceStore.js';
import { LEGACY_ETH_ERC20 } from '../config/tokens.config.js';

/**
 * ============================================================================
 *  TUXAWALLET — useBalances (v2 — usa LEGACY_ETH_ERC20)
 * ============================================================================
 *  CAMBIOS v2 (fix auditoría):
 *    - Reemplazado el hardcoded '0x5a52...688d' por LEGACY_ETH_ERC20 import.
 * ============================================================================
 */

export function useBalances() {
  const address = useWalletStore((s) => s.activeAccount?.address);
  const trackedTokens = useWalletStore((s) => s.trackedTokens);

  const tokens = useMemo(
    () =>
      trackedTokens.filter(
        (t) => t.address.toLowerCase() !== LEGACY_ETH_ERC20
      ),
    [trackedTokens]
  );

  const { refresh, byAccount } = useBalanceStore();

  const entry = address ? byAccount[address.toLowerCase()] : null;

  const isInitialLoading = !entry || entry.status === 'loading';
  const isRefreshing = entry?.status === 'refreshing';

  useEffect(() => {
    if (address) {
      refresh(address, tokens);
    }
  }, [address, tokens, refresh]);

  return {
    entry,
    isInitialLoading,
    isRefreshing,
    refetch: () => address && refresh(address, tokens, { force: true }),
  };
}
