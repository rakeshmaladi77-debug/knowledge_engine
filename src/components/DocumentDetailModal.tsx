import { useEffect, useState } from 'react';
import { X, FileText, RefreshCw, Trash2, AlertCircle } from 'lucide-react';
import { api } from '../services/api';
import type { DocumentDetail } from '../types/knowledge';

interface DocumentDetailModalProps {
  documentId: string | null;
  highlightPage?: number | null;
  highlightChunkId?: string | null;
  onClose: () => void;
  onReprocess?: (id: string) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentDetailModal({
  documentId,
  highlightPage,
  highlightChunkId,
  onClose,
  onReprocess,
  onDelete,
}: DocumentDetailModalProps) {
  const [detail, setDetail] = useState<DocumentDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'chunks' | 'text'>('chunks');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!documentId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getDocument(documentId)
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load document.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [documentId]);

  if (!documentId) return null;

  const handleReprocess = async () => {
    if (!onReprocess || !detail) return;
    setBusy(true);
    try {
      await onReprocess(detail.id);
      const refreshed = await api.getDocument(detail.id);
      setDetail(refreshed);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!onDelete || !detail) return;
    setBusy(true);
    try {
      await onDelete(detail.id);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Document Inspector"
    >
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-xl border border-slate-800 bg-[#0F172A] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <FileText className="h-5 w-5 text-indigo-400 shrink-0" />
              <h2 className="text-lg font-semibold text-slate-100 truncate">
                {detail ? detail.filename : 'Loading document...'}
              </h2>
            </div>
            {detail && (
              <p className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
                {detail.file_type.toUpperCase()} · {formatBytes(detail.file_size)} · {detail.page_count}{' '}
                {detail.page_count === 1 ? 'page' : 'pages'} · {detail.total_chunks} chunks ·{' '}
                {detail.category}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {detail && onReprocess && (
              <button
                type="button"
                disabled={busy}
                onClick={handleReprocess}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                Reprocess
              </button>
            )}
            {detail && onDelete && (
              <button
                type="button"
                disabled={busy}
                onClick={handleDelete}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors"
              aria-label="Close inspector"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-2.5 bg-slate-950/40">
          <div className="flex items-center gap-1 rounded-lg bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('chunks')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'chunks'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Indexed Chunks ({detail?.chunks.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('text')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'text'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Extracted Text
            </button>
          </div>
          {highlightPage != null && (
            <span className="text-xs text-indigo-300 font-mono tabular-nums">
              Referenced Page {highlightPage}
            </span>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {loading && (
            <div className="space-y-3">
              <div className="h-20 rounded-lg bg-slate-900 animate-pulse" />
              <div className="h-20 rounded-lg bg-slate-900 animate-pulse" />
              <div className="h-20 rounded-lg bg-slate-900 animate-pulse" />
            </div>
          )}

          {error && (
            <div className="flex items-center gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
              <AlertCircle className="h-4 w-4 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!loading && !error && detail && detail.error_message && (
            <div className="mb-4 flex items-start gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
              <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">Processing Error</p>
                <p className="mt-1 text-red-300/90">{detail.error_message}</p>
              </div>
            </div>
          )}

          {!loading && !error && detail && activeTab === 'chunks' && (
            <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-lg bg-slate-950/30">
              {detail.chunks.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-400">
                  No indexed chunks are available for this document.
                </div>
              ) : (
                detail.chunks.map((chunk) => {
                  const isHighlighted =
                    (highlightChunkId && chunk.id === highlightChunkId) ||
                    (highlightPage != null && chunk.page_number === highlightPage);
                  return (
                    <div
                      key={chunk.id}
                      className={`p-4 transition-colors ${
                        isHighlighted ? 'bg-indigo-500/10' : 'hover:bg-slate-900/50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 mb-2 font-mono tabular-nums">
                        <span>
                          Chunk #{chunk.chunk_index + 1}
                          {chunk.page_number != null ? ` · Page ${chunk.page_number}` : ''}
                          {chunk.section_title ? ` · ${chunk.section_title}` : ''}
                        </span>
                        <span>
                          {chunk.token_count} tokens · {chunk.embedding_model}
                        </span>
                      </div>
                      <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
                        {chunk.text}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {!loading && !error && detail && activeTab === 'text' && (
            <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-5">
              <pre className="text-sm text-slate-300 whitespace-pre-wrap font-sans leading-relaxed">
                {detail.extracted_text || 'No extracted text stored.'}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
