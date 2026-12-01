import { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  FileUp,
  Search,
  MessageSquare,
  BookOpen,
  Settings,
  Menu,
  X,
  Plus,
} from 'lucide-react';
import { api } from './services/api';
import type { DashboardStats, DocumentRecord } from './types/knowledge';
import { DashboardView } from './components/DashboardView';
import { DocumentsView } from './components/DocumentsView';
import { SearchView } from './components/SearchView';
import { ChatView } from './components/ChatView';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { SettingsView } from './components/SettingsView';
import { DocumentDetailModal } from './components/DocumentDetailModal';
import { ToastContainer, type ToastItem } from './components/Toast';

type NavTab = 'dashboard' | 'documents' | 'search' | 'chat' | 'knowledge' | 'settings';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'documents', label: 'Documents', icon: FileUp },
  { id: 'search', label: 'AI Search', icon: Search },
  { id: 'chat', label: 'Knowledge Chat', icon: MessageSquare },
  { id: 'knowledge', label: 'Knowledge Base', icon: BookOpen },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [dashboardStats, setDashboardStats] = useState<DashboardStats | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);

  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [inspectTarget, setInspectTarget] = useState<{
    documentId: string;
    pageNumber?: number | null;
    chunkId?: string | null;
  } | null>(null);

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const refreshCoreData = useCallback(async () => {
    try {
      setDataError(null);
      const [stats, docsRes] = await Promise.all([api.getDashboard(), api.listDocuments()]);
      setDashboardStats(stats);
      setDocuments(docsRes.documents);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to reach backend API.');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    void refreshCoreData();
  }, [refreshCoreData]);

  const currentLabel = NAV_ITEMS.find((i) => i.id === activeTab)?.label || 'Dashboard';

  const handleOpenConversation = (convId: string) => {
    setActiveConversationId(convId);
    setActiveTab('chat');
  };

  const handlePrimaryHeaderAction = () => {
    if (activeTab === 'chat') {
      setActiveConversationId(null);
      return;
    }
    setActiveTab('documents');
  };

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-slate-800/90 bg-[#0F172A] shrink-0">
        <div className="h-16 flex items-center px-6 border-b border-slate-800/90">
          <span className="text-base font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
            Enterprise Knowledge
          </span>
        </div>

        <nav className="flex-1 p-3.5 space-y-1" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/90 p-4 text-xs text-slate-400">
          <p className="font-medium text-slate-300">Hybrid RAG Engine</p>
          <p className="mt-0.5 text-slate-500 font-mono tabular-nums">
            {dashboardStats?.totalDocuments ?? 0} docs · {dashboardStats?.totalChunks ?? 0} chunks
          </p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/75"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#0F172A] border-r border-slate-800 flex flex-col h-full z-10">
            <div className="h-16 flex items-center justify-between px-5 border-b border-slate-800">
              <span className="text-base font-bold text-slate-50 whitespace-nowrap">
                Enterprise Knowledge
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 p-3.5 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b border-slate-800/90 bg-[#0F172A]/80 backdrop-blur-md px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-lg p-2 text-slate-300 hover:bg-slate-800"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-400 truncate">
              <span className="hidden sm:inline">Workspace</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-medium text-slate-100 truncate">{currentLabel}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handlePrimaryHeaderAction}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            {activeTab === 'chat' ? 'New Chat' : 'Upload Document'}
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              stats={dashboardStats}
              loading={loadingData}
              error={dataError}
              onNavigate={(tab) => setActiveTab(tab)}
              onInspectDocument={(id) => setInspectTarget({ documentId: id })}
              onOpenConversation={handleOpenConversation}
            />
          )}

          {activeTab === 'documents' && (
            <DocumentsView
              documents={documents}
              loading={loadingData}
              onRefresh={refreshCoreData}
              onInspect={(id) => setInspectTarget({ documentId: id })}
              onNotify={notify}
            />
          )}

          {activeTab === 'search' && (
            <SearchView
              onInspectDocument={(documentId, pageNumber, chunkId) =>
                setInspectTarget({ documentId, pageNumber, chunkId })
              }
              onSearchPerformed={() => void refreshCoreData()}
            />
          )}

          {activeTab === 'chat' && (
            <ChatView
              activeConversationId={activeConversationId}
              onSelectConversation={setActiveConversationId}
              onInspectDocument={(documentId, pageNumber, chunkId) =>
                setInspectTarget({ documentId, pageNumber, chunkId })
              }
              onNotify={notify}
              onActivity={() => void refreshCoreData()}
            />
          )}

          {activeTab === 'knowledge' && (
            <KnowledgeBaseView
              documents={documents}
              loading={loadingData}
              onRefresh={refreshCoreData}
              onInspect={(id) => setInspectTarget({ documentId: id })}
              onNotify={notify}
            />
          )}

          {activeTab === 'settings' && <SettingsView onNotify={notify} />}
        </main>
      </div>

      <DocumentDetailModal
        documentId={inspectTarget?.documentId ?? null}
        highlightPage={inspectTarget?.pageNumber}
        highlightChunkId={inspectTarget?.chunkId}
        onClose={() => setInspectTarget(null)}
        onReprocess={async (id) => {
          const res = await api.reprocessDocument(id);
          notify('success', `Reprocessed "${res.document.filename}".`);
          await refreshCoreData();
        }}
        onDelete={async (id) => {
          await api.deleteDocument(id);
          notify('success', 'Document deleted.');
          await refreshCoreData();
        }}
      />

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
