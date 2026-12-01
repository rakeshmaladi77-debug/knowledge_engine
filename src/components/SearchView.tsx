import { useState, type FormEvent } from 'react';
import { Search, FileText, AlertCircle, Loader2, ExternalLink } from 'lucide-react';
import { api } from '../services/api';
import type { SearchMode, SearchResultItem } from '../types/knowledge';

interface SearchViewProps {
  onInspectDocument: (documentId: string, pageNumber?: number | null, chunkId?: string | null) => void;
  onSearchPerformed: () => void;
}

export function SearchView({ onInspectDocument, onSearchPerformed }: SearchViewProps) {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<SearchMode>('hybrid');
  const [limit, setLimit] = useState(8);
  const [threshold, setThreshold] = useState(0.2);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResultItem[] | null>(null);
  const [lastQuery, setLastQuery] = useState('');

  const executeSearch = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setError('Enter a keyword or natural-language query to search.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await api.search(mode, trimmed, limit, threshold);
      setResults(data.results);
      setLastQuery(data.query);
      onSearchPerformed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
          AI-Powered Knowledge Search
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Query your indexed documents with BM25 lexical matching, dense vector similarity, or Reciprocal Rank Fusion (RRF) hybrid retrieval.
        </p>
      </div>

      {/* Search Controls */}
      <form
        onSubmit={(e) => void executeSearch(e)}
        className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search policies, specifications, procedures, or technical terms..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-10 pr-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            Run Search
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-800/80">
          <div className="flex items-center gap-1 rounded-lg bg-slate-950 p-1 border border-slate-800">
            {(['hybrid', 'semantic', 'keyword'] as SearchMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors capitalize whitespace-nowrap ${
                  mode === m
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m === 'keyword' ? 'Keyword (BM25)' : m === 'semantic' ? 'Semantic (Vector)' : 'Hybrid (RRF)'}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-300">
            <label className="flex items-center gap-2">
              <span className="text-slate-400">Results</span>
              <select
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value))}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-mono text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {[5, 8, 12, 20].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>

            {mode !== 'keyword' && (
              <label className="flex items-center gap-2.5">
                <span className="text-slate-400">Similarity Threshold</span>
                <input
                  type="range"
                  min={0}
                  max={0.8}
                  step={0.05}
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                  className="w-24 accent-indigo-500"
                />
                <span className="font-mono tabular-nums w-9 text-right text-slate-200">
                  {threshold.toFixed(2)}
                </span>
              </label>
            )}
          </div>
        </div>
      </form>

      {error && (
        <div className="flex items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          <AlertCircle className="h-4 w-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Results Area */}
      {results === null ? (
        <div className="rounded-xl border border-slate-800 bg-[#111827] px-6 py-12 text-center">
          <Search className="mx-auto h-8 w-8 text-slate-600" />
          <p className="mt-3 text-sm font-medium text-slate-300">Ready to search indexed knowledge</p>
          <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
            Select Keyword (BM25), Semantic (Vector), or Hybrid (RRF) retrieval and submit a query above.
          </p>
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#111827] px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-300">
            No matching document chunks found for "{lastQuery}"
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Try switching to Hybrid mode, lowering the similarity threshold, or uploading more documents.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              Showing <strong className="text-slate-200 font-mono tabular-nums">{results.length}</strong>{' '}
              ranked {results.length === 1 ? 'chunk' : 'chunks'} for "{lastQuery}"
            </span>
            <span className="capitalize font-mono">{mode} retrieval</span>
          </div>

          <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
            {results.map((item, idx) => (
              <div key={item.chunk_id} className="p-5 hover:bg-slate-800/30 transition-colors">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      #{idx + 1}
                    </span>
                    <FileText className="h-4 w-4 text-indigo-400 shrink-0" />
                    <button
                      type="button"
                      onClick={() =>
                        onInspectDocument(item.document_id, item.page_number, item.chunk_id)
                      }
                      className="text-sm font-semibold text-slate-100 hover:text-indigo-300 truncate text-left"
                    >
                      {item.filename}
                    </button>
                  </div>

                  <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-slate-400">
                    <span>
                      {item.page_number != null ? `Page ${item.page_number}` : 'Unpaginated'}
                      {item.section_title ? ` · ${item.section_title}` : ''}
                    </span>
                    <span className="text-indigo-300">
                      Score {item.score.toFixed(4)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onInspectDocument(item.document_id, item.page_number, item.chunk_id)
                      }
                      className="inline-flex items-center gap-1 text-slate-300 hover:text-white font-sans font-medium"
                    >
                      Open
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <p className="mt-2.5 text-sm text-slate-300 leading-relaxed">{item.snippet}</p>

                <p className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
                  Method: {item.method}
                  {item.bm25_score != null ? ` · BM25: ${item.bm25_score.toFixed(3)}` : ''}
                  {item.semantic_score != null ? ` · Cosine: ${item.semantic_score.toFixed(3)}` : ''}
                  {` · Chunk #${item.chunk_index + 1}`}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
