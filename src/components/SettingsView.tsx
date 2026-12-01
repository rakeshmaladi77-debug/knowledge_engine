import { useEffect, useState, type FormEvent } from 'react';
import { Save, CheckCircle2, AlertTriangle, Loader2, Database, Cpu } from 'lucide-react';
import { api } from '../services/api';
import type { EngineSettings, SettingsResponse } from '../types/knowledge';

interface SettingsViewProps {
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export function SettingsView({ onNotify }: SettingsViewProps) {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [form, setForm] = useState<EngineSettings>({
    model: 'gemini-4-hydrogen',
    chunkSize: 800,
    chunkOverlap: 120,
    searchLimit: 8,
    similarityThreshold: 0.25,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadSettings = async () => {
    setLoading(true);
    try {
      const res = await api.getSettings();
      setData(res);
      setForm(res.settings);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSettings();
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (form.chunkOverlap >= form.chunkSize) {
      onNotify('error', 'Chunk overlap must be smaller than chunk size.');
      return;
    }
    setSaving(true);
    try {
      const res = await api.updateSettings(form);
      setForm(res.settings);
      await loadSettings();
      onNotify('success', 'Engine settings saved.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-32 rounded-xl bg-slate-800/60 animate-pulse" />
        <div className="h-64 rounded-xl bg-slate-800/60 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
          Platform Settings
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Configure chunking parameters, retrieval limits, Gemini model selection, and inspect server health.
        </p>
      </div>

      {/* AI Configuration Status */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Cpu className="h-5 w-5 text-indigo-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Google Gemini Configuration Status
              </h2>
              <p className="mt-1 text-sm text-slate-400">{data?.aiStatus.message}</p>
              <p className="mt-2 text-xs text-slate-400 font-mono">
                Provider: {data?.aiStatus.provider} · Embedding Engine: {data?.aiStatus.embeddingModel}
              </p>
            </div>
          </div>
          {data?.aiStatus.configured ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap shrink-0">
              <CheckCircle2 className="h-4 w-4" />
              Configured
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 whitespace-nowrap shrink-0">
              <AlertTriangle className="h-4 w-4" />
              Key Required for AI
            </span>
          )}
        </div>
      </section>

      {/* Pipeline & Retrieval Form */}
      <form
        onSubmit={(e) => void handleSave(e)}
        className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5"
      >
        <h2 className="text-base font-semibold text-slate-100">
          RAG & Ingestion Configuration
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label htmlFor="model-select" className="block text-xs font-medium text-slate-300 mb-1.5">
              Gemini Generation Model
            </label>
            <select
              id="model-select"
              value={form.model}
              onChange={(e) => setForm({ ...form, model: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="gemini-4-hydrogen">gemini-4-hydrogen (Recommended Fast Reasoning)</option>
              <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite (Lightweight High-Throughput)</option>
            </select>
          </div>

          <div>
            <label htmlFor="search-limit" className="block text-xs font-medium text-slate-300 mb-1.5">
              Default Search Result Limit
            </label>
            <input
              id="search-limit"
              type="number"
              min={1}
              max={30}
              value={form.searchLimit}
              onChange={(e) => setForm({ ...form, searchLimit: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label htmlFor="chunk-size" className="block text-xs font-medium text-slate-300 mb-1.5">
              Chunk Size (Tokens)
            </label>
            <input
              id="chunk-size"
              type="number"
              min={100}
              max={4000}
              step={50}
              value={form.chunkSize}
              onChange={(e) => setForm({ ...form, chunkSize: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label htmlFor="chunk-overlap" className="block text-xs font-medium text-slate-300 mb-1.5">
              Chunk Overlap (Tokens)
            </label>
            <input
              id="chunk-overlap"
              type="number"
              min={0}
              max={1000}
              step={20}
              value={form.chunkOverlap}
              onChange={(e) => setForm({ ...form, chunkOverlap: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="sim-threshold" className="block text-xs font-medium text-slate-300 mb-1.5">
              Default Semantic Similarity Threshold ({form.similarityThreshold.toFixed(2)})
            </label>
            <input
              id="sim-threshold"
              type="range"
              min={0}
              max={0.8}
              step={0.05}
              value={form.similarityThreshold}
              onChange={(e) => setForm({ ...form, similarityThreshold: Number(e.target.value) })}
              className="w-full max-w-sm accent-indigo-500"
            />
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Configuration
          </button>
        </div>
      </form>

      {/* Database & Backend Health */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <Database className="h-4 w-4 text-indigo-400" />
          <h2 className="text-base font-semibold text-slate-100">
            Database & Backend Health
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-4 space-y-1.5">
            <p className="text-xs text-slate-400">Storage Engine</p>
            <p className="font-medium text-slate-100">{data?.database.engine}</p>
            <p className="text-xs text-slate-400 font-mono tabular-nums">
              {data?.database.totalDocuments ?? 0} documents · {data?.database.totalChunks ?? 0}{' '}
              chunks · {data?.database.totalConversations ?? 0} chats
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-4 space-y-1.5">
            <p className="text-xs text-slate-400">Backend Service Status</p>
            <p className="font-medium text-emerald-400 capitalize">{data?.health.status}</p>
            <p className="text-xs text-slate-400 font-mono tabular-nums">
              Vector Index: {data?.database.vectorStore} · Uptime: {data?.health.uptimeSeconds ?? 0}s
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
