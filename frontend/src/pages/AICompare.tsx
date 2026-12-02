import React, { useState, useRef, useCallback } from 'react';
import {
  Bot,
  CheckSquare,
  Clock,
  Loader2,
  Sparkles,
  Square,
  Trophy,
  Zap,
  AlertCircle,
  ChevronRight,
  Info,
} from 'lucide-react';
import { useTasks } from '../context/TaskContext';
import { apiCompareSubtasks } from '../lib/api';
import { AIComparisonResult, AISubtask, AIProviderResult } from '../types';

// ─────────────────────────────────────────────────────────────────────────────
//  Helper: format response time nicely
// ─────────────────────────────────────────────────────────────────────────────
function formatMs(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Scoring: derive comparison metrics from actual results
// ─────────────────────────────────────────────────────────────────────────────
interface Scores {
  speed: { groq: number; gemini: number };          // ms (lower = better)
  subtasks: { groq: number; gemini: number };       // count
  summaryLength: { groq: number; gemini: number };  // chars (proxy for thoroughness)
  avgDuration: { groq: string; gemini: string };
}

function deriveScores(result: AIComparisonResult): Scores {
  const groqSubtasks = result.groq.success ? result.groq.subtasks : [];
  const geminiSubtasks = result.gemini.success ? result.gemini.subtasks : [];

  const avgDuration = (subtasks: AISubtask[]): string => {
    if (!subtasks.length) return 'N/A';
    const nums = subtasks
      .map((s) => {
        const m = s.duration.match(/(\d+(?:\.\d+)?)\s*(hr|hour|h|min|m)/i);
        if (!m) return 0;
        const val = parseFloat(m[1]);
        const unit = m[2].toLowerCase();
        return unit.startsWith('h') ? val * 60 : val;
      })
      .filter((n) => n > 0);
    if (!nums.length) return 'N/A';
    const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
    return avg >= 60 ? `${(avg / 60).toFixed(1)} hr` : `${Math.round(avg)} min`;
  };

  return {
    speed: {
      groq: result.groq.response_time_ms,
      gemini: result.gemini.response_time_ms,
    },
    subtasks: {
      groq: groqSubtasks.length,
      gemini: geminiSubtasks.length,
    },
    summaryLength: {
      groq: result.groq.summary.length,
      gemini: result.gemini.summary.length,
    },
    avgDuration: {
      groq: avgDuration(groqSubtasks),
      gemini: avgDuration(geminiSubtasks),
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
//  Overall winner logic
// ─────────────────────────────────────────────────────────────────────────────
function pickWinner(result: AIComparisonResult): {
  winner: 'groq' | 'gemini' | 'tie' | 'none';
  reason: string;
} {
  const { groq, gemini } = result;

  if (!groq.success && !gemini.success) {
    return {
      winner: 'none',
      reason: 'Both APIs encountered errors. No winner can be declared.',
    };
  }
  if (!groq.success) return { winner: 'gemini', reason: 'Groq returned an error; Gemini succeeded.' };
  if (!gemini.success) return { winner: 'groq', reason: 'Gemini returned an error; Groq succeeded.' };

  let groqPoints = 0;
  let geminiPoints = 0;

  // Speed (lower is better)
  if (groq.response_time_ms < gemini.response_time_ms) groqPoints += 2;
  else if (gemini.response_time_ms < groq.response_time_ms) geminiPoints += 2;

  // Subtask completeness (5 = full marks)
  if (groq.subtasks.length === 5) groqPoints += 1;
  if (gemini.subtasks.length === 5) geminiPoints += 1;

  // Summary richness (more words = more detail)
  if (groq.summary.length > gemini.summary.length) groqPoints += 1;
  else if (gemini.summary.length > groq.summary.length) geminiPoints += 1;

  // Subtask description richness (total chars in descriptions)
  const groqDesc = groq.subtasks.reduce((a, s) => a + s.description.length, 0);
  const geminiDesc = gemini.subtasks.reduce((a, s) => a + s.description.length, 0);
  if (groqDesc > geminiDesc) groqPoints += 1;
  else if (geminiDesc > groqDesc) geminiPoints += 1;

  if (groqPoints > geminiPoints) {
    return {
      winner: 'groq',
      reason: `Groq scored ${groqPoints} vs Gemini's ${geminiPoints}: faster response and richer subtask descriptions.`,
    };
  }
  if (geminiPoints > groqPoints) {
    return {
      winner: 'gemini',
      reason: `Gemini scored ${geminiPoints} vs Groq's ${groqPoints}: more detailed output and richer content.`,
    };
  }
  return {
    winner: 'tie',
    reason: `Both models scored equally (${groqPoints} pts). Preference depends on your use case.`,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
//  Subtask checkbox item
// ─────────────────────────────────────────────────────────────────────────────
function SubtaskItem({
  subtask,
  checked,
  onToggle,
}: {
  subtask: AISubtask;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="w-full flex items-start gap-3 text-left group py-2.5 px-3 rounded-xl hover:bg-[#f7f1eb] dark:hover:bg-[#2a2521] transition-colors"
    >
      <span className="mt-0.5 shrink-0 h-5 w-5 rounded-md border-2 flex items-center justify-center transition-colors border-[#d9d1c9] dark:border-[#4b453f] group-hover:border-[#ff6b00] data-[checked=true]:bg-[#ff6b00] data-[checked=true]:border-[#ff6b00]"
        data-checked={checked}>
        {checked && (
          <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
            <path d="M1 4L3.5 6.5L9 1" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
      <div className="flex-1 min-w-0">
        <p className={`text-sm font-medium transition-colors ${checked ? 'line-through text-[#9b9187] dark:text-[#6e665e]' : 'text-[#211d1a] dark:text-[#f5f2ef]'}`}>
          {subtask.title}
        </p>
        <p className="text-xs text-[#7c7269] dark:text-[#9b9187] mt-0.5 leading-relaxed">
          {subtask.description}
        </p>
      </div>
      <span className="shrink-0 mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#8f857b] dark:text-[#7c7269] whitespace-nowrap">
        <Clock size={11} />
        {subtask.duration}
      </span>
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
//  Provider panel
// ─────────────────────────────────────────────────────────────────────────────
const PROVIDER_META = {
  groq: {
    label: 'Groq',
    icon: <Zap size={15} className="text-[#ff6b00]" />,
    accent: 'border-[#ff6b00]/30 dark:border-[#ff6b00]/20',
    badge: 'bg-[#fff4e9] text-[#c14a00] dark:bg-[#2c1800] dark:text-[#ff8a32]',
    winBg: 'bg-[#fff4e9] dark:bg-[#2c1800]',
  },
  gemini: {
    label: 'Gemini',
    icon: <Sparkles size={15} className="text-[#4f46e5]" />,
    accent: 'border-[#4f46e5]/30 dark:border-[#4f46e5]/20',
    badge: 'bg-[#eef2ff] text-[#3730a3] dark:bg-[#1e1a3f] dark:text-[#a5b4fc]',
    winBg: 'bg-[#eef2ff] dark:bg-[#1e1a3f]',
  },
};

function ProviderPanel({
  result,
  checkedMap,
  onToggle,
  onApply,
  isApplying,
  winner,
}: {
  result: AIProviderResult;
  checkedMap: Record<number, boolean>;
  onToggle: (idx: number) => void;
  onApply: () => void;
  isApplying: boolean;
  winner: 'groq' | 'gemini' | 'tie' | 'none';
}) {
  const meta = PROVIDER_META[result.provider as 'groq' | 'gemini'];
  const isWinner = winner === result.provider;
  const checkedCount = Object.values(checkedMap).filter(Boolean).length;

  return (
    <div
      className={`flex flex-col rounded-2xl border-2 bg-white dark:bg-[#1e1b18] overflow-hidden transition-shadow shadow-sm
        ${isWinner ? meta.accent : 'border-[#efe7df] dark:border-[#2e2924]'}
      `}
    >
      {/* Panel header */}
      <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#f3ede6] dark:border-[#2a2521]">
        <div className="flex items-center gap-2">
          {meta.icon}
          <span className="font-display font-bold text-[#211d1a] dark:text-[#f5f2ef]">
            {meta.label}
          </span>
          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${meta.badge}`}>
            {result.model_name}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {isWinner && (
            <span className={`flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full ${meta.winBg} text-[#211d1a] dark:text-[#f5f2ef]`}>
              <Trophy size={11} className="text-[#d97706]" />
              Winner
            </span>
          )}
          {result.success && (
            <span className="flex items-center gap-1 text-[11px] font-medium text-[#5c534c] dark:text-[#a69d95]">
              <Clock size={11} />
              {formatMs(result.response_time_ms)}
            </span>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 p-5 space-y-4">
        {!result.success ? (
          <div className="flex items-start gap-3 p-4 rounded-xl bg-[#fef2f2] dark:bg-[#3a1d1d] border border-[#fde4e4] dark:border-[#5a2222]">
            <AlertCircle size={18} className="text-[#dc2626] dark:text-[#f87171] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-[#dc2626] dark:text-[#f87171]">API Error</p>
              <p className="text-xs text-[#7c7269] dark:text-[#9b9187] mt-1">
                {result.error_message || 'Unknown error occurred.'}
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Summary */}
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-widest text-[#9b9187] dark:text-[#6e665e] mb-1.5">
                AI Summary
              </p>
              <p className="text-sm text-[#3d352e] dark:text-[#d5cdc5] leading-relaxed">
                {result.summary}
              </p>
            </div>

            {/* Subtasks */}
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-widest text-[#9b9187] dark:text-[#6e665e] mb-1">
                Suggested Subtasks ({result.subtasks.length})
              </p>
              <div className="divide-y divide-[#f3ede6] dark:divide-[#2a2521]">
                {result.subtasks.map((st, idx) => (
                  <SubtaskItem
                    key={idx}
                    subtask={st}
                    checked={checkedMap[idx] ?? false}
                    onToggle={() => onToggle(idx)}
                  />
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Apply button */}
      {result.success && (
        <div className="px-5 pb-5 pt-1">
          <button
            type="button"
            onClick={onApply}
            disabled={isApplying || checkedCount === 0}
            className="w-full h-10 rounded-xl bg-[#ff6b00] hover:bg-[#e85d04] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            {isApplying ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                Applying…
              </>
            ) : (
              <>
                <CheckSquare size={15} />
                Apply {checkedCount > 0 ? `${checkedCount} ` : ''}Subtask{checkedCount !== 1 ? 's' : ''} to Task
              </>
            )}
          </button>
          {checkedCount === 0 && (
            <p className="text-center text-[11px] text-[#9b9187] dark:text-[#6e665e] mt-1.5">
              Check subtasks above to apply them
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
//  Comparison table row
// ─────────────────────────────────────────────────────────────────────────────
function MetricRow({
  label,
  groqVal,
  geminiVal,
  winner,
}: {
  label: string;
  groqVal: string;
  geminiVal: string;
  winner?: 'groq' | 'gemini' | 'tie' | null;
}) {
  return (
    <tr className="border-b border-[#f3ede6] dark:border-[#2a2521] last:border-0">
      <td className="py-2.5 pr-4 text-xs font-medium text-[#5c534c] dark:text-[#a69d95] whitespace-nowrap">{label}</td>
      <td className={`py-2.5 px-3 text-xs text-center tabular-nums ${winner === 'groq' ? 'font-bold text-[#ff6b00]' : 'text-[#3d352e] dark:text-[#d5cdc5]'}`}>
        {groqVal}
        {winner === 'groq' && <span className="ml-1 text-[10px]">✓</span>}
      </td>
      <td className={`py-2.5 px-3 text-xs text-center tabular-nums ${winner === 'gemini' ? 'font-bold text-[#4f46e5]' : 'text-[#3d352e] dark:text-[#d5cdc5]'}`}>
        {geminiVal}
        {winner === 'gemini' && <span className="ml-1 text-[10px]">✓</span>}
      </td>
    </tr>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
//  Notification helper (shows a temporary applied notification)
// ─────────────────────────────────────────────────────────────────────────────
function AppliedToast({ msg, onDismiss }: { msg: string; onDismiss: () => void }) {
  React.useEffect(() => {
    const t = setTimeout(onDismiss, 4000);
    return () => clearTimeout(t);
  }, [onDismiss]);

  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-5 py-3 rounded-2xl bg-[#1b7a3d] text-white text-sm font-semibold shadow-lg animate-bounce-once">
      <CheckSquare size={16} />
      {msg}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
//  Main page
// ─────────────────────────────────────────────────────────────────────────────
export function AICompare() {
  const { tasks, token, addTask } = useTasks();
  const pendingTasks = tasks.filter((t) => !t.completed);

  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [customTitle, setCustomTitle] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [useCustom, setUseCustom] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<AIComparisonResult | null>(null);
  const [error, setError] = useState('');

  // Checkbox state: { groq: {0: true, 1: false, ...}, gemini: {...} }
  const [checkedMap, setCheckedMap] = useState<{
    groq: Record<number, boolean>;
    gemini: Record<number, boolean>;
  }>({ groq: {}, gemini: {} });

  const [applyingProvider, setApplyingProvider] = useState<'groq' | 'gemini' | null>(null);
  const [toast, setToast] = useState('');

  const abortRef = useRef<AbortController | null>(null);

  // ── Derived values ──────────────────────────────────────────────────────────
  const selectedTask = tasks.find((t) => t.id === selectedTaskId);
  const title = useCustom ? customTitle.trim() : (selectedTask?.title ?? '');
  const description = useCustom ? customDesc.trim() : (selectedTask?.notes ?? '');

  const winner = result ? pickWinner(result) : null;
  const scores = result ? deriveScores(result) : null;

  // ── Handlers ────────────────────────────────────────────────────────────────
  const toggleSubtask = useCallback(
    (provider: 'groq' | 'gemini', idx: number) => {
      setCheckedMap((prev) => ({
        ...prev,
        [provider]: { ...prev[provider], [idx]: !prev[provider][idx] },
      }));
    },
    []
  );

  const handleCompare = useCallback(async () => {
    if (!title) {
      setError('Please select a task or enter a custom task title.');
      return;
    }
    setError('');
    setResult(null);
    setCheckedMap({ groq: {}, gemini: {} });
    setIsLoading(true);

    abortRef.current?.abort();
    abortRef.current = new AbortController();

    try {
      const data = await apiCompareSubtasks(
        token || '',
        { title, description },
        abortRef.current.signal
      );
      setResult(data);
      // Pre-check all subtasks for convenience
      const preCheck = (n: number) =>
        Object.fromEntries(Array.from({ length: n }, (_, i) => [i, true]));
      setCheckedMap({
        groq: data.groq.success ? preCheck(data.groq.subtasks.length) : {},
        gemini: data.gemini.success ? preCheck(data.gemini.subtasks.length) : {},
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setError('Failed to reach the backend. Make sure the Flask server is running.');
    } finally {
      setIsLoading(false);
    }
  }, [title, description, token]);

  const handleApply = useCallback(
    async (provider: 'groq' | 'gemini') => {
      if (!result) return;
      const providerResult = result[provider];
      const checked = checkedMap[provider];
      const toApply = providerResult.subtasks.filter((_, i) => checked[i]);
      if (!toApply.length) return;

      setApplyingProvider(provider);
      try {
        for (const st of toApply) {
          await addTask({
            title: st.title,
            notes: `${st.description}  [~${st.duration}]`,
            priority: 'Medium',
            dueDate: new Date().toISOString().split('T')[0],
          });
        }
        setToast(
          `${toApply.length} subtask${toApply.length !== 1 ? 's' : ''} from ${
            PROVIDER_META[provider].label
          } added to your task list!`
        );
      } catch {
        setToast('Some subtasks could not be saved. Please try again.');
      } finally {
        setApplyingProvider(null);
      }
    },
    [result, checkedMap, addTask]
  );

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div className="relative rounded-3xl bg-[#fffcf8] dark:bg-[#191613] border border-[#f2ebe3] dark:border-[#2a2521] p-5 sm:p-8 overflow-hidden shadow-xs">
      {/* Decorative blobs */}
      <div
        className="pointer-events-none -top-16 -right-12 absolute h-48 w-52 rounded-full bg-[#ffd24c]/25 dark:bg-[#4f46e5]/8 blur-2xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none -bottom-16 -left-12 absolute h-44 w-56 rounded-full bg-[#ffaa52]/18 dark:bg-[#ff6b00]/8 blur-2xl"
        aria-hidden="true"
      />

      <div className="relative z-10 space-y-7">
        {/* Page heading */}
        <div>
          <div className="flex items-center gap-2.5 mb-1">
            <Bot size={22} className="text-[#ff6b00]" />
            <h1 className="text-2xl sm:text-[28px] font-display font-bold tracking-tight text-[#211d1a] dark:text-[#f5f2ef]">
              AI Model Comparison
            </h1>
          </div>
          <p className="text-sm text-[#6e655d] dark:text-[#a69d95]">
            Compare Groq and Google Gemini side-by-side. Both receive identical prompts
            simultaneously — results are real and unfiltered.
          </p>
        </div>

        {/* Task selector card */}
        <div className="rounded-2xl bg-white dark:bg-[#1e1b18] border border-[#efe7df] dark:border-[#2e2924] p-5 space-y-4">
          <h2 className="text-sm font-display font-semibold text-[#211d1a] dark:text-[#f5f2ef] flex items-center gap-2">
            <ChevronRight size={15} className="text-[#ff6b00]" />
            Step 1 — Choose a Task to Analyse
          </h2>

          {/* Toggle */}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setUseCustom(false)}
              className={`h-8 px-4 rounded-full text-xs font-semibold transition-colors ${
                !useCustom
                  ? 'bg-[#181614] text-white dark:bg-[#ff6b00]'
                  : 'text-[#5c534c] dark:text-[#cfc6be] hover:bg-[#f4ede6] dark:hover:bg-[#26221e]'
              }`}
            >
              My Tasks
            </button>
            <button
              type="button"
              onClick={() => setUseCustom(true)}
              className={`h-8 px-4 rounded-full text-xs font-semibold transition-colors ${
                useCustom
                  ? 'bg-[#181614] text-white dark:bg-[#ff6b00]'
                  : 'text-[#5c534c] dark:text-[#cfc6be] hover:bg-[#f4ede6] dark:hover:bg-[#26221e]'
              }`}
            >
              Custom Task
            </button>
          </div>

          {!useCustom ? (
            <div>
              {pendingTasks.length === 0 ? (
                <p className="text-sm text-[#7c7269] dark:text-[#9b9187] italic">
                  No pending tasks found. Add a task first, or use the Custom Task option.
                </p>
              ) : (
                <select
                  value={selectedTaskId}
                  onChange={(e) => setSelectedTaskId(e.target.value)}
                  className="w-full h-11 px-4 rounded-xl border border-[#ebe3da] dark:border-[#302b27] bg-white dark:bg-[#221e1a] text-sm text-[#211d1a] dark:text-[#f5f2ef] focus:border-[#ff6b00] focus:outline-none"
                >
                  <option value="">— Select a pending task —</option>
                  {pendingTasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              )}
              {selectedTask?.notes && (
                <p className="mt-2 text-xs text-[#7c7269] dark:text-[#9b9187] italic line-clamp-2">
                  {selectedTask.notes}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="Enter task title…"
                className="w-full h-11 px-4 rounded-xl border border-[#ebe3da] dark:border-[#302b27] bg-white dark:bg-[#221e1a] text-sm text-[#211d1a] dark:text-[#f5f2ef] placeholder:text-[#8f857b] focus:border-[#ff6b00] focus:outline-none"
              />
              <textarea
                value={customDesc}
                onChange={(e) => setCustomDesc(e.target.value)}
                placeholder="Optional description…"
                rows={2}
                className="w-full px-4 py-3 rounded-xl border border-[#ebe3da] dark:border-[#302b27] bg-white dark:bg-[#221e1a] text-sm text-[#211d1a] dark:text-[#f5f2ef] placeholder:text-[#8f857b] focus:border-[#ff6b00] focus:outline-none resize-none"
              />
            </div>
          )}

          {error && (
            <p className="flex items-center gap-2 text-sm text-[#dc2626] dark:text-[#f87171]">
              <AlertCircle size={14} /> {error}
            </p>
          )}

          <button
            type="button"
            onClick={handleCompare}
            disabled={isLoading || !title}
            className="h-11 px-6 rounded-xl bg-[#ff6b00] hover:bg-[#e85d04] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold flex items-center gap-2 transition-colors"
          >
            {isLoading ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Comparing…
              </>
            ) : (
              <>
                <Sparkles size={16} />
                Compare Groq vs Gemini
              </>
            )}
          </button>
        </div>

        {/* Loading skeleton */}
        {isLoading && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {['Groq', 'Gemini'].map((name) => (
              <div
                key={name}
                className="rounded-2xl border-2 border-[#efe7df] dark:border-[#2e2924] bg-white dark:bg-[#1e1b18] p-5 space-y-4 animate-pulse"
              >
                <div className="flex items-center gap-2">
                  <div className="h-5 w-5 rounded-full bg-[#f3ede6] dark:bg-[#2a2521]" />
                  <div className="h-4 w-20 rounded bg-[#f3ede6] dark:bg-[#2a2521]" />
                  <div className="h-4 w-32 rounded-full bg-[#f3ede6] dark:bg-[#2a2521]" />
                </div>
                <div className="h-3 w-full rounded bg-[#f3ede6] dark:bg-[#2a2521]" />
                <div className="h-3 w-4/5 rounded bg-[#f3ede6] dark:bg-[#2a2521]" />
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="flex gap-3">
                    <div className="h-5 w-5 rounded-md bg-[#f3ede6] dark:bg-[#2a2521] shrink-0" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3 w-3/4 rounded bg-[#f3ede6] dark:bg-[#2a2521]" />
                      <div className="h-2.5 w-full rounded bg-[#f3ede6] dark:bg-[#2a2521]" />
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        {/* Results */}
        {result && !isLoading && (
          <>
            {/* Step 2 label */}
            <div>
              <h2 className="text-sm font-display font-semibold text-[#211d1a] dark:text-[#f5f2ef] flex items-center gap-2 mb-4">
                <ChevronRight size={15} className="text-[#ff6b00]" />
                Step 2 — Review Results &amp; Apply Subtasks
              </h2>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {(['groq', 'gemini'] as const).map((p) => (
                  <ProviderPanel
                    key={p}
                    result={result[p]}
                    checkedMap={checkedMap[p]}
                    onToggle={(idx) => toggleSubtask(p, idx)}
                    onApply={() => handleApply(p)}
                    isApplying={applyingProvider === p}
                    winner={winner?.winner ?? 'tie'}
                  />
                ))}
              </div>
            </div>

            {/* Comparison table */}
            <div className="rounded-2xl bg-white dark:bg-[#1e1b18] border border-[#efe7df] dark:border-[#2e2924] overflow-hidden">
              <div className="flex items-center gap-2 px-5 py-3.5 border-b border-[#f3ede6] dark:border-[#2a2521]">
                <Trophy size={15} className="text-[#d97706]" />
                <h3 className="text-sm font-display font-semibold text-[#211d1a] dark:text-[#f5f2ef]">
                  Comparison Summary
                </h3>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-[#faf6f1] dark:bg-[#231f1c]">
                      <th className="py-2.5 px-5 text-[11px] font-semibold uppercase tracking-widest text-[#9b9187] dark:text-[#6e665e] w-1/3">
                        Metric
                      </th>
                      <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-widest text-[#ff6b00] text-center">
                        ⚡ Groq
                      </th>
                      <th className="py-2.5 px-3 text-[11px] font-semibold uppercase tracking-widest text-[#4f46e5] text-center">
                        ✦ Gemini
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f3ede6] dark:divide-[#2a2521] px-5">
                    <tr>
                      <td className="py-2.5 pl-5 pr-4 text-xs font-medium text-[#5c534c] dark:text-[#a69d95]">
                        Model
                      </td>
                      <td className="py-2.5 px-3 text-xs text-center text-[#3d352e] dark:text-[#d5cdc5]">
                        {result.groq.model_name}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-center text-[#3d352e] dark:text-[#d5cdc5]">
                        {result.gemini.model_name}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pl-5 pr-4 text-xs font-medium text-[#5c534c] dark:text-[#a69d95]">
                        Response Speed
                      </td>
                      <td className={`py-2.5 px-3 text-xs text-center tabular-nums ${result.groq.success && result.gemini.success && scores && scores.speed.groq < scores.speed.gemini ? 'font-bold text-[#ff6b00]' : 'text-[#3d352e] dark:text-[#d5cdc5]'}`}>
                        {result.groq.success ? formatMs(result.groq.response_time_ms) : 'Error'}
                        {result.groq.success && result.gemini.success && scores && scores.speed.groq < scores.speed.gemini && ' ✓'}
                      </td>
                      <td className={`py-2.5 px-3 text-xs text-center tabular-nums ${result.groq.success && result.gemini.success && scores && scores.speed.gemini < scores.speed.groq ? 'font-bold text-[#4f46e5]' : 'text-[#3d352e] dark:text-[#d5cdc5]'}`}>
                        {result.gemini.success ? formatMs(result.gemini.response_time_ms) : 'Error'}
                        {result.groq.success && result.gemini.success && scores && scores.speed.gemini < scores.speed.groq && ' ✓'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pl-5 pr-4 text-xs font-medium text-[#5c534c] dark:text-[#a69d95]">
                        Subtasks Returned
                      </td>
                      <td className="py-2.5 px-3 text-xs text-center text-[#3d352e] dark:text-[#d5cdc5]">
                        {result.groq.success ? result.groq.subtasks.length : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-center text-[#3d352e] dark:text-[#d5cdc5]">
                        {result.gemini.success ? result.gemini.subtasks.length : '—'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pl-5 pr-4 text-xs font-medium text-[#5c534c] dark:text-[#a69d95]">
                        Avg. Subtask Duration
                      </td>
                      <td className="py-2.5 px-3 text-xs text-center text-[#3d352e] dark:text-[#d5cdc5]">
                        {scores?.avgDuration.groq ?? '—'}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-center text-[#3d352e] dark:text-[#d5cdc5]">
                        {scores?.avgDuration.gemini ?? '—'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pl-5 pr-4 text-xs font-medium text-[#5c534c] dark:text-[#a69d95]">
                        Summary Detail
                      </td>
                      <td className={`py-2.5 px-3 text-xs text-center ${result.groq.success && result.gemini.success && scores && scores.summaryLength.groq > scores.summaryLength.gemini ? 'font-bold text-[#ff6b00]' : 'text-[#3d352e] dark:text-[#d5cdc5]'}`}>
                        {result.groq.success ? `${result.groq.summary.split(' ').length} words` : '—'}
                        {result.groq.success && result.gemini.success && scores && scores.summaryLength.groq > scores.summaryLength.gemini && ' ✓'}
                      </td>
                      <td className={`py-2.5 px-3 text-xs text-center ${result.groq.success && result.gemini.success && scores && scores.summaryLength.gemini > scores.summaryLength.groq ? 'font-bold text-[#4f46e5]' : 'text-[#3d352e] dark:text-[#d5cdc5]'}`}>
                        {result.gemini.success ? `${result.gemini.summary.split(' ').length} words` : '—'}
                        {result.groq.success && result.gemini.success && scores && scores.summaryLength.gemini > scores.summaryLength.groq && ' ✓'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pl-5 pr-4 text-xs font-medium text-[#5c534c] dark:text-[#a69d95]">
                        Status
                      </td>
                      <td className={`py-2.5 px-3 text-xs text-center font-semibold ${result.groq.success ? 'text-[#15803d] dark:text-[#4ade80]' : 'text-[#dc2626] dark:text-[#f87171]'}`}>
                        {result.groq.success ? '✓ Success' : '✗ Error'}
                      </td>
                      <td className={`py-2.5 px-3 text-xs text-center font-semibold ${result.gemini.success ? 'text-[#15803d] dark:text-[#4ade80]' : 'text-[#dc2626] dark:text-[#f87171]'}`}>
                        {result.gemini.success ? '✓ Success' : '✗ Error'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Winner banner */}
              {winner && (
                <div className={`px-5 py-4 border-t border-[#f3ede6] dark:border-[#2a2521] flex items-start gap-3 ${
                  winner.winner === 'groq'
                    ? 'bg-[#fff9f0] dark:bg-[#231a0d]'
                    : winner.winner === 'gemini'
                    ? 'bg-[#f0f0ff] dark:bg-[#15133a]'
                    : winner.winner === 'none'
                    ? 'bg-[#fef2f2] dark:bg-[#3a1d1d]'
                    : 'bg-[#f7f7f7] dark:bg-[#1e1e1e]'
                }`}>
                  {winner.winner === 'none' ? (
                    <AlertCircle size={18} className="text-[#dc2626] dark:text-[#f87171] shrink-0 mt-0.5" />
                  ) : (
                    <Trophy size={18} className="text-[#d97706] shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="text-sm font-semibold text-[#211d1a] dark:text-[#f5f2ef]">
                      {winner.winner === 'groq'
                        ? '🏆 Groq wins this round'
                        : winner.winner === 'gemini'
                        ? '🏆 Gemini wins this round'
                        : winner.winner === 'none'
                        ? 'Comparison Failed — Both APIs Errored'
                        : "🤝 It's a tie"}
                    </p>
                    <p className="text-xs text-[#6e655d] dark:text-[#a69d95] mt-0.5">{winner.reason}</p>
                  </div>
                </div>
              )}
            </div>

            {/* Info note */}
            <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-[#f7f4f0] dark:bg-[#231f1c] border border-[#ebe3da] dark:border-[#302b27]">
              <Info size={15} className="text-[#8f857b] shrink-0 mt-0.5" />
              <p className="text-xs text-[#6e655d] dark:text-[#a69d95] leading-relaxed">
                Results are from live API calls with identical prompts. Response times and content
                quality vary per request and reflect real model performance at the time of the query.
                Check subtasks above and click "Apply Subtasks to Task" to add them to your task list.
              </p>
            </div>
          </>
        )}
      </div>

      {/* Toast */}
      {toast && <AppliedToast msg={toast} onDismiss={() => setToast('')} />}
    </div>
  );
}
