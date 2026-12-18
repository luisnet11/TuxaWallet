/**
 * TUXAWALLET — Store de permisos del provider EIP-1193.
 * Mirror en memoria del estado de DApps conectadas (gestionado por
 * walletProvider.js). Permite que Settings muestre y revoque permisos.
 * No persiste (los permisos viven solo en la sesión desbloqueada).
 */
import { create } from 'zustand';

export const useProviderPermissionsStore = create((set) => ({
  // [{ origin, connectedAt }]
  connectedDapps: [],

  setConnectedDapps: (dapps) => set({ connectedDapps: dapps }),

  removeDapp: (origin) =>
    set((state) => ({
      connectedDapps: state.connectedDapps.filter((d) => d.origin !== origin),
    })),
}));
