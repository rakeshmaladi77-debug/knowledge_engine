import { ArrowRight, FileUp, MessageSquare, Search, AlertCircle } from 'lucide-react';
import type { DashboardStats } from '../types/knowledge';
import { formatBytes } from './DocumentDetailModal';
import { StatusLabel } from './StatusLabel';

interface DashboardViewProps {
  stats: DashboardStats | null;
  loading: boolean;
  error: string | null;
  onNavigate: (tab: 'documents' | 'search' | 'chat' | 'knowledge') => void;
  onInspectDocument: (id: string) => void;
  onOpenConversation: (conversationId: string) => void;
}

export function DashboardView({
  stats,
  loading,
  error,
  onNavigate,
  onInspectDocument,
  onOpenConversation,
}: DashboardViewProps) {
  if (error) {
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-5 flex items-center gap-3 text-sm text-red-200">
        <AlertCircle className="h-5 w-5 text-red-400 shrink-0" />
        <span>{error}</span>
      </div>
    );
  }

  const kpis = [
    {
      label: 'Total Uploaded Documents',
      value: stats?.totalDocuments ?? 0,
      sub: `${stats?.failedDocuments ?? 0} failed · ${stats?.processingDocuments ?? 0} in queue`,
    },
    {
      label: 'Processed Documents',
      value: stats?.completedDocuments ?? 0,
      sub:
        stats && stats.totalDocuments > 0
          ? `${Math.round((stats.completedDocuments / stats.totalDocuments) * 100)}% completion rate`
          : 'Awaiting first document',
    },
    {
      label: 'Total Indexed Chunks',
      value: stats?.totalChunks ?? 0,
      sub: 'Vectorized and BM25 indexed',
    },
    {
      label: 'Total Searches Performed',
      value: stats?.totalSearches ?? 0,
      sub: `${stats?.totalConversations ?? 0} active conversations`,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Knowledge Overview
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Live indexing, retrieval telemetry, and organizational document coverage from SQLite.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('search')}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Search className="h-3.5 w-3.5" />
            Search Knowledge
          </button>
          <button
            type="button"
            onClick={() => onNavigate('chat')}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors whitespace-nowrap"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Ask AI Assistant
          </button>
        </div>
      </div>

      {/* 4-column KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-slate-800 bg-[#111827] p-5"
          >
            <p className="text-xs font-medium text-slate-400">{kpi.label}</p>
            {loading ? (
              <div className="mt-3 h-8 w-20 rounded bg-slate-800 animate-pulse" />
            ) : (
              <p className="mt-2 text-3xl font-semibold text-slate-50 font-mono tabular-nums tracking-tight">
                {kpi.value.toLocaleString()}
              </p>
            )}
            <p className="mt-2 text-xs text-slate-500 font-mono tabular-nums">{kpi.sub}</p>
          </div>
        ))}
      </div>

      {/* Main 2-column content grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Recent Document Uploads */}
        <section className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
            <h2 className="text-base font-semibold text-slate-100">Recent Document Uploads</h2>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300 transition-colors whitespace-nowrap"
            >
              Manage all
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="p-5 space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-11 rounded bg-slate-800/70 animate-pulse" />
              ))}
            </div>
          ) : !stats || stats.recentDocuments.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-300">No documents indexed yet</p>
              <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
                Upload PDF, DOCX, TXT, or Markdown files to build your hybrid search index.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('documents')}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 transition-colors"
              >
                <FileUp className="h-3.5 w-3.5" />
                Upload First Document
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-xs font-medium text-slate-400">
                    <th className="py-3 px-5">Document</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Chunks</th>
                    <th className="py-3 px-5 text-right">Size</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-sm">
                  {stats.recentDocuments.map((doc) => (
                    <tr
                      key={doc.id}
                      onClick={() => onInspectDocument(doc.id)}
                      className="hover:bg-slate-800/40 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-5 max-w-[240px]">
                        <p className="font-medium text-slate-200 truncate">{doc.filename}</p>
                        <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                          {doc.file_type.toUpperCase()} · {doc.category} ·{' '}
                          {new Date(doc.upload_date).toLocaleDateString()}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel status={doc.processing_status} />
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                        {doc.total_chunks}
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums text-slate-400 text-xs">
                        {formatBytes(doc.file_size)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right column: Recent Questions + Knowledge Breakdown */}
        <div className="lg:col-span-5 space-y-6">
          <section className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-100">Recent Questions</h2>
              <button
                type="button"
                onClick={() => onNavigate('chat')}
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300 transition-colors whitespace-nowrap"
              >
                Open chat
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {loading ? (
              <div className="p-5 space-y-3">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-10 rounded bg-slate-800/70 animate-pulse" />
                ))}
              </div>
            ) : !stats || stats.recentQuestions.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <p className="text-sm text-slate-400">No questions asked yet.</p>
                <p className="mt-1 text-xs text-slate-500">
                  Start a conversation in Knowledge Chat to query your uploaded files.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-800/70">
                {stats.recentQuestions.map((q) => (
                  <li key={q.id}>
                    <button
                      type="button"
                      onClick={() => onOpenConversation(q.conversation_id)}
                      className="w-full text-left px-5 py-3 hover:bg-slate-800/40 transition-colors"
                    >
                      <p className="text-sm text-slate-200 line-clamp-1">{q.content}</p>
                      <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                        {new Date(q.created_at).toLocaleString()}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
            <div className="border-b border-slate-800 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-100">Knowledge Base Statistics</h2>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <p className="text-xs font-medium text-slate-400 mb-2">By Category</p>
                {!stats || stats.categoryBreakdown.length === 0 ? (
                  <p className="text-xs text-slate-500">No categories recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-800/60">
                    {stats.categoryBreakdown.map((cat) => (
                      <div
                        key={cat.category}
                        className="py-2 flex items-center justify-between text-xs"
                      >
                        <span className="text-slate-300 font-medium">{cat.category}</span>
                        <span className="text-slate-400 font-mono tabular-nums">
                          {cat.count} {cat.count === 1 ? 'doc' : 'docs'} · {cat.chunks} chunks
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-800/80">
                <p className="text-xs font-medium text-slate-400 mb-2">Search Modes Used</p>
                {!stats || stats.searchModeBreakdown.length === 0 ? (
                  <p className="text-xs text-slate-500">No searches recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-800/60">
                    {stats.searchModeBreakdown.map((item) => (
                      <div
                        key={item.mode}
                        className="py-2 flex items-center justify-between text-xs"
                      >
                        <span className="text-slate-300 capitalize">{item.mode} Search</span>
                        <span className="text-slate-400 font-mono tabular-nums">
                          {item.count} {item.count === 1 ? 'query' : 'queries'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
