import { useMemo, useState } from 'react';
import { Search, Eye, RefreshCw, Trash2, BookOpen } from 'lucide-react';
import { api } from '../services/api';
import type { DocumentRecord } from '../types/knowledge';
import { formatBytes } from './DocumentDetailModal';
import { StatusLabel } from './StatusLabel';

interface KnowledgeBaseViewProps {
  documents: DocumentRecord[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onInspect: (id: string) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export function KnowledgeBaseView({
  documents,
  loading,
  onRefresh,
  onInspect,
  onNotify,
}: KnowledgeBaseViewProps) {
  const [filterText, setFilterText] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'failed'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(documents.map((d) => d.category))).sort();
    return ['All', ...unique];
  }, [documents]);

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return documents.filter((doc) => {
      if (selectedCategory !== 'All' && doc.category !== selectedCategory) return false;
      if (statusFilter !== 'all' && doc.processing_status !== statusFilter) return false;
      if (
        q &&
        !doc.filename.toLowerCase().includes(q) &&
        !doc.category.toLowerCase().includes(q) &&
        !doc.file_type.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [documents, filterText, selectedCategory, statusFilter]);

  const handleReprocess = async (id: string) => {
    setBusyId(id);
    try {
      const res = await api.reprocessDocument(id);
      onNotify('success', `Reprocessed "${res.document.filename}".`);
      await onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Reprocess failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string, filename: string) => {
    setBusyId(id);
    try {
      await api.deleteDocument(id);
      onNotify('success', `Deleted "${filename}".`);
      await onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Knowledge Base</h1>
        <p className="mt-1 text-sm text-slate-400">
          Browse, filter, preview, and maintain all organizational documents stored in the knowledge index.
        </p>
      </div>

      {/* Filter Bar */}
      <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter by filename, category, or format..."
            className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-slate-950 p-1 border border-slate-800">
            {(['all', 'completed', 'failed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                  statusFilter === st
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            aria-label="Filter by category"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                Category: {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Document Cards Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-44 rounded-xl bg-slate-800/60 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#111827] px-6 py-12 text-center">
          <BookOpen className="mx-auto h-8 w-8 text-slate-600" />
          <p className="mt-3 text-sm font-medium text-slate-300">No matching documents</p>
          <p className="mt-1 text-xs text-slate-500">
            Adjust your filter criteria or upload documents in the Documents module.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((doc) => {
            const busy = busyId === doc.id;
            return (
              <article
                key={doc.id}
                className="rounded-xl border border-slate-800 bg-[#111827] p-5 flex flex-col justify-between gap-4 hover:border-slate-700 transition-colors"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onInspect(doc.id)}
                      className="text-left text-base font-semibold text-slate-100 hover:text-indigo-300 line-clamp-1"
                    >
                      {doc.filename}
                    </button>
                    <StatusLabel status={doc.processing_status} />
                  </div>

                  <p className="mt-1.5 text-xs text-slate-400 font-mono tabular-nums">
                    {doc.category} · {doc.file_type.toUpperCase()} · {formatBytes(doc.file_size)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                    {doc.page_count} {doc.page_count === 1 ? 'page' : 'pages'} · {doc.total_chunks}{' '}
                    chunks · {new Date(doc.upload_date).toLocaleDateString()}
                  </p>

                  {doc.error_message && (
                    <p className="mt-2.5 text-xs text-red-400 line-clamp-2">
                      {doc.error_message}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onInspect(doc.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300 transition-colors"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Preview & Chunks
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleReprocess(doc.id)}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40 transition-colors"
                      aria-label={`Reprocess ${doc.filename}`}
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete(doc.id, doc.filename)}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-300 disabled:opacity-40 transition-colors"
                      aria-label={`Delete ${doc.filename}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
