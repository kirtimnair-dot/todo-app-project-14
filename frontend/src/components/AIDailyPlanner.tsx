import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  Check,
  Clock,
  Coffee,
  Cpu,
  Flame,
  Hourglass,
  Layers,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useTasks } from '../context/TaskContext';
import { apiGenerateDailyPlan, ApiError } from '../lib/api';
import { formatDueLabel } from '../lib/date';
import { DailyPlanResponse, SchedulingMode } from '../types';

function getCurrentTimeHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function getDefaultNextHour(): string {
  const now = new Date();
  const nextHour = (now.getHours() + 1) % 24;
  return `${String(nextHour).padStart(2, '0')}:00`;
}

const STRATEGIES: {
  id: SchedulingMode;
  label: string;
  description: string;
  icon: typeof Flame;
}[] = [
  {
    id: 'deadline_first',
    label: 'Deadline First',
    description: 'Overdue & earliest due dates first',
    icon: CalendarClock,
  },
  {
    id: 'deep_work_first',
    label: 'Deep Work First',
    description: 'Front-load high-focus blocks',
    icon: Flame,
  },
  {
    id: 'quick_wins_first',
    label: 'Quick Wins First',
    description: 'Build momentum with fast tasks',
    icon: Zap,
  },
];

const PRIORITY_STYLES: Record<'low' | 'medium' | 'high', string> = {
  high: 'bg-[#fee2e2] text-[#b91c1c] dark:bg-[#3b1818] dark:text-[#fca5a5]',
  medium: 'bg-[#ffead6] text-[#c2410c] dark:bg-[#382315] dark:text-[#fdba74]',
  low: 'bg-[#dff2e1] text-[#15803d] dark:bg-[#193521] dark:text-[#86efac]',
};

