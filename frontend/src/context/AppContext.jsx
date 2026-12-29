import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../services/api';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [activePage, setActivePage] = useState('dashboard');
  const [systemStatus, setSystemStatus] = useState(null);
  const [backendOffline, setBackendOffline] = useState(false);
  const [selectedDocumentId, setSelectedDocumentId] = useState(null);
  const [pendingAssistantQuery, setPendingAssistantQuery] = useState('');
  const [pendingCollectionId, setPendingCollectionId] = useState('');
  const [pendingExploreQuery, setPendingExploreQuery] = useState('');
  const [toasts, setToasts] = useState([]);
  const [vaultRefreshKey, setVaultRefreshKey] = useState(0);
  const [theme, setTheme] = useState('dark');

  const notify = useCallback((type, title, message = '') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, title, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const applyTheme = useCallback((nextTheme) => {
    setTheme(nextTheme);
    if (nextTheme === 'dark') {
      document.documentElement.classList.add('dark');
      document.body.className =
        'bg-[#090a0f] text-zinc-100 antialiased selection:bg-indigo-500/30 selection:text-indigo-200';
    } else {
      document.documentElement.classList.remove('dark');
      document.body.className =
        'bg-zinc-50 text-zinc-900 antialiased selection:bg-indigo-500/20 selection:text-indigo-900';
    }
  }, []);

  const refreshSystemStatus = useCallback(async () => {
    try {
      const status = await api.getSystemStatus();
      setSystemStatus(status);
      setBackendOffline(false);
      if (status.theme) applyTheme(status.theme);
      return status;
    } catch {
      setBackendOffline(true);
      return null;
    }
  }, [applyTheme]);

  useEffect(() => {
    refreshSystemStatus();
  }, [refreshSystemStatus]);

  const bumpRefresh = useCallback(() => {
    setVaultRefreshKey((k) => k + 1);
  }, []);

  const openDocument = useCallback((docId) => {
    setSelectedDocumentId(docId);
  }, []);

  const closeDocument = useCallback(() => {
    setSelectedDocumentId(null);
  }, []);

  const launchAssistantWithQuery = useCallback((query) => {
    setPendingAssistantQuery(query);
    setActivePage('assistant');
  }, []);

  const launchAssistantForCollection = useCallback((collectionId) => {
    setPendingCollectionId(String(collectionId));
    setActivePage('assistant');
  }, []);

  const launchExploreWithQuery = useCallback((query) => {
    setPendingExploreQuery(query);
    setActivePage('explore');
  }, []);

  return (
    <AppContext.Provider
      value={{
        activePage,
        setActivePage,
        systemStatus,
        refreshSystemStatus,
        backendOffline,
        selectedDocumentId,
        openDocument,
        closeDocument,
        pendingAssistantQuery,
        setPendingAssistantQuery,
        pendingCollectionId,
        setPendingCollectionId,
        launchAssistantWithQuery,
        launchAssistantForCollection,
        pendingExploreQuery,
        setPendingExploreQuery,
        launchExploreWithQuery,
        toasts,
        notify,
        dismissToast,
        vaultRefreshKey,
        bumpRefresh,
        theme,
        applyTheme,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
