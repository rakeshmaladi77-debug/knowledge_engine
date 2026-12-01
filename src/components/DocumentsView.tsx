import { useRef, useState } from 'react';
import {
  UploadCloud,
  RefreshCw,
  Trash2,
  Eye,
  AlertCircle,
  FileText,
} from 'lucide-react';
import { api } from '../services/api';
import type { DocumentRecord } from '../types/knowledge';
import { formatBytes } from './DocumentDetailModal';
import { StatusLabel } from './StatusLabel';

interface DocumentsViewProps {
  documents: DocumentRecord[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onInspect: (id: string) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md'];
const MAX_SIZE_BYTES = 25 * 1024 * 1024;

export function DocumentsView({
  documents,
  loading,
  onRefresh,
  onInspect,
  onNotify,
}: DocumentsViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [category, setCategory] = useState('General');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const validateClientFiles = (files: File[]): { valid: File[]; errors: string[] } => {
    const valid: File[] = [];
    const errors: string[] = [];

    for (const file of files) {
      const lower = file.name.toLowerCase();
      const hasValidExt = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
      if (!hasValidExt) {
        errors.push(`"${file.name}" has an unsupported format. Allowed: PDF, DOCX, TXT, MD.`);
        continue;
      }
      if (file.size <= 0) {
        errors.push(`"${file.name}" is empty (0 bytes).`);
        continue;
      }
      if (file.size > MAX_SIZE_BYTES) {
        errors.push(`"${file.name}" exceeds the 25 MB limit.`);
        continue;
      }
      valid.push(file);
    }

    return { valid, errors };
  };

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError(null);

    const { valid, errors } = validateClientFiles(Array.from(fileList));
    if (errors.length > 0) {
      setUploadError(errors.join(' '));
      onNotify('error', errors[0]);
    }
    if (valid.length === 0) return;

    setUploading(true);
    setProgress(0);

    try {
      const res = await api.uploadDocuments(valid, category.trim() || 'General', (pct) => {
        setProgress(pct);
      });

      const succeeded = res.documents.filter((d) => d.processing_status === 'completed');
      const failedDocs = res.documents.filter((d) => d.processing_status === 'failed');

      if (succeeded.length > 0) {
        onNotify(
          'success',
          `Processed ${succeeded.length} ${succeeded.length === 1 ? 'document' : 'documents'} into vector and BM25 indexes.`
        );
      }
      if (failedDocs.length > 0) {
        const msg = failedDocs.map((d) => `${d.filename}: ${d.error_message || 'Failed'}`).join('; ');
        setUploadError(msg);
        onNotify('error', msg);
      }
      if (res.errors.length > 0) {
        const msg = res.errors.map((e) => `${e.filename}: ${e.error}`).join(' ');
        setUploadError(msg);
        onNotify('error', msg);
      }

      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Document upload failed.';
      setUploadError(msg);
      onNotify('error', msg);
    } finally {
      setUploading(false);
      setProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleReprocess = async (id: string) => {
    setBusyId(id);
    try {
      const res = await api.reprocessDocument(id);
      if (res.document.processing_status === 'completed') {
        onNotify('success', `Reprocessed "${res.document.filename}" (${res.document.total_chunks} chunks).`);
      } else {
        onNotify('error', res.document.error_message || 'Reprocessing failed.');
      }
      await onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Reprocessing failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string, filename: string) => {
    setBusyId(id);
    try {
      await api.deleteDocument(id);
      onNotify('success', `Deleted "${filename}" and its vector chunks.`);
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
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
          Document Management
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Upload PDF, Word (.docx), plain text, and Markdown documents for text extraction, chunking, and vector indexing.
        </p>
      </div>

      {/* Upload Panel */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <label htmlFor="doc-category" className="text-xs font-medium text-slate-300">
              Document Category
            </label>
            <input
              id="doc-category"
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="e.g. HR Policy, Engineering, Legal"
              maxLength={60}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <span className="text-xs text-slate-400 font-mono">
            Supported: .pdf, .docx, .txt, .md · Max 25 MB per file
          </span>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleFiles(e.dataTransfer.files);
          }}
          className={`rounded-xl border border-dashed px-6 py-10 text-center transition-colors ${
            dragging
              ? 'border-indigo-400 bg-indigo-500/10'
              : 'border-slate-700 bg-slate-950/40 hover:border-slate-600'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.txt,.md"
            onChange={(e) => void handleFiles(e.target.files)}
            className="hidden"
          />
          <UploadCloud className="mx-auto h-9 w-9 text-indigo-400" />
          <p className="mt-3 text-sm font-medium text-slate-200">
            Drag and drop enterprise documents here
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Multiple files supported. Duplicate files are automatically detected via SHA-256 hash.
          </p>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors"
          >
            {uploading ? 'Processing Upload...' : 'Browse Files'}
          </button>

          {uploading && (
            <div className="mt-5 max-w-md mx-auto">
              <div className="flex justify-between text-xs text-slate-300 font-mono tabular-nums mb-1.5">
                <span>{progress < 100 ? 'Uploading...' : 'Extracting text & generating embeddings...'}</span>
                <span>{progress}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-indigo-500 transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {uploadError && (
          <div className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
            <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
            <span>{uploadError}</span>
          </div>
        )}
      </section>

      {/* Documents Table */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-100">
            Uploaded Documents ({documents.length})
          </h2>
        </div>

        {loading ? (
          <div className="p-5 space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-12 rounded bg-slate-800/70 animate-pulse" />
            ))}
          </div>
        ) : documents.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <FileText className="mx-auto h-8 w-8 text-slate-600" />
            <p className="mt-3 text-sm font-medium text-slate-300">No documents uploaded yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Drop a file above or click Browse Files to start ingesting knowledge.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs font-medium text-slate-400">
                  <th className="py-3 px-5">Document Name</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right">Size</th>
                  <th className="py-3 px-4">Uploaded</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Chunks</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-sm">
                {documents.map((doc) => {
                  const isBusy = busyId === doc.id;
                  return (
                    <tr key={doc.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="py-3 px-5 max-w-[280px]">
                        <button
                          type="button"
                          onClick={() => onInspect(doc.id)}
                          className="text-left font-medium text-slate-200 hover:text-indigo-300 truncate block w-full"
                        >
                          {doc.filename}
                        </button>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {doc.category} · {doc.page_count} {doc.page_count === 1 ? 'page' : 'pages'}
                        </p>
                        {doc.error_message && (
                          <p className="text-xs text-red-400 mt-1 line-clamp-2">
                            {doc.error_message}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-300 uppercase">
                        {doc.file_type}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-400">
                        {formatBytes(doc.file_size)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-400 whitespace-nowrap">
                        {new Date(doc.upload_date).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel status={doc.processing_status} />
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200">
                        {doc.total_chunks}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onInspect(doc.id)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors"
                            title="Inspect chunks and text"
                            aria-label={`Inspect ${doc.filename}`}
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleReprocess(doc.id)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-indigo-300 disabled:opacity-40 transition-colors"
                            title="Reprocess document"
                            aria-label={`Reprocess ${doc.filename}`}
                          >
                            <RefreshCw className={`h-4 w-4 ${isBusy ? 'animate-spin' : ''}`} />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(doc.id, doc.filename)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-red-500/15 hover:text-red-300 disabled:opacity-40 transition-colors"
                            title="Delete document"
                            aria-label={`Delete ${doc.filename}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
