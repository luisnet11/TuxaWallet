import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useWalletStore } from './store/useWalletStore.js';
import { injectTuxaProvider } from './services/walletProvider.js';
import { hydrateRegistry, isRegistryHydrated } from './services/tokenRegistry.service.js';
import useAutoLock from './hooks/useAutoLock.js';

import Welcome from './pages/Welcome/Welcome.jsx';
import CreateWallet from './pages/CreateWallet/CreateWallet.jsx';
import ImportMnemonic from './pages/ImportMnemonic/ImportMnemonic.jsx';
import ImportBackup from './pages/ImportBackup/ImportBackup.jsx';
import UnlockWallet from './pages/UnlockWallet/UnlockWallet.jsx';
import Dashboard from './pages/Dashboard/Dashboard.jsx';
import AddressBook from './pages/AddressBook/AddressBook.jsx';
import Send from './pages/Send/Send.jsx';
import Assets from './pages/Assets/Assets.jsx';
import Receive from './pages/Receive/Receive.jsx';
import Activities from './pages/Activities/Activities.jsx';
import ImportToken from './pages/ImportToken/ImportToken.jsx';
import Settings from './pages/Settings/Settings.jsx';
import TokenDetail from './pages/TokenDetail/TokenDetail.jsx';

import ApprovalModal from './components/ApprovalModal.jsx';

function ProtectedRoute({ children }) {
  const { isUnlocked } = useWalletStore();
  const location = useLocation();

  if (!isUnlocked) {
    return <Navigate to="/unlock" state={{ from: location }} replace />;
  }
  return children;
}

function AppContent() {
  const { vaultBlob, isUnlocked } = useWalletStore();

  useAutoLock(5);

  return (
    <>
      <Routes>
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/create-wallet" element={<CreateWallet />} />
        <Route path="/import-mnemonic" element={<ImportMnemonic />} />
        <Route path="/import-backup" element={<ImportBackup />} />

        <Route
          path="/unlock"
          element={vaultBlob ? <UnlockWallet /> : <Navigate to="/welcome" replace />}
        />

        <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
        <Route path="/address-book" element={<ProtectedRoute><AddressBook /></ProtectedRoute>} />
        <Route path="/send" element={<ProtectedRoute><Send /></ProtectedRoute>} />
        <Route path="/assets" element={<ProtectedRoute><Assets /></ProtectedRoute>} />
        <Route path="/receive" element={<ProtectedRoute><Receive /></ProtectedRoute>} />
        <Route path="/activities" element={<ProtectedRoute><Activities /></ProtectedRoute>} />
        <Route path="/import-token" element={<ProtectedRoute><ImportToken /></ProtectedRoute>} />
        <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
        <Route path="/token-detail" element={<ProtectedRoute><TokenDetail /></ProtectedRoute>} />

        <Route
          path="*"
          element={
            !vaultBlob
              ? <Navigate to="/welcome" replace />
              : (!isUnlocked ? <Navigate to="/unlock" replace /> : <Navigate to="/dashboard" replace />)
          }
        />
      </Routes>

      <ApprovalModal />
    </>
  );
}

export default function App() {
  // ← NUEVO: suscribimos vaultBlob para el efecto de re-sync
  const vaultBlob = useWalletStore((s) => s.vaultBlob);

  useEffect(() => {
    injectTuxaProvider();
    // ← CAMBIO: hidratar registry (fire-and-forget). Al terminar, sync de
    // verified flags en trackedTokens (tokens que acaban de ser marcados
    // oficiales tras la hidratación necesitan que su `verified` se actualice).
    hydrateRegistry().then(() => {
      useWalletStore.getState().syncOfficialTokens();
    });
  }, []);

  // ← NUEVO: si el usuario crea/importa billetera DESPUÉS de que hydrate
  // haya terminado (ej. ya estaba hidratado de un mount previo, o el
  // create/import tarda más), re-sync verified flags. Cubre el caso:
  // - trackedTokens = DEFAULT_TOKENS (sin verified flag) tras import
  // - hydrate ya completó antes → TOKEN_MAP tiene los 5 punteados
  // - syncOfficialTokens → marca verified:true en AURORA, wNEAR, USDC, USDT
  useEffect(() => {
    if (vaultBlob && isRegistryHydrated()) {
      useWalletStore.getState().syncOfficialTokens();
    }
  }, [vaultBlob]);

  return (
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  );
}
