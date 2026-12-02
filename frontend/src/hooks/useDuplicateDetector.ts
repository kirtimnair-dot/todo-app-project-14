import { useCallback, useEffect, useRef, useState } from 'react';
import { useTasks } from '../context/TaskContext';
import { apiCheckDuplicateTask, ApiError } from '../lib/api';
import { runLocalDuplicateCheck } from '../lib/localDuplicateCheck';
import { DuplicateCheckState } from '../types';

interface UseDuplicateDetectorOptions {
  enabled: boolean;
  title: string;
  description?: string;
  excludeTaskId?: string;
  initialTitle?: string;
  initialDescription?: string;
  debounceMs?: number;
}

function buildInputKey(title: string, description: string, excludeTaskId?: string): string {
  const normTitle = title.trim().toLowerCase().replace(/\s+/g, ' ');
  const normDesc = description.trim().toLowerCase().replace(/\s+/g, ' ');
  return `${normTitle}::${normDesc}::${excludeTaskId || ''}`;
}

export function useDuplicateDetector({
  enabled,
  title,
  description = '',
  excludeTaskId,
  initialTitle = '',
  initialDescription = '',
  debounceMs = 700,
}: UseDuplicateDetectorOptions) {
  const { apiMode, token, tasks } = useTasks();
  const [state, setState] = useState<DuplicateCheckState>({ status: 'idle' });

  const abortRef = useRef<AbortController | null>(null);
  const checkedKeyRef = useRef<string>('');
  const stateRef = useRef<DuplicateCheckState>(state);
  stateRef.current = state;

  const isUnchangedEdit =
    Boolean(excludeTaskId) &&
    title.trim() === initialTitle.trim() &&
    description.trim() === initialDescription.trim();

  const cancelInFlight = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  const reset = useCallback(() => {
    cancelInFlight();
    checkedKeyRef.current = '';
    setState({ status: 'idle' });
  }, [cancelInFlight]);

  const dismissForEditing = useCallback(() => {
    cancelInFlight();
    checkedKeyRef.current = buildInputKey(title, description, excludeTaskId);
    setState({ status: 'idle' });
  }, [cancelInFlight, title, description, excludeTaskId]);

  const executeCheck = useCallback(
    async (
      targetTitle: string,
      targetDescription = '',
      force = false
    ): Promise<DuplicateCheckState> => {
      const trimmed = targetTitle.trim();
      if (!trimmed || trimmed.length < 2) {
        const idle: DuplicateCheckState = { status: 'idle' };
        setState(idle);
        return idle;
      }

      const otherTasksCount = excludeTaskId
        ? tasks.filter((t) => t.id !== excludeTaskId).length
        : tasks.length;

      if (otherTasksCount === 0) {
        const noDup: DuplicateCheckState = { status: 'no-duplicate' };
        checkedKeyRef.current = buildInputKey(targetTitle, targetDescription, excludeTaskId);
        setState(noDup);
        return noDup;
      }

      const inputKey = buildInputKey(targetTitle, targetDescription, excludeTaskId);
      if (!force && checkedKeyRef.current === inputKey && stateRef.current.status !== 'idle') {
        return stateRef.current;
      }

      cancelInFlight();

      if (apiMode === 'live' && token && !token.startsWith('offline-')) {
        const controller = new AbortController();
        abortRef.current = controller;
        setState({ status: 'loading' });

        try {
          const result = await apiCheckDuplicateTask(
            token,
            {
              title: trimmed,
              description: targetDescription.trim(),
              excludeTaskId,
            },
            controller.signal
          );

          if (controller.signal.aborted) {
            return stateRef.current;
          }

          checkedKeyRef.current = inputKey;
          const nextState: DuplicateCheckState =
            result.is_duplicate && result.matching_task
              ? { status: 'duplicate-found', result }
              : { status: 'no-duplicate' };
          setState(nextState);
          return nextState;
        } catch (err) {
          if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
            return stateRef.current;
          }
          const message =
            err instanceof ApiError
              ? err.message
              : 'Unable to check for duplicate tasks right now.';
          const errorCode = err instanceof ApiError ? err.errorCode : undefined;
          const errState: DuplicateCheckState = {
            status: 'api-error',
            message,
            errorCode,
          };
          setState(errState);
          return errState;
        } finally {
          if (abortRef.current === controller) {
            abortRef.current = null;
          }
        }
      }

      // Offline fallback: local exact & fuzzy similarity check only
      const localResult = runLocalDuplicateCheck(trimmed, tasks, excludeTaskId);
      checkedKeyRef.current = inputKey;
      const nextState: DuplicateCheckState =
        localResult.is_duplicate && localResult.matching_task
          ? { status: 'duplicate-found', result: localResult }
          : { status: 'no-duplicate' };
      setState(nextState);
      return nextState;
    },
    [apiMode, token, tasks, excludeTaskId, cancelInFlight]
  );

  // Debounced background check when user pauses typing
  useEffect(() => {
    if (!enabled) {
      reset();
      return;
    }

    const trimmed = title.trim();
    if (trimmed.length < 3 || isUnchangedEdit) {
      cancelInFlight();
      setState({ status: 'idle' });
      return;
    }

    const currentKey = buildInputKey(title, description, excludeTaskId);
    if (checkedKeyRef.current === currentKey) {
      return;
    }

    if (stateRef.current.status !== 'idle') {
      setState({ status: 'idle' });
    }

    const timer = window.setTimeout(() => {
      void executeCheck(title, description);
    }, debounceMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    enabled,
    title,
    description,
    excludeTaskId,
    isUnchangedEdit,
    debounceMs,
    executeCheck,
    cancelInFlight,
    reset,
  ]);

  useEffect(() => {
    return () => cancelInFlight();
  }, [cancelInFlight]);

  return {
    duplicateState: state,
    checkNow: (force = false) => executeCheck(title, description, force),
    dismissForEditing,
    resetDuplicateState: reset,
    isCurrentInputChecked:
      checkedKeyRef.current === buildInputKey(title, description, excludeTaskId),
  };
}
