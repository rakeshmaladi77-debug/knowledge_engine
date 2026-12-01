import { CheckCircle2, AlertTriangle, Loader2, Clock } from 'lucide-react';
import type { ProcessingStatus } from '../types/knowledge';

export function StatusLabel({ status }: { status: ProcessingStatus }) {
  if (status === 'completed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        Completed
      </span>
    );
  }
  if (status === 'processing') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 whitespace-nowrap">
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
        Processing
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 whitespace-nowrap">
      <Clock className="h-3.5 w-3.5 shrink-0" />
      Uploaded
    </span>
  );
}
