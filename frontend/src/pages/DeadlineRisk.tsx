
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BrainCircuit,
  LayoutDashboard,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Sparkles,
  Clock3,
  Target,
  RefreshCw,
  Copy,
  ChevronDown,
  ShieldAlert,
  Send,
  CalendarClock,
  ListChecks,
  Zap,
} from 'lucide-react';

import { useTasks } from '../context/TaskContext';

type Provider = 'groq' | 'gemini' | 'both';
type ProviderKey = 'groq' | 'gemini';
type RiskLevel = 'Low' | 'Medium' | 'High';

interface RiskTask {
  task_id: string;
  title: string;
  description?: string;
  due_date?: string | null;
  due_time?: string | null;
  priority?: string;
  category?: string;
  status?: string;
  risk_score: number;
  risk_level: RiskLevel;
  explanation: string;
  recommendations: string[];
  next_action: string;
}

interface RiskSummary {
  total_tasks: number;
  pending_tasks: number;
  completed_tasks: number;
  high_risk: number;
  medium_risk: number;
  low_risk: number;
  overall_risk_level: RiskLevel;
}

interface AIResult {
  headline: string;
  overall_recommendation: string;
  recommended_task_id: string | null;
  summary: RiskSummary;
  tasks: RiskTask[];
  provider?: string;
  model?: string;
  duration_ms?: number;
}

interface ComparisonItem {
  task_id: string;
  groq_score: number;
  gemini_score: number;
  average_score: number;
  risk_level: RiskLevel;
  score_difference: number;
  agreement: string;
}

interface APIResponse {
  status: string;
  provider: Provider;
  results: {
    groq?: AIResult;
    gemini?: AIResult;
    groq_error?: string;
    gemini_error?: string;
    comparison?: ComparisonItem[];
  };
}

const BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:5000';

const DEFAULT_PROMPT = `Analyze all pending tasks and identify deadline risks. Consider due dates, priority, workload and task status. Provide concise explanations and practical recommendations. Identify the most urgent task and suggest one next action. Keep the analysis professional and easy to understand.`;

const READY_PROMPTS = [
  {
    label: 'Today’s priorities',
    prompt:
      'Analyze my pending tasks and tell me which tasks I should complete first today. Consider deadlines, urgency and priority.',
    icon: CalendarClock,
  },
  {
    label: 'Overdue tasks',
    prompt:
      'Identify all my overdue and nearly overdue tasks. Explain their risk levels and suggest what I should do first.',
    icon: AlertTriangle,
  },
  {
    label: 'Predict deadline risks',
    prompt:
      'Predict which pending tasks are most likely to miss their deadlines. Give each task a risk score and a short explanation.',
    icon: BrainCircuit,
  },
  {
    label: 'Prioritize my tasks',
    prompt:
      'Rank my pending tasks based on urgency, importance and deadline. Give me a clear order in which I should complete them.',
    icon: ListChecks,
  },
  {
    label: 'Workload analysis',
    prompt:
      'Analyze my current workload and identify whether I have too many tasks scheduled around the same deadlines. Suggest a manageable plan.',
    icon: Zap,
  },
  {
    label: 'Next action',
    prompt:
      'Based on my pending tasks, recommend the single most important task I should start working on right now and explain why.',
    icon: Target,
  },
];