export function AIDailyPlanner() {
  const { token, tasks, toggleTask } = useTasks();

  const [startTime, setStartTime] = useState<string>(() => getDefaultNextHour());
  const [freeHoursPart, setFreeHoursPart] = useState<number>(4);
  const [freeMinutesPart, setFreeMinutesPart] = useState<number>(0);
  const [strategy, setStrategy] = useState<SchedulingMode>('deadline_first');

  const startTimeRef = useRef<HTMLInputElement>(null);

  const [plan, setPlan] = useState<DailyPlanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const totalFreeMinutes = Math.max(0, freeHoursPart * 60 + freeMinutesPart);
  const computedFreeHours = Number((totalFreeMinutes / 60).toFixed(2));

  const taskMap = useMemo(() => {
    const map = new Map<string, (typeof tasks)[number]>();
    for (const t of tasks) {
      map.set(t.id, t);
    }
    return map;
  }, [tasks]);

  const pendingCount = useMemo(
    () => tasks.filter((t) => !t.completed).length,
    [tasks]
  );

  const handleGenerate = async () => {
    if (loading) return;
    if (!token || token.startsWith('offline-')) {
      setError('Please sign in with a live backend session to generate an AI Daily Plan.');
      return;
    }
    if (computedFreeHours <= 0 || computedFreeHours > 24) {
      setError('Please enter an available free time between 1 minute and 24 hours.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const result = await apiGenerateDailyPlan(token, {
        start_time: startTime,
        free_hours: computedFreeHours,
        scheduling_mode: strategy,
      });
      setPlan(result);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to generate AI daily plan. Check your backend connection.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleMarkDone = async (taskId: number | null) => {
    if (taskId === null) return;
    const idStr = String(taskId);
    setTogglingId(idStr);
    try {
      await toggleTask(idStr);
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Controls Card */}
      <section className="rounded-3xl bg-white dark:bg-[#1e1b18] border border-[#efe7df] dark:border-[#2e2924] p-6 sm:p-7 shadow-[0_6px_24px_rgba(33,29,26,0.03)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#f0e9e2] dark:border-[#2d2824]">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-gradient-to-br from-[#ff6b00] to-[#ff8533] text-white inline-flex items-center justify-center shadow-xs">
              <Sparkles size={20} />
            </div>
            <div>
              <h2 className="text-lg font-display font-bold text-[#211d1a] dark:text-[#f5f2ef]">
                AI Daily Planner
              </h2>
              <p className="text-xs text-[#786e65] dark:text-[#a69d95]">
                Time-block your {pendingCount} pending task{pendingCount === 1 ? '' : 's'} into your available hours
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={loading}
            className="h-11 px-6 rounded-full bg-[#ff6b00] hover:bg-[#e85d04] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
          >
            <Sparkles size={16} className={loading ? 'animate-spin' : ''} />
            <span>{loading ? 'Generating Plan...' : 'Generate Schedule'}</span>
          </button>
        </div>

        {/* Parameters */}
        <div className="mt-5 grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* Start Time */}
          <div className="md:col-span-3">
            <div className="flex items-center justify-between mb-2">
              <label
                htmlFor="planner-start-time"
                className="text-xs font-semibold text-[#5c4f44] dark:text-[#d5c5b8]"
              >
                Start Time
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setStartTime(getCurrentTimeHHMM())}
                  className="px-1.5 py-0.5 rounded text-[11px] font-medium text-[#786e65] hover:text-[#ff6b00] dark:text-[#a69d95] cursor-pointer"
                >
                  Now
                </button>
                <button
                  type="button"
                  onClick={() => setStartTime('09:00')}
                  className="px-1.5 py-0.5 rounded text-[11px] font-medium text-[#786e65] hover:text-[#ff6b00] dark:text-[#a69d95] cursor-pointer"
                >
                  9am
                </button>
              </div>
            </div>
            <div
              className="relative cursor-pointer"
              onClick={() => {
                const el = startTimeRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
                if (el?.showPicker) {
                  try { el.showPicker(); } catch { el.focus(); }
                } else {
                  el?.focus();
                }
              }}
            >
              <Clock
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8f857b] pointer-events-none"
              />
              <input
                ref={startTimeRef}
                id="planner-start-time"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full h-11 pl-10 pr-3 rounded-xl border border-[#e7dfd7] dark:border-[#36302b] bg-[#fdfcfb] dark:bg-[#141210] text-sm font-medium text-[#211d1a] dark:text-[#f5f2ef] focus:border-[#ff6b00] focus:ring-2 focus:ring-[#ff6b00]/20 focus:outline-none cursor-pointer"
              />
            </div>
          </div>

          {/* Available Free Time (Customizable Hours + Minutes) */}
          <div className="md:col-span-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#5c4f44] dark:text-[#d5c5b8]">
                Available Free Time ({totalFreeMinutes} min)
              </span>
              <div className="flex items-center gap-1">
                {[
                  { label: '2h', h: 2, m: 0 },
                  { label: '4h', h: 4, m: 0 },
                  { label: '6h', h: 6, m: 0 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setFreeHoursPart(preset.h);
                      setFreeMinutesPart(preset.m);
                    }}
                    className={`px-1.5 py-0.5 rounded text-[11px] font-medium cursor-pointer ${
                      freeHoursPart === preset.h && freeMinutesPart === preset.m
                        ? 'bg-[#fff4e9] text-[#ff6b00] dark:bg-[#362316]'
                        : 'text-[#786e65] hover:text-[#ff6b00] dark:text-[#a69d95]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="relative">
                <Hourglass
                  size={15}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8f857b] pointer-events-none"
                />
                <input
                  id="planner-free-hours"
                  type="number"
                  min={0}
                  max={24}
                  aria-label="Free Hours"
                  value={freeHoursPart}
                  onChange={(e) => setFreeHoursPart(Math.max(0, Math.min(24, Number(e.target.value) || 0)))}
                  className="w-full h-11 pl-9 pr-9 rounded-xl border border-[#e7dfd7] dark:border-[#36302b] bg-[#fdfcfb] dark:bg-[#141210] text-sm font-medium text-[#211d1a] dark:text-[#f5f2ef] focus:border-[#ff6b00] focus:ring-2 focus:ring-[#ff6b00]/20 focus:outline-none tabular-nums"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-[#8f857b] pointer-events-none">
                  hrs
                </span>
              </div>
              <div className="relative">
                <input
                  id="planner-free-minutes"
                  type="number"
                  min={0}
                  max={59}
                  step={5}
                  aria-label="Free Minutes"
                  value={freeMinutesPart}
                  onChange={(e) => setFreeMinutesPart(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
                  className="w-full h-11 pl-3 pr-10 rounded-xl border border-[#e7dfd7] dark:border-[#36302b] bg-[#fdfcfb] dark:bg-[#141210] text-sm font-medium text-[#211d1a] dark:text-[#f5f2ef] focus:border-[#ff6b00] focus:ring-2 focus:ring-[#ff6b00]/20 focus:outline-none tabular-nums"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-[#8f857b] pointer-events-none">
                  min
                </span>
              </div>
            </div>
          </div>

          {/* Strategy */}
          <div className="md:col-span-5">
            <span className="block text-xs font-semibold text-[#5c4f44] dark:text-[#d5c5b8] mb-2">
              Scheduling Strategy
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {STRATEGIES.map((item) => {
                const Icon = item.icon;
                const active = strategy === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setStrategy(item.id)}
                    className={`text-left px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer ${
                      active
                        ? 'border-[#ff6b00] bg-[#fff4e9] dark:bg-[#2f2014] shadow-2xs'
                        : 'border-[#e7dfd7] dark:border-[#36302b] bg-[#fdfcfb] dark:bg-[#141210] hover:border-[#ff6b00]/40'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Icon
                        size={14}
                        className={active ? 'text-[#ff6b00]' : 'text-[#8f857b]'}
                      />
                      <span
                        className={`text-xs font-bold ${
                          active
                            ? 'text-[#ff6b00]'
                            : 'text-[#211d1a] dark:text-[#f5f2ef]'
                        }`}
                      >
                        {item.label}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#786e65] dark:text-[#a69d95] line-clamp-1">
                      {item.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2.5 rounded-xl bg-[#fee2e2] dark:bg-[#3b1818] border border-[#fecaca] dark:border-[#7f1d1d] px-4 py-3 text-xs font-medium text-[#b91c1c] dark:text-[#fca5a5]">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Results Area */}
      {plan && (
        <div className="space-y-6">
          {/* Provider Telemetry + Summary Tip */}
          <section className="rounded-2xl bg-gradient-to-r from-[#fff6ee] via-[#ffecda] to-[#fff4e9] dark:from-[#231b15] dark:via-[#2c2017] dark:to-[#241b15] border border-[#f6e3d0] dark:border-[#3b2d22] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#ff6b00] text-white text-xs font-bold uppercase tracking-wide">
                  <Cpu size={12} />
                  {plan.provider}
                </span>
                <span className="inline-flex items-center px-3 py-1 rounded-full bg-white/85 dark:bg-[#1e1b18] border border-[#eedbc9] dark:border-[#3d332a] text-xs font-semibold text-[#211d1a] dark:text-[#f5f2ef]">
                  {plan.model}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/70 dark:bg-[#1e1b18]/80 text-xs font-semibold text-[#5c4f44] dark:text-[#d5c5b8] tabular-nums">
                  <Zap size={12} className="text-[#ff6b00]" />
                  {plan.latency_ms} ms
                </span>
              </div>

              <div className="text-xs font-semibold text-[#5c4f44] dark:text-[#d5c5b8] tabular-nums">
                Total Scheduled: <span className="text-[#211d1a] dark:text-white">{plan.total_scheduled_minutes} min</span>
                {plan.token_usage?.total_tokens ? (
                  <span className="ml-3 text-[#786e65] dark:text-[#a69d95]">
                    ({plan.token_usage.total_tokens} tokens)
                  </span>
                ) : null}
              </div>
            </div>

            <p className="text-sm font-medium text-[#3f352d] dark:text-[#f0e5db]">
              <span className="font-bold text-[#ff6b00] mr-1.5">AI Tip:</span>
              {plan.summary_tip}
            </p>
          </section>

          {/* Timeline + Deferred Tasks Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Visual Vertical Timeline */}
            <section className="lg:col-span-8 rounded-2xl bg-white dark:bg-[#1e1b18] border border-[#efe7df] dark:border-[#2e2924] p-6 shadow-xs">
              <div className="flex items-center justify-between mb-5">
                <h3 className="text-base font-display font-bold text-[#211d1a] dark:text-[#f5f2ef]">
                  Time-Blocked Schedule
                </h3>
                <span className="text-xs font-medium text-[#8f857b]">
                  {plan.schedule_blocks.length} block{plan.schedule_blocks.length === 1 ? '' : 's'}
                </span>
              </div>

              {plan.schedule_blocks.length === 0 ? (
                <div className="py-10 text-center text-sm text-[#786e65] dark:text-[#a69d95]">
                  No blocks scheduled. Make sure you have pending tasks and available free hours.
                </div>
              ) : (
                <div className="relative pl-6 space-y-4 before:content-[''] before:absolute before:left-[9px] before:top-2 before:bottom-2 before:w-0.5 before:bg-[#efe7df] dark:before:bg-[#302a25]">
                  {plan.schedule_blocks.map((block, idx) => {
                    const isBreak = block.block_type === 'break';
                    const matchedTask =
                      block.task_id !== null ? taskMap.get(String(block.task_id)) : undefined;
                    const isCompleted = matchedTask?.completed ?? false;
                    const isToggling = togglingId === String(block.task_id);

                    return (
                      <div key={`${block.start_time}-${idx}`} className="relative">
                        {/* Timeline node */}
                        <span
                          className={`absolute -left-6 top-4 h-4 w-4 rounded-full border-2 border-white dark:border-[#1e1b18] ${
                            isBreak
                              ? 'bg-[#16a34a]'
                              : isCompleted
                              ? 'bg-[#22c55e]'
                              : 'bg-[#ff6b00]'
                          }`}
                          aria-hidden="true"
                        />

                        {isBreak ? (
                          <div className="rounded-xl border border-dashed border-[#d8e8dc] dark:border-[#284230] bg-[#f4fbf6] dark:bg-[#142319] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <div className="h-8 w-8 rounded-lg bg-[#dff2e1] dark:bg-[#1f3b27] text-[#15803d] dark:text-[#4ade80] inline-flex items-center justify-center shrink-0">
                                <Coffee size={16} />
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-bold text-[#15803d] dark:text-[#4ade80] tabular-nums">
                                    {block.start_time} – {block.end_time}
                                  </span>
                                  <span className="text-[11px] font-semibold text-[#5c7863] dark:text-[#86efac]">
                                    ({block.duration_minutes} min)
                                  </span>
                                </div>
                                <p className="text-sm font-semibold text-[#1e3a28] dark:text-[#dcfce7]">
                                  {block.title}
                                </p>
                                {block.reason && (
                                  <p className="text-xs text-[#4b6b54] dark:text-[#86efac]/80 mt-0.5">
                                    {block.reason}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div
                            className={`rounded-xl border p-4 transition-colors ${
                              isCompleted
                                ? 'border-[#e5e0db] dark:border-[#2b2622] bg-[#faf8f6] dark:bg-[#181512] opacity-75'
                                : 'border-[#efe7df] dark:border-[#2f2a25] bg-[#fdfcfb] dark:bg-[#161311]'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="space-y-1 flex-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-bold text-[#ff6b00] tabular-nums">
                                    {block.start_time} – {block.end_time}
                                  </span>
                                  <span className="text-[11px] font-semibold text-[#8f857b] tabular-nums">
                                    ({block.duration_minutes} min)
                                  </span>
                                  {matchedTask?.priorityOrder !== undefined && (
                                    <span className="px-2 py-0.5 rounded-full bg-[#f5efe8] dark:bg-[#2a2420] text-[11px] font-bold text-[#5c4f44] dark:text-[#d5c5b8] tabular-nums">
                                      #{matchedTask.priorityOrder}
                                    </span>
                                  )}
                                  {block.priority && (
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold capitalize ${
                                        PRIORITY_STYLES[block.priority]
                                      }`}
                                    >
                                      {block.priority}
                                    </span>
                                  )}
                                  {matchedTask?.dueDate && (
                                    <span className="text-[11px] font-medium text-[#786e65] dark:text-[#a69d95]">
                                      Due: {formatDueLabel(matchedTask.dueDate)}
                                    </span>
                                  )}
                                </div>

                                <h4
                                  className={`text-sm font-bold ${
                                    isCompleted
                                      ? 'line-through text-[#8f857b]'
                                      : 'text-[#211d1a] dark:text-[#f5f2ef]'
                                  }`}
                                >
                                  {block.title}
                                </h4>

                                {block.reason && (
                                  <p className="text-xs text-[#786e65] dark:text-[#a69d95]">
                                    {block.reason}
                                  </p>
                                )}
                              </div>

                              {block.task_id !== null && (
                                <button
                                  type="button"
                                  disabled={isToggling}
                                  onClick={() => handleMarkDone(block.task_id)}
                                  className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer shrink-0 ${
                                    isCompleted
                                      ? 'bg-[#dff2e1] border-[#bbf7d0] text-[#15803d] dark:bg-[#193521] dark:border-[#245231] dark:text-[#4ade80]'
                                      : 'bg-white dark:bg-[#1e1b18] border-[#e7dfd7] dark:border-[#36302b] text-[#211d1a] dark:text-[#f5f2ef] hover:border-[#ff6b00] hover:text-[#ff6b00]'
                                  }`}
                                >
                                  <Check size={14} />
                                  <span>{isCompleted ? 'Completed' : 'Mark Done'}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Deferred Tasks Card */}
            <section className="lg:col-span-4 rounded-2xl bg-white dark:bg-[#1e1b18] border border-[#efe7df] dark:border-[#2e2924] p-6 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Layers size={16} className="text-[#8f857b]" />
                  <h3 className="text-base font-display font-bold text-[#211d1a] dark:text-[#f5f2ef]">
                    Deferred Tasks
                  </h3>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-[#f5efe8] dark:bg-[#2a2420] text-xs font-bold text-[#786e65] dark:text-[#a69d95] tabular-nums">
                  {plan.deferred_tasks.length}
                </span>
              </div>

              {plan.deferred_tasks.length === 0 ? (
                <p className="text-xs text-[#786e65] dark:text-[#a69d95] py-4">
                  All pending tasks fit into your available window!
                </p>
              ) : (
                <div className="space-y-3">
                  {plan.deferred_tasks.map((item) => {
                    const matched = taskMap.get(String(item.task_id));
                    return (
                      <div
                        key={item.task_id}
                        className="rounded-xl border border-[#f0e9e2] dark:border-[#2d2824] bg-[#fdfcfb] dark:bg-[#151311] p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-[#211d1a] dark:text-[#f5f2ef]">
                            {item.title}
                          </h4>
                          {matched?.dueDate && (
                            <span className="text-[10px] font-medium text-[#8f857b] shrink-0">
                              {formatDueLabel(matched.dueDate)}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] text-[#786e65] dark:text-[#a69d95]">
                          {item.reason}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
