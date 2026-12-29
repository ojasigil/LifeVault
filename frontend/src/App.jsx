import { Suspense, lazy } from 'react';
import { Loader2 } from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { AppLayout } from './layouts/AppLayout';
import { DocumentDrawer } from './components/DocumentDrawer';
import { ToastContainer } from './components/ToastContainer';

const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const VaultPage = lazy(() =>
  import('./pages/VaultPage').then((m) => ({ default: m.VaultPage }))
);
const AssistantPage = lazy(() =>
  import('./pages/AssistantPage').then((m) => ({ default: m.AssistantPage }))
);
const ExplorePage = lazy(() =>
  import('./pages/ExplorePage').then((m) => ({ default: m.ExplorePage }))
);
const CollectionsPage = lazy(() =>
  import('./pages/CollectionsPage').then((m) => ({ default: m.CollectionsPage }))
);
const KnowledgeMapPage = lazy(() =>
  import('./pages/KnowledgeMapPage').then((m) => ({ default: m.KnowledgeMapPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

function PageFallback() {
  return (
    <div className="flex h-64 items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
    </div>
  );
}

function LifeVaultShell() {
  const { activePage } = useApp();

  const renderPage = ({ openUploadModal }) => {
    let view;
    switch (activePage) {
      case 'dashboard':
        view = <DashboardPage openUploadModal={openUploadModal} />;
        break;
      case 'vault':
        view = <VaultPage openUploadModal={openUploadModal} />;
        break;
      case 'assistant':
        view = <AssistantPage />;
        break;
      case 'explore':
        view = <ExplorePage />;
        break;
      case 'collections':
        view = <CollectionsPage />;
        break;
      case 'knowledge-map':
        view = <KnowledgeMapPage />;
        break;
      case 'settings':
        view = <SettingsPage />;
        break;
      default:
        view = <DashboardPage openUploadModal={openUploadModal} />;
    }
    return <Suspense fallback={<PageFallback />}>{view}</Suspense>;
  };

  return (
    <>
      <AppLayout>{renderPage}</AppLayout>
      <DocumentDrawer />
      <ToastContainer />
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <LifeVaultShell />
    </AppProvider>
  );
}
