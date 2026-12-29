import { useState } from 'react';
import {
  Bot,
  Brain,
  Compass,
  FolderKanban,
  LayoutDashboard,
  Library,
  Menu,
  Network,
  Plus,
  Settings,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { UploadModal } from '../components/UploadModal';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'vault', label: 'My Vault', icon: Library },
  { id: 'assistant', label: 'AI Assistant', icon: Bot },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'collections', label: 'Collections', icon: FolderKanban },
  { id: 'knowledge-map', label: 'Knowledge Map', icon: Network },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function AppLayout({ children }) {
  const { activePage, setActivePage, systemStatus, backendOffline } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadTab, setUploadTab] = useState('files');

  const currentNav = NAV_ITEMS.find((n) => n.id === activePage) || NAV_ITEMS[0];

  const openUploadModal = (tab = 'files') => {
    setUploadTab(tab);
    setUploadOpen(true);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex items-center gap-2.5 px-4 py-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-md shadow-indigo-600/20">
            <Brain className="h-4.5 w-4.5" />
          </div>
          <div>
            <span className="text-base font-semibold tracking-tight">LifeVault</span>
            <p className="text-[11px] text-zinc-500">AI Second Brain</p>
          </div>
        </div>

        <div className="px-3 pb-3">
          <button
            onClick={() => openUploadModal('files')}
            className="vault-btn-primary w-full justify-center py-2 text-xs"
          >
            <Plus className="h-4 w-4" />
            Add Knowledge
          </button>
        </div>

        <nav className="space-y-0.5 px-2.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActivePage(item.id);
                  setMobileOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-indigo-600/15 text-indigo-400'
                    : 'text-zinc-500 hover:bg-zinc-200/60 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-zinc-200 p-3 dark:border-zinc-800/80">
        {systemStatus ? (
          <button
            onClick={() => setActivePage('settings')}
            className="flex w-full items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-left text-xs hover:border-indigo-500/40 dark:border-zinc-800 dark:bg-[#0c0e14]"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  className={`h-2 w-2 rounded-full ${
                    systemStatus.llm_configured ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                <span className="font-medium capitalize">
                  {systemStatus.llm_configured ? systemStatus.llm_provider : 'LLM Setup Needed'}
                </span>
              </div>
              <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-500">
                {systemStatus.llm_configured ? systemStatus.llm_model : 'Click to add API key'}
              </p>
            </div>
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
          </button>
        ) : (
          <div className="rounded-lg border border-zinc-800 px-3 py-2 text-xs text-zinc-500">
            Connecting to backend...
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-zinc-50 text-zinc-900 dark:bg-[#090a0f] dark:text-zinc-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-zinc-200 bg-white dark:border-zinc-800/80 dark:bg-[#0c0e14] lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-50 w-64 border-r border-zinc-800 bg-white dark:bg-[#0c0e14]">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-lg p-1 text-zinc-400 hover:bg-zinc-800"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-zinc-200/80 bg-white/85 px-4 backdrop-blur dark:border-zinc-800/80 dark:bg-[#090a0f]/85 lg:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-sm font-semibold tracking-tight sm:text-base">
              {currentNav.label}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            {systemStatus && (
              <span className="hidden rounded-md border border-zinc-200 bg-zinc-100 px-2 py-1 font-mono text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-[#10121a] sm:inline-flex">
                {systemStatus.vector_chunk_count} vectors indexed
              </span>
            )}
            <button
              onClick={() => openUploadModal('note')}
              className="vault-btn-secondary py-1.5 text-xs"
            >
              Quick Note
            </button>
          </div>
        </header>

        {backendOffline && (
          <div className="flex items-center gap-2 border-b border-rose-500/30 bg-rose-500/10 px-6 py-2.5 text-xs text-rose-300">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>
              Backend API is unreachable. Ensure FastAPI is running on port 8000 (`./start.sh`).
            </span>
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          {children({ openUploadModal })}
        </main>
      </div>

      <UploadModal
        isOpen={uploadOpen}
        onClose={() => setUploadOpen(false)}
        defaultTab={uploadTab}
      />
    </div>
  );
}
