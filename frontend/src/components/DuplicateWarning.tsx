import { AlertCircle, AlertTriangle, CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { DuplicateCheckState } from '../types';
import { formatDueLabel, normalizeApiDate } from '../lib/date';

interface DuplicateWarningProps {
  state: DuplicateCheckState;
  isEditing?: boolean;
  compact?: boolean;
  onKeepExisting: () => void;
  onCreateAnyway: () => void;
  onEditNewTask: () => void;
  onRetry?: () => void;
}

export function DuplicateWarning({
  state,
  isEditing = false,
  compact = false,
  onKeepExisting,
  onCreateAnyway,
  onEditNewTask,
  onRetry,
}: DuplicateWarningProps) {
  if (state.status === 'idle') {
    return null;
  }

  if (state.status === 'loading') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center gap-2 rounded-xl border border-[#efe7df] dark:border-[#302b27] bg-[#fcfaf8] dark:bg-[#171411] px-3 py-2 text-xs text-[#6e655d] dark:text-[#a69d95]"
      >
        <Loader2 size={14} className="animate-spin text-[#ff6b00] shrink-0" />
        <span>Checking existing tasks for duplicates...</span>
      </div>
    );
  }

  if (state.status === 'no-duplicate') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center gap-2 rounded-xl border border-[#e3efe6] dark:border-[#213827] bg-[#f7fbf8] dark:bg-[#152119] px-3 py-2 text-xs text-[#15803d] dark:text-[#4ade80]"
      >
        <CheckCircle2 size={14} className="shrink-0" />
        <span>No duplicate tasks found</span>
      </div>
    );
  }

  if (state.status === 'api-error') {
    return (
      <div
        role="alert"
        className="rounded-xl border border-[#f2d0d0] dark:border-[#4c2727] bg-[#fef7f7] dark:bg-[#241616] px-3.5 py-2.5 space-y-2"
      >
        <div className="flex items-start gap-2">
          <AlertCircle size={15} className="text-[#dc2626] dark:text-[#f87171] shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#991b1b] dark:text-[#fca5a5]">
              Duplicate check unavailable
            </p>
            <p className="text-xs text-[#6e655d] dark:text-[#cfc6be] mt-0.5">
              {state.message}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="h-8 px-3 rounded-lg border border-[#e3dad1] dark:border-[#3d3530] bg-white dark:bg-[#1e1b18] text-xs font-semibold text-[#211d1a] dark:text-[#f5f2ef] hover:bg-[#fcfaf8] dark:hover:bg-[#2a2521] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw size={12} />
              <span>Retry Check</span>
            </button>
          )}
          <button
            type="button"
            onClick={onCreateAnyway}
            className="h-8 px-3 rounded-lg bg-[#ff6b00] hover:bg-[#e85d04] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            {isEditing ? 'Save Anyway' : 'Create Anyway'}
          </button>
        </div>
      </div>
    );
  }

  const { result } = state;
  const match = result.matching_task;
  if (!match) return null;

  const similarityPercent = Math.round((result.similarity_score || 0) * 100);
  const dupLabel = result.duplicate_type === 'Exact' ? 'Exact Duplicate' : 'Semantic Duplicate';
  const isCompleted = match.status === 'completed';

  return (
    <div
      role="alert"
      aria-live="polite"
      className={`rounded-xl border border-[#f2d0a7] dark:border-[#4d3520] bg-[#fffaf3] dark:bg-[#241c14] ${
        compact ? 'p-3' : 'p-3.5'
      } space-y-2.5`}
    >
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle size={15} className="text-[#d97706] dark:text-[#fbbf24] shrink-0" />
          <span className="text-xs font-semibold text-[#211d1a] dark:text-[#f5f2ef]">
            Possible duplicate task found
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="px-2 py-0.5 rounded-md bg-[#ffedd5] dark:bg-[#3a2614] text-[#c2410c] dark:text-[#fdba74] text-[11px] font-semibold">
            {dupLabel}
          </span>
          <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#191613] border border-[#ebe3da] dark:border-[#36302b] text-[11px] font-semibold text-[#4d453f] dark:text-[#d5cdc5] tabular-nums">
            {similarityPercent}% match
          </span>
        </div>
      </div>

      {/* Matching task preview */}
      <div className="rounded-lg bg-white dark:bg-[#191613] border border-[#efe7df] dark:border-[#302b27] px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-semibold text-[#211d1a] dark:text-[#f5f2ef] truncate">
            {match.title}
          </p>
          {(match.description || match.due_date) && (
            <p className="text-[11px] text-[#7c7269] dark:text-[#a69d95] truncate mt-0.5">
              {match.due_date ? `Due ${formatDueLabel(normalizeApiDate(match.due_date))}` : ''}
              {match.due_date && match.description ? ' · ' : ''}
              {match.description || ''}
            </p>
          )}
        </div>
        <span
          className={`self-start sm:self-center shrink-0 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
            isCompleted
              ? 'bg-[#eaf7ee] text-[#15803d] dark:bg-[#173020] dark:text-[#4ade80]'
              : 'bg-[#fff4e9] text-[#c2410c] dark:bg-[#382315] dark:text-[#ff8a32]'
          }`}
        >
          {isCompleted ? 'Completed' : 'Pending'}
        </span>
      </div>

      {/* Short explanation */}
      {result.explanation && (
        <p className="text-xs text-[#5c534c] dark:text-[#cfc6be] leading-relaxed">
          {result.explanation}
        </p>
      )}

      {/* User decision controls */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={onKeepExisting}
          className="h-8 px-3 rounded-lg border border-[#e3dad1] dark:border-[#3a332d] bg-white dark:bg-[#1e1b18] text-xs font-semibold text-[#211d1a] dark:text-[#f5f2ef] hover:bg-[#f7f1eb] dark:hover:bg-[#2a2521] transition-colors cursor-pointer"
        >
          Keep Existing Task
        </button>
        <button
          type="button"
          onClick={onEditNewTask}
          className="h-8 px-3 rounded-lg border border-[#e3dad1] dark:border-[#3a332d] bg-white dark:bg-[#1e1b18] text-xs font-semibold text-[#4d453f] dark:text-[#d5cdc5] hover:bg-[#f7f1eb] dark:hover:bg-[#2a2521] transition-colors cursor-pointer"
        >
          Edit New Task
        </button>
        <button
          type="button"
          onClick={onCreateAnyway}
          className="h-8 px-3 rounded-lg bg-[#ff6b00] hover:bg-[#e85d04] text-white text-xs font-semibold transition-colors sm:ml-auto cursor-pointer"
        >
          {isEditing ? 'Save Anyway' : 'Create Anyway'}
        </button>
      </div>
    </div>
  );
}