export function DeadlineRisk() {
  const navigate = useNavigate();
  const { tasks, token } = useTasks();

  const [provider, setProvider] = useState<Provider>('both');
  const [selectedResult, setSelectedResult] =
    useState<ProviderKey>('groq');

  const [prompt, setPrompt] = useState('');
  const [showAllPrompts, setShowAllPrompts] = useState(false);

  const [result, setResult] = useState<APIResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const selectedAIResult = result?.results[selectedResult];
  const riskTasks = selectedAIResult?.tasks || [];

  const sortedTasks = useMemo(
    () => [...riskTasks].sort((a, b) => b.risk_score - a.risk_score),
    [riskTasks]
  );

  const topTasks = sortedTasks.slice(0, 3);
  const remainingTasks = sortedTasks.slice(3);

  const recommendedTask = riskTasks.find(
    (task) =>
      String(task.task_id) ===
      String(selectedAIResult?.recommended_task_id)
  );

  const analyzeTasks = async (selectedProvider: Provider) => {
    if (!tasks.length) {
      setError('No tasks found. Please add some tasks first.');
      return;
    }

    if (!token || token.startsWith('offline-')) {
      setError(
        'Please log in using your backend account. AI analysis requires a valid login.'
      );
      return;
    }

    const analysisPrompt = prompt.trim() || DEFAULT_PROMPT;

    setProvider(selectedProvider);
    setSelectedResult(
      selectedProvider === 'gemini' ? 'gemini' : 'groq'
    );

    setLoading(true);
    setError('');
    setResult(null);

    const formattedTasks = tasks.map((task) => ({
      task_id: String(task.id),
      title: task.title,
      description: task.notes || '',
      priority: String(task.priority || 'medium').toLowerCase(),
      due_date: task.dueDate || null,
      due_time: task.dueTime || null,
      status: task.completed ? 'completed' : 'pending',
    }));

    try {
      const response = await fetch(
        `${BASE_URL}/api/ai/deadline-risk`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            tasks: formattedTasks,
            provider: selectedProvider,
            prompt: analysisPrompt,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Unable to analyze tasks.');
      }

      setResult(data);

      if (
        selectedProvider === 'both' &&
        !data.results?.groq &&
        data.results?.gemini
      ) {
        setSelectedResult('gemini');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Something went wrong while analyzing tasks.'
      );
    } finally {
      setLoading(false);
    }
  };

  const getRiskColor = (level: string) => {
    switch (level.toLowerCase()) {
      case 'high':
        return {
          text: 'text-red-500',
          bg: 'bg-red-500/10',
          bar: 'bg-red-500',
        };
      case 'medium':
        return {
          text: 'text-amber-500',
          bg: 'bg-amber-500/10',
          bar: 'bg-amber-500',
        };
      default:
        return {
          text: 'text-emerald-500',
          bg: 'bg-emerald-500/10',
          bar: 'bg-emerald-500',
        };
    }
  };

  const formatDate = (value?: string | null) => {
    if (!value) return 'No deadline';

    const parts = value.split('-');

    if (parts.length === 3) {
      return `${parts[2]}-${parts[1]}-${parts[0]}`;
    }

    return value;
  };

  const getTaskTitle = (taskId: string) => {
    const task = tasks.find(
      (item) => String(item.id) === String(taskId)
    );

    return task?.title || `Task ${taskId}`;
  };

  const handleCopySummary = async () => {
    if (!selectedAIResult) return;

    const summaryText = [
      'AI Deadline Risk Report',
      '',
      `Provider: ${selectedAIResult.provider || selectedResult}`,
      `Overall Risk: ${selectedAIResult.summary.overall_risk_level}`,
      `Pending Tasks: ${selectedAIResult.summary.pending_tasks}`,
      `High Risk: ${selectedAIResult.summary.high_risk}`,
      `Medium Risk: ${selectedAIResult.summary.medium_risk}`,
      `Low Risk: ${selectedAIResult.summary.low_risk}`,
      '',
      'Top Risk Tasks:',
      ...topTasks.map(
        (task, index) =>
          `${index + 1}. ${task.title} - ${task.risk_level} (${task.risk_score}/100)`
      ),
      '',
      `Recommendation: ${selectedAIResult.overall_recommendation}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summaryText);
      setCopied(true);

      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Unable to copy summary. Please try again.');
    }
  };

  const renderProviderCard = (
    key: ProviderKey,
    label: string,
    aiResult: AIResult | undefined,
    providerError: string | undefined
  ) => {
    const isSelected = selectedResult === key;
    const isAvailable = Boolean(aiResult);

    const mainTask = aiResult?.tasks
      ?.slice()
      .sort((a, b) => b.risk_score - a.risk_score)[0];

    const riskColor = getRiskColor(
      aiResult?.summary?.overall_risk_level || 'Low'
    );

    return (
      <button
        key={key}
        type="button"
        disabled={!isAvailable}
        onClick={() => setSelectedResult(key)}
        className={`text-left rounded-2xl border p-4 sm:p-5 transition-all ${
          isSelected
            ? 'border-orange-500 bg-orange-500/[0.04] shadow-sm'
            : 'border-[var(--border)] bg-[var(--card)] hover:border-orange-500/40'
        } ${!isAvailable ? 'opacity-70 cursor-not-allowed' : ''}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold text-[var(--text-primary)]">
              {label}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              {aiResult?.model || 'AI Risk Analysis'}
            </p>
          </div>

          <span
            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
              isAvailable
                ? 'bg-emerald-500/10 text-emerald-500'
                : 'bg-red-500/10 text-red-500'
            }`}
          >
            {isAvailable ? 'Success' : 'Unavailable'}
          </span>
        </div>

        {aiResult ? (
          <>
            <div className="flex items-center justify-between gap-3 mt-5">
              <div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Overall Risk
                </p>
                <p className={`text-xl font-bold mt-1 ${riskColor.text}`}>
                  {aiResult.summary.overall_risk_level}
                </p>
              </div>

              <div className="text-right">
                <p className="text-xs text-[var(--text-secondary)]">
                  Response Time
                </p>
                <p className="text-sm font-semibold text-[var(--text-primary)] mt-1">
                  {aiResult.duration_ms ?? '--'} ms
                </p>
              </div>
            </div>

            <div className="mt-4 pt-4 border-t border-[var(--border)]">
              <p className="text-xs text-[var(--text-secondary)]">
                Highest Risk Task
              </p>
              <p className="text-sm font-semibold text-[var(--text-primary)] mt-1 line-clamp-1">
                {mainTask?.title || 'No pending tasks'}
              </p>

              {mainTask && (
                <div className="flex items-center justify-between mt-2">
                  <span
                    className={`text-xs font-medium ${
                      getRiskColor(mainTask.risk_level).text
                    }`}
                  >
                    {mainTask.risk_level} Risk
                  </span>
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {mainTask.risk_score}/100
                  </span>
                </div>
              )}
            </div>

            <div className="mt-4 flex items-center justify-between">
              <span className="text-xs text-[var(--text-secondary)]">
                {isSelected ? 'Selected for preview' : 'Review analysis'}
              </span>
              {isSelected && (
                <CheckCircle2 size={17} className="text-orange-500" />
              )}
            </div>
          </>
        ) : (
          <p className="text-sm text-red-500 mt-4">
            {providerError || 'Provider result is unavailable.'}
          </p>
        )}
      </button>
    );
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 rounded-2xl bg-orange-500/10 flex items-center justify-center">
            <BrainCircuit className="text-orange-500" size={26} />
          </div>

          <div>
            <h1 className="text-2xl font-bold text-[var(--text-primary)]">
              Deadline Intelligence
            </h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              AI-powered task risk and priority insights
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:border-orange-500/50 transition-colors"
          >
            <LayoutDashboard size={17} />
            Dashboard
          </button>

          {result && (
            <button
              type="button"
              onClick={() => analyzeTasks(provider)}
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:border-orange-500/50 disabled:opacity-50"
            >
              <RefreshCw size={16} />
              Refresh Analysis
            </button>
          )}
        </div>
      </div>

      {/* Task Information */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Your Task Workspace
            </p>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              {tasks.length} tasks available for analysis
            </p>
          </div>

          <div className="h-10 w-10 rounded-xl bg-orange-500/10 flex items-center justify-center">
            <Sparkles size={20} className="text-orange-500" />
          </div>
        </div>
      </div>

      {/* AI Prompt Section */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <div className="h-9 w-9 rounded-xl bg-orange-500/10 flex items-center justify-center">
            <BrainCircuit size={19} className="text-orange-500" />
          </div>

          <div>
            <h2 className="font-semibold text-[var(--text-primary)]">
              AI Deadline Assistant
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Ask AI to analyze your tasks in your own way
            </p>
          </div>
        </div>

        <div>
          <label
            htmlFor="deadline-prompt"
            className="block text-sm font-medium text-[var(--text-primary)] mb-2"
          >
            What would you like AI to analyze?
          </label>

          <textarea
            id="deadline-prompt"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            rows={3}
            maxLength={5000}
            placeholder="e.g. Identify my most urgent tasks and tell me what I should complete first..."
            className="w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--background)] p-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/10 transition-all"
          />

          <div className="flex justify-end mt-1">
            <span className="text-xs text-[var(--text-secondary)]">
              {prompt.length}/5000
            </span>
          </div>
        </div>

        {/* Ready-made Prompts */}
        <div>
          <div className="flex items-center justify-between gap-2 mb-3">
            <p className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
              Try these prompts
            </p>

            <button
              type="button"
              onClick={() => setShowAllPrompts(!showAllPrompts)}
              className="text-xs font-semibold text-orange-500 hover:text-orange-600"
            >
              {showAllPrompts ? 'Show less' : 'View all'}
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {(showAllPrompts
              ? READY_PROMPTS
              : READY_PROMPTS.slice(0, 4)
            ).map((item) => {
              const PromptIcon = item.icon;
              const isSelected = prompt === item.prompt;

              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    setPrompt(item.prompt);
                    setError('');
                  }}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-2 text-xs sm:text-sm font-medium transition-all ${
                    isSelected
                      ? 'border-orange-500 bg-orange-500/10 text-orange-600 dark:text-orange-400'
                      : 'border-[var(--border)] bg-[var(--background)] text-[var(--text-secondary)] hover:border-orange-500/50 hover:text-orange-500'
                  }`}
                >
                  <PromptIcon size={14} />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border)]">
          <p className="text-xs text-[var(--text-secondary)]">
            Choose a prompt or write your own instructions.
          </p>

          <button
            type="button"
            onClick={() => setPrompt('')}
            className="text-xs font-semibold text-orange-500 hover:text-orange-600"
          >
            Clear prompt
          </button>
        </div>
      </section>

      {/* Provider Selection */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-semibold text-[var(--text-primary)]">
            Choose AI Provider
          </h2>
          <span className="text-xs text-[var(--text-secondary)]">
            Select a model for analysis
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => analyzeTasks('groq')}
            disabled={loading}
            className="flex items-center justify-center gap-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white px-4 py-3 text-sm font-semibold disabled:opacity-50 transition-colors"
          >
            {loading && provider === 'groq' ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Sparkles size={16} />
            )}
            Generate with Groq
          </button>

          <button
            type="button"
            onClick={() => analyzeTasks('gemini')}
            disabled={loading}
            className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--background)] hover:border-orange-500/50 text-[var(--text-primary)] px-4 py-3 text-sm font-semibold disabled:opacity-50 transition-colors"
          >
            {loading && provider === 'gemini' ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Sparkles size={16} />
            )}
            Generate with Gemini
          </button>

          <button
            type="button"
            onClick={() => analyzeTasks('both')}
            disabled={loading}
            className="flex items-center justify-center gap-2 rounded-xl bg-[var(--text-primary)] text-[var(--background)] hover:opacity-90 px-4 py-3 text-sm font-semibold disabled:opacity-50 transition-colors"
          >
            {loading && provider === 'both' ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <BrainCircuit size={16} />
            )}
            Compare Both
          </button>
        </div>

        {loading && (
          <div className="flex items-center gap-2 mt-4 rounded-xl bg-orange-500/10 p-3 text-sm text-orange-500">
            <Loader2 size={17} className="animate-spin" />
            Analyzing deadlines and task priorities...
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 mt-4 rounded-xl bg-red-500/10 text-red-500 p-3 text-sm">
            <AlertTriangle size={17} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Results */}
      {result && (
        <div className="space-y-6">
          {result.results.groq_error && (
            <div className="rounded-xl bg-amber-500/10 text-amber-600 p-3 text-sm">
              <strong>Groq:</strong> {result.results.groq_error}
            </div>
          )}

          {result.results.gemini_error && (
            <div className="rounded-xl bg-amber-500/10 text-amber-600 p-3 text-sm">
              <strong>Gemini:</strong> {result.results.gemini_error}
            </div>
          )}

          {/* Provider Insights */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                Provider Insights
              </h2>
              <span className="text-xs text-[var(--text-secondary)]">
                Select a result to review
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {(provider === 'groq' || provider === 'both') &&
                renderProviderCard(
                  'groq',
                  'Groq',
                  result.results.groq,
                  result.results.groq_error
                )}

              {(provider === 'gemini' || provider === 'both') &&
                renderProviderCard(
                  'gemini',
                  'Google Gemini',
                  result.results.gemini,
                  result.results.gemini_error
                )}
            </div>
          </section>

          {/* Selected AI Result */}
          {selectedAIResult && (
            <>
              {/* Risk Overview */}
              <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                      Risk Overview
                    </h2>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">
                      {selectedAIResult.headline ||
                        'Summary of your current task deadlines'}
                    </p>
                  </div>

                  <span
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      getRiskColor(
                        selectedAIResult.summary.overall_risk_level
                      ).bg
                    } ${
                      getRiskColor(
                        selectedAIResult.summary.overall_risk_level
                      ).text
                    }`}
                  >
                    {selectedAIResult.summary.overall_risk_level} Overall Risk
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl bg-[var(--background)] p-3">
                    <p className="text-xs text-[var(--text-secondary)]">
                      Pending
                    </p>
                    <p className="text-2xl font-bold text-[var(--text-primary)] mt-1">
                      {selectedAIResult.summary.pending_tasks}
                    </p>
                  </div>

                  <div className="rounded-xl bg-red-500/5 p-3">
                    <p className="text-xs text-red-500">High Risk</p>
                    <p className="text-2xl font-bold text-red-500 mt-1">
                      {selectedAIResult.summary.high_risk}
                    </p>
                  </div>

                  <div className="rounded-xl bg-amber-500/5 p-3">
                    <p className="text-xs text-amber-500">Medium Risk</p>
                    <p className="text-2xl font-bold text-amber-500 mt-1">
                      {selectedAIResult.summary.medium_risk}
                    </p>
                  </div>

                  <div className="rounded-xl bg-emerald-500/5 p-3">
                    <p className="text-xs text-emerald-500">Low Risk</p>
                    <p className="text-2xl font-bold text-emerald-500 mt-1">
                      {selectedAIResult.summary.low_risk}
                    </p>
                  </div>
                </div>
              </section>

              {/* Priority Focus */}
              {recommendedTask && (
                <section className="rounded-2xl border border-orange-500/30 bg-orange-500/[0.04] p-4 sm:p-5">
                  <div className="flex items-start gap-3">
                    <div className="h-10 w-10 rounded-xl bg-orange-500/10 flex items-center justify-center shrink-0">
                      <Target size={20} className="text-orange-500" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-semibold text-[var(--text-primary)]">
                          Priority Focus
                        </h2>
                        <span className="text-xs rounded-full bg-orange-500/10 text-orange-500 px-2 py-1">
                          Recommended First
                        </span>
                      </div>

                      <p className="text-base font-semibold text-[var(--text-primary)] mt-2">
                        {recommendedTask.title}
                      </p>

                      <p className="text-sm text-[var(--text-secondary)] mt-1">
                        {selectedAIResult.overall_recommendation ||
                          recommendedTask.next_action}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 mt-3 text-xs text-[var(--text-secondary)]">
                        <span>
                          Due: {formatDate(recommendedTask.due_date)}
                        </span>
                        <span>
                          Risk: {recommendedTask.risk_score}/100
                        </span>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {/* Priority Tasks */}
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                      Priority Tasks
                    </h2>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">
                      Tasks requiring your attention
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-orange-500/50"
                  >
                    <Copy size={14} />
                    {copied ? 'Copied' : 'Copy Summary'}
                  </button>
                </div>

                {topTasks.length > 0 ? (
                  <div className="space-y-3">
                    {topTasks.map((item, index) => {
                      const colors = getRiskColor(item.risk_level);

                      return (
                        <div
                          key={item.task_id}
                          className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4"
                        >
                          <div className="flex items-start gap-3">
                            <div className="h-8 w-8 rounded-lg bg-[var(--background)] flex items-center justify-center text-sm font-bold text-[var(--text-secondary)] shrink-0">
                              {index + 1}
                            </div>

                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <h3 className="font-semibold text-[var(--text-primary)]">
                                    {item.title ||
                                      getTaskTitle(item.task_id)}
                                  </h3>
                                  <p className="text-xs text-[var(--text-secondary)] mt-1">
                                    Due: {formatDate(item.due_date)}
                                    {item.due_time
                                      ? ` · ${item.due_time}`
                                      : ''}
                                  </p>
                                </div>

                                <span
                                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${colors.bg} ${colors.text}`}
                                >
                                  {item.risk_level}
                                </span>
                              </div>

                              <div className="mt-3">
                                <div className="flex items-center justify-between text-xs mb-1.5">
                                  <span className="text-[var(--text-secondary)]">
                                    Risk Score
                                  </span>
                                  <strong className="text-[var(--text-primary)]">
                                    {item.risk_score}/100
                                  </strong>
                                </div>

                                <div className="h-2 rounded-full bg-[var(--background)] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${colors.bar}`}
                                    style={{
                                      width: `${item.risk_score}%`,
                                    }}
                                  />
                                </div>
                              </div>

                              {item.explanation && (
                                <p className="text-sm text-[var(--text-secondary)] mt-3">
                                  {item.explanation}
                                </p>
                              )}

                              {item.next_action && (
                                <div className="flex items-start gap-2 mt-3 rounded-xl bg-[var(--background)] p-3">
                                  <CheckCircle2
                                    size={15}
                                    className="text-orange-500 shrink-0 mt-0.5"
                                  />
                                  <p className="text-sm text-[var(--text-primary)]">
                                    {item.next_action}
                                  </p>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 text-center">
                    <CheckCircle2
                      size={28}
                      className="text-emerald-500 mx-auto"
                    />
                    <p className="font-semibold text-[var(--text-primary)] mt-3">
                      No pending tasks to analyze
                    </p>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">
                      Your task list is currently clear.
                    </p>
                  </div>
                )}
              </section>

              {/* Additional Tasks */}
              {remainingTasks.length > 0 && (
                <details className="rounded-2xl border border-[var(--border)] bg-[var(--card)]">
                  <summary className="cursor-pointer list-none flex items-center justify-between gap-3 p-4">
                    <div>
                      <p className="font-semibold text-[var(--text-primary)]">
                        All Task Insights
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] mt-1">
                        View {remainingTasks.length} additional task analyses
                      </p>
                    </div>
                    <ChevronDown
                      size={18}
                      className="text-[var(--text-secondary)]"
                    />
                  </summary>

                  <div className="border-t border-[var(--border)] divide-y divide-[var(--border)]">
                    {remainingTasks.map((item) => {
                      const colors = getRiskColor(item.risk_level);

                      return (
                        <div
                          key={item.task_id}
                          className="p-4 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-sm text-[var(--text-primary)]">
                              {item.title}
                            </p>
                            <p className="text-xs text-[var(--text-secondary)] mt-1">
                              {formatDate(item.due_date)}
                            </p>
                          </div>

                          <div className="flex items-center gap-3">
                            <span className={`text-xs font-semibold ${colors.text}`}>
                              {item.risk_level}
                            </span>
                            <span className="text-sm font-semibold text-[var(--text-primary)]">
                              {item.risk_score}/100
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </details>
              )}

              {/* Provider Comparison */}
              {provider === 'both' &&
                result.results.comparison &&
                result.results.comparison.length > 0 && (
                  <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 sm:p-5 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                          Provider Agreement
                        </h2>
                        <p className="text-sm text-[var(--text-secondary)] mt-1">
                          How closely both AI providers agree
                        </p>
                      </div>
                      <ShieldAlert size={21} className="text-orange-500" />
                    </div>

                    <div className="space-y-3">
                      {result.results.comparison
                        .slice()
                        .sort((a, b) => b.average_score - a.average_score)
                        .slice(0, 5)
                        .map((item) => {
                          const colors = getRiskColor(item.risk_level);

                          return (
                            <div
                              key={item.task_id}
                              className="rounded-xl bg-[var(--background)] p-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-sm font-medium text-[var(--text-primary)]">
                                  {getTaskTitle(item.task_id)}
                                </p>
                                <span className={`text-xs font-semibold ${colors.text}`}>
                                  {item.risk_level}
                                </span>
                              </div>

                              <div className="grid grid-cols-3 gap-2 mt-3 text-xs">
                                <div>
                                  <p className="text-[var(--text-secondary)]">
                                    Groq
                                  </p>
                                  <p className="font-semibold text-[var(--text-primary)] mt-1">
                                    {item.groq_score}
                                  </p>
                                </div>

                                <div>
                                  <p className="text-[var(--text-secondary)]">
                                    Gemini
                                  </p>
                                  <p className="font-semibold text-[var(--text-primary)] mt-1">
                                    {item.gemini_score}
                                  </p>
                                </div>

                                <div>
                                  <p className="text-[var(--text-secondary)]">
                                    Average
                                  </p>
                                  <p className="font-semibold text-[var(--text-primary)] mt-1">
                                    {item.average_score}
                                  </p>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-[var(--border)]">
                                <span className="text-xs text-[var(--text-secondary)]">
                                  Score difference: {item.score_difference}
                                </span>
                                <span className="text-xs font-medium text-[var(--text-secondary)]">
                                  {item.agreement} Agreement
                                </span>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </section>
                )}

              {/* Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
                <span className="flex items-center gap-2">
                  <Clock3 size={14} />
                  Analysis completed
                </span>
                <span>
                  {selectedAIResult.tasks.length} tasks analyzed by{' '}
                  {selectedAIResult.provider || selectedResult}
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {/* Empty State */}
      {!result && !loading && !error && (
        <div className="rounded-2xl border border-dashed border-[var(--border)] p-8 text-center">
          <div className="h-14 w-14 rounded-2xl bg-orange-500/10 flex items-center justify-center mx-auto">
            <BrainCircuit size={28} className="text-orange-500" />
          </div>

          <h2 className="text-lg font-semibold text-[var(--text-primary)] mt-4">
            Ready to analyze your deadlines?
          </h2>

          <p className="text-sm text-[var(--text-secondary)] mt-2 max-w-md mx-auto">
            Select a ready-made prompt or write your own instructions,
            then choose an AI provider to identify urgent tasks and
            understand your deadline risks.
          </p>
        </div>
      )}
    </div>
  );
}
