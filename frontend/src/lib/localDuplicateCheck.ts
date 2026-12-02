import { DuplicateCheckResult, Task } from '../types';

const STOPWORDS = new Set([
  'a', 'an', 'the', 'my', 'your', 'our', 'their', 'his', 'her',
  'to', 'for', 'of', 'in', 'on', 'at', 'by', 'with', 'from',
  'and', 'or', 'is', 'are', 'was', 'were', 'be', 'been',
  'this', 'that', 'these', 'those', 'it', 'its', 'as', 'into',
  'about', 'need', 'needs', 'please', 'must', 'should',
]);

const GENERIC_WORDS = new Set([
  'complete', 'finish', 'submit', 'do', 'make', 'create', 'add',
  'update', 'edit', 'check', 'review', 'prepare', 'write', 'read',
  'study', 'plan', 'schedule', 'buy', 'get', 'send', 'call', 'fix',
  'work', 'start', 'begin', 'task', 'tasks', 'item', 'items',
  'assignment', 'homework', 'project', 'report', 'meeting', 'note',
  'notes', 'reminder', 'todo', 'chapter', 'part', 'today', 'tomorrow',
]);

function normalizeText(value: string): string {
  return value.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
}

function stripPunctuation(value: string): string {
  return value.replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function stemWord(token: string): string {
  if (token.length <= 3) return token;
  if (token.endsWith('ies') && token.length > 4) return `${token.slice(0, -3)}y`;
  if (token.endsWith('ing') && token.length > 5) return token.slice(0, -3);
  if (token.endsWith('ed') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('es') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('s') && !token.endsWith('ss') && token.length > 3) return token.slice(0, -1);
  return token;
}

function tokenize(value: string): string[] {
  const clean = stripPunctuation(normalizeText(value));
  if (!clean) return [];
  return clean
    .split(' ')
    .filter((w) => w && !STOPWORDS.has(w))
    .map(stemWord);
}

function levenshteinSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i++) dp[i][0] = i;
  for (let j = 0; j < cols; j++) dp[0][j] = j;

  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, dp[i - 2][j - 2] + cost);
      }
      dp[i][j] = best;
    }
  }
  return Math.max(0, 1 - dp[a.length][b.length] / Math.max(a.length, b.length));
}

function bestTokenMatch(token: string, candidates: string[]): number {
  let best = 0;
  for (const cand of candidates) {
    if (token === cand) return 1;
    if (token.length >= 4 && cand.length >= 4) {
      const sim = levenshteinSimilarity(token, cand);
      if (sim >= 0.78 && sim > best) best = sim;
    }
  }
  return best;
}

function fuzzyTokenSimilarity(tokensA: string[], tokensB: string[]): { score: number; subjectConflict: boolean } {
  if (!tokensA.length || !tokensB.length) return { score: 0, subjectConflict: false };

  const dirScore = (src: string[], dst: string[]) => {
    let totalW = 0;
    let matchedW = 0;
    for (const tok of src) {
      const w = GENERIC_WORDS.has(tok) ? 0.65 : 2.0;
      totalW += w;
      matchedW += w * bestTokenMatch(tok, dst);
    }
    return totalW > 0 ? matchedW / totalW : 0;
  };

  const score = (dirScore(tokensA, tokensB) + dirScore(tokensB, tokensA)) / 2;
  const subjA = tokensA.filter((t) => !GENERIC_WORDS.has(t));
  const subjB = tokensB.filter((t) => !GENERIC_WORDS.has(t));

  let subjectConflict = false;
  if (subjA.length && subjB.length) {
    const ab = subjA.reduce((sum, t) => sum + bestTokenMatch(t, subjB), 0) / subjA.length;
    const ba = subjB.reduce((sum, t) => sum + bestTokenMatch(t, subjA), 0) / subjB.length;
    if ((ab + ba) / 2 < 0.6) {
      subjectConflict = true;
    }
  }

  return { score, subjectConflict };
}

/**
 * Local offline fallback duplicate detector (exact & typo similarity only, no AI keys).
 */
export function runLocalDuplicateCheck(
  title: string,
  tasks: Task[],
  excludeTaskId?: string
): DuplicateCheckResult {
  const wsNew = normalizeText(title);
  const cleanNew = stripPunctuation(wsNew);
  if (!cleanNew || cleanNew.length < 2) {
    return {
      is_duplicate: false,
      duplicate_type: null,
      similarity_score: 0,
      explanation: '',
      matching_task: null,
      detection_method: 'none',
    };
  }

  const newTokens = tokenize(title);
  let bestResult: DuplicateCheckResult | null = null;

  for (const task of tasks) {
    if (excludeTaskId && task.id === excludeTaskId) continue;
    const wsExisting = normalizeText(task.title);
    const cleanExisting = stripPunctuation(wsExisting);
    if (!cleanExisting) continue;

    if (cleanNew === cleanExisting) {
      const score = wsNew === wsExisting ? 1 : 0.98;
      if (!bestResult || score > bestResult.similarity_score) {
        bestResult = {
          is_duplicate: true,
          duplicate_type: 'Exact',
          similarity_score: score,
          explanation: `Matches your existing ${task.completed ? 'completed' : 'pending'} task "${task.title}" (same title after normalizing case and spacing).`,
          matching_task: {
            id: task.id,
            title: task.title,
            description: task.notes || '',
            status: task.completed ? 'completed' : 'pending',
            priority: task.priority.toLowerCase() as 'low' | 'medium' | 'high',
            due_date: task.dueDate,
            created_at: task.createdAt,
          },
          detection_method: 'local_exact',
        };
      }
      continue;
    }

    const editSim = levenshteinSimilarity(cleanNew, cleanExisting);
    const { score: tokSim, subjectConflict } = fuzzyTokenSimilarity(newTokens, tokenize(task.title));

    if (!subjectConflict && editSim >= 0.86 && tokSim >= 0.8) {
      const score = Number(Math.min(0.97, Math.max(editSim, tokSim)).toFixed(2));
      if (!bestResult || score > bestResult.similarity_score) {
        bestResult = {
          is_duplicate: true,
          duplicate_type: 'Exact',
          similarity_score: score,
          explanation: `Very close match to "${task.title}" with minor spelling or formatting differences.`,
          matching_task: {
            id: task.id,
            title: task.title,
            description: task.notes || '',
            status: task.completed ? 'completed' : 'pending',
            priority: task.priority.toLowerCase() as 'low' | 'medium' | 'high',
            due_date: task.dueDate,
            created_at: task.createdAt,
          },
          detection_method: 'local_similarity',
        };
      }
    }
  }

  return (
    bestResult || {
      is_duplicate: false,
      duplicate_type: null,
      similarity_score: 0,
      explanation: '',
      matching_task: null,
      detection_method: 'local_similarity',
    }
  );
}
