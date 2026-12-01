import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, LayoutDashboard, Loader2, Sparkles, Tag, Zap } from 'lucide-react';
import { useTasks } from '../context/TaskContext';
import { API_BASE_URL } from '../lib/api';
import type { AIProviderTagResult, SuggestTagsResponse } from '../services/api';

const TAG_COLORS = [
  'bg-orange-100 text-orange-700 border-orange-200',
  'bg-blue-100 text-blue-700 border-blue-200',
  'bg-emerald-100 text-emerald-700 border-emerald-200',
  'bg-purple-100 text-purple-700 border-purple-200',
  'bg-amber-100 text-amber-700 border-amber-200',
];

function getTagColor(tag: string) {
  let hash = 0;
  for (let i = 0; i < tag.length; i++) {
    hash = tag.charCodeAt(i) + ((hash << 5) - hash);
  }
  return TAG_COLORS[Math.abs(hash) % TAG_COLORS.length];
}

export function AITagger() {
  const navigate = useNavigate();
  const { tasks, token, refreshTasks } = useTasks();

  const [selectedTaskId, setSelectedTaskId] = useState<string>(tasks[0]?.id || '');
  const [activeProvider, setActiveProvider] = useState<'groq' | 'gemini' | 'both'>('both');
  const [loading, setLoading] = useState(false);
  const [batchLoading, setBatchLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SuggestTagsResponse | null>(null);
  const [acceptedTags, setAcceptedTags] = useState<Record<string, boolean>>({});
  const [batchMessage, setBatchMessage] = useState<string | null>(null);

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) || tasks[0] || null,
    [tasks, selectedTaskId]
  );

  const existingTags = useMemo(() => {
    const set = new Set<string>();
    tasks.forEach((t) => (t.tags || []).forEach((tag) => set.add(tag)));
    return Array.from(set);
  }, [tasks]);

  const callSuggestAPI = async (
    title: string,
    description: string | undefined,
    provider: 'groq' | 'gemini' | 'both'
  ): Promise<SuggestTagsResponse> => {
    const res = await fetch(API_BASE_URL + '/api/ai/suggest-tags', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify({
        title,
        description: description || '',
        provider,
        existing_tags: existingTags,
      }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Request failed (' + res.status + ')');
    }
    return res.json();
  };

  const handleGenerate = async (provider: 'groq' | 'gemini' | 'both') => {
    if (!selectedTask) {
      setError('Please add a task first so we can suggest tags for it.');
      return;
    }
    setActiveProvider(provider);
    setLoading(true);
    setError(null);
    setBatchMessage(null);
    setAcceptedTags({});

    try {
      const data = await callSuggestAPI(selectedTask.title, selectedTask.notes, provider);
      setResults(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  const handleAcceptTag = async (taskId: string, tag: string) => {
    try {
      const res = await fetch(API_BASE_URL + '/api/ai/accept-tag', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify({ task_id: Number(taskId), tag }),
      });
      if (!res.ok) throw new Error('Failed to save tag');
      setAcceptedTags((prev) => ({ ...prev, [tag]: true }));
      await refreshTasks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save tag');
    }
  };

  const handleTagAllTasks = async () => {
    if (tasks.length === 0) return;
    setBatchLoading(true);
    setError(null);
    setBatchMessage(null);
    let taggedCount = 0;

    try {
      for (const task of tasks) {
        const data = await callSuggestAPI(task.title, task.notes, 'groq');
        const suggested = data.groq?.tags || [];
        for (const tag of suggested.slice(0, 2)) {
          await fetch(API_BASE_URL + '/api/ai/accept-tag', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: 'Bearer ' + token } : {}),
            },
            body: JSON.stringify({ task_id: Number(task.id), tag }),
          });
        }
        if (suggested.length > 0) taggedCount++;
      }
      await refreshTasks();
      setBatchMessage('Tagged ' + taggedCount + ' tasks automatically!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Batch tagging failed');
    } finally {
      setBatchLoading(false);
    }
  };

  const renderProviderCard = (title: string, data?: AIProviderTagResult) => {
    if (!data) return null;
    const isSuccess = data.status === 'success';
    const currentTaskTags = selectedTask?.tags || [];

    return (
      <div className="rounded-2xl border border-[#e8e3dc] dark:border-[#2a2521] bg-white dark:bg-[#1e1b18] p-5 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#171513] dark:text-[#f5f2ef]">{title}</h3>
            <p className="text-xs text-[#7c746c] mt-0.5">{data.model}</p>
          </div>
          <span
            className={
              'px-2.5 py-1 rounded-full text-xs font-medium ' +
              (isSuccess
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-red-50 text-red-700 border border-red-200')
            }
          >
            {isSuccess ? 'Success' : 'Error'}
          </span>
        </div>

        <div className="mt-4 flex items-center justify-between text-xs text-[#7c746c] border-b border-[#f0ece6] dark:border-[#2a2521] pb-3">
          <span>Response Time</span>
          <span className="font-semibold text-[#171513] dark:text-[#f5f2ef]">
            {data.response_time_ms ?? 0} ms
          </span>
        </div>

        <div className="mt-4">
          <p className="text-xs font-medium text-[#7c746c] mb-2.5">Suggested Tags</p>
          {isSuccess && data.tags.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {data.tags.map((tag) => {
                const alreadyAccepted = acceptedTags[tag] || currentTaskTags.includes(tag);
                return (
                  <div
                    key={tag}
                    className={
                      'inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium ' +
                      getTagColor(tag)
                    }
                  >
                    <span>#{tag}</span>
                    {selectedTask && (
                      <button
                        type="button"
                        disabled={alreadyAccepted}
                        onClick={() => handleAcceptTag(selectedTask.id, tag)}
                        className={
                          'px-2 py-0.5 rounded-full text-[11px] font-semibold transition ' +
                          (alreadyAccepted
                            ? 'bg-emerald-600 text-white cursor-default'
                            : 'bg-white/90 text-[#171513] hover:bg-[#ff6b00] hover:text-white')
                        }
                      >
                        {alreadyAccepted ? (
                          <span className="inline-flex items-center gap-1">
                            <Check size={11} /> Accepted
                          </span>
                        ) : (
                          'Accept'
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-red-600">{data.error || 'No tags returned'}</p>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-[#ff6b00]">
            <Tag size={20} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-[#171513] dark:text-[#f5f2ef]">AI Task Tagger</h1>
            <p className="text-sm text-[#7c746c]">
              Smart tag suggestions powered by Groq &amp; Google Gemini
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#e8e3dc] dark:border-[#2a2521] bg-white dark:bg-[#1e1b18] text-sm font-medium hover:bg-gray-50"
        >
          <LayoutDashboard size={16} />
          Dashboard
        </button>
      </div>

      <div className="rounded-2xl border border-[#e8e3dc] dark:border-[#2a2521] bg-white dark:bg-[#1e1b18] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-[#171513] dark:text-[#f5f2ef]">
            Your Task Workspace
          </p>
          <p className="text-xs text-[#7c746c] mt-0.5">
            {tasks.length} tasks available • {existingTags.length} existing tags
          </p>
        </div>
        <button
          type="button"
          disabled={batchLoading || tasks.length === 0}
          onClick={handleTagAllTasks}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#171513] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
        >
          {batchLoading ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} />}
          {batchLoading ? 'Tagging all tasks...' : 'Tag All My Tasks'}
        </button>
      </div>

      <div className="rounded-2xl border border-[#e8e3dc] dark:border-[#2a2521] bg-white dark:bg-[#1e1b18] p-5 space-y-3">
        <label className="block text-sm font-semibold text-[#171513] dark:text-[#f5f2ef]">
          Select a Task to Tag
        </label>
        <select
          value={selectedTask?.id || ''}
          onChange={(e) => {
            setSelectedTaskId(e.target.value);
            setResults(null);
            setAcceptedTags({});
          }}
          className="w-full rounded-xl border border-[#e8e3dc] dark:border-[#2a2521] bg-transparent px-3.5 py-2.5 text-sm"
        >
          {tasks.length === 0 ? (
            <option value="">No tasks found — add a task first</option>
          ) : (
            tasks.map((task) => (
              <option key={task.id} value={task.id} className="text-black">
                {task.title} {task.tags && task.tags.length > 0 ? '(' + task.tags.join(', ') + ')' : ''}
              </option>
            ))
          )}
        </select>
        {selectedTask?.notes && (
          <p className="text-xs text-[#7c746c]">Description: {selectedTask.notes}</p>
        )}
      </div>

      <div className="rounded-2xl border border-[#e8e3dc] dark:border-[#2a2521] bg-white dark:bg-[#1e1b18] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#171513] dark:text-[#f5f2ef]">
            Choose AI Provider
          </h2>
          <span className="text-xs text-[#7c746c]">Select a model for tag suggestions</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(['groq', 'gemini', 'both'] as const).map((provider) => {
            const isActive = activeProvider === provider;
            const label =
              provider === 'groq'
                ? 'Generate with Groq'
                : provider === 'gemini'
                ? 'Generate with Gemini'
                : 'Compare Both';
            return (
              <button
                key={provider}
                type="button"
                disabled={loading}
                onClick={() => handleGenerate(provider)}
                className={
                  'inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-semibold border transition ' +
                  (isActive
                    ? 'bg-gradient-to-r from-[#ff6b00] to-[#ff7d1a] text-white border-transparent shadow-sm'
                    : 'bg-white dark:bg-[#1e1b18] text-[#171513] dark:text-[#f5f2ef] border-[#e8e3dc] dark:border-[#2a2521] hover:border-[#ff6b00]')
                }
              >
                <Sparkles size={15} />
                {label}
              </button>
            );
          })}
        </div>

        {loading && (
          <div className="flex items-center justify-center gap-2 py-3 text-sm text-[#ff6b00]">
            <Loader2 size={16} className="animate-spin" />
            <span>Generating tag suggestions...</span>
          </div>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
        {batchMessage && <p className="text-sm text-emerald-600 font-medium">{batchMessage}</p>}
      </div>

      {results && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#171513] dark:text-[#f5f2ef]">
              Provider Insights
            </h2>
            <span className="text-xs text-[#7c746c]">Click Accept to save tags to your task</span>
          </div>
          <div
            className={
              'grid gap-4 ' +
              (results.groq && results.gemini ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1')
            }
          >
            {renderProviderCard('Groq', results.groq)}
            {renderProviderCard('Google Gemini', results.gemini)}
          </div>
        </div>
      )}
    </div>
  );
}